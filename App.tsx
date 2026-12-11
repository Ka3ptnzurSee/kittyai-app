import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  FlatList,
  InteractionManager,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
  useWindowDimensions,
} from "react-native";
import * as Speech from "expo-speech";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import VoiceMode from "./VoiceMode";
import { openTokenGate, setGateToken } from "./tokenGate";
import { CHAT_WINDOW_INIT, CHAT_WINDOW_MAX, CHAT_WINDOW_STEP, chatWindowHidden, chatWindowSlice, mirrorOffset, nextAutoWindow, nextManualWindow, shouldAutoLoadOlder } from "./lib";
import { SPEECH_LANG, SPEECH_RESTART_MS, speechErrorText, voiceHooks } from "./voice";
import { turnLabel } from "./lib/elapsed";
import { pollTurn } from "./resume";
// Sprint S6: Entscheidung "Turn eines anderen Geraets anhaengen" (testbar in lib.ts).
import { planCrossDeviceAttach, attachUrl } from "./lib";
import { File, Paths } from "expo-file-system";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import * as Notifications from "expo-notifications";
import * as Updates from "expo-updates";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Clipboard from "expo-clipboard";
import { secureGet, secureSet, SecureStoreError } from "./secureStore";
import Constants from "expo-constants";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { Ionicons, preloadIcons } from "./icons";
import LoginScreen from "./LoginScreen";
import { preloadFonts } from "./fonts";
import { perfAdd, perfEnd, perfStart, takePerfSamples, moduleStartedAt } from "./perf";
import { ScrollPilot } from "./scrollPilot";
import { Utf8Decoder, SseParser, argSummary, breakLongLines, breakUnbreakable, relativeTime, uid, cronLabel, presetCron, WEEKDAYS_DE, toolMeta, applyPermission, classifyError, isRetryable, deriveTitle, absoluteImageUri, setImageBaseUrl, tooTall, normalizeBlankRuns, stripDilFences, isBlankAiMessage, compactChatsForStorage, preferServerAttachments, shouldResumeLive, mergeServerTail, longestTurnText, turnTextOfLastTurn, collapseTurnBubbles, INCOMPLETE_TURN_HINT, TURN_SEGMENT_SEP, sanitizeLoadedMessages, stripErrorFlags, filterChatsBySource, chatSourceCounts, modelSections, modelSheetMaxHeight, type ModelOption, MAX_BUBBLE_PT, BUBBLE_PREVIEW_PT, COLLAPSED_HINT, shouldCollapseBubble, healTruncatedMessages, createOpenedRegistry, isRestartErrorKind, isRestartErrorText, RESTART_RELOAD_DELAYS_MS, type ChatSourceFilter, type CronPreset, type PermissionRequest, mergeServerChats, naechsteRemoteListe, remoteCachePayload, saubererChatTitel, saubereVorschau, saubererServerKey, istBreitLayout, splitListenBreite, type SyncChatLike } from "./lib";
import { Dil, DilBereich, DilRichText } from "./Dil";
import { SichererBlock } from "./SichererBlock";
import { aiFontFamily, colors, monoFontFamily, oaicolors, uiFontFamily } from "./theme";
import { haptic, CharacterCounter, Pressable, PullToRefresh, RotatingShimmerText, SearchField, ShimmerText, TabsHeader } from "./components";
import { buildIndex, matchingChatIds } from "./searchIndex";
import { RehaTab } from "./RehaTab";
import { installGlobalErrorHandlers } from "./crashHandler";

type Activity = { id: string; tool: string; status: "running" | "ok" | "error"; args?: unknown; result?: string };
type Msg = { id: string; role: "user" | "assistant"; text: string; activity?: Activity[]; permissions?: PermissionRequest[]; images?: { uri: string }[]; attachments?: { kind: string; name: string; sizeKB?: number; url?: string; mime?: string }[]; replyTo?: { text: string }; error?: { type: string; retryable: boolean }; dil?: unknown[]; turnId?: string; incomplete?: boolean };
type ChatSource = "app" | "whatsapp" | "terminal";
type Chat = {
  id: string;
  title: string;
  messages: Msg[];
  createdAt: number;
  updatedAt: number;
  folderId?: string | null;
  model?: string;
  /** Woher der Verlauf kommt: App (Server-Session), WhatsApp (GOWA-Bots), Terminal (pi auf dem Hetzner). */
  source?: ChatSource;
  /** Nur lesbar (Terminal-Verläufe gehören dem pi-Prozess, WhatsApp-Antworten gehen über WhatsApp). */
  readOnly?: boolean;
  /** Liegt (noch) nur auf dem Server, nicht als lokaler Chat auf diesem Gerät. */
  remote?: boolean;
  /** Stabile Server-Identität (Session-Dateiname) — verhindert doppelte Einträge. */
  serverKey?: string;
  /** Vorschau der letzten Nachricht vom Server (remote-Chats haben noch keinen Verlauf geladen). */
  preview?: string;
  /** Titel wurde von Hand gesetzt — der Server-Sync überschreibt ihn nicht. */
  titleManual?: boolean;
  /** Lokal wurde nur ein Teil des Verlaufs gespeichert (Auto-Compact). Der Rest wird
   *  beim Öffnen per /api/session/<id> nachgeladen — der Chat bleibt in der Liste. */
  bodyCompacted?: boolean;
};
type Folder = { id: string; name: string; description: string; parentId: string | null; order: number };
type Connector = { id: string; name: string; agent: string; description: string; createdAt?: string; enabled?: boolean; command?: string; status?: "ok" | "error" | "timeout" | "unknown" | "disabled"; detail?: string; tools?: number; server?: string; checkedAt?: number };
type ConnectedPlatform = { id: string; name: string; status: "ok" | "error" | "warning" | "unknown"; detail: string };
type SkillMeta = { id: string; name: string; description: string };
type AgentMeta = { id: string; name: string; description: string };
type WorkflowMeta = { id: string; name: string; cron?: string };

// Antwort von GET /api/turn-state für einen Chat (queueMs/queued ab 29.11.2026).
type TurnState = {
  running: boolean;
  idleMs?: number;
  ageMs?: number;
  queueMs?: number;
  queued?: boolean;
  turnId?: string;
};

// Eigenständige Komponente: tickt jede Sekunde, OHNE den ganzen App-Baum neu zu rendern.
// Die Laufzeit kommt aus dem SERVER (turn-state.ageMs), nicht aus der Mount-Zeit:
// nach einem App-Neustart hing die Anzeige sonst wieder bei "0s" und ein seit 15 min
// laufender Turn sah wie ein frisch gestarteter, hängender aus (Befund 29.11.2026).
function ElapsedLabel({ style, startedAt, waitMs, queued }: { style?: TextStyle; startedAt?: number; waitMs?: number; queued?: boolean }) {
  const base = startedAt && Number.isFinite(startedAt) && startedAt > 0 ? startedAt : 0;
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    setTick(0);
    const iv = setInterval(() => {
      setNow(Date.now());
      setTick((t) => t + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [base]);
  const sec = base ? Math.max(0, Math.floor((now - base) / 1000)) : tick;
  return (
    <Text style={style} numberOfLines={1}>
      {turnLabel(sec, Number(waitMs) || 0, !!queued)}
    </Text>
  );
}

// Fortschrittsbalken für die Kontext-Kompaktierung (Schätzung: ~120s Server-Timeout).
function CompactionBar() {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(iv);
  }, []);
  // Schätzung basiert auf echter Messung: Kompaktierung dauert typisch 5–17s (Ausreißer ~37s).
  const EST = 20;
  const pct = Math.min(95, Math.round((sec / EST) * 100));
  const remaining = Math.max(0, EST - sec);
  return (
    <View style={styles.compactionWrap}>
      <View style={styles.compactionTrack}>
        <View style={[styles.compactionFill, { width: `${pct}%` }]} />
      </View>
      <Text style={styles.thinkingText} numberOfLines={1}>
        kompaktiere Kontext · {pct}% · noch ca. {remaining}s
      </Text>
    </View>
  );
}

// Denk-Text als aufklappbarer Block (Volllänge). Standardmäßig eingeklappt,
// damit die lange Reasoning-Ausgabe KEINE weiße Bubble/Layout-Loop erzeugt —
// der volle Text ist per Tap erreichbar.
function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const trimmed = (text || "").trim();
  if (!trimmed) return null;
  return (
    <View style={styles.thinkingBlock}>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.thinkingHeader} hitSlop={6} accessibilityRole="button" accessibilityLabel={open ? "Denkprozess ausblenden" : "Denkprozess anzeigen"}>
        <Text style={styles.thinkingText} numberOfLines={1}>
          {open ? "Denkprozess ausblenden" : "Denkprozess anzeigen"}
        </Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
      </Pressable>
      {open ? (
        <ScrollView style={styles.thinkingScroll} nestedScrollEnabled>
          <Text style={styles.thinkingDetail}>{breakUnbreakable(trimmed, 120)}</Text>
        </ScrollView>
      ) : null}
    </View>
  );
}

// Fehlerklassifikation & Titelableitung leben jetzt in ./lib (testbar).

type Task = {
  id: string;
  message: string;
  status: "pending" | "running" | "done" | "error";
  result?: string;
  createdAt?: string;
  doneAt?: string;
};
type Schedule = { id: string; message: string; cron: string };

const TOKEN_KEY = "pi-api-token";
const CHATS_KEY = "pi-chats-v2"; // Legacy-Klartext (nur noch für Migration)
const FOLDERS_KEY = "pi-folders-v1"; // Legacy-Klartext (nur noch für Migration)
const CWD_KEY = "pi-cwd";
const STREAM_STATE_KEY = "pi-stream-state-v1";
// Der Server meldet "kein laufender Turn", aber die Antwort kam nicht an: nach so vielen
// Poll-Runden (3 s) Busy aufgeben statt endlos weiterzupollen (Befund 23.11.2026).
const ENDLOS_POLL_MAX = 3;
// Werkzeug-Zeilen ("· Werkzeug: bash") im zusammengefügten Turn-Text der Blase.
// Standard AN; abschaltbar, weil die Blase die Tool-Karten ohnehin separat zeigt.
const TURN_TOOL_LINES_KEY = "pi-turn-tool-lines-v1";
const CHAT_FILTER_KEY = "pi-chat-filter-v1"; // zuletzt gewaehlte Chat-Ansicht (Geraet/Server/…) merken
// Verschlüsselte Ablagen (AES-GCM, Master-Key im Keychain/Keystore via secureStore.ts).
const CHATS_ENC_KEY = "pi-chats-v2.enc";
// Server-Chats (andere Geräte/WhatsApp/Terminal) als reine Hüllen — verschlüsselt
// gespeichert, damit ein Start ohne Netz nicht plötzlich weniger Chats zeigt.
const REMOTE_CHATS_KEY = "pi-chats-remote-v1.enc";
const FOLDERS_ENC_KEY = "pi-folders-v1.enc";
const STREAM_TIMEOUT_MS = 65 * 60 * 1000; // 65 min – über PROMPT_TIMEOUT_MS (60 min), damit der Server-Timeout (fehlgeschlagener Turn) VOR dem Client-Abbruch als Fehler-Event ankommt
const STREAM_STALL_MS = 45 * 1000; // Kein-Datenfluss-Watchdog: Server pingt alle 15 s → 45 s Stille = Verbindung still gestorben (iOS/Netz tötet Socket ohne EOF). Reconnect/Resume statt ewig hängen.
// Frist fuer den durabelen Turn-Abruf (resume.ts). Danach gilt der Turn als
// "laeuft noch" und der 3-s-Session-Sync uebernimmt — keine Fehlerkarte.
const RESUME_POLL_MS = 4 * 60 * 1000;
const MAX_REPLY_CHARS = 500000; // OOM-Schutz, hoch genug für echte Antworten (vorher 20 000 → lange Antworten wurden mitten im Wort abgeschnitten)
const MAX_BUFFER_CHARS = 8 * 1024 * 1024; // SSE-Puffer (ein `done`-Event kann ~135 KB+ tragen)
const MAX_THINKING_CHARS = 16000; // Denk-Text deckeln (vorher 800 → schnitt Reasoning sichtbar ab)
const MAX_TITLE_CHARS = 22;
const MAX_FOLDER_NAME_CHARS = 40;
const MAX_FOLDER_DESC_CHARS = 200;

// Stream still beendet (EOF ohne terminales done/error, z. B. iOS tötet die
// SSE-Verbindung im Hintergrund): eigener Fehlertyp, damit send() gezielt mit
// Resume an der Abbruchstelle fortsetzt statt eine „Netzwerk unterbrochen"-Karte
// zu zeigen. lastSeq = zuletzt gesehene Sequenznummer (für den Resume-Anker).
class StreamInterrupted extends Error {
  readonly lastSeq?: number;
  constructor(lastSeq?: number) {
    super("Stream vorzeitig beendet (network)");
    this.name = "StreamInterrupted";
    this.lastSeq = lastSeq;
  }
}

/**
 * Die App wurde vom Betriebssystem suspendiert (Hintergrund) und hat die Verbindung
 * deshalb SELBST getrennt. Das ist KEIN Netzwerkfehler — der Server-Turn läuft
 * unabhängig weiter (turnRegistry) und wird beim Zurückkehren per REST nachgeladen.
 * ChatGPT und Claude behandeln diesen Fall genauso: stiller Sync statt Fehlerkarte.
 */
class BackgroundDetached extends Error {
  constructor() {
    super("App im Hintergrund — Verbindung bewusst getrennt");
    this.name = "BackgroundDetached";
  }
}

// Server meldet beim Resume reason=stale_failure: der Turn ist endgültig vorbei
// (alte Fehlermeldung, z. B. „Server wurde neu gestartet" von gestern). Kein Fehler
// anzeigen — die Session wird nachgeladen, damit die Teilantwort sichtbar ist.
class StaleFailureDetached extends Error {
  constructor() {
    super("Turn ist beendet");
    this.name = "StaleFailureDetached";
  }
}

// Auswählbare Chat-Modelle (Key = Server-Slug, Label = kurze Anzeige).
// Reihenfolge = Zyklus beim Tippen auf den Chip.
const CHAT_MODEL_OPTIONS: ModelOption[] = [
  { key: "pro", label: "PRO" },
  { key: "flash", label: "FLASH" },
  // --goeran-options:start--
  { key: "qwen4", label: "QWEN4" },
  // --goeran-options:end--
  // Robotron-Modelle auch offline/ohne /api/models anbieten (Laptop-Tunnel :18444).
  // deactivated: hängen am Laptop-Tunnel → im UI als INAKTIV markiert, nicht wählbar.
  { key: "robotron", label: "ROBOTRON", deactivated: true },
  { key: "robotron2", label: "ROBOTRON2", deactivated: true },
];

// Plugins-Untertabs (Connectors/Skills/Agenten/Workflows/Tasks).
const PLUGIN_TABS: { key: "connectors" | "skills" | "agents" | "workflows" | "tasks"; label: string }[] = [
  { key: "connectors", label: "Connectoren" },
  { key: "skills", label: "Skills" },
  { key: "agents", label: "Agenten" },
  { key: "workflows", label: "Workflows" },
  { key: "tasks", label: "Tasks" },
];

// Routinen-Presets (Claude-iOS-„Routines“-Pendant) → 5-Feld-Cron
const SCHEDULE_PRESETS: { id: CronPreset | "custom"; label: string }[] = [
  { id: "hourly", label: "Stündlich" },
  { id: "daily", label: "Täglich" },
  { id: "weekdays", label: "Wochentags" },
  { id: "weekend", label: "Wochenende" },
  { id: "weekly", label: "Wöchentlich" },
  { id: "monthly", label: "Monatlich" },
  { id: "custom", label: "Eigene Cron" },
];



function detectBase(): string {
  try {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const raw = String(hostUri).replace(/^https?:\/\//, "");
      const isTunnel = /exp\.direct|exp\.host|u\.expo\.dev|ngrok/i.test(raw);
      if (isTunnel) {
        return `https://${raw.replace(/:\d+$/, "")}`;
      }
      return `http://${raw}`;
    }
  } catch {
    // ignorieren
  }
  return "https://hashtagweinboehla.de/kittyai";
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Claude-Stil „Tool-Berechtigungskarte“: zeigt pro Werkzeug Icon + deutschen
// Namen + Status und klappt das Ergebnis bei Tipp auf.
function ToolCard({ a }: { a: Activity }) {
  const [expanded, setExpanded] = useState(false);
  const meta = toolMeta(a.tool);
  const statusColor = a.status === "running" ? colors.accent : a.status === "ok" ? colors.success : colors.danger;
  const args = argSummary(a.args);
  return (
    <View style={[styles.toolCard, a.status === "error" && styles.toolCardErr]}>
      <View style={styles.toolCardHeader}>
        <Text style={styles.toolCardIcon}>{meta.icon}</Text>
        <Text style={styles.toolCardLabel} numberOfLines={1}>
          {breakUnbreakable(meta.label)}
        </Text>
        <View style={[styles.toolDot, { backgroundColor: statusColor }]} />
      </View>
      {args ? (
        <Text style={styles.toolCardArgs} numberOfLines={1}>
          {breakLongLines(args)}
        </Text>
      ) : null}
      {a.result ? (
        <Text
          style={styles.activityResult}
          numberOfLines={expanded ? undefined : 2}
          onPress={() => setExpanded((v) => !v)}
        >
          {breakLongLines(a.result)}
        </Text>
      ) : null}
    </View>
  );
}

// Werkzeug-Aktivität standardmäßig EINGEKLAPPT (nur „X Werkzeuge“-Zeile).
// Verhindert große weiße Blöcke, wenn die Antwort nur aus Tool-Aufrufen besteht.
function ActivityList({ activity }: { activity: Activity[] }) {
  const [open, setOpen] = useState(false);
  const hasError = activity.some((a) => a.status === "error");
  return (
    <View style={styles.activityWrap}>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.activityToggle} accessibilityRole="button" accessibilityLabel={open ? "Werkzeug-Aktivität ausblenden" : "Werkzeug-Aktivität anzeigen"}>
        <Text style={[styles.activitySummary, hasError && { color: colors.danger }]}>
          {hasError ? "⚠ " : ""}{open ? "▴" : "▾"} {activity.length} Werkzeug{activity.length === 1 ? "" : "e"} {open ? "" : "· versteckt"}
        </Text>
      </Pressable>
      {open ? activity.map((a) => <ToolCard key={a.id} a={a} />) : null}
    </View>
  );
}

// Freigabe-Karte: erscheint unter einer laufenden Assistant-Message, wenn ein
// Tool-Aufruf auf die Zustimmung des Nutzers wartet (Claude-iOS-Gefühl).
function PermissionCard({ p, onDecision }: { p: PermissionRequest; onDecision?: (p: PermissionRequest, decision: "allow" | "deny") => void }) {
  const [busy, setBusy] = useState(false);
  const pending = p.status === "pending";
  const statusLabel = p.status === "allowed" ? "erlaubt" : p.status === "denied" ? "verweigert" : "warte auf Freigabe …";
  const decide = async (decision: "allow" | "deny") => {
    if (!onDecision || busy) return;
    haptic(decision === "allow" ? "success" : "warning");
    setBusy(true);
    try {
      await onDecision(p, decision);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.permissionCard}>
      <View style={styles.permissionHeader}>
        <Ionicons name="key-outline" size={16} color={colors.accent} />
        <Text style={styles.permissionTitle} numberOfLines={2}>
          {breakUnbreakable(p.title || `Claude möchte ${p.tool} ausführen`)}
        </Text>
      </View>
      {p.description ? (
        <Text style={styles.permissionDesc} numberOfLines={3}>
          {breakLongLines(p.description)}
        </Text>
      ) : null}
      {pending ? (
        <View style={styles.permissionActions}>
          <Pressable onPress={() => decide("allow")} disabled={busy} accessibilityLabel="Werkzeug erlauben" style={[styles.permissionBtn, styles.permissionAllow, busy && styles.permissionBtnDisabled]}>
            <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
            <Text style={styles.permissionBtnText}>Erlauben</Text>
          </Pressable>
          <Pressable onPress={() => decide("deny")} disabled={busy} accessibilityLabel="Werkzeug verweigern" style={[styles.permissionBtn, styles.permissionDeny, busy && styles.permissionBtnDisabled]}>
            <Ionicons name="close-circle-outline" size={16} color="#fff" />
            <Text style={styles.permissionBtnText}>Verweigern</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.permissionStatus}>{statusLabel}</Text>
      )}
    </View>
  );
}

// Blinkender Cursor am Ende einer laufenden Antwort — zeigt live, dass noch gestreamt wird
// (verhindert das Gefühl eines „weißen Blocks“, während pi denkt/arbeitet).
function StreamingCursor() {
  const opacity = useRef(new Animated.Value(0.3)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 450, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.15, duration: 450, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.Text style={{ opacity, color: colors.accent, fontSize: 17, lineHeight: 22, fontWeight: "600" }}>
      ▍
    </Animated.Text>
  );
}

// ```dil```-Fences () werden in ./lib entfernt (stripDilFences) — dort testbar.

// Bild in einer Nachricht: lädt es nicht (toter /generated-Link, gelöschte Datei),
// bleibt KEIN 260pt hoher leerer Kasten stehen (das war ein „weißer Block"),
// sondern nur eine schmale Hinweiszeile.
/**
 * Kleine Vorschau eines gesendeten Bildes (26.11.2026: Bilder standen im Chat nur als
 * Text-Chip „Bild 1.jpg · 2512 KB" oder als 260 pt hoher Block — Per will eine kleine
 * Vorschau). Antippen öffnet das Bild im Vollbild.
 */
function AttachThumb({ uri, label }: { uri: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!uri || failed) {
    return (
      <View style={styles.imgFailedRow}>
        <Ionicons name="image-outline" size={14} color={colors.muted} />
        <Text style={styles.imgFailedText}>Vorschau nicht verfügbar</Text>
      </View>
    );
  }
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={label || "Bild in Vollbild öffnen"}>
        <Image source={{ uri }} style={styles.attThumb} resizeMode="cover" onError={() => setFailed(true)} />
      </Pressable>
      {open ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <Pressable style={styles.imgViewer} onPress={() => setOpen(false)} accessibilityLabel="Bild schließen">
            <Image source={{ uri }} style={styles.imgViewerImg} resizeMode="contain" />
            <Text style={styles.imgViewerHint}>Tippen zum Schließen</Text>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

function MessageImage({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  if (!uri || failed) {
    return (
      <View style={styles.imgFailedRow}>
        <Ionicons name="image-outline" size={14} color={colors.muted} />
        <Text style={styles.imgFailedText}>Bild nicht verfügbar</Text>
      </View>
    );
  }
  return <Image source={{ uri }} style={styles.msgImage} resizeMode="cover" onError={() => setFailed(true)} />;
}

/** Aufgeklappte Blasen (pro Chat + Message-ID) — überlebt App-Neustart. */
const openedRegistry = createOpenedRegistry(AsyncStorage);

/** 12345 -> "12.345" (Zeichenzahl im Kürzungs-Hinweis lesbar). */
function fmtChars(n: number): string {
  return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function MessageBubble({
  item,
  chatId,
  isLast,
  isBusy,
  onReply,
  onRetry,
  onPermission,
  onDilAction,
  onTooBig,
}: {
  item: Msg;
  /** Nur für die Persistenz des Aufklapp-Zustands (pro Chat + Message-ID). */
  chatId?: string;
  isLast: boolean;
  isBusy: boolean;
  onReply: (m: Msg) => void;
  onRetry?: (m: Msg) => void;
  onPermission?: (p: PermissionRequest, decision: "allow" | "deny") => void;
  /** Follow-up aus einem DIL-Widget (invokeDILCallbackWithResult) → als neuer Turn senden. */
  onDilAction?: (text: string) => void;
  /** Blase hat die Höhengrenze überschritten → an den Server melden (Selbst-Diagnose). */
  onTooBig?: (m: Msg, height: number) => void;
}) {
  const isUser = item.role === "user";
  // Höhen-Wächter: überschreitet die Blase die Höhengrenze, wird sie EINMAL
  // eingeklappt (aufklappbar) und einmalig an den Server gemeldet — damit ein
  // aufblähender Block NIE mehr den ganzen Verlauf unlesbar macht.
  const rawHRef = useRef(0);
  const [bigH, setBigH] = useState(0); // 0 = normal; > 0 = gemessene Riesenhöhe
  const [forceOpen, setForceOpen] = useState(false);
  // Eingeklappt wird erst oberhalb von MAX_INLINE_TEXT_CHARS (12 000 Z ≈ 250 Zeilen) bzw.
  // wenn ein Datenblock das Höhen-Sicherheitsnetz sprengt. Darunter wird IMMER alles
  // gerendert — vorher kappte der 6000-pt/1200-pt-Deckel auch normale lange Antworten.
  const tooBig = !forceOpen && shouldCollapseBubble(item.text || "", bigH);
  // Aufgeklappte Blasen überleben den App-Neustart (AsyncStorage, pro Chat+Message-ID).
  useEffect(() => {
    let alive = true;
    openedRegistry
      .load(chatId || "")
      .then((ids) => {
        if (alive && ids.includes(String(item.id || ""))) setForceOpen(true);
      })
      .catch(() => { /* Persistenz ist optional */ });
    return () => { alive = false; };
    // Nur beim ersten Render dieser Nachricht lesen (Streaming ersetzt das Objekt ständig).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, item.id]);
  const openFull = () => {
    setForceOpen(true);
    openedRegistry.remember(chatId || "", String(item.id || "")).catch(() => {});
  };
  const activity = !isUser ? item.activity || [] : [];
  // Kopieren/Teilen: iOS-Textauswahl ist bei uns nur absatzweise möglich, weil
  // Markdown jeden Absatz als eigenes <Text selectable> rendert — eine ganze
  // Antwort lässt sich damit nicht am Stück markieren. Deshalb gibt es pro
  // Nachricht eine feste Aktionszeile (Kopieren/Antworten/Teilen).
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);
  const plainText = (item.text || "").trim();
  const canCopy = plainText.length > 0 && !isBusy;
  function copyMessage() {
    Clipboard.setStringAsync(item.text || "").catch(() => {});
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  }
  function shareMessage() {
    Share.share({ message: item.text || "" }).catch(() => {});
  }
  const bubbleStyle = isUser
    ? styles.userBubble
    : isLast && isBusy && !item.text
      ? styles.aiBubbleRunning
      : isLast && !isBusy && !!item.text
        ? styles.aiBubbleDone
        : styles.aiBubble;

  // Swipe nach rechts → antworten. Nur klare horizontale Wischbewegungen
  // kapern, damit vertikales Scrollen und die native Textauswahl (selectable)
  // weiter normal funktionieren.
  const itemRef = useRef(item);
  itemRef.current = item; // patchMsg ersetzt das Objekt beim Streamen → aktuelles item nachführen
  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dx > 48 && Math.abs(gesture.dx) > Math.abs(gesture.dy)) {
          onReply(itemRef.current);
        }
      },
    }),
  ).current;

  return (
    <>
    <View
      style={[styles.bubble, bubbleStyle, tooBig && { maxHeight: BUBBLE_PREVIEW_PT, overflow: "hidden" }]}
      {...panResponder.panHandlers}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        // Nur nach oben nachführen und nur EINMAL State setzen (sonst Layout-Loop
        // bzw. Re-Render bei jedem Streaming-Delta).
        if (!Number.isFinite(h) || h <= rawHRef.current) return;
        rawHRef.current = h;
        if (bigH === 0 && tooTall(h)) {
          setBigH(h);
          onTooBig?.(itemRef.current, h);
        }
      }}
    >
      {item.replyTo ? (
        <View style={styles.replyQuote}>
          <Text style={styles.replyQuoteText} numberOfLines={2}>{breakUnbreakable(item.replyTo.text)}</Text>
        </View>
      ) : null}
      {isUser ? (
        <Text selectable style={styles.userText}>
          {breakUnbreakable(item.text)}
        </Text>
      ) : (
        <>
          {/* Eigene Fehler-Grenze pro Nachricht: ein defekter DIL-/Markdown-Block darf
              nicht den ganzen Verlauf (und damit die App) mitnehmen. */}
          <SichererBlock bereich="dil" kompakt resetKey={String(item.id || "")}>
            {Array.isArray(item.dil) && item.dil.length > 0 ? (
              // Ein DilBereich für ALLE Blöcke dieser Nachricht: Slider in Block 1
              // muss den Chart in Block 2 bewegen (Befund 23.11.2026).
              <DilBereich jsons={item.dil} onAction={(t) => onDilAction?.(t)}>
                <View style={{ gap: 8 }}>
                  <DilRichText text={stripDilFences(item.text || "")} onAction={(t) => onDilAction?.(t)} />
                  {item.dil.map((block, i) => (
                    <Dil key={i} json={block} onAction={(t) => onDilAction?.(t)} />
                  ))}
                </View>
              </DilBereich>
            ) : (
              <DilRichText text={normalizeBlankRuns(item.text || "")} onAction={(t) => onDilAction?.(t)} />
            )}
          </SichererBlock>
          {isLast && isBusy && item.text ? <StreamingCursor /> : null}
          {item.error ? (
            <View style={styles.errorCard}>
              <View style={styles.errorCardTitleRow}>
                <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                <Text style={styles.errorCardText}>{item.error.type}</Text>
              </View>
              {item.error.retryable && onRetry ? (
                <Pressable onPress={() => onRetry(item)} style={styles.errorRetryBtn} accessibilityLabel="Antwort erneut versuchen">
                  <View style={styles.errorRetryRow}>
                    <Ionicons name="refresh" size={13} color="#ffffff" />
                    <Text style={styles.errorRetryText}>Erneut versuchen</Text>
                  </View>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </>
      )}
      {item.attachments && item.attachments.length > 0 ? (
        <View style={styles.attRow}>
          {item.attachments.map((at, i) =>
            at.kind === "image" && at.url ? (
              <AttachThumb key={i} uri={at.url} label={`${at.name}${at.sizeKB ? ` (${at.sizeKB} KB)` : ""} in Vollbild öffnen`} />
            ) : (
              <View key={i} style={styles.attChip}>
                <Ionicons
                  name={at.kind === "audio" ? "mic-outline" : at.kind === "image" ? "image-outline" : "document-text-outline"}
                  size={12}
                  color={colors.muted}
                />
                <Text numberOfLines={1} style={styles.attChipText}>
                  {at.name}
                  {at.sizeKB ? " · " + (at.sizeKB >= 1024 ? Math.round(at.sizeKB / 1024) + " MB" : at.sizeKB + " KB") : ""}
                </Text>
              </View>
            ),
          )}
        </View>
      ) : null}
      {item.images && item.images.length > 0 ? (
        item.images.map((img, i) => <MessageImage key={i} uri={img.uri} />)
      ) : null}
      {activity.length > 0 ? (
        <ActivityList activity={activity} />
      ) : null}
      {item.permissions && item.permissions.length > 0 ? (
        <View style={styles.permissionWrap}>
          {item.permissions.map((p) => (
            <PermissionCard key={p.permissionId} p={p} onDecision={onPermission} />
          ))}
        </View>
      ) : null}
    </View>
    {canCopy ? (
      <View style={[styles.msgActions, isUser && styles.msgActionsUser]}>
        <Pressable onPress={copyMessage} hitSlop={10} accessibilityLabel="Nachricht kopieren" style={styles.msgActionBtn}>
          <Ionicons name={copied ? "checkmark" : "copy-outline"} size={13} color={copied ? colors.success : colors.muted} />
          <Text style={[styles.msgActionText, copied && { color: colors.success }]}>{copied ? "Kopiert" : "Kopieren"}</Text>
        </Pressable>
        <Pressable onPress={() => onReply(item)} hitSlop={10} accessibilityLabel="Auf Nachricht antworten" style={styles.msgActionBtn}>
          <Ionicons name="arrow-undo-outline" size={13} color={colors.muted} />
          <Text style={styles.msgActionText}>Antworten</Text>
        </Pressable>
        <Pressable onPress={shareMessage} hitSlop={10} accessibilityLabel="Nachricht teilen" style={styles.msgActionBtn}>
          <Ionicons name="share-outline" size={13} color={colors.muted} />
          <Text style={styles.msgActionText}>Teilen</Text>
        </Pressable>
      </View>
    ) : null}
    {tooBig ? (
      <Pressable onPress={openFull} style={styles.tooBigRow} hitSlop={8} accessibilityRole="button" accessibilityLabel="Volle Antwort anzeigen">
        <Ionicons name="chevron-down" size={14} color={colors.accent} />
        <Text style={styles.tooBigText}>
          {COLLAPSED_HINT} ({fmtChars((item.text || "").length)} Zeichen{bigH > 0 ? `, ${Math.round(bigH)} pt` : ""})
        </Text>
      </Pressable>
    ) : null}
    </>
  );
}

// Bild-Liste vom Server normalisieren (absolute URIs, Fremdschemata raus).
function resolveImageList(list: unknown, base: string): { uri: string }[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out = list
    .map((im) => absoluteImageUri(String((im as { uri?: string } | null)?.uri || ""), base))
    .filter((u): u is string => !!u)
    .map((u) => ({ uri: u }));
  return out.length ? out : undefined;
}

// Anhänge vom Server normalisieren: Bild-URLs absolut machen (Vorschau nach Reload),
// Dokumente unverändert. Unbekannte Formen fliegen raus statt zu crashen.
function resolveAttachments(list: unknown, base: string): { kind: string; name: string; sizeKB?: number; url?: string; mime?: string }[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out = list
    .map((raw) => {
      const a = (raw || {}) as { kind?: unknown; name?: unknown; sizeKB?: unknown; url?: unknown; mime?: unknown };
      const kind = typeof a.kind === "string" ? a.kind : "document";
      const name = String(a.name || "").slice(0, 120) || (kind === "image" ? "Bild" : "Datei");
      const sizeKB = typeof a.sizeKB === "number" && a.sizeKB > 0 ? Math.round(a.sizeKB) : undefined;
      const mime = typeof a.mime === "string" ? a.mime : undefined;
      let url: string | undefined;
      if (kind === "image" && typeof a.url === "string" && a.url) url = absoluteImageUri(a.url, base) || undefined;
      return { kind, name, sizeKB, url, mime };
    })
    .filter((a) => a.name);
  return out.length ? out : undefined;
}

// Leere KI-Nachricht (kein sichtbarer Text, keine Widgets, keine Bilder, kein
// Fehler) = „weißer Balken". Implementierung liegt in ./lib (isBlankAiMessage /
// stripDilFences) — dort ohne Expo testbar.
function isEmptyAi(m: Msg): boolean {
  return isBlankAiMessage(m);
}

// secureGet mit begrenztem Retry: transiente Keychain-/Storage-Fehler (z. B. Keychain
// beim Start kurz gesperrt) sollen nicht sofort zu einem permanenten Schreib-Block führen.
async function secureGetWithRetry(key: string): Promise<string | null> {
  let lastErr: unknown = null;
  for (let i = 0; i < 3; i++) {
    try {
      return await secureGet(key);
    } catch (e) {
      // Permanenter Fehler (Chiffretext/Key korrupt) → kein Retry-Nutzen, sofort werfen.
      if (e instanceof SecureStoreError) throw e;
      lastErr = e;
      if (i < 2) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Tokens kompakt: 52800 -> "52,8k", 1234567 -> "1,23M". */
function fmtTokens(n: number | undefined | null): string {
  const v = Number(n) || 0;
  if (v >= 1000000) return (v / 1000000).toFixed(2).replace(".", ",") + "M";
  if (v >= 1000) return (v / 1000).toFixed(1).replace(".", ",") + "k";
  return String(Math.round(v));
}
/** Dollar-Betrag klein/mittel: 0.014 -> "0,014 $", 22.29 -> "22,29 $". */
function fmtUsd(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(Number(n))) return "–";
  const v = Number(n);
  const s = Math.abs(v) < 0.1 ? v.toFixed(3) : v.toFixed(2);
  return s.replace(".", ",") + " $";
}

export default function App() {
  const [tab, setTab] = useState<"chats" | "plugins" | "tasks" | "reha">("chats");
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busyChatIds, setBusyChatIds] = useState<Set<string>>(() => new Set());
  // Startzeitpunkt + Wartezeit (turnId, startedAt, queueMs, queued) je Chat: Server-Werte
  // aus /api/turn-state → "denkt nach" zeigt die ECHTE Turn-Laufzeit statt ab Mount zu zählen,
  // und eine Nachricht, die noch auf einen Engine-Slot wartet, zeigt "wartet auf freien Slot".
  // Die turnId hält neue Turns auseinander: nur INNERHALB desselben Turns wird die Zeit
  // monoton nach unten korrigiert.
  const [turnInfo, setTurnInfo] = useState<Record<string, { turnId: string; startedAt: number; queueMs: number; queued: boolean }>>({});
  // Spiegel von busyChatIds für Funktionen, die nicht im Render-Kontext laufen
  // (setTurnStart darf keinen Key für einen NICHT-busy Chat wieder anlegen).
  const busyRef = useRef<Set<string>>(new Set());
  // Echter Verbrauch (aus der pi-Session-Datei, vom Provider gemeldet) + DeepSeek-Guthaben
  // (live aus api.deepseek.com/user/balance). Kein Schätzwert: siehe server/usage.js.
  type UsageTokens = { tokens: number; cost: number; turns: number; lastAt?: number };
  const [chatUsage, setChatUsage] = useState<(UsageTokens & { id?: string }) | null>(null);
  const [totalUsage, setTotalUsage] = useState<(UsageTokens & { byProvider?: Record<string, { tokens: number; cost: number }> }) | null>(null);
  const [balance, setBalance] = useState<{ ok: boolean; total: number | null; currency?: string; available?: boolean; error?: string; checkedAt?: string } | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [refreshingChat, setRefreshingChat] = useState(false); // Pull-to-Refresh läuft
  const [thinkingByChat, setThinkingByChat] = useState<Record<string, string>>({});
  const [statusByChat, setStatusByChat] = useState<Record<string, string>>({}); // z. B. "kompaktiere …", "Retry 2/3"
  const [listening, setListening] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  // iOS kann keinen nativen Picker (PHPicker/Kamera/DocumentPicker/Alert.prompt) auf einen
  // noch sichtbaren RN-<Modal> legen: UIKit präsentiert dann gar nichts — kein Fehler,
  // Promise kommt einfach als `canceled` zurück. Genau das war das Symptom „es öffnet
  // sich nichts" bei Bilder/Kamera/Datei. Deshalb: Sheet schließen, Aktion im
  // onDismiss des Modals ausführen (mit Fallback-Timer, falls onDismiss nicht feuert).
  const pendingAttachActionRef = useRef<null | (() => void)>(null);
  const presentAfterSheet = (action: () => void) => {
    pendingAttachActionRef.current = action;
    setAttachOpen(false);
    setTimeout(() => {
      const fn = pendingAttachActionRef.current;
      if (fn === action) {
        pendingAttachActionRef.current = null;
        fn();
      }
    }, 500);
  };
  const runPendingAttachAction = () => {
    const fn = pendingAttachActionRef.current;
    if (!fn) return;
    pendingAttachActionRef.current = null;
    // Kurz warten, bis der Modal-Controller wirklich weg ist (Dismiss-Animation).
    setTimeout(fn, 60);
  };
  const micPulse = useRef(new Animated.Value(1)).current;
  const sendScale = useRef(new Animated.Value(1)).current;
  const [replyingTo, setReplyingTo] = useState<Msg | null>(null);
  const [pendingImages, setPendingImages] = useState<{ data: string; mediaType: string; uri: string }[]>([]);
  const [pendingFiles, setPendingFiles] = useState<{ name: string; content: string }[]>([]);
  const [pendingDocuments, setPendingDocuments] = useState<{ name: string; data: string; mimeType: string }[]>([]);
  const [speak, setSpeak] = useState(false); // Standard: Textantwort; Sprachausgabe nur auf Wunsch
  // Sprache-zu-Sprache-Modus: Vollbild, hoert zu, schickt ab, liest satzweise vor
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voiceOpenRef = useRef(false);
  useEffect(() => { voiceOpenRef.current = voiceOpen; }, [voiceOpen]);
  const [chatModel, setChatModel] = useState<string>("flash"); // Default-Modell für neue Chats (flash = schnell, liefert direkt Text; pro = Reasoning, langsam + bei knappem Token-Budget leerer content)
  const [serverUrl, setServerUrl] = useState<string>(() => detectBase());
  // Server-Basis für relative Bild-URLs (/generated/…) global bekannt machen —
  // der Markdown-Renderer löst damit `![](/generated/…)` zu einer ladbaren URL auf.
  useEffect(() => {
    setImageBaseUrl(serverUrl);
    // Crash-Telemetrie kennt die aktuelle Server-Basis (installiert sich nur einmal).
    installGlobalErrorHandlers(() => serverUrl);
  }, [serverUrl]);
  const [apiToken, setApiToken] = useState("");
  // Befund 01.12.2026 (Per: "jedes Mal Kopplung nach App-Neustart"): Der Token kommt
  // asynchron aus dem Keychain, alle Mount-Effekte liefen aber SOFORT los — mit leerem
  // Token. Der Server antwortet dann 401, die App deutete das als "Token widerrufen" und
  // zog den Kopplungs-Schirm auf; nach dem Koppeln stand ein NEUES Gerät in devices.json
  // (gemessen: 5 neue Geraete 22:33–22:54, 56× 401 auf /api/usage, 0 Token-Fehler sonst).
  // Deshalb: erst laden, dann anfragen.
  const [tokenReady, setTokenReady] = useState(false);
  // Token für die Crash-Telemetrie nachziehen (gleiche Regel wie authHeaders: nur HTTPS).
  // Review-Fund 23.11.2026: meldeRenderFehler/report posteten ohne Token — sobald der
  // Server AUTH_REQUIRED=1 fährt, wären Crashes stillschweigend verloren gegangen.
  useEffect(() => {
    installGlobalErrorHandlers(undefined, () => (apiToken && serverUrl.startsWith("https://") ? apiToken : ""));
  }, [apiToken, serverUrl]);
  // Geräte-Kopplung: ohne gültiges Geräte-Token gibt der Server 401 zurück.
  const [pairGate, setPairGate] = useState(false);
  const [pairCode, setPairCode] = useState("");
  // Gemeinsame Sperre fuer BEIDE Token-Tausch-Wege (Apple + Code). Zeitstempel
  // statt bool: eine gehaengte Apple-Promise darf den Code-Notausgang nicht
  // dauerhaft blockieren — nach PAIR_LOCK_STALE_MS gilt die Sperre als verwaist.
  // Notnetz, kein normaler Pfad: der Apple-Dialog hat ein eigenes Zeitlimit
  // (SIGN_IN_TIMEOUT_MS), deshalb sollte die Sperre nie veralten. Bleibt sie
  // trotzdem haengen (JS pausiert im Hintergrund), oeffnet sie nach 3 Minuten.
  const PAIR_LOCK_STALE_MS = 180_000;
  const SIGN_IN_TIMEOUT_MS = 120_000;
  const pairLockAt = useRef(0);
  // Eigentuemer-Marke: monoton statt Date.now(), damit zwei Aufrufe nie denselben
  // Stamp bekommen koennen.
  const pairLockSeq = useRef(0);
  const [pairName, setPairName] = useState(Platform.OS === "ios" ? "iPhone/iPad" : "Android");
  const [pairBusy, setPairBusy] = useState(false);
  const [pairErr, setPairErr] = useState("");
  const [cwd, setCwd] = useState("");
  const [taskList, setTaskList] = useState<Task[]>([]);
  const [taskInput, setTaskInput] = useState("");
  const [scheduleList, setScheduleList] = useState<Schedule[]>([]);
  const [schedInput, setSchedInput] = useState("");
  const [schedPreset, setSchedPreset] = useState<CronPreset | "custom">("daily");
  const [schedTime, setSchedTime] = useState("09:00");
  const [schedDay, setSchedDay] = useState(1); // 0=So … 6=Sa
  const [schedDom, setSchedDom] = useState("1");
  const [schedCustomCron, setSchedCustomCron] = useState("");
  // Ordner/Projekte
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderFilter, setFolderFilter] = useState<string | null>(null);
  const [folderModal, setFolderModal] = useState<{ mode: "create" | "rename" | "edit"; folderId?: string; parentId?: string | null } | null>(null);
  const [folderInput, setFolderInput] = useState("");
  const [folderDescInput, setFolderDescInput] = useState("");
  const [assignChatId, setAssignChatId] = useState<string | null>(null);
  const [folderSuggestion, setFolderSuggestion] = useState<{ chatId: string; folderId: string; name: string } | null>(null);
  // Modell-Menü
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const win = useWindowDimensions();
  // Modell-Sheet: mit 31 Eintraegen laeuft die Liste sonst oben aus dem Bild
  // (Sheet haengt an flex-end, kein Scroll) — PRO/FLASH waren nicht erreichbar.
  const modelSheetMaxH = modelSheetMaxHeight(win.height);
  // Auto-Modus (Server-Schalter je Chat): an = Tool-Aufrufe laufen ohne Freigabe-Karten.
  // Zustand liegt auf dem Server (data/auto-mode.json), damit er pro Chat gilt und
  // einen App-/Server-Neustart ueberlebt; hier nur die Anzeige.
  const [autoMode, setAutoMode] = useState(false);
  const [dynamicModels, setDynamicModels] = useState<ModelOption[]>([]);
  // Chat umbenennen
  const [renameChatId, setRenameChatId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState("");
  // Plugins
  const [pluginsTab, setPluginsTab] = useState<"connectors" | "skills" | "agents" | "workflows" | "tasks">("connectors");
  const [meta, setMeta] = useState<{ connectors: Connector[]; skills: SkillMeta[]; agents: AgentMeta[]; workflows: WorkflowMeta[]; platforms: ConnectedPlatform[] }>({ connectors: [], skills: [], agents: [], workflows: [], platforms: [] });
  const [connectorsList, setConnectorsList] = useState<Connector[]>([]);
  // Login-Screen: der Login-Browser laeuft auf dem Server, die App zeigt ihn per
  // noVNC in einer WebView (Cookies entstehen dadurch serverseitig im Profil).
  const [loginSessionState, setLoginSessionState] = useState<{ backend: string; title: string; url: string | null; ticket: string | null } | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginStatus, setLoginStatus] = useState<string | null>(null);
  const [connectorForm, setConnectorForm] = useState<{ name: string; agent: string; description: string }>({ name: "", agent: "", description: "" });
  const loadedRef = useRef(false);
  const chatsRef = useRef<Chat[]>([]);
  // Wie oft hintereinander lieferte der Server eine leere Chat-Liste?
  const leerSyncRef = useRef(0);
  // Server-Verläufe, die es auf DIESEM Gerät noch nicht gibt (anderes iPhone/iPad,
  // WhatsApp-Bot, Terminal-Sessions). Werden nicht verschlüsselt gespeichert, sondern
  // bei jedem Sync frisch vom Server geholt — die Wahrheit liegt auf dem Server.
  const [remoteChats, setRemoteChats] = useState<Chat[]>([]);
  // "server" = Verläufe, die nur auf dem Server liegen (anderes Gerät/andere App-Instanz),
  // "app" = nur die Chats DIESES Geräts. Ohne die Trennung ertrinkt die Liste in
  // hunderten Server-Sessions, die man hier nie angelegt hat.
  type ChatFilter = ChatSourceFilter;
  // Startansicht "all": vorher war es "app" ("Dieses Gerät") — damit waren die
  // Server-Verlaeufe (andere Geraete, WhatsApp, Terminal) unsichtbar, obwohl der
  // Server sie liefert (gemessen 22.11.: 271 App + 272 Terminal + 1 WhatsApp).
  const [chatFilter, setChatFilter] = useState<ChatFilter>("all");
  // Werkzeug-Zeilen im Turn-Volltext (siehe TURN_TOOL_LINES_KEY): Default an.
  const [showTurnToolLines, setShowTurnToolLines] = useState(true);
  const toolLinesRestoredRef = useRef(false);
  // Erst laden, dann speichern — sonst ueberschreibt der Mount-Effekt die gemerkte Wahl.
  const filterRestoredRef = useRef(false);
  // Titel-/Vorschau-Filter ueber der Chat-Liste (Volltext kommt in Welle 2).
  const [chatSearch, setChatSearch] = useState("");
  // Storage-Keys, deren verschlüsselter Bestand vorhanden, aber nicht lesbar ist
  // (Key weg/korrupt bzw. Lesefehler) → NICHT mit leerem Stand überschreiben (kein stiller Datenverlust).
  const storageBlockedRef = useRef<Set<string>>(new Set());
  const writeWarnedRef = useRef<Set<string>>(new Set());
  // Einmaliger Hinweis pro Storage-Key, wenn lokales Speichern fehlschlägt (Quota voll/
  // Storage-Fehler), statt still zu verlieren — Chats bleiben serverseitig erhalten.
  function warnWriteFailure(key: string) {
    if (writeWarnedRef.current.has(key)) return;
    writeWarnedRef.current.add(key);
    Alert.alert(
      "Speichern fehlgeschlagen",
      "Änderungen können lokal nicht gespeichert werden. " +
      "Deine Chats bleiben serverseitig erhalten; Ordner werden nur lokal gespeichert.",
    );
  }
  const dictationBaseRef = useRef("");
  // Diktiert der Nutzer gerade? + wie oft iOS die Session schon beendet hat
  // (Deckel gegen Neustart-Karussell bei 209/216).
  const dictationActiveRef = useRef(false);
  const dictationRestartsRef = useRef(0);
  // Timer des automatischen Diktat-Neustarts: ohne Ref wuerde Stop+Start
  // innerhalb der 900 ms einen zweiten start() ausloesen (1100-Kaskade).
  const dictationRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Zeitpunkt des letzten start(): iOS liefert keine Session-ID, ein nachzügler-
  // `end` der ALTEN Session (<800 ms nach dem neuen start) darf das frische
  // Diktat nicht abwuergen.
  const dictationStartedAtRef = useRef(0);
  // Gehoert die naechste Session-Freigabe UNSEREM Diktat? Wird nur gesetzt, wenn
  // wir das Ende selbst eingeleitet haben (Mikro-Stop, Fehler-Ende). Der
  // `end`-Handler empfaengt naemlich auch die `end`-Events des Sprachmodus —
  // dort darf setAudioSessionActiveIOS(false) NICHT laufen (Mikro/TTS).
  const dictationEndsRef = useRef(false);
  const finalSegmentsRef = useRef(""); // vollständig erkannter Text (Final-Segmente werden angehängt; iOS prependet ab dem 2. Segment ein Leerzeichen)
  const inputRef = useRef("");
  useEffect(() => {
    inputRef.current = input;
  }, [input]);
  // Beim Verlassen der Ansicht darf kein Diktat-Neustart-Timer weiterlaufen.
  useEffect(() => () => {
    if (dictationRestartTimerRef.current) {
      clearTimeout(dictationRestartTimerRef.current);
      dictationRestartTimerRef.current = null;
    }
    dictationActiveRef.current = false;
    dictationStartedAtRef.current = 0;
    dictationEndsRef.current = false;
    try { ExpoSpeechRecognitionModule.stop(); } catch { /* war nicht offen */ }
  }, []);
  const player = useAudioPlayer();
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const abortedRef = useRef<Set<string>>(new Set());
  const streamStateRef = useRef<Record<string, { turnId: string; lastSeq: number; clientMessageId?: string }>>({});
  const tasksAbortRef = useRef<AbortController | null>(null);
  const listRef = useRef<FlatList<Msg>>(null);
  // Die Chatliste ist `inverted` (0 = neueste Nachricht unten). Der Pilot rechnet in
  // normalen Listen-Koordinaten; diese Ref haelt den aktuellen Maximal-Offset, damit
  // beide Welten uebersetzt werden koennen (mirrorOffset in lib.ts).
  const maxScrollRef = useRef(0);
  /** Zuletzt gemessene Hoehe des sichtbaren Ausschnitts (onLayout der Chatliste). */
  const viewportRef = useRef(0);
  // Drossel fuer den Server-Session-Sync: ohne sie loeste jede busyChatIds-Aenderung
  // einen 21-26-KB-GET aus (gemessen: bis 53 Requests pro Minute von einem Geraet).
  const lastSessionFetchRef = useRef<Map<string, number>>(new Map());
  /** Laufender Throttle-Timer fürs Speichern des Chat-Stores (siehe writeChatStore). */
  const storeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Chat-Scroll-Logik liegt vollständig im ScrollPilot (eigenes Modul, mit Fake-Clock
  // getestet — siehe test/scrollPilot.test.ts). Hier nur die Verdrahtung an die FlatList.
  const pilotRef = useRef<ScrollPilot | null>(null);
  if (!pilotRef.current) {
    pilotRef.current = new ScrollPilot({
      // Ende = Offset 0 (inverted). Kein scrollToEnd(): das rechnet mit geschaetzten
      // Zellhoehen und verfehlt bei langen Verlaegen das Ende (Befund 27.11.2026).
      scrollToEnd: () => listRef.current?.scrollToOffset({ offset: 0, animated: false }),
      scrollToOffset: (y: number) => listRef.current?.scrollToOffset({ offset: mirrorOffset(maxScrollRef.current, y), animated: false }),
    });
  }
  const pilot = pilotRef.current;

  // App-Vordergrund/-Hintergrund: iOS beendet die Socket-Verbindung, sobald die App
  // in den Hintergrund geht. Retries deshalb erst im Vordergrund starten (siehe send()).
  // --- Client-Fehler-Telemetrie ------------------------------------------------
  // Meldet Fehlerkarten an den Server, damit sichtbar wird, wie oft sie beim Nutzer
  // wirklich erscheinen (nginx sieht nur 499/502, nicht den Grund). Es gehen NUR
  // Kategorie/Phase/App-Version/Zeit raus — kein Nachrichtentext, keine Inhalte.
  const APP_VERSION = `${Constants.expoConfig?.version || "?"}+${Constants.expoConfig?.ios?.buildNumber || "?"}`;
  const reportedRef = useRef<Set<string>>(new Set());
  function reportClientError(kind: string, source: string, detail?: string, chatId?: string) {
    try {
      // Dedup pro App-Lauf: dieselbe Karte nicht mehrfach zählen.
      const key = `${source}|${kind}|${chatId || ""}`;
      if (reportedRef.current.has(key)) return;
      reportedRef.current.add(key);
      if (reportedRef.current.size > 200) reportedRef.current.clear();
      const base = serverUrl.replace(/\/+$/, "");
      if (!base) return;
      fetch(`${base}/api/client-error`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ kind, source, phase: "chat", chatId: chatId || "", appVersion: APP_VERSION, detail: (detail || "").slice(0, 160) }),
      }).catch(() => { /* Telemetrie darf nie stören */ });
    } catch { /* ignorieren */ }
  }

  // Scroll-Güte auf dem echten Gerät (nur Zahlen: Abstand in pt, Dauer, Nachrichtenzahl).
  // Ohne diese Messung wäre „Chat öffnet sich unten" nur auf einem Testgerät behauptbar.
  const scrollReportedRef = useRef<Set<string>>(new Set());
  function reportScrollSettle(chatId: string, dist: number, ms: number, messages: number) {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      if (!base) return;
      // Nur EINMAL pro Chat je App-Lauf (Tab-Wechsel feuert den Effekt erneut) und ohne
      // chatId — die Messung braucht keine Zuordnung zu einer Unterhaltung. Der Stempel
      // wird erst NACH dem erfolgreichen Senden gesetzt: bei großen Chats war die erste
      // Messung ohne Geometrie, sperrte den Chat aber dauerhaft (Befund 27.11.).
      if (scrollReportedRef.current.has(chatId)) return;
      if (scrollReportedRef.current.size > 500) scrollReportedRef.current.clear();
      fetch(`${base}/api/client-error`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          kind: "scroll_settle",
          source: "chat",
          phase: "scroll",
          appVersion: APP_VERSION,
          // `ms` bewusst NICHT mehr melden: der Wert war der feste 1,5-s-Melder und wurde
          // als Latenz fehlgedeutet (Messfehler 26.11.). Echte Öffnungsdauer = chat_paint.
          detail: `dist=${Math.min(99999, Math.max(0, Math.round(dist)))};n=${Math.min(9999, Math.max(0, messages))}`,
        }),
      }).then((res) => {
        // Nur eine wirklich gespeicherte Meldung sperrt den Chat. Ein 500/502 heisst
        // „nicht angekommen" — dann darf der nächste Termin es erneut versuchen.
        if (res.ok) scrollReportedRef.current.add(chatId);
      }).catch(() => { /* Messung darf nie stören */ });
    } catch { /* ignorieren */ }
  }

  // Echte Öffnungs-Latenz eines Chats: Zeit vom Öffnen bis zum ersten Inhalts-Layout,
  // dazu wie viele Nachrichten im Render-Fenster lagen (Fenster = letzte N, Rest lädt
  // per Tippen). Nur Zahlen.
  function reportChatPaint(ms: number, visible: number, hidden: number) {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      if (!base) return;
      fetch(`${base}/api/client-error`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          kind: "chat_paint",
          source: "chat",
          phase: "open",
          appVersion: APP_VERSION,
          detail: `ms=${Math.min(999999, Math.max(0, Math.round(Number(ms) || 0)))};n=${Math.min(999999, Math.max(0, Math.round(Number(visible) || 0)))};hidden=${Math.min(999999, Math.max(0, Math.round(Number(hidden) || 0)))}`,
        }),
      }).catch(() => { /* Messung darf nie stören */ });
    } catch { /* ignorieren */ }
  }

  // Ordnet einen Fehlertext einer festen Telemetrie-Kategorie zu.
  function errorKindOf(raw: string): string {
    const s = String(raw || "").toLowerCase();
    if (/nicht gesendet/.test(s)) return "not_sent";
    if (/netzwerk|network|connection|verbindung|econnreset|socket/.test(s)) return "network";
    if (/timeout|zeitüberschreitung|zu lange/.test(s)) return "timeout";
    if (/limit|429/.test(s)) return "rate_limit";
    if (/guthaben|quota|credits/.test(s)) return "quota";
    if (/zugriff|auth|401|403/.test(s)) return "auth";
    if (/kontext zu lang|context/.test(s)) return "context_too_long";
    if (/kompaktier/.test(s)) return "compaction_busy";
    if (/keine antwort/.test(s)) return "progress_timeout";
    if (/zurückgesetzt/.test(s)) return "session_reset";
    if (/server nicht bereit/.test(s)) return "engine_down";
    if (/ausgelastet/.test(s)) return "capacity";
    if (/bild-generierung/.test(s)) return "image_failed";
    if (/abgebrochen/.test(s)) return "aborted";
    return "other";
  }

  // Setzt eine Fehlerkarte UND meldet sie (einheitlicher Pfad für alle Stellen).
  function setErrorCard(chatId: string, msgId: string, type: string, retryable: boolean, source: string, detail?: string) {
    haptic("error"); // spürbar wie ChatGPT/Claude: Fehler meldet sich an, nicht nur visuell
    patchMsg(chatId, msgId, (m) => ({ ...m, error: { type, retryable } }));
    reportClientError(errorKindOf(type), source, detail || type, chatId);
  }

  const appStateRef = useRef(AppState.currentState);
  // Chats, für die in DIESEM App-Lauf schon ein Server-Abgleich lief (siehe
  // syncChatFromServer) — verhindert einen Session-Download bei jedem Chat-Wechsel.
  const abgleichGeprueftRef = useRef<Set<string>>(new Set());
  // true, wenn die App seit dem letzten Turn-Start im Hintergrund war. Damit kann der
  // Client "ich wurde selbst suspendiert" von "das Netz ist weg" unterscheiden — und
  // zeigt dann KEINE Fehlerkarte (so machen es ChatGPT und Claude auch).
  const wentBackgroundRef = useRef(false);
  // Chats, deren Turn nach der Rückkehr in den Vordergrund LIVE fortgesetzt wird
  // (SSE-Resume). Verhindert doppelte Streams bei schnellem App-Wechsel.
  const liveResumeRef = useRef<Set<string>>(new Set());
  const [foregroundTick, setForegroundTick] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      const prev = appStateRef.current;
      appStateRef.current = s;
      if (s === "background" || s === "inactive") {
        if (prev === "active") wentBackgroundRef.current = true;
        // Nur bei echtem Hintergrund selbst trennen. `inactive` feuert auch bei
        // kurzem Kontrollzentrum/Anruf — dort wäre ein Abbruch unnötig aggressiv.
        if (s !== "background") return;
        // Bewusst trennen statt auf iOS zu warten: iOS suspendiert die JS-Ausführung
        // und tötet den Socket still. Ein offener Fetch würde beim Zurückkehren als
        // "Netzwerkfehler" auftauchen, obwohl der Server-Turn unabhängig weiterläuft.
        // Also selbst abbrechen — das ist KEIN Fehler (siehe BackgroundDetached).
        for (const ctrl of abortControllersRef.current.values()) {
          try { ctrl.abort(); } catch { /* ignorieren */ }
        }
        return;
      }
      if (s === "active") {
        // Rückkehr in den Vordergrund: alle busy Chats vom Server neu laden. Den
        // Abgleich-Guard lösen, weil in der Zwischenzeit ein Turn fertig geworden sein kann.
        abgleichGeprueftRef.current.clear();
        setForegroundTick((t) => t + 1);
      }
    });
    return () => sub.remove();
  }, []);

  // Wartet, bis die App wieder aktiv (Vordergrund) ist. Löst sofort auf, wenn bereits aktiv.
  const waitForForeground = () =>
    new Promise<void>((resolve) => {
      if (appStateRef.current === "active") return resolve();
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") {
          sub.remove();
          resolve();
        }
      });
    });

  // Mikro-Puls während Diktieren: sanfter Loop, der das „höre zu“-Gefühl sichtbar macht.
  useEffect(() => {
    if (!listening) {
      micPulse.stopAnimation();
      micPulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(micPulse, { toValue: 1.15, duration: 480, useNativeDriver: true }),
        Animated.timing(micPulse, { toValue: 1, duration: 480, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [listening, micPulse]);

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  // Render-Fenster: nur die letzten N Nachrichten gehen an die FlatList, ältere werden
  // auf Tippen nachgeladen (CHAT_WINDOW_STEP). Grund (gemessen 26.11.): Verläufe mit
  // 100+ Nachrichten + DIL-Blöcken brauchen beim Öffnen mehrere Sekunden Layout.
  const [chatWindow, setChatWindow] = useState<number>(CHAT_WINDOW_INIT);
  const visibleMessages = useMemo(
    () => (activeChat ? chatWindowSlice(activeChat.messages, chatWindow) : []),
    [activeChat, chatWindow],
  );
  const hiddenMessages = activeChat ? chatWindowHidden(activeChat.messages, chatWindow) : 0;
  // inverted-Liste: neueste Nachricht ist Index 0 → steht ohne Scrollen unten.
  const listData = useMemo(() => visibleMessages.slice().reverse(), [visibleMessages]);
  // Echtes Paint-Mass (Ersatz für das alte, konstante 1,5-s-Fenster): Zeit vom Öffnen
  // bis zum ersten gemeldeten Inhalts-Layout des Chats — nur Zahlen, kein Inhalt.
  const paintStartRef = useRef<number>(0);
  const paintReportedRef = useRef<Set<string>>(new Set());
  // Letzter automatischer Nachlade-Schritt (ms) — bremst das Nachziehen beim Hochscrollen.
  const autoOlderRef = useRef<number>(0);

  // Beim Öffnen eines Chats immer ganz nach unten springen (Fokus letzte Nachricht),
  // statt erste Nachricht oder Mitte. Kleiner Timeout, damit die FlatList erst gemountet ist.
  useEffect(() => {
    // Alte Timer/Sprünge des vorherigen Chats hängen im Pilot und werden von pilot.open()
    // verworfen — sonst scrollt der verzögerte Callback die neu geöffnete Liste ans Ende.
    if (!activeChatId) return;
    // Leere KI-Bubbles („weiße Balken“) beim Öffnen entfernen — auch aus bestehenden Chats.
    // ABER nie, während der Chat streamt: die Live-Bubble ist anfangs leer und würde sonst
    // entfernt, bevor das erste Text-Delta eintrifft (Antwort ginge verloren).
    if (!busyChatIds.has(activeChatId)) {
      patchChat(activeChatId, (c) => {
        const next = c.messages.filter((m) => !isEmptyAi(m));
        return next.length === c.messages.length ? c : { ...c, messages: next };
      });
    }
    const chatId = activeChatId;
    setChatWindow(CHAT_WINDOW_INIT);
    // Cooldown des VORCHATS zurücksetzen: sonst blockte dessen letzter Auto-Load
    // den ersten Nachlade-Schritt im neuen Chat bis zu 400 ms (Review 27.11.).
    autoOlderRef.current = 0;
    paintStartRef.current = Date.now();
    // Stick-Modus: jede Höhenänderung zieht nach unten, bis eine echte Geste kommt
    // (oder der 8-s-Notanker greift). Ersetzt die drei festen Sprünge von vorher.
    pilot.open(chatId);
    // Geräte-Messung (nur Zahlen, keine Inhalte): steht die Ansicht nach dem Öffnen
    // wirklich unten? Damit wird der Fix auf dem echten iPhone belegt statt behauptet.
    //
    // Zwei Termine (Befund 27.11.): bei GROSSEN Chats war die erste Messung nach 1,5 s
    // noch ohne Geometrie (der Server-Verlauf kommt per REST, die FlatList rendert
    // virtuell) → `dist < 0` → keine Meldung, und der Dedup-Stempel sperrte den Chat
    // für den ganzen App-Lauf. Ergebnis: keine einzige Messung über 66 Nachrichten.
    // Gesperrt wird erst nach einer wirklich gespeicherten Meldung (res.ok).
    const openedAt = Date.now();
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Genau EINE Zeile pro Öffnung (sonst zählt der Report dieselbe Öffnung doppelt):
    // reicht der Stand nach 1,5 s nicht, wird der spätere Termin nachgeholt und DANN
    // gemeldet — der 3,5-s-Lauf ist also nur bei Bedarf aktiv, nicht parallel.
    const messen = (delay: number, letzterVersuch: boolean) => {
      timers.push(
        setTimeout(() => {
          const dist = pilot.distanceToBottom(chatId);
          const c = chatsRef.current.find((x) => x.id === chatId);
          const msgs = c?.messages.length ?? 0;
          // Noch keine Scroll-Messung (grosser Chat, Verlauf laedt) oder weit weg vom Ende:
          // spaeter erneut messen, statt eine falsche Zeile zu schreiben.
          if (dist < 0 || (!letzterVersuch && dist > 80)) {
            if (!letzterVersuch) messen(2000, true);
            return;
          }
          reportScrollSettle(chatId, dist, Date.now() - openedAt, msgs);
        }, delay),
      );
    };
    messen(1500, false);
    return () => {
      for (const t of timers) clearTimeout(t);
      pilot.close(chatId);
    };
  }, [activeChatId, tab]);

  // Nachladen beim Öffnen: bei Chats aus der Server-Liste ist `messages` beim ersten
  // Layout noch LEER (die Session kommt erst per REST). Dann wächst die Liste, nachdem
  // die Ansicht schon stand — und die Ansicht bleibt über der letzten Nachricht stehen.
  // Messung auf dem Gerät (scroll_settle): dist=618 pt 1,5 s nach dem Öffnen, also
  // „Chat lädt lange". Solange kein Stream läuft, nach jedem Nachrichten-Zuwachs im
  // offenen Chat erneut ans Ende hängen (eine echte Scroll-Geste hebt den Stick auf).
  const activeMsgCount = activeChatId
    ? (chats.find((c) => c.id === activeChatId)?.messages.length ?? 0)
    : 0;
  useEffect(() => {
    if (!activeChatId) return;
    if (busyChatIds.has(activeChatId)) return; // während des Streams regelt das der Stick-Modus
    pilot.setNearBottom(activeChatId, true);
  }, [activeChatId, activeMsgCount]);

  // pro Chat einstellbares Modell (Default: "flash"). Deaktivierte Modelle
  // (Robotron via Laptop-Tunnel :18444) dürfen nie als aktiv gelten — sonst
  // zeigt der Chip ein Modell an, das der Server still auf flash umbiegt.
  const requestedModel = activeChat?.model || chatModel;
  const activeModel = isModelDeactivated(requestedModel) ? fallbackModelKey() : requestedModel;
  const isThisChatBusy = activeChatId ? busyChatIds.has(activeChatId) : false;
  const thisTurn = activeChatId ? turnInfo[activeChatId] : undefined;
  const thisTurnStartedAt = thisTurn?.startedAt || 0;
  const thisTurnWaitMs = thisTurn?.queueMs || 0;
  const thisTurnQueued = thisTurn?.queued || false;
  const thisThinking = activeChatId ? thinkingByChat[activeChatId] || "" : "";
  const thisStatus = activeChatId ? statusByChat[activeChatId] || "" : "";

  function markBusy(chatId: string, busy: boolean) {
    if (busy) pilot.setNearBottom(chatId, true); // beim Senden ans Listenende hängen (Auto-Scroll)
    // Ref SYNCHRON setzen, nicht im State-Updater: der Updater läuft erst beim nächsten
    // Render, aber setTurnStart() im selben Tick (Resume-Pfad) prüft busyRef sofort —
    // sonst bräche der Guard ab und die Laufzeit fehlte nach App-Neustart (Review R5-1).
    const n = new Set(busyRef.current);
    if (busy) n.add(chatId);
    else n.delete(chatId);
    busyRef.current = n;
    setBusyChatIds(n);
    if (!busy) setTurnInfo((prev) => {
      if (!prev[chatId]) return prev;
      const next = { ...prev };
      delete next[chatId]; // Key entfernen statt 0 setzen: kein Wachstum pro Chat/Turn
      return next;
    });
    // Nach jeder Antwort sind Tokens/Kosten höher und das Guthaben kleiner → sofort
    // nachziehen (Server-Cache wird per fresh umgangen), damit die Anzeige nicht
    // bis zu einer Minute hinterherhinkt.
    if (!busy) void refreshUsage(chatId, true);
  }
  function setChatThinking(chatId: string, value: string) {
    setThinkingByChat((prev) => ({ ...prev, [chatId]: value }));
  }
  // Turn-Startzeit aus dem Server-ageMs übernehmen — aber nur bei echter Abweichung:
  // der Busy-Poller läuft alle 3 s und würde sonst die 5,4k-Zeilen-App neu rendern
  // und die Sekundenanzeige durch Latenz-Jitter rückwärts springen lassen (Review 29.11.).
  // Regeln: ohne gültiges ageMs bleibt der bekannte Wert stehen; INNERHALB eines Turns
  // wird die Startzeit nur nach FRÜHER korrigiert (nie nach später = nie rückwärts zählen);
  // eine andere turnId ist ein neuer Turn und wird immer übernommen.
  function setTurnStart(chatId: string, turnId: string | undefined, ageMs: number | undefined, queueMs?: number, queued?: boolean) {
    if (!busyRef.current.has(chatId)) return; // Chat ist fertig -> keinen Key nachtragen
    const age = Number(ageMs);
    if (!Number.isFinite(age) || age < 0) return;
    const start = Date.now() - age;
    const wait = Number.isFinite(Number(queueMs)) ? Math.max(0, Number(queueMs)) : 0;
    const isQueued = !!queued;
    const id = String(turnId || "");
    setTurnInfo((prev) => {
      const alt = prev[chatId];
      const werte = { turnId: id, startedAt: start, queueMs: wait, queued: isQueued };
      if (alt) {
        // Ohne turnId (Alt-Server/Proxy) wäre "" == "" ein falsches "gleicher Turn":
        // dann übernehmen, aber nie einen späteren Start (Sekunden liefen rückwärts).
        if (!id) {
          if (Math.abs(alt.startedAt - start) < 2000 && alt.queued === isQueued) return prev;
          if (start > alt.startedAt) return prev;
          return { ...prev, [chatId]: werte };
        }
        if (alt.turnId !== id) return { ...prev, [chatId]: werte };
        if (Math.abs(alt.startedAt - start) < 2000 && alt.queued === isQueued) return prev;
        if (start > alt.startedAt) return prev; // gleicher Turn, späterer Start = Mess-Jitter
      }
      return { ...prev, [chatId]: werte };
    });
  }

  // Eigener Send: die Laufzeit startet JETZT — ohne diesen Anker zeigte ein neuer Turn
  // bei Sekunde 0 die Laufzeit des vorigen Turns (übrig gebliebener Key).
  function setTurnStartLocal(chatId: string) {
    setTurnInfo((prev) => ({ ...prev, [chatId]: { turnId: "", startedAt: Date.now(), queueMs: 0, queued: false } }));
  }

  function persistStreamState(chatId: string) {
    const st = streamStateRef.current[chatId];
    AsyncStorage.getItem(STREAM_STATE_KEY)
      .then((raw) => {
        let map: Record<string, { turnId: string; lastSeq: number; clientMessageId?: string }> = {};
        try { if (raw) map = JSON.parse(raw) || {}; } catch { map = {}; }
        if (st) {
          map[chatId] = st;
        } else {
          delete map[chatId];
        }
        return AsyncStorage.setItem(STREAM_STATE_KEY, JSON.stringify(map));
      })
      .catch(() => { /* ignorieren */ });
  }

  // Stabil halten: Verbraucher (z. B. RehaTab) nutzen die Funktion in
  // useEffect-Deps. Eine bei jedem Render neu erzeugte Funktion trieb dort
  // eine Endlosschleife (183 Requests/Minute -> Rate-Limit -> Chat-Abbruch).
  const authHeaders = useCallback((): Record<string, string> => {
    // Token nur über HTTPS senden – kein Klartext-Token im LAN-/Dev-Modus.
    // Security-Review 01.12.2026: zusätzlich Origin-Allowlist. detectBase() übernimmt im
    // Expo-Dev-Fall `hostUri` (auch exp.direct/u.expo.dev-Tunnel) — ohne Allowlist ginge
    // der Geräte-Token an einen fremden Host.
    let eigenerOrigin = false;
    try {
      eigenerOrigin = new URL(serverUrl).origin === "https://hashtagweinboehla.de";
    } catch {
      eigenerOrigin = false;
    }
    const secure = eigenerOrigin;
    return { "Content-Type": "application/json", ...(apiToken && secure ? { "X-API-Token": apiToken } : {}) };
  }, [serverUrl, apiToken]);
  // Das Gate (tokenGate.ts) setzt den Token selbst in Anfragen, die VOR dem Keychain-Lesen
  // gestartet wurden — es muss ihn also kennen, sobald er sich ändert (Kopplung/Entkoppeln).
  useEffect(() => { setGateToken(apiToken); }, [apiToken]);

  // Kopplung: Code (per SSH auf dem Server erzeugt) gegen Geräte-Token tauschen.
  // Kein Geheimnis im App-Bundle — jedes Gerät bekommt ein eigenes Token, das
  // serverseitig einzeln widerrufen werden kann.
  const submitPairCode = useCallback(async () => {
    // Gegenrichtung zur Sperre im Apple-Weg: kein paralleler Token-Tausch.
    if (Date.now() - pairLockAt.current < PAIR_LOCK_STALE_MS) return;
    const code = pairCode.replace(/\D/g, "");
    if (code.length !== 6) {
      setPairErr("Bitte den 6-stelligen Code eingeben");
      return;
    }
    // authHeaders() sendet das Token nur über HTTPS — Kopplung über HTTP wäre sinnlos.
    if (!serverUrl.startsWith("https://")) {
      setPairErr("Kopplung nur über HTTPS möglich");
      return;
    }
    const stamp = ++pairLockSeq.current;
    pairLockAt.current = Date.now();
    setPairBusy(true);
    setPairErr("");
    // 15 s Timeout: ein hängender Request darf die Kopplung nicht blockieren.
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 15_000);
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(base + "/api/pair/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, name: pairName.trim() || "Geraet", platform: Platform.OS }),
        signal: ac.signal,
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        setPairErr(data?.error || `Kopplung fehlgeschlagen (${res.status})`);
        return;
      }
      // Nur der Eigentuemer darf Token/State schreiben; nach Stale-Ablauf kann
      // ein zweiter Weg parallel laufen und wuerde sonst divergieren.
      const token = String(data.token);
      // Pre-Write: in diesem Moment gibt es kein await-Fenster, der Check ist
      // also wirksam gegen einen Write des Verlierers.
      if (pairLockSeq.current !== stamp) return;
      // Token NUR in den Keychain — kein Klartext-Fallback (Bearer-Token hat in
      // AsyncStorage/Plist/Backups nichts zu suchen).
      const saved = await SecureStore.setItemAsync(TOKEN_KEY, token, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      }).then(() => true).catch(() => false);
      // Post-Write: ein neuerer Tausch kann den Lock inzwischen uebernommen
      // haben — dann keinen State/Klartext mehr anfassen.
      if (pairLockSeq.current !== stamp) return;
      if (!saved) {
        setPairErr("Keychain nicht verfügbar — Kopplung abgebrochen");
        return;
      }
      // Alten Klartext-Rest (aus früheren Versionen) entfernen.
      AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
      setApiToken(token);
      setPairGate(false);
      setPairCode("");
    } catch (e: any) {
      const aborted = e?.name === "AbortError";
      setPairErr(aborted ? "Zeitüberschreitung — Server nicht erreichbar" : "Netzwerkfehler: " + (e?.message || String(e)));
    } finally {
      clearTimeout(timer);
      // Nur der Eigentuemer gibt frei: ein nach Stale-Ablauf gestarteter zweiter
      // Weg darf von diesem hier nicht entsperrt werden.
      if (pairLockSeq.current === stamp) {
        pairLockAt.current = 0;
        setPairBusy(false);
      }
    }
  }, [pairCode, pairName, serverUrl]);

  // Sign in with Apple: Apple signiert das identityToken (Face ID), der Server
  // prueft es gegen Apples JWKS und gibt ein Geraete-Token aus. Der Code-Weg
  // oben bleibt als Notausgang, falls Apple nicht erreichbar ist.
  const submitAppleLogin = useCallback(async () => {
    // Ref statt State: zwei Taps im selben Tick sehen beide ein veraltetes pairBusy.
    // Nur das Lock zaehlt (nicht pairBusy): sonst hebt ein haengender Apple-Call
    // die Staleness aus und der Code-Notausgang waere dauerhaft zu.
    if (Date.now() - pairLockAt.current < PAIR_LOCK_STALE_MS) return;
    if (!serverUrl.startsWith("https://")) {
      setPairErr("Apple-Anmeldung nur über HTTPS möglich");
      return;
    }
    // Erst nach allen Vorpruefungen sperren — der einzige Reset steht im finally,
    // damit kein Wurf zwischen Sperre und try das Ref haengen laesst.
    const stamp = ++pairLockSeq.current;
    pairLockAt.current = Date.now();
    setPairBusy(true);
    setPairErr("");
    try {
      // Harter Deckel auf den Apple-Dialog: sonst bleibt der Lock bei einem
      // haengenden System-Dialog stehen und ein zweiter Tausch koennte parallel
      // laufen (Keychain-Race). Race -> Reject mit AbortError.
      let signInTimer: ReturnType<typeof setTimeout> | null = null;
      const cred: any = await Promise.race([
        AppleAuthentication.signInAsync({
          requestedScopes: [
            AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
            AppleAuthentication.AppleAuthenticationScope.EMAIL,
          ],
        }),
        new Promise((_, reject) => {
          signInTimer = setTimeout(
            () =>
              reject(
                Object.assign(new Error("Apple-Dialog antwortet nicht"), {
                  // Eigener Name: nicht mit dem fetch-Abbruch (AbortError) verwechseln.
                  name: "AppleSignInTimeout",
                }),
              ),
            SIGN_IN_TIMEOUT_MS,
          );
        }),
      ]).finally(() => clearTimeout(signInTimer));
      if (!cred?.identityToken) {
        setPairErr("Apple hat kein Token geliefert");
        return;
      }
      const base = serverUrl.replace(/\/+$/, "");
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 15_000);
      try {
        const res = await fetch(base + "/api/auth/apple", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identityToken: cred.identityToken,
            name: pairName.trim() || "iPhone",
            platform: Platform.OS,
          }),
          signal: ac.signal,
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token) {
          setPairErr(data?.error || `Apple-Anmeldung fehlgeschlagen (${res.status})`);
          return;
        }
        // Kein Klartext-Fallback: das Geräte-Token ist ein Bearer-Token und hat
        // in AsyncStorage (lesbare Plist/SQLite, Backups) nichts zu suchen.
        // Schlägt der Keychain fehl, brechen wir ab statt unsicher zu speichern.
        if (pairLockSeq.current !== stamp) return;
        const token = String(data.token);
        if (pairLockSeq.current !== stamp) return;
        const saved = await SecureStore.setItemAsync(TOKEN_KEY, token, {
          keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        }).then(() => true).catch(() => false);
        // Nach dem Write: ein neuerer Tausch koennte den Lock uebernommen haben.
        if (pairLockSeq.current !== stamp) return;
        if (!saved) {
          setPairErr("Keychain nicht verfügbar — Anmeldung abgebrochen");
          return;
        }
        // Alten Klartext-Rest (aus früheren Versionen) entfernen.
        AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
        // Erst nach bestätigter Speicherung als angemeldet gelten.
        setApiToken(token);
        setPairGate(false);
      } finally {
        clearTimeout(timer);
      }
    } catch (e: any) {
      // Nutzer hat den Apple-Dialog abgebrochen: keine Fehlermeldung noetig.
      if (e?.code === "ERR_REQUEST_CANCELED" || e?.code === "ERR_CANCELED") {
        setPairErr("");
      } else if (e?.name === "AppleSignInTimeout") {
        // Der Server wurde hier nie kontaktiert - nicht "nicht erreichbar" melden.
        setPairErr("Apple-Dialog antwortet nicht — bitte erneut versuchen");
      } else if (e?.name === "AbortError") {
        setPairErr("Zeitüberschreitung — Server nicht erreichbar");
      } else {
        setPairErr("Apple-Anmeldung: " + (e?.message || String(e)));
      }
    } finally {
      if (pairLockSeq.current === stamp) {
        pairLockAt.current = 0;
        setPairBusy(false);
      }
    }
  }, [pairName, serverUrl]);

  // Verbrauch + Guthaben vom Server holen. chatId null = nur Gesamt/Guthaben (Hauptmenü).
  // fresh=true umgeht die Server-Caches (Guthaben 60 s): Tippen auf die Anzeige erneuert sie.
  const refreshUsage = useCallback(async (chatId: string | null, fresh = false) => {
    // Vor dem Keychain-Lesen gibt es noch kein Token — ein Request wäre garantiert 401.
    if (!tokenReady) return;
    const base = serverUrl.replace(/\/+$/, "");
    const q = [chatId ? `chatId=${encodeURIComponent(chatId)}` : "", fresh ? "fresh=1" : ""].filter(Boolean).join("&");
    setUsageLoading(true);
    try {
      const res = await fetch(`${base}/api/usage${q ? "?" + q : ""}`, { headers: authHeaders() });
      // Token widerrufen/ungültig → Kopplungs-Schirm statt stiller Fehler.
      // NUR wenn wirklich ein Token mitgeschickt wurde: ein 401 ohne Token ist der
      // Start-Wettlauf (Keychain noch nicht gelesen) und darf nicht zum Koppeln zwingen.
      if (res.status === 401 && apiToken) setPairGate(true);
      if (!res.ok) return;
      const d = await res.json();
      if (!d || d.ok !== true) return;
      if (chatId) setChatUsage(d.chat || null);
      if (d.global) setTotalUsage(d.global);
      if (d.balance) setBalance(d.balance);
    } catch { /* Netz weg → alten Stand stehen lassen */ } finally {
      setUsageLoading(false);
    }
  }, [serverUrl, authHeaders, apiToken, tokenReady]);

  // Der Aufruf fehlte komplett: refreshUsage wurde NUR vom Tippen auf die Chat-Pille
  // ausgelöst — und die Pille rendert erst, wenn chatUsage.tokens > 0 ist. Henne/Ei:
  // es gab nie einen /api/usage-Request, also blieb balance null und die Kopfzeile
  // zeigte dauerhaft "Guthaben nicht abrufbar". Beleg: nginx-Log des Geräts enthielt
  // keinen einzigen /api/usage-Aufruf. Jetzt: beim Start, bei Tab-/Chat-Wechsel und
  // alle 60 s nachziehen.
  useEffect(() => {
    void refreshUsage(activeChatId ?? null);
  }, [refreshUsage, activeChatId, tab]);
  // Sobald der Keychain-Token da ist: alles nachziehen, was im Startfenster ohne Token
  // angefragt wurde (Chats/Sessions liefern sonst 401 und bleiben leer).
  useEffect(() => {
    if (!tokenReady || !apiToken) return;
    void refreshUsage(activeChatId ?? null);
    void hydrateRemoteChats();
    void syncServerChats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenReady, apiToken]);
  useEffect(() => {
    const t = setInterval(() => { void refreshUsage(activeChatId ?? null); }, 60 * 1000);
    return () => clearInterval(t);
  }, [refreshUsage, activeChatId]);

  function patchChat(chatId: string, fn: (c: Chat) => Chat) {
    setChats((cs) => cs.map((c) => (c.id === chatId ? fn(c) : c)));
  }
  function setActiveModel(key: string) {
    if (isModelDeactivated(key)) return; // deaktivierte Slugs (Robotron) nicht setzen
    if (activeChatId) patchChat(activeChatId, (c) => ({ ...c, model: key }));
    setModelMenuOpen(false);
  }
  // Auto-Modus des offenen Chats vom Server holen (Chat-Wechsel/Start). Der Server
  // haelt den Zustand pro Chat (data/auto-mode.json) — hier nur die Anzeige.
  useEffect(() => {
    if (!activeChatId) { setAutoMode(false); return; }
    let alive = true;
    const base = serverUrl.replace(/\/+$/, "");
    fetch(`${base}/api/auto-mode?chatId=${encodeURIComponent(activeChatId)}`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: any) => { if (alive && d && typeof d.autoMode === "boolean") setAutoMode(d.autoMode); })
      .catch(() => { /* Netz weg → alten Stand stehen lassen */ });
    return () => { alive = false; };
  }, [activeChatId, serverUrl, authHeaders]);

  // Auto-Modus umschalten: optimistisch (Chip reagiert sofort), bei Fehler zurueckdrehen
  // und eine kurze Meldung zeigen. Nur dieser Chat ist betroffen.
  const toggleAutoMode = useCallback(async () => {
    const chatId = activeChatId;
    if (!chatId) return;
    const next = !autoMode;
    setAutoMode(next);
    const base = serverUrl.replace(/\/+$/, "");
    try {
      const res = await fetch(base + "/api/auto-mode", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ chatId, enabled: next }),
      });
      const d: any = await res.json().catch(() => ({}));
      if (!res.ok || d?.ok !== true) throw new Error(d?.error || `Server-Fehler ${res.status}`);
      setAutoMode(d.autoMode === true);
      if (d.autoMode === true) {
        Alert.alert(
          "Auto-Modus an: Dauerbetrieb",
          "Deine naechste Nachricht startet einen /goal-Lauf: KittyAI fuehrt Werkzeuge (bash, Dateien, Code) ohne Nachfrage aus und arbeitet weiter, bis das Ziel belegt erfuellt ist oder ein Deckel greift (max. 30 h / Turn-Limit). Gilt nur fuer diesen Chat; Chip erneut antippen beendet die Freigabe.",
        );
      }
    } catch (e: any) {
      setAutoMode(!next); // zuruecksetzen auf den echten Server-Stand
      Alert.alert("Auto-Modus nicht geändert", e?.message || String(e));
    }
  }, [activeChatId, autoMode, serverUrl, authHeaders]);

  /**
   * Blase fuer einen Turn anlegen, den diese App noch nie gesehen hat (Sprint S6).
   *
   * Zweites Geraet (iPad neben dem iPhone): der Turn laeuft, die Frage steht schon in
   * der Session — aber ohne Blase hat der Live-Anhang keinen Ort, an den der Text
   * laeuft, und `shouldResumeLive` verweigert den Resume. Ergebnis vorher: das Gerät
   * pollte die Session und zeigte nur „Antwort wird geladen …".
   *
   * @returns ID der Blase (vorhanden oder neu) — null, wenn keine Frage da ist.
   */
  function legeTurnBlaseAn(chatId: string, frageText?: string): string | null {
    const chat = chatsRef.current.find((c) => c.id === chatId);
    if (!chat) return null;
    // Blase NUR aus Nachrichten NACH der letzten Frage: sonst haengt sich das zweite
    // Geraet an die Antwort des VORHERIGEN Turns und ueberschreibt sie mit Text.
    const letzteFrage = chat.messages.map((m) => m.role).lastIndexOf("user");
    const vorhanden = chat.messages.slice(letzteFrage + 1).find((m) => m.role === "assistant" && !m.error);
    if (vorhanden) return vorhanden.id;
    const frage = letzteFrage >= 0 ? chat.messages[letzteFrage] : null;
    const aiId = uid("a");
    const aiMsg: Msg = { id: aiId, role: "assistant", text: "", activity: [], turnId: (frage && frage.id) || undefined };
    // Frage fehlt lokal (anderes Geraet hat gesendet): in DEMSELBEN patchChat anlegen,
    // sonst ist chatsRef nach dem await noch stale und die Blase haette keinen Kontext.
    const neueFrage: Msg | null = !frage && frageText ? { id: uid("u"), role: "user", text: frageText } : null;
    if (!frage && !neueFrage) return null;
    patchChat(chatId, (c) => ({
      ...c,
      messages: [...c.messages, ...(neueFrage ? [neueFrage] : []), aiMsg],
    }));
    return aiId;
  }

  function patchMsg(chatId: string, msgId: string, fn: (m: Msg) => Msg) {
    setChats((cs) =>
      cs.map((c) =>
        c.id === chatId ? { ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) } : c,
      ),
    );
  }

  // chatsRef aktuell halten (für Helfer, die außerhalb von State-Closures lesen müssen).
  useEffect(() => { chatsRef.current = chats; }, [chats]);

  // Server-Verläufe (andere Geräte / WhatsApp / Terminal) laden: beim Öffnen des
  // Chats-Tabs und dann alle 45 s, solange keine Unterhaltung offen ist.
  useEffect(() => {
    if (tab !== "chats" || !loadedRef.current) return;
    syncServerChats();
    const iv = setInterval(() => {
      if (!activeChatId) syncServerChats();
    }, 45000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, serverUrl, apiToken, activeChatId]);

  // Feldmessung: Dauer vom Oeffnen eines Chats bis der JS-Thread wieder frei ist
  // (Liste gerendert). Plus Minutentakt-Flush der Messwerte an /api/diag.
  useEffect(() => {
    if (!activeChatId) return;
    perfStart("chat.open");
    const task = InteractionManager.runAfterInteractions(() => perfEnd("chat.open"));
    return () => task.cancel();
  }, [activeChatId]);

  // Einmal-Marker pro App-Start: WELCHES JS-Bundle läuft (OTA-Update-ID oder eingebettet)?
  // Ohne diesen Wert ist „ist das Update angekommen?" nicht messbar (logs/perf.jsonl).
  const bootMarkiertRef = useRef(false);
  useEffect(() => {
    if (bootMarkiertRef.current) return;
    bootMarkiertRef.current = true;
    const id = (() => {
      try {
        const u = Updates as unknown as { updateId?: string | null; isEmbeddedLaunch?: boolean };
        return u.isEmbeddedLaunch ? "embedded" : String(u.updateId || "unknown");
      } catch { return "unknown"; }
    })();
    perfAdd("boot", 0, id.slice(0, 40));
  }, []);

  useEffect(() => {
    const flush = () => {
      const samples = takePerfSamples();
      if (!samples.length) return;
      fetch(serverUrl.replace(/\/+$/, "") + "/api/diag", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ kind: "perf", samples, appVersion: APP_VERSION }),
      }).catch(() => { /* Messung darf nie stoeren */ });
    };
    const t = setInterval(flush, 60000);
    // Beim Wechsel in den Hintergrund sofort senden: iOS pausiert Timer im Hintergrund,
    // sonst bleiben die Messwerte bis zum naechsten Vordergrund liegen.
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "background" || st === "inactive") flush();
    });
    return () => { sub.remove(); clearInterval(t); flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverUrl, apiToken]);

  // Kaltstart vorwaermen: beim Oeffnen eines Chats den pi-Prozess serverseitig starten.
  // Gemessen: ein frischer pi-Prozess braucht ~3 s bis zum ersten Text; laeuft er schon,
  // beginnt die Antwort nach ~1,2-1,7 s. Der Aufruf schickt KEINE Nachricht (kein Turn).
  useEffect(() => {
    const id = activeChatId;
    if (!id || !loadedRef.current) return;
    const chat = chatsRef.current.find((c) => c.id === id);
    if (!chat || chat.readOnly) return;
    const t = setTimeout(() => {
      fetch(`${serverUrl.replace(/\/+$/, "")}/api/chat/warm`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ chatId: id }),
      }).catch(() => { /* Vorwaermen ist optional */ });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChatId, serverUrl, apiToken]);
  // Live-Sync/Reload: finale Antwort aus der Server-Session-Datei holen (überlebt die
  // turnRegistry-TTL) und eine leere/fehlerhafte KI-Bubble damit auffüllen.
  /** Konfiguration für den durabelen Turn-Abruf (resume.ts). Der Geräte-Token geht nur
   *  an den eigenen Origin — dieselbe Regel wie authHeaders(). */
  function resumeCfg() {
    let eigenerOrigin = false;
    try {
      eigenerOrigin = new URL(serverUrl).origin === "https://hashtagweinboehla.de";
    } catch {
      eigenerOrigin = false;
    }
    return { serverUrl, token: eigenerOrigin && apiToken ? apiToken : "" };
  }

  /** Turn-Id eines Chats beim Server erfragen (Anker nach App-Neustart). Billig (~100 B). */
  async function serverTurnIdFor(chatId: string): Promise<string> {
    const st = await fetchTurnState(chatId);
    return st && st.running && st.turnId ? String(st.turnId) : "";
  }

  /** Klient-Diagnose: eine Zeile in client-errors.sqlite (nur Metriken, kein Inhalt). */
  function logClient(kind: string, extra?: Record<string, unknown>) {
    try {
      fetch(`${serverUrl.replace(/\/+$/, "")}/api/client-error`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ kind, phase: "resume", appVersion: APP_VERSION, ...(extra || {}) }),
      }).catch(() => {
        /* Diagnose darf die UI nie stören */
      });
    } catch {
      /* egal */
    }
  }

  /** Billiger Turn-Status (~100 B) statt voller Session (21-26 KB) beim Busy-Polling. */
  async function fetchTurnState(chatId: string): Promise<TurnState | null> {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(base + "/api/turn-state?chatId=" + encodeURIComponent(chatId), { headers: authHeaders() });
      if (!res.ok) return null;
      const data = await res.json();
      const chats = (data && data.chats) || {};
      // Der Server liefert ageMs (Turn-Laufzeit) mit — die App zeigt daraus die echte
      // Laufzeit statt ab Mount zu zählen (wichtig nach App-Neustart/Resume).
      // Der Server liefert die angefragte chatId als Key (26.11.2026 gefixt — vorher war der
      // Key die gehashte ID, der Treffer gelang nie und der Rückfall unten lieferte den Status
      // eines FREMDEN Chats: falsche „Nicht gesendet"-Karten, busy zu früh weg, Antwort ging
      // verloren). Rückfall nur noch, wenn GENAU EIN Chat in der Antwort steht (alter Server).
      const treffer = chats[chatId];
      if (treffer) return treffer;
      const werte = Object.values(chats) as TurnState[];
      return werte.length === 1 ? werte[0] : { running: false };
    } catch {
      return null;
    }
  }

  /**
   * Letzte Frage aus der Session holen, OHNE die Antwort anzufassen (Sprint S6).
   *
   * `reloadFromServer` verweigert bei `activeTurn === true` (richtig fuer den normalen
   * Abgleich, toedlich fuer den Live-Anhang: genau dann laeuft der Turn ja). Hier wird
   * nur der Prompt des anderen Geraets gebraucht — kein Ueberschreiben, kein Guard.
   *
   * @returns Text der letzten Frage oder "" (nicht ladbar/keine da).
   */
  async function holeLetzteFrage(chatId: string): Promise<string> {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/session/${encodeURIComponent(chatId)}`, {
        headers: authHeaders(),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return "";
      const data = await res.json();
      const msgs = Array.isArray(data.messages) ? data.messages : [];
      const letzte = [...msgs].reverse().find((m) => m.role === "user" && String(m.text || "").trim());
      return letzte ? String(letzte.text) : "";
    } catch {
      return "";
    }
  }

  async function reloadFromServer(chatId: string): Promise<boolean> {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      // Timeout: ein hängender Request blockierte die Poll-Schleife für ALLE busy Chats.
      const res = await fetch(`${base}/api/session/${encodeURIComponent(chatId)}`, {
        headers: authHeaders(),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return false;
      const data = await res.json();
      // Turn läuft noch → Session-Datei evtl. gerade lazy geschrieben (noch leer).
      // Nichts anwenden — der User-Count-Guard unten würde sonst fälschlich greifen.
      if (data.activeTurn === true) return false;
      if (!Array.isArray(data.messages)) return false;
      const serverMsgs = data.messages as { id?: string; role: string; text?: string; images?: { uri: string }[] }[];
      // Nur Assistant-Nachrichten MIT Text zählen: Zwischenschritte (nur Tool-Calls)
      // haben leeren Text und würden die echte Antwort verdecken.
      const serverLast = [...serverMsgs].reverse().find((m) => m.role === "assistant" && String(m.text || "").trim());
      // Turn fertig = Antwort steht NACH der letzten User-Nachricht (danach dürfen leere
      // Zwischenschritte folgen, ohne die Antwort zu verdecken).
      const lastUserIdxS = serverMsgs.map((m) => m.role).lastIndexOf("user");
      const serverLastIdxS = serverLast ? serverMsgs.lastIndexOf(serverLast) : -1;
      const serverUserCount = serverMsgs.filter((m) => m.role === "user").length;
      const chat = chatsRef.current.find((c) => c.id === chatId);
      if (!chat) return false;
      // (B) Lokal gekappte Blasen ("… (gekürzt gespeichert …)") durch den Server-Volltext
      // ersetzen — sonst blieb die Anzeige dauerhaft abgeschnitten, obwohl der Server
      // den ganzen Text hat. Kein zusätzlicher Request: nutzt den laufenden Session-Sync.
      const healed = healTruncatedMessages(chat.messages, serverMsgs);
      if (healed) {
        patchChat(chatId, (c) => ({ ...c, messages: healed, updatedAt: Date.now() }));
        return true;
      }
      const localUserCount = chat.messages.filter((m) => m.role === "user").length;
      // 0) Turn hat den Server nie erreicht → ALLES Server-seitige (Antwort + lastError)
      // ist stale und darf NICHT auf diesen Turn angewandt werden.
      if (serverUserCount < localUserCount) return false;
      // 1) Vorhandene komplette Antwort hat IMMER Vorrang — auch vor lastError (ein
      // fehlgeschlagener Turn kann eine bereits geschriebene Antwort + angehängten Fehler
      // hinterlassen; die Antwort darf nicht von der Fehler-Karte verdeckt werden).
      if (serverLast && serverLastIdxS > lastUserIdxS && serverLast.text?.trim()) {
        const lastAi = [...chat.messages].reverse().find((m) => m.role === "assistant");
        // Keine lokale KI-Bubble (App wurde mitten im Turn beendet → der Turn war nie
        // gespeichert, oder der Körper wurde beim Auto-Compact abgelegt): Antwort vom
        // Server ANHÄNGEN statt aufzugeben. Vorher ging sie hier verloren.
        if (!lastAi) {
          // mergeServerTail kann ÄLTERE Nachrichten vorne anhängen → Pilot merkt sich die
          // Geometrie, damit der Offset korrigiert wird statt den Lesetext zu verschieben.
          // Nur bei echtem Zuwachs, sonst würde ein späterer Höhensprung falsch gedeutet.
          if (serverMsgs.length > chat.messages.length) pilot.beginPrepend(chatId);
          const tail = mergeServerTail(chat.messages, serverMsgs, {
            resolveImages: (imgs) => resolveImageList(imgs as { uri: string }[], serverUrl),
            resolveAttachments: (list) => resolveAttachments(list, serverUrl),
          });
          if (!tail) return false;
          // Eine Blase pro Turn: die nachgezogenen Server-Segmente werden zusammengefasst.
          const collapsed = collapseTurnBubbles(tail, { includeTools: showTurnToolLines }) || tail;
          patchChat(chatId, (c) => ({ ...c, messages: collapsed, bodyCompacted: false, updatedAt: Date.now() }));
          delete streamStateRef.current[chatId];
          persistStreamState(chatId);
          return true;
        }
        // NICHT `serverLast.text` (nur das LETZTE Segment): der Server liefert pro Turn
        // mehrere Assistant-Nachrichten (Text → Tool → Text …). Der Turn-Volltext ist die
        // Summe ALLER Segmente nach der letzten User-Nachricht — sonst blieb von
        // "Ich prüfe das. [Tool] Ergebnis: 42" nur "Ergebnis: 42" übrig.
        const answerFull = turnTextOfLastTurn(serverMsgs, { includeTools: showTurnToolLines }).slice(0, MAX_REPLY_CHARS);
        const localText = lastAi.text?.trim() || "";
        // Sync-Regel: nur ersetzen, wenn der zusammengesetzte Server-Text LÄNGER ist
        // (nie einen vollständigeren lokalen Text verkürzen) — außer die Blase trägt
        // eine Fehlerkarte, die eine echte Antwort verdeckt.
        const answerText = lastAi.error ? answerFull : longestTurnText(localText, answerFull);
        if (!answerText.trim() || (answerText === localText && !lastAi.error)) return false;
        patchMsg(chatId, lastAi.id, (m) => ({ ...m, text: answerText, images: resolveImageList(serverLast.images, serverUrl) || m.images, error: undefined, incomplete: false }));
        delete streamStateRef.current[chatId];
        persistStreamState(chatId);
        return true;
      }
      // 2) Erst JETZT lastError: serverseitig fehlgeschlagener Turn (Timeout/Stall/Prozess tot)
      // hinterlässt lastError + letzte message = user. Fehler-Karte statt leerer Bubble setzen.
      const lastErr = data.lastError && typeof data.lastError === "object" && data.lastError.text ? String(data.lastError.text) : "";
      if (lastErr) {
        const errAi = [...chat.messages].reverse().find((m) => m.role === "assistant");
        if (errAi && !errAi.error) {
          setErrorCard(chatId, errAi.id, classifyError(lastErr), isRetryable(lastErr), "reload_server", lastErr);
          delete streamStateRef.current[chatId];
          persistStreamState(chatId);
          return true;
        }
      }
      // 3) Autoritatives Busy-Signal vom Server: kein laufender Turn (turnRegistry
      // leer/gesettled), keine Antwort, kein Fehler → der Turn ist tot (Server-Neustart/
      // Kill). Fehler-Karte statt ewigem Polling. ChatGPT/Claude haben dafür ein
      // explizites Terminal-Signal; hier ist es activeTurn === false.
      if (data.activeTurn === false) {
        const deadAi = [...chat.messages].reverse().find((m) => m.role === "assistant");
        if (deadAi && !deadAi.text?.trim() && !deadAi.error) {
          setErrorCard(chatId, deadAi.id, "Antwort abgebrochen — bitte erneut senden", true, "turn_dead");
          delete streamStateRef.current[chatId];
          persistStreamState(chatId);
          return true;
        }
        return false;
      }
      // 4) Kein Fehler, aber auch noch keine fertige Antwort → Turn läuft noch.
      return false;
    } catch {
      return false;
    }
  }

  // Antwort nachholen, die serverseitig FERTIG wurde, während der Chat geschlossen war.
  //
  // Befund 23.11.2026 (Per: "app stürzt nicht mehr ab, aber wieso kommen die Antworten
  // bei Chat schließen danach nicht mehr durch?"): Der Server rechnet den Turn weiter,
  // auch wenn der SSE-Client weg ist — die Antwort steht also in der Session-Datei.
  // Die App hat sie aber nie geholt: lokale App-Chats wurden beim Öffnen NICHT mit dem
  // Server abgeglichen (nur `remote`-Chats werden adoptiert und nachgeladen), und das
  // Session-Polling läuft nur für Chats, die in DIESEM Prozess als busy markiert sind
  // (nach einem Kaltstart ist das Set leer). Ergebnis: Teiltext oder leere Blase blieb
  // für immer stehen, obwohl die vollständige Antwort auf dem Server lag.
  /**
   * Laufenden Turn LIVE wieder verbinden statt zu pollen (26.11.2026).
   *
   * Befund: bei jeder Rückkehr aus dem Hintergrund setzte syncChatFromServer nur busy,
   * danach pollte die App alle 3 s die Session und zeigte "Antwort wird geladen …" —
   * der Chat wirkte wie neu geladen statt live verbunden. Mit dem Resume-Anker
   * (turnId + lastSeq) setzt der SSE-Stream an der letzten Sequenznummer fort: Text,
   * Werkzeug-Zeilen und Status kommen direkt, ohne Lade-Meldungen.
   */
  async function resumeLiveTurn(chatId: string, opts?: { turnId?: string; aiMsgId?: string }): Promise<boolean> {
    const st = streamStateRef.current[chatId];
    // Anker darf auch vom Server kommen (turn-state.turnId): nach einem App-Neustart
    // oder wenn der Turn von einem anderen Gerät stammt, gibt es lokal keinen.
    const ankerTurnId = String(opts?.turnId || st?.turnId || "");
    const chat = chatsRef.current.find((c) => c.id === chatId);
    if (!chat || chat.readOnly || chat.remote) return false;
    // Sprint S6: die Blase kann gerade erst angelegt worden sein (zweites Geraet) —
    // dann steht sie noch nicht in chatsRef. Der Aufrufer kennt ihre ID.
    const lokalAi = [...chat.messages].reverse().find((m) => m.role === "assistant" && m.turnId && !m.error);
    const aiMsg = lokalAi || (opts?.aiMsgId ? ({ id: opts.aiMsgId } as Msg) : undefined);
    const userMsg = [...chat.messages].reverse().find((m) => m.role === "user");
    const erlaubt = shouldResumeLive({
      hasAnchorTurnId: ankerTurnId,
      hasActiveStream: abortControllersRef.current.has(chatId),
      hasAssistantBubble: !!aiMsg,
      hasUserMessage: !!userMsg,
      alreadyResuming: liveResumeRef.current.has(chatId),
      readOnly: !!chat.readOnly,
    });
    if (!erlaubt || !aiMsg || !userMsg) return false;
    // Sequenz nur übernehmen, wenn der Anker zu DIESEM Turn gehört. Sonst ab 0
    // (Server puffert den ganzen Turn) — und die Bubble vorher leeren, weil der
    // Replay den Text von vorn aufbaut (sonst Doppeltext).
    const gleicherTurn = !!st && ankerTurnId === st.turnId;
    const lastSeq = gleicherTurn ? st.lastSeq || 0 : 0;
    if (!gleicherTurn) {
      patchMsg(chatId, aiMsg.id, (m) => ({ ...m, text: "", activity: [], dil: undefined }));
      setThinkingByChat((p) => ({ ...p, [chatId]: "" }));
    }
    streamStateRef.current[chatId] = {
      turnId: ankerTurnId,
      lastSeq,
      clientMessageId: st?.clientMessageId || "",
    };
    persistStreamState(chatId);
    liveResumeRef.current.add(chatId);
    setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
    try {
      await streamChat(userMsg.text, chatId, aiMsg.id, [], [], { turnId: ankerTurnId, lastSeq, canReset: true }, st?.clientMessageId, undefined, true);
      markBusy(chatId, false);
      return true;
    } catch {
      // Turn serverseitig vorbei/aufgeräumt: nichts anzeigen, der Poller/Sync holt die
      // Session. Eine Fehlerkarte wäre hier falsch (es ist kein echter Fehler).
      return false;
    } finally {
      liveResumeRef.current.delete(chatId);
    }
  }

  async function syncChatFromServer(chatId: string): Promise<void> {
    if (abortControllersRef.current.has(chatId)) return; // eigener Stream läuft bereits
    if (abgleichGeprueftRef.current.has(chatId)) return; // in diesem Lauf schon geprüft
    abgleichGeprueftRef.current.add(chatId);
    const state = await fetchTurnState(chatId);
    if (state?.running) {
      abgleichGeprueftRef.current.delete(chatId); // nach dem Turn erneut prüfen dürfen
      markBusy(chatId, true);
      setTurnStart(chatId, state.turnId, state.ageMs, state.queueMs, state.queued);
      // Sprint S6 (02.12.2026): Turn eines ANDEREN Geraets. Vorher fehlten hier Frage
      // und Blase, also gab es keinen Anker — das Geraet pollte nur. Jetzt: Frage aus
      // der Session holen, Blase anlegen, live anhaengen.
      const turnId = String(state.turnId || "");
      const jetzt = chatsRef.current.find((c) => c.id === chatId);
      const plan = planCrossDeviceAttach({
        running: true,
        turnId,
        hasUserMessage: !!jetzt?.messages.some((m) => m.role === "user"),
        readOnly: !!jetzt?.readOnly,
      });
      let fremdeBlase: string | null = null;
      if (plan === "load_first") {
        // Frage des anderen Geraets holen (activeTurn-sicher) und mit der Blase
        // zusammen anlegen — chatsRef ist direkt nach patchChat noch stale.
        const frage = await holeLetzteFrage(chatId);
        fremdeBlase = legeTurnBlaseAn(chatId, frage || undefined);
      } else if (plan === "attach") {
        fremdeBlase = legeTurnBlaseAn(chatId);
      }
      // Erst LIVE fortsetzen (Resume-Anker vorhanden): kein Laden, kein Pollen.
      if (await resumeLiveTurn(chatId, { turnId, aiMsgId: fremdeBlase || undefined })) return;
      // Kein Anker (fremder App-Lauf) → das Session-Polling holt die Antwort, sobald fertig.
      return;
    }
    // Fertig: /api/session ist die Wahrheit (hängt die Antwort an, heilt gekappte Blasen,
    // ersetzt einen stehengebliebenen Teiltext). Bei Fehlern bleibt der lokale Stand.
    const angewendet = await reloadFromServer(chatId);
    if (!angewendet) {
      // Nichts angewandt (Server meldete z. B. im Rennen doch noch activeTurn) → beim
      // nächsten Öffnen/Vordergrund erneut versuchen statt den Chat abzuschreiben.
      abgleichGeprueftRef.current.delete(chatId);
      return;
    }
    // Guard nur behalten, wenn danach WIRKLICH eine Antwort nach der letzten Frage steht.
    // Vorher blieb er auch dann gesetzt, wenn reloadFromServer nur Blasen geheilt oder eine
    // Fehlerkarte gesetzt hatte — der Chat wäre in diesem App-Lauf nie wieder abgeglichen
    // worden (genau der Bug, den dieser Fix behebt).
    const chat = chatsRef.current.find((c) => c.id === chatId);
    const msgs = chat?.messages ?? [];
    const letzteFrage = msgs.map((m) => m.role).lastIndexOf("user");
    const hatAntwort = msgs
      .slice(letzteFrage + 1)
      .some((m) => m.role === "assistant" && String(m.text || "").trim());
    if (!hatAntwort) abgleichGeprueftRef.current.delete(chatId);
  }

  // Server-Stand-Abgleich für ALLE lokal bekannten Chats (26.11.2026).
  //
  // Befund: nach „App beendet und neu gestartet" holte nur der OFFENE Chat den aktuellen
  // Stand — und auch der nur, wenn ein persistierter Stream-Anker existierte. Antworten,
  // die während der Abwesenheit fertig wurden, tauchten erst beim manuellen Öffnen auf
  // („nicht wie wenn ich nicht rausgegangen wäre"). Deshalb fragt die App beim Start und
  // bei jeder Rückkehr in den Vordergrund leichtgewichtig (`POST /api/chat-updates`, nur
  // Zeitstempel) nach dem Server-Stand und lädt genau die veralteten Chats nach.
  const lastReconcileRef = useRef<number>(0);
  async function reconcileFromServer(max = 4): Promise<void> {
    const jetzt = Date.now();
    if (jetzt - lastReconcileRef.current < 15000) return; // höchstens alle 15 s
    const lokal = chatsRef.current.filter(
      (c) => !c.readOnly && !c.remote && Array.isArray(c.messages) && c.messages.length > 0,
    );
    if (!lokal.length) return;
    lastReconcileRef.current = jetzt;
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/chat-updates`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ ids: lokal.slice(0, 200).map((c) => c.id) }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const updates = (data && data.updates) || {};
      const veraltet = lokal
        .filter((c) => Number(updates[c.id] || 0) > (Number(c.updatedAt) || 0) + 1500)
        .sort((a, b) => Number(updates[b.id] || 0) - Number(updates[a.id] || 0))
        .slice(0, max);
      for (const c of veraltet) {
        if (abortControllersRef.current.has(c.id)) continue; // eigener Stream läuft
        const angewendet = await reloadFromServer(c.id);
        if (angewendet) continue;
        // Nichts anwendbar: entweder der Turn läuft noch (dann live fortsetzen) oder
        // der Server hat nichts Neues, was die Anzeige betrifft.
        const state = await fetchTurnState(c.id);
        if (state?.running) {
          markBusy(c.id, true);
          await resumeLiveTurn(c.id, { turnId: state.turnId });
        }
      }
    } catch {
      // offline → nächster Vordergrund versucht es erneut
    }
  }

  // Nach einem SERVER-NEUSTART ist die Fehlerblase ("Server neu gestartet") nicht das
  // Ende: der Server hat den Turn als rettbar gespeichert und schreibt die Teilantwort
  // (oder den Auto-Retry) in die Session-Datei — oft erst ein bis zwei Sekunden nach
  // dem Reconnect. Deshalb 2x im Abstand von 3 s nachladen und die Fehlerblase durch
  // den Text ersetzen, statt eine leere/abgebrochene Blase stehen zu lassen.
  async function reloadAfterRestart(chatId: string, aiId: string): Promise<boolean> {
    for (const delay of RESTART_RELOAD_DELAYS_MS) {
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      let applied = false;
      try {
        applied = await reloadFromServer(chatId);
      } catch { /* offline → nächster Versuch */ }
      const chat = chatsRef.current.find((c) => c.id === chatId);
      const msg = chat ? chat.messages.find((m) => m.id === aiId) : undefined;
      // Erfolg = reloadFromServer hat etwas angewandt, es steht echter Text in der Blase
      // UND die Fehlerkarte ist weg. Sonst (Server schreibt erst spaeter / Turn tot)
      // weiter warten und am Ende die Fehlerkarte stehen lassen.
      if (applied && msg && (msg.text || "").trim() && !msg.error) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // EINHEITLICHER RESUME-PFAD (Sprint 02.12.2026)
  //
  // Vorher: send() hatte fuenf verschachtelte Wege (StreamInterrupted 5x,
  // retriable 3x, Fallback-Stream, reloadFromServer, serverTurnStillRunning).
  // Jeder baute eine neue SSE-Verbindung auf — sie ueberholten sich, Texte kamen
  // doppelt oder die Antwort blieb ganz aus (56 von 168 echten Client-Fehlern).
  //
  // Jetzt: EIN Abruf auf den durabel gespeicherten Turn. Der Snapshot wird
  // GESETZT statt angefuegt — dadurch ist ein doppelter Abruf harmlos und ein
  // Server-Neustart / App-Kill / Funkloch verliert nichts mehr.
  //
  // Rueckgabe:
  //   "done"    = Antwort vollstaendig, Bubble fertig geschrieben
  //   "running" = Turn laeuft noch (Hintergrund/Stop/Frist) -> busy bleibt
  //   "gone"    = Server kennt den Turn nicht mehr -> Session laden
  // ---------------------------------------------------------------------------
  async function resumeByFetch(
    chatId: string,
    aiId: string,
    opts?: { maxMs?: number; who?: string },
  ): Promise<"done" | "running" | "gone"> {
    const st0 = streamStateRef.current[chatId];
    let turnId = String(st0?.turnId || "");
    // Kein lokaler Anker (z. B. App wurde vor turn_start beendet): den Server nach
    // der Turn-Id des Chats fragen, statt blind einen neuen Stream zu starten.
    if (!turnId) {
      turnId = (await serverTurnIdFor(chatId)) || "";
      if (!turnId) return "gone";
      streamStateRef.current[chatId] = { turnId, lastSeq: 0, clientMessageId: st0?.clientMessageId || "" };
      persistStreamState(chatId);
    }
    const who = opts?.who || "resume";
    const out = await pollTurn(
      resumeCfg(),
      turnId,
      0, // ab 0: die Bubble wird gesetzt, nicht angefuegt
      chatId,
      {
        maxMs: opts?.maxMs ?? RESUME_POLL_MS,
        shouldContinue: () => !abortedRef.current.has(chatId) && appStateRef.current === "active",
      },
      (folded) => {
        // Zwischenstand: Text/Aktivitaet setzen (idempotent, kein Anhaengen).
        if (folded.text) patchMsg(chatId, aiId, (m) => (m.text === folded.text ? m : { ...m, text: folded.text }));
        if (folded.activity.length) {
          patchMsg(chatId, aiId, (m) => ({ ...m, activity: folded.activity as unknown as NonNullable<typeof m.activity> }));
        }
        if (folded.thinking) {
          setThinkingByChat((prev) => ((prev[chatId] || "").length >= folded.thinking.length ? prev : { ...prev, [chatId]: folded.thinking.slice(-MAX_THINKING_CHARS) }));
        }
        const stat = folded.status || (folded.done ? "" : "Antwort wird geladen …");
        setStatusByChat((prev) => (prev[chatId] === stat ? prev : { ...prev, [chatId]: stat }));
      },
    );

    if (out.kind === "gone") {
      logClient("resume_fetch_gone", { chatId, turnId, who });
      return "gone";
    }

    if (out.kind === "running") {
      // Turn laeuft weiter (Hintergrund/Stop/Frist): Anker behalten, busy bleibt.
      streamStateRef.current[chatId] = {
        turnId,
        lastSeq: out.snapshot.seq,
        clientMessageId: streamStateRef.current[chatId]?.clientMessageId || "",
      };
      persistStreamState(chatId);
      return "running";
    }

    // done: finale Felder aus dem Snapshot setzen (wie der done-Zweig in streamChat).
    const f = out.folded;
    const reply = String(f.reply || f.text || "").trim();
    const finalText = (f.incomplete && reply ? reply + TURN_SEGMENT_SEP + INCOMPLETE_TURN_HINT : reply || "(keine Antwort)").slice(0, MAX_REPLY_CHARS);
    const bilder = resolveImageList(f.images, serverUrl);
    patchMsg(chatId, aiId, (m) => ({
      ...m,
      text: reply ? finalText : m.text || finalText,
      activity: f.activity.length ? (f.activity as unknown as NonNullable<typeof m.activity>) : m.activity,
      dil: f.dil !== undefined ? f.dil : m.dil,
      images: bilder && bilder.length ? bilder : m.images,
      error: undefined,
    }));
    if (f.thinking.trim()) {
      setThinkingByChat((prev) => ((prev[chatId] || "").trim() ? prev : { ...prev, [chatId]: f.thinking.slice(-MAX_THINKING_CHARS) }));
    }
    setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
    delete streamStateRef.current[chatId];
    persistStreamState(chatId);
    voiceHooks.done?.(reply);
    if (speak && !voiceOpenRef.current && reply) speakReply(reply);
    logClient("resume_fetch_done", { chatId, turnId, who, chars: finalText.length });
    return "done";
  }

  // Prüft, ob der Server-Turn für diesen Chat noch läuft: die letzte Session-Nachricht
  // ist noch die User-Nachricht (keine Assistant-Antwort) → Antwort kommt noch, das ist
  // KEIN Netzwerkfehler. Wird im send()-Fallback genutzt, um statt „Verbindung unterbrochen"
  // den Busy-Status beizubehalten und die Antwort per Session-Polling nachzuladen.
  async function serverTurnStillRunning(chatId: string): Promise<boolean> {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/session/${encodeURIComponent(chatId)}`, { headers: authHeaders() });
      if (!res.ok) return false;
      const data = await res.json();
      // Autoritative Busy-Signatur vom Server (turnRegistry): läuft gerade ein Turn?
      // Robuster als die alte Heuristik "letzte Nachricht = user", die nach einem
      // Server-Neustart fälschlich "läuft noch" meldete (Turn weg, Session-Datei hatte
      // aber noch die letzte user-Nachricht → Chat hing ewig als "busy").
      if (typeof data.activeTurn === "boolean") {
        return data.activeTurn === true;
      }
      // Fallback (älterer Server ohne activeTurn-Feld): bisherige Heuristik.
      if (!Array.isArray(data.messages) || data.messages.length === 0) return false;
      const serverUserCount = data.messages.filter((m: any) => m.role === "user").length;
      const chat = chatsRef.current.find((c) => c.id === chatId);
      const localUserCount = chat ? chat.messages.filter((m) => m.role === "user").length : 0;
      if (serverUserCount < localUserCount) return false;
      if (data.lastError && typeof data.lastError === "object" && data.lastError.text) return false;
      const last = data.messages[data.messages.length - 1];
      return !!last && last.role !== "assistant";
    } catch {
      return false;
    }
  }

  // Hat die letzte lokale User-Nachricht den Server erreicht? true bei offline/unbekannt
  // oder erreicht; false NUR wenn der Server nachweislich weniger User-Nachrichten hat
  // als lokal (die Nachricht ist nie angekommen → kein Server-Turn vorhanden).
  async function messageReachedServer(chatId: string): Promise<boolean> {
    // Stream-State mit turnId = der Server hat den Turn NACHWEISLICH gestartet
    // (turn_start empfangen). „Nicht gesendet" wäre dann immer falsch — die Nachricht
    // ist angekommen, der Turn ist höchstens abgebrochen/fertig. Verhindert das
    // voreilige „Nicht gesendet — bitte erneut senden" beim Öffnen eines Chats,
    // BEVOR die Auto-Resume die Antwort nachgeladen hat (Race mit dem Busy-Poller).
    const st = streamStateRef.current[chatId];
    if (st && st.turnId) return true;
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/session/${encodeURIComponent(chatId)}`, { headers: authHeaders() });
      if (!res.ok) return true;
      const data = await res.json();
      // Autoritatives Busy-Signal: Turn läuft (Session-Datei evtl. noch leer —
      // Server schreibt sie lazy) → Nachricht hat den Server erreicht, KEIN „nie gesendet".
      if (data.activeTurn === true) return true;
      if (!Array.isArray(data.messages)) return true;
      const serverUserCount = data.messages.filter((m: any) => m.role === "user").length;
      const chat = chatsRef.current.find((c) => c.id === chatId);
      const localUserCount = chat ? chat.messages.filter((m) => m.role === "user").length : 0;
      return serverUserCount >= localUserCount;
    } catch {
      return true; // offline → nicht feststellbar → optimistisch als „erreicht" behandeln
    }
  }

  function saveFolders(next: Folder[]) {
    setFolders(next);
    if (storageBlockedRef.current.has(FOLDERS_ENC_KEY)) {
      warnWriteFailure(FOLDERS_ENC_KEY); // unlesbar → Ordner-Änderungen gehen verloren (lokal-only)
      return;
    }
    secureSet(FOLDERS_ENC_KEY, JSON.stringify(next))
      .then(() => { writeWarnedRef.current.delete(FOLDERS_ENC_KEY); })
      .catch(() => warnWriteFailure(FOLDERS_ENC_KEY));
  }

  // Dynamische Modell-Liste vom Server laden (neue Goeran-Modelle ohne Rebuild).
  async function loadModels() {
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/models`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.models) && data.models.length) {
        setDynamicModels(data.models.map((m: any) => ({ key: String(m.key || ""), label: String(m.label || m.key || "").toUpperCase(), ...(m.deactivated === true ? { deactivated: true } : {}), ...(m.group ? { group: String(m.group) } : {}) })));
        // Server-Standardmodell übernehmen (aktuell "flash") — damit App und
        // WhatsApp-Brücke immer dasselbe Default-Modell zeigen.
        const dflt = String(data.default || "");
        if (dflt && data.models.some((m: any) => String(m.key || "") === dflt)) setChatModel(dflt);
      }
    } catch {
      // offline → statische CHAT_MODEL_OPTIONS verwenden
    }
  }

  async function loadMeta() {
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/meta`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      setMeta({
        connectors: Array.isArray(data.connectors) ? data.connectors : [],
        skills: Array.isArray(data.skills) ? data.skills : [],
        agents: Array.isArray(data.agents) ? data.agents : [],
        workflows: Array.isArray(data.workflows) ? data.workflows : [],
        platforms: Array.isArray(data.platforms) ? data.platforms : [],
      });
    } catch {
      // offline → leer lassen
    }
  }

  async function loadConnectorsList() {
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/connectors`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      setConnectorsList(Array.isArray(data.connectors) ? data.connectors : []);
    } catch {
      // offline → leer lassen
    }
  }

  function modelOptions(): ModelOption[] {
    return dynamicModels.length ? dynamicModels : CHAT_MODEL_OPTIONS;
  }
  // Modelle nach Herkunft gruppieren (Server liefert group: "kitty" | "ollama").
  // Logik + Tests: lib.ts modelSections() / test/modelsheet.test.ts
  function modelSectionsForSheet(): { title: string; items: ModelOption[] }[] {
    return modelSections(modelOptions());
  }
  // Ist der Slug vom Server als deaktiviert gemeldet (oder statisch markiert)?
  function isModelDeactivated(key: string): boolean {
    return !!modelOptions().find((o) => o.key === key)?.deactivated;
  }
  // Erstes wählbares Modell (aktuell "flash") als Ersatz für deaktivierte Slugs.
  function fallbackModelKey(): string {
    return modelOptions().find((o) => !o.deactivated)?.key || "flash";
  }

  // --- Ordner/Projekte ---
  function folderChildren(parentId: string | null): Folder[] {
    return folders.filter((f) => f.parentId === parentId).sort((a, b) => a.order - b.order);
  }

  function openFolderModal(mode: "create" | "rename" | "edit", folderId?: string, parentId?: string | null) {
    if (mode === "create") {
      setFolderInput("");
      setFolderDescInput("");
      setFolderModal({ mode, parentId: parentId ?? null });
    } else {
      const f = folders.find((x) => x.id === folderId);
      setFolderInput(f?.name || "");
      setFolderDescInput(f?.description || "");
      setFolderModal({ mode, folderId, parentId: f?.parentId ?? null });
    }
  }

  function submitFolder() {
    const name = folderInput.trim().slice(0, MAX_FOLDER_NAME_CHARS);
    if (!name || !folderModal) return;
    if (folderModal.mode === "create") {
      const f: Folder = { id: uid("f"), name, description: folderDescInput.trim().slice(0, MAX_FOLDER_DESC_CHARS), parentId: folderModal.parentId ?? null, order: folders.length };
      saveFolders([...folders, f]);
    } else {
      saveFolders(folders.map((f) => (f.id === folderModal.folderId ? { ...f, name, description: folderDescInput.trim().slice(0, MAX_FOLDER_DESC_CHARS) } : f)));
    }
    setFolderModal(null);
  }

  function deleteFolder(folderId: string) {
    const descendants = new Set<string>([folderId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of folders) {
        if (f.parentId && descendants.has(f.parentId) && !descendants.has(f.id)) { descendants.add(f.id); changed = true; }
      }
    }
    saveFolders(folders.filter((f) => !descendants.has(f.id)));
    setChats((cs) => cs.map((c) => (descendants.has(c.folderId || "") ? { ...c, folderId: null } : c)));
  }

  function assignChatToFolder(chatId: string, folderId: string | null) {
    patchChat(chatId, (c) => ({ ...c, folderId }));
    setAssignChatId(null);
    setFolderSuggestion((s) => (s && s.chatId === chatId ? null : s));
  }

  // KI ordnet eine neue Anfrage einem passenden Ordner zu (nicht-blockierend).
  async function suggestFolder(chatId: string, query: string) {
    if (folders.length === 0 || !query.trim()) return;
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/classify-folder`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ folders: folders.map((f) => ({ id: f.id, name: f.name, description: f.description })), query }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.folderId && data.name) {
        setFolderSuggestion({ chatId, folderId: data.folderId, name: data.name });
      }
    } catch {
      // offline → kein Vorschlag
    }
  }

  // --- Connectors ---
  async function addConnector() {
    const name = connectorForm.name.trim();
    if (!name) return;
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/connectors`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(connectorForm),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setConnectorForm({ name: "", agent: "", description: "" });
      loadConnectorsList();
    } catch {
      // Eingabe stehen lassen
    }
  }

  async function deleteConnector(id: string) {
    try {
      await fetch(`${serverUrl.replace(/\/+$/, "")}/api/connectors/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeaders() });
    } catch {
      // ignorieren
    }
    loadConnectorsList();
  }

  // --- Login-Screen (Remote-Browser) ---------------------------------------
  // Plattformname aus dem Doctor -> Backend-Id des Login-Browsers. Muss zur
  // Liste in login-browser.sh passen (serverseitig dieselbe Allowlist).
  function loginBackendFor(name: string): string {
    const n = name.toLowerCase().replace(/[^a-z]/g, "");
    const map: Record<string, string> = {
      instagram: "instagram",
      paypal: "paypal",
      reddit: "reddit",
      kleinanzeigen: "kleinanzeigen",
      linkedin: "linkedin",
      xiaohongshu: "xiaohongshu",
      rednote: "xiaohongshu",
      steam: "steam",
    };
    return map[n] || "";
  }

  // Steuernde Login-Aufrufe muessen das Session-Ticket mitschicken: der Server
  // prueft Ticket + gleichen Client, damit niemand Fremdes in den Login-Browser tippt.
  function loginHeaders(): Record<string, string> {
    const t = loginSessionState && loginSessionState.ticket;
    return { "Content-Type": "application/json", ...authHeaders(), ...(t ? { "X-Login-Ticket": t } : {}) };
  }

  async function startLogin(backend: string, title: string) {
    setLoginBusy(true);
    setLoginStatus(null);
    setLoginSessionState({ backend, title, url: null, ticket: null });
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/login/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ backend }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLoginStatus(data.error || `Login-Browser konnte nicht starten (HTTP ${res.status})`);
        setLoginSessionState(null);
        return;
      }
      const rel = String(data.url || "");
      if (!rel.startsWith("/login-browser/")) {
        setLoginStatus("Unerwartete Adresse vom Server -- abgebrochen");
        setLoginSessionState(null);
        return;
      }
      setLoginSessionState({ backend, title, url: `${serverUrl.replace(/\/+$/, "")}${rel}`, ticket: String(data.ticket || "") });
      setLoginStatus("Verbunden. Anmelden, dann oben auf „Fertig“ — Cookies werden danach ins Backend-Profil geschrieben.");
    } catch (e) {
      setLoginStatus(`Netzwerkfehler: ${e instanceof Error ? e.message : String(e)}`);
      setLoginSessionState(null);
    } finally {
      setLoginBusy(false);
    }
  }

  async function finishLogin() {
    if (!loginSessionState) return;
    setLoginBusy(true);
    setLoginStatus("Wird beendet und gesichert …");
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/login/finish`, { method: "POST", headers: loginHeaders() });
      const data = await res.json();
      if (data.ok) {
        setLoginStatus(`${data.backend}: ${data.cookies} Cookies gesichert (${Math.round((data.bytes || 0) / 1024)} kB). Plattform-Status wird neu gemessen.`);
        loadMeta();
        setLoginSessionState(null);
      } else {
        // Server-seitig ist die Session jetzt weg: WebView abschalten, sonst
        // reconnectet sie endlos gegen ein totes Ticket. Fehlertext bleibt stehen.
        setLoginStatus(`Nicht gesichert: ${data.error || data.output || `Exit-Code ${data.exitCode}`}`);
        setLoginSessionState((s) => (s ? { ...s, url: null, ticket: null } : s));
      }
    } catch (e) {
      setLoginStatus(`Netzwerkfehler: ${e instanceof Error ? e.message : String(e)}`);
      setLoginSessionState((s) => (s ? { ...s, url: null, ticket: null } : s));
    } finally {
      setLoginBusy(false);
    }
  }

  async function cancelLogin() {
    const headers = loginHeaders();
    setLoginSessionState(null);
    setLoginBusy(false);
    setLoginStatus(null);
    try {
      await fetch(`${serverUrl.replace(/\/+$/, "")}/api/login/stop`, { method: "POST", headers });
    } catch {
      // Session laeuft serverseitig ab; Fehler hier ist nicht kritisch
    }
  }

  async function loginSendText(text: string) {
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/login/type`, {
        method: "POST",
        headers: loginHeaders(),
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!data.ok) setLoginStatus(`Eingabe nicht gesendet: ${data.error || "unbekannt"}`);
    } catch (e) {
      setLoginStatus(`Netzwerkfehler: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function loginSendKey(key: string) {
    try {
      await fetch(`${serverUrl.replace(/\/+$/, "")}/api/login/key`, {
        method: "POST",
        headers: loginHeaders(),
        body: JSON.stringify({ key }),
      });
    } catch {
      // ignorieren: naechster Tap geht wieder
    }
  }

  useEffect(() => {
    (async () => {
      preloadIcons(); // Vektor-Icons (Ionicons) beim Start laden — kein FOUC/Start-Crash
      preloadFonts(); // echte Claude-Fonts (Anthropic Serif/Sans + JetBrains Mono) laden
      // iOS-Basis-Kategorie: ohne diesen Aufruf bleibt expo-audio auf der System-Vorgabe
      // `.soloAmbient`, die beim Abspielen fremde Musik (Spotify/Apple Music) hart stoppt.
      // mixWithOthers = KittyAI mischt sich dazu, statt den anderen Player zu verdrängen.
      setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "mixWithOthers", shouldPlayInBackground: false, allowsRecording: false }).catch(() => { /* nicht kritisch */ });
      // Server-URL ist fest verdrahtet (detectBase) — keine gespeicherte/manuelle URL mehr.
      const url = serverUrl;
      let savedToken = "";
      let secureReadFailed = false;
      // Token liegt im Keychain/Keystore (expo-secure-store), nicht mehr als Klartext
      // in AsyncStorage. Migration: alter Klartext-Token wird einmalig übernommen.
      try {
        savedToken = (await SecureStore.getItemAsync(TOKEN_KEY)) || "";
      } catch {
        secureReadFailed = true; // Keychain transient nicht verfügbar → Klartext-Fallback NICHT in Keychain zurückschreiben
        savedToken = "";
      }
      try {
        if (!savedToken) savedToken = (await AsyncStorage.getItem(TOKEN_KEY)) || "";
      } catch {
        // ignorieren
      }
      // Geteilter App-Token aus dem Build (EXPO_PUBLIC_API_TOKEN) wird NICHT mehr verwendet:
      // EXPO_PUBLIC_* wird zur Build-Zeit ins Bundle inlined und ist aus der IPA extrahierbar.
      // Token wird ausschließlich über SecureStore/AsyncStorage bezogen (Pairing/Login).
      const cfgToken = "";
      if (cfgToken && cfgToken !== savedToken) {
        savedToken = cfgToken;
        setApiToken(cfgToken);
        SecureStore.setItemAsync(TOKEN_KEY, cfgToken, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY })
          .then(() => AsyncStorage.removeItem(TOKEN_KEY).catch(() => {}))
          .catch(() => {}); // Klartext behalten — nächster Start migriert erneut
      } else if (savedToken) {
        setApiToken(savedToken);
        // Nur in den Keychain migrieren, wenn der SecureStore-Read sicher leer war
        // (nicht transient fehlgeschlagen) — sonst könnte ein neuerer Keychain-Token
        // mit dem älteren Klartext überschrieben werden. Klartext erst NACH erfolgreichem
        // Keychain-Write löschen — sonst ist die einzige Kopie (AsyncStorage) weg.
        if (!secureReadFailed) {
          SecureStore.setItemAsync(TOKEN_KEY, savedToken, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY })
            .then(() => AsyncStorage.removeItem(TOKEN_KEY).catch(() => {}))
            .catch(() => {}); // Klartext behalten — nächster Start migriert erneut
        }
      }
      // Ab hier steht fest, ob ein Token da ist — Anfragen dürfen jetzt raus.
      setGateToken(savedToken); // Token, den das Gate nachträglich in die Header setzt
      openTokenGate(); // zentrale Warteschlange (tokenGate.ts) freigeben
      setTokenReady(true);
      // Ohne Geräte-Token: nur blockieren, wenn der Server Token WIRKLICH verlangt
      // (AUTH_REQUIRED=1 laut /api/health). Sonst bliebe die App vor dem
      // Scharfschalten unnötig hinter dem Kopplungs-Schirm hängen.
      if (!savedToken) {
        try {
          const res = await fetch(serverUrl.replace(/\/+$/, "") + "/api/health");
          const health: any = await res.json().catch(() => ({}));
          if (health?.authRequired) setPairGate(true);
        } catch {
          // Server nicht erreichbar → kein Gate; der Chat zeigt den Fehler.
        }
      }
      try {
        const savedCwd = await AsyncStorage.getItem(CWD_KEY);
        if (savedCwd) {
          setCwd(savedCwd);
        }
      } catch {
        // ignorieren
      }
      try {
        // Persistierten Stream-State beim Start laden: nach einem kompletten App-Kill
        // ist der turnId/lastSeq-Anker nur hier rekonstruierbar (Resume statt Antwort-Verlust).
        const rawStream = await AsyncStorage.getItem(STREAM_STATE_KEY);
        if (rawStream) {
          try { streamStateRef.current = JSON.parse(rawStream) || {}; } catch { streamStateRef.current = {}; }
        }
      } catch {
        // ignorieren
      }
      try {
        // Chats liegen verschlüsselt (AES-GCM, Key im Keychain). Migration: alter
        // Klartext-Bestand wird einmalig übernommen + neu verschlüsselt, dann entfernt.
        let savedChats: string | null = null;
        try {
          savedChats = await secureGetWithRetry(CHATS_ENC_KEY);
          if (savedChats != null) {
            // Verschlüsselter Bestand lesbar → evtl. Legacy-Klartext-Rest miträumen.
            await AsyncStorage.removeItem(CHATS_KEY).catch(() => {});
          }
        } catch {
          storageBlockedRef.current.add(CHATS_ENC_KEY); // JEDER Lesefehler blockiert (nicht nur SecureStoreError)
        }
        if (savedChats == null && !storageBlockedRef.current.has(CHATS_ENC_KEY)) {
          const legacy = await AsyncStorage.getItem(CHATS_KEY);
          if (legacy != null) {
            // Nur nach erfolgreicher Verschlüsselung den Klartext löschen — sonst Datenverlust.
            const ok = await secureSet(CHATS_ENC_KEY, legacy).then(() => true).catch(() => false);
            if (ok) {
              savedChats = legacy;
              await AsyncStorage.removeItem(CHATS_KEY).catch(() => {});
            } else {
              savedChats = legacy; // Verschlüsselung fehlgeschlagen → Klartext bleibt als Quelle
              warnWriteFailure(CHATS_ENC_KEY);
            }
          }
        }
        if (savedChats) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(savedChats);
          } catch {
            // Verschlüsselter Bestand lesbar, aber Inhalt korrupt (torn write) → nicht überschreiben.
            // (Der spätere Block-Alert weist darauf hin — kein Schreibfehler-Alert hier.)
            storageBlockedRef.current.add(CHATS_ENC_KEY);
            parsed = null;
          }
          if (Array.isArray(parsed)) {
            // Verwaiste leere KI-Nachrichten entfernen (weiße Balken aus abgebrochenen Streams).
            // ABER: NUR die LETZTE leere Bubble als Resume-Anker behalten, wenn ein Stream-State
            // existiert. Alle älteren leeren Bubbles sind weiße Balken aus abgebrochenen Turns und
            // werden entfernt — sonst füllen sie den Verlauf mit 100+ weißen Blöcken.
            const cleaned = parsed.map((c: any) => {
              const msgs = Array.isArray(c.messages) ? c.messages : [];
              let anchorId: string | null = null;
              if (streamStateRef.current[c.id]) {
                const lastEmpty = [...msgs].reverse().find(
                  (m: any) =>
                    m.role === "assistant" &&
                    !(m.text && String(m.text).trim()) &&
                    !(m.activity && m.activity.length) &&
                    !(m.permissions && m.permissions.length) &&
                    !(m.images && m.images.length) &&
                    !(m.dil && m.dil.length) &&
                    !m.error,
                );
                if (lastEmpty) anchorId = lastEmpty.id;
              }
              return {
                ...c,
                // Fehlerkarten aus dem Speicher verwerfen + leere Bubbles raeumen
                // (siehe lib.ts: sanitizeLoadedMessages).
                messages: sanitizeLoadedMessages(msgs, anchorId),
              };
            });
            // Merge statt Verwerfen: hat die App schon einen Chat angelegt (Widget,
            // Deep-Link, geteilter Text/Screenshot) bevor der Speicher geladen war, wurde
            // der gespeicherte Bestand bisher KOMPLETT weggeworfen („nur ein Chat in der
            // Liste") und danach die kurze Liste gespeichert — Datenverlust.
            setChats((prev) => {
              if (!prev.length) return cleaned;
              const stored = new Map(cleaned.map((c) => [c.id, c]));
              const merged = prev.map((p) => {
                const s = stored.get(p.id);
                if (!s) return p;
                stored.delete(p.id);
                // die Seite mit mehr Nachrichten gewinnt (frisch gesendet vs. gespeichert)
                return p.messages.length >= s.messages.length ? p : s;
              });
              return [...merged, ...[...stored.values()]].sort((a, b) => b.updatedAt - a.updatedAt);
            });
            // Auto-Resume: für jeden Chat mit Stream-State + leerer KI-Bubble + User-Nachricht
            // den letzten Turn am Server fortsetzen (kompletter App-Kill -> Antwort wiederherstellen).
            for (const chat of cleaned) {
              const st = streamStateRef.current[chat.id];
              if (!st) continue;
              const aiMsg = chat.messages.filter(
                (m: any) => m.role === "assistant" && !(m.text?.trim()) && !m.error,
              ).pop();
              const userMsg = [...chat.messages].reverse().find((m: any) => m.role === "user");
              if (!userMsg) continue;
              if (!aiMsg) {
                // Keine LEERE KI-Bubble mehr (Bubble wurde geleert/entfernt oder hatte schon
                // Teiltext): nicht erneut streamen (das würde doppelt senden), sondern den
                // fertigen Server-Stand holen.
                // Befund 26.11.2026 (build 136): der Einmal-Sync reichte nicht. War die App
                // mitten im Turn gekillt worden, steht lokal ein TEILTEXT; die Antwort entstand
                // serverseitig erst NACH dem Kill. Der Sync findet dann nichts anwendbar und
                // ohne busy pollte niemand mehr — der abgeschnittene Text blieb für immer stehen
                // („KI-Antwort nach App-Schließen fehlerhaft"). Deshalb busy setzen: der 3-s-Poller
                // lädt die finale Antwort nach; ist serverseitig nichts mehr am Laufen, sofort frei.
                markBusy(chat.id, true);
                void (async () => {
                  await syncChatFromServer(chat.id);
                  if (!(await serverTurnStillRunning(chat.id))) markBusy(chat.id, false);
                })();
                continue;
              }
              markBusy(chat.id, true);
              streamChat(userMsg.text, chat.id, aiMsg.id, [], [], { turnId: st.turnId, lastSeq: st.lastSeq || 0 }, st.clientMessageId)
                .then(() => markBusy(chat.id, false))
                .catch(async (err) => {
                  // Resume nicht möglich (Turn aufgeräumt) -> erst Session-Reload versuchen:
                  // die Server-Session-Datei überlebt die turnRegistry-TTL und ist die Wahrheit.
                  const filled = await reloadFromServer(chat.id);
                  if (filled) {
                    markBusy(chat.id, false);
                    return;
                  }
                  // Turn läuft serverseitig noch (lazy Session-Write)? Dann busy BEHALTEN:
                  // das Session-Polling (alle 3 s) lädt die Antwort, sobald sie fertig ist.
                  // Wichtig: busy hier NICHT löschen, sonst pollt niemand mehr und die
                  // Antwort bleibt für immer leer („Netzwerk unterbrochen" ohne Nachlieferung).
                  if (await serverTurnStillRunning(chat.id)) return;
                  // Echte Ursache anzeigen statt pauschal "Verbindung unterbrochen".
                  const raw = err instanceof Error ? err.message : String(err || "");
                  setErrorCard(chat.id, aiMsg.id, classifyError(raw), isRetryable(raw), "auto_resume", raw);
                  markBusy(chat.id, false);
                });
            }
          }
        }
      } catch {
        // ignorieren
      }
      try {
        let savedFolders: string | null = null;
        try {
          savedFolders = await secureGetWithRetry(FOLDERS_ENC_KEY);
          if (savedFolders != null) {
            await AsyncStorage.removeItem(FOLDERS_KEY).catch(() => {});
          }
        } catch {
          storageBlockedRef.current.add(FOLDERS_ENC_KEY);
        }
        if (savedFolders == null && !storageBlockedRef.current.has(FOLDERS_ENC_KEY)) {
          const legacy = await AsyncStorage.getItem(FOLDERS_KEY);
          if (legacy != null) {
            const ok = await secureSet(FOLDERS_ENC_KEY, legacy).then(() => true).catch(() => false);
            if (ok) {
              savedFolders = legacy;
              await AsyncStorage.removeItem(FOLDERS_KEY).catch(() => {});
            } else {
              savedFolders = legacy;
              warnWriteFailure(FOLDERS_ENC_KEY);
            }
          }
        }
        if (savedFolders) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(savedFolders);
          } catch {
            storageBlockedRef.current.add(FOLDERS_ENC_KEY);
            parsed = null;
          }
          if (Array.isArray(parsed)) setFolders(parsed);
        }
      } catch {
        // ignorieren
      }
      if (storageBlockedRef.current.size > 0) {
        // Verschlüsselter Bestand unlesbar (Key weg/korrupt). Daten NICHT still verwerfen:
        // Schreiben blockieren + einmalig hinweisen. (Tritt z. B. nach einem Geräte-Restore
        // ohne Key auf — die lokalen Chats sind dann technisch nicht wiederherstellbar.)
        Alert.alert(
          "Lokaler Verlauf nicht lesbar",
          "Der verschlüsselte lokale Verlauf (Chats/Ordner) kann nicht entschlüsselt werden (Schlüssel fehlt). " +
          "Er wird nicht überschrieben — Chats bleiben serverseitig erhalten, Ordner werden nur lokal gespeichert.",
        );
      }
      loadModels();
      loadMeta();
      loadConnectorsList();
      loadedRef.current = true;
      // Den Chat-Abgleich (syncChatFromServer) nach dem Laden einmal anstoßen — der
      // Effect hängt an activeChatId/foregroundTick und feuert sonst nicht, wenn der
      // Chat schon VOR loadedRef (Deep-Link/Widget) aktiv war.
      setForegroundTick((t) => t + 1);
      perfAdd("app.init", Date.now() - moduleStartedAt);
      registerPush(url, savedToken);
    })();
  }, []);

  // Live-Sync: beim Öffnen/Zurückkommen die Session vom Server laden — eine im
  // Hintergrund fertig gewordene Antwort (leere lokale KI-Bubble) wieder auffüllen.
  useEffect(() => {
    if (!activeChatId || !loadedRef.current) return;
    if (busyChatIds.has(activeChatId)) return; // busy → Antwort noch nicht final im Server
    const lastFetch = lastSessionFetchRef.current.get(activeChatId) || 0;
    if (Date.now() - lastFetch < 4000) return; // hoechstens alle 4 s pro Chat
    lastSessionFetchRef.current.set(activeChatId, Date.now());
    let cancelled = false;
    (async () => {
      try {
        const base = serverUrl.replace(/\/+$/, "");
        const res = await fetch(`${base}/api/session/${activeChatId}`, { headers: authHeaders() });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!Array.isArray(data.messages) || data.messages.length === 0) return;
        const localCount = chatsRef.current.find((c) => c.id === activeChatId)?.messages.length ?? 0;
        if (data.messages.length > localCount) pilot.beginPrepend(activeChatId);
        setChats((cs) =>
          cs.map((c) => {
            if (c.id !== activeChatId) return c;
            // (B) Lokal gekappte Blasen zuerst durch den Server-Volltext ersetzen.
            const healed = healTruncatedMessages(c.messages, data.messages);
            const base = healed || c.messages;
            // Fehlt der lokale Verlauf (Auto-Compact) oder wurde die App mitten im Turn
            // beendet (Frage/Antwort nie gespeichert), die fehlenden Server-Nachrichten
            // anhängen — sonst bliebe die fertige Antwort für immer unsichtbar.
            // (C) `mergeServerTail` zieht jetzt auch ÄLTERE Nachrichten vorne nach, wenn der
            // Server mehr Verlauf hat als der lokale Speicher (Deckel 500).
            const tail = mergeServerTail(base, data.messages, {
              resolveImages: (imgs) => resolveImageList(imgs as { uri: string }[], serverUrl),
            resolveAttachments: (list) => resolveAttachments(list, serverUrl),
            });
            if (tail) {
              // Eine Blase pro Turn (Segmente zusammenfassen), sonst stünden die
              // nachgezogenen Segmente als eigene Bubbles nebeneinander.
              const collapsed = collapseTurnBubbles(tail, { includeTools: showTurnToolLines }) || tail;
              // Bild-Vorschau: Server-Anhänge (dauerhafte URL) statt der flüchtigen
              // file://-URI des Pickers an die Nutzer-Blasen ziehen.
              const withAtt = preferServerAttachments(collapsed, data.messages, (l) => resolveAttachments(l, serverUrl));
              return { ...c, messages: withAtt, bodyCompacted: false, updatedAt: Date.now() };
            }
            if (healed) return { ...c, messages: healed, updatedAt: Date.now() };
            const lastAi = [...c.messages].reverse().find((m) => m.role === "assistant");
            const serverLast = [...data.messages].reverse().find((m) => m.role === "assistant" && String(m.text || "").trim());
            // Server-Session ist die Wahrheit: eine (Resume-)Fehler-Karte auffüllen, wenn der
            // Server die finale Antwort WIRKLICH hat. Zwei Guards gegen veraltete Antworten:
            // (1) letzte Server-Nachricht ist eine Assistant-Antwort (Turn fertig),
            // (2) der Server kennt mindestens so viele User-Nachrichten wie lokal — der
            //     fehlgeschlagene Turn hat den Server erreicht (kein reiner Send-Netzwerkfehler).
            const serverUserCount = [...data.messages].filter((m) => m.role === "user").length;
            const localUserCount = c.messages.filter((m) => m.role === "user").length;
            // „Frische Antwort" = letzte Text-tragende Assistant-Nachricht steht NACH der
            // letzten User-Nachricht (Turn ist durch) — unabhängig davon, ob danach noch
            // leere Zwischenschritte in der Session stehen.
            const lastUserIdx = (data.messages as { role?: string }[]).map((m) => m.role).lastIndexOf("user");
            const serverLastIdx = serverLast ? data.messages.lastIndexOf(serverLast) : -1;
            const serverHasFreshAnswer = !!serverLast && serverLastIdx > lastUserIdx && serverUserCount >= localUserCount;
            // Turn-Volltext (alle Segmente nach der letzten Frage) statt nur `serverLast`:
            // sonst überschrieb der Sync die Blase mit dem LETZTEN Segment und die
            // Zwischentexte des Turns verschwanden dauerhaft.
            const serverText = turnTextOfLastTurn(data.messages, { includeTools: showTurnToolLines }).slice(0, MAX_REPLY_CHARS);
            const localText = lastAi?.text?.trim() || "";
            const nextText = lastAi ? longestTurnText(localText, serverText) : serverText;
            if (lastAi && serverHasFreshAnswer && nextText.trim() && nextText !== localText) {
              return {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === lastAi.id ? { ...m, text: nextText, images: resolveImageList(serverLast!.images, serverUrl) || m.images, error: undefined, incomplete: false } : m,
                ),
                updatedAt: Date.now(),
              };
            }
            return c;
          }),
        );
      } catch {
        // offline/Server nicht erreichbar → lokalen Stand behalten
      }
    })();
    return () => { cancelled = true; };
  }, [activeChatId, serverUrl, busyChatIds, foregroundTick, showTurnToolLines]);

  // Während ein Chat „busy“ ist (Turn läuft serverseitig, z. B. nach App-Wechsel in den
  // Hintergrund), die Server-Session regelmäßig pollen: sobald die finale Antwort vorliegt,
  // die lokale (leere/teilweise) Bubble auffüllen und busy aufheben.
  useEffect(() => {
    if (!loadedRef.current) return;
    const ids = [...busyChatIds];
    if (ids.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Wie oft hintereinander meldete der Server "kein Turn", ohne dass eine Antwort ankam?
    const leerRunden = new Map<string, number>();
    // ALLE busy Chats pollen, nicht nur den aktiven: sonst bleibt eine im Hintergrund
    // fertig gewordene Antwort in einem anderen Chat für immer „busy" hängen.
    const poll = async () => {
      if (cancelled) return;
      let stillBusy = false;
      for (const id of ids) {
        if (cancelled) return;
        if (!busyChatIds.has(id)) continue; // inzwischen fertig
        // Stream läuft schon live (Resume oder eigener Send): nicht zusätzlich pollen.
        if (abortControllersRef.current.has(id) || liveResumeRef.current.has(id)) { stillBusy = true; continue; }
        // ERST der billige Status (~100 B): die volle Session (21-26 KB) nur holen, wenn
        // der Turn wirklich fertig ist. Vorher: 3 s x 24 KB pro Chat (Poll-Sturm).
        const state = await fetchTurnState(id);
        if (cancelled) return;
        if (!state) {
          // Offline/Server weg: KEIN "Turn ist tot"-Signal — einfach weiter warten. Vorher
          // zählte das in den Abbruch-Zähler und gab nach ~9 s offline auf.
          stillBusy = true;
          continue;
        }
        if (state.running) {
          leerRunden.delete(id);
          setTurnStart(id, state.turnId, state.ageMs, state.queueMs, state.queued);
          // HIER lag der Dauer-"Antwort wird geladen …"-Zustand: der Poller sah
          // running:true und wartete einfach weiter, statt den Stream anzuschließen.
          // Befund 27.11.2026 (nginx-Log: 13x turn-state in 45 s, kein chat/stream).
          void resumeLiveTurn(id, { turnId: state.turnId });
          // Lange Stille (>5 min ohne Event) heißt NICHT "Turn tot": Queue-Wartezeit und
          // Tool-Läufe (Builds, Scans) schweigen 20-100 min. Vorher fiel die App hier in
          // den "keine Antwort"-Zweig, gab nach 3 Runden (9 s) auf und lud nie wieder nach
          // — Befund 30.11.2026: 798 von 902 chat/stream-Antworten waren nur das ACK.
          // Ein zusätzlicher Session-Load bringt hier NICHTS (activeTurn:true → false);
          // nachgeladen wird, sobald der Server running:false meldet (Zweig darunter).
          // Messpunkt (Befund 30.11.2026: 798/902 Streams nur ACK): wie oft wartet die
          // App >5 min ohne Server-Event? Das ist der "nur denkt nach"-Zustand.
          if ((state.idleMs ?? 0) > 300000) {
            reportClientError("turn_stall", "poll", `idle=${Math.round((state.idleMs || 0) / 1000)}s;queue=${Math.round((state.queueMs || 0) / 1000)}s;turn=${String(state.turnId || "").slice(0, 8)}`, id);
          }
          stillBusy = true;
          continue;
        }
        const filled = await reloadFromServer(id);
        if (cancelled) return;
        if (filled) {
          reportClientError("answer_recovered", "poll", `leer=${leerRunden.get(id) || 0}`, id);
          setStatusByChat((prev) => ({ ...prev, [id]: "" }));
          markBusy(id, false);
          continue;
        }
        // Nachricht hat den Server nie erreicht (Send während Offline): kein Turn da,
        // der fertig werden könnte → Retry-Karte statt endlosem Polling.
        if (!(await messageReachedServer(id))) {
          const deadAi = [...(chatsRef.current.find((c) => c.id === id)?.messages || [])].reverse().find((m) => m.role === "assistant");
          if (deadAi && !deadAi.text?.trim() && !deadAi.error) {
            setErrorCard(id, deadAi.id, "Nicht gesendet — bitte erneut senden.", true, "poll_not_sent");
          }
          setStatusByChat((prev) => ({ ...prev, [id]: "" }));
          markBusy(id, false);
          continue;
        }
        // Der Server meldet "kein Turn mehr", aber es kam keine Antwort an (typisch: die
        // Antwort ist lokal schon identisch, ein reiner Heal-Lauf, oder sie ging verloren).
        // Vorher blieb stillBusy=true → 3-s-Endlosschleife mit 2 Session-Downloads pro
        // Runde, Dauer-Spinner, Senden blockiert. Nach ENDLOS_POLL_MAX Runden aufgeben.
        leerRunden.set(id, (leerRunden.get(id) || 0) + 1);
        if ((leerRunden.get(id) || 0) >= ENDLOS_POLL_MAX) {
          leerRunden.delete(id);
          reportClientError("answer_missing", "poll", `runden=${ENDLOS_POLL_MAX}`, id);
          setStatusByChat((prev) => ({ ...prev, [id]: "" }));
          markBusy(id, false);
          continue;
        }
        stillBusy = true;
      }
      if (!cancelled && stillBusy) timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 3000);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [activeChatId, busyChatIds, serverUrl, foregroundTick]);

  // Rückkehr in den Vordergrund: laufende Turns LIVE fortsetzen (26.11.2026).
  // Ohne das setzte nur syncChatFromServer busy und der 3-s-Poller zeigte
  // "Antwort wird geladen …" — der Chat wirkte neu geladen statt live verbunden.
  useEffect(() => {
    if (!loadedRef.current || foregroundTick === 0) return;
    for (const id of busyChatIds) void resumeLiveTurn(id);
    // Was fertig wurde, während die App im Hintergrund war, sofort nachziehen.
    void reconcileFromServer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foregroundTick]);

  // Beim Öffnen eines lokal vorliegenden Chats UND bei jeder Rückkehr in den Vordergrund
  // einmal abgleichen: nur so kommt eine Antwort an, die fertig wurde, während der Chat
  // geschlossen bzw. die App im Hintergrund war (siehe syncChatFromServer).
  useEffect(() => {
    if (!loadedRef.current || !activeChatId) return;
    const chat = chatsRef.current.find((c) => c.id === activeChatId);
    if (!chat || chat.readOnly || chat.remote) return;
    void syncChatFromServer(activeChatId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChatId, foregroundTick, serverUrl]);

  // Lokalen (verschlüsselten) Chat-Store schreiben — AUTO-COMPACT statt Löschen.
  // `compactChatsForStorage` opfert NIE einen Chat-Eintrag: es werden nur Nachrichten-
  // körper verkleinert (je Nachricht gedeckelt, größte Chats zuerst), der Volltext
  // bleibt in der Server-Session und wird beim Öffnen nachgeladen.
  async function writeChatStore(): Promise<void> {
    if (!loadedRef.current) return;
    if (storageBlockedRef.current.has(CHATS_ENC_KEY)) return;
    const tSave = Date.now();
    const compacted = compactChatsForStorage(
      // Nur-lesbare Verläufe (WhatsApp/Terminal) NICHT lokal speichern: sie werden bei
      // jedem Sync frisch vom Server geholt und können sehr groß sein (bis ~7 MB).
      chatsRef.current.filter((c) => !c.readOnly).map((c) => ({
        ...c,
        // Titel NICHT mehr beim Speichern auf 18 Zeichen kürzen (deriveTitle) — sonst
        // stand nach jedem Neustart ein abgeschnittener Titel in der Liste.
        title: c.title || "Chat",
        messages: stripErrorFlags(c.messages || []),
      })),
    );
    const payload = JSON.stringify(compacted);
    try {
      await secureSet(CHATS_ENC_KEY, payload);
      writeWarnedRef.current.delete(CHATS_ENC_KEY);
      // Speicherkosten im Feld messen (Verschluesseln + Schreiben blockiert den JS-Thread).
      perfAdd("store.save", Date.now() - tSave, Math.round(payload.length / 1024) + "KB");
    } catch {
      warnWriteFailure(CHATS_ENC_KEY);
    }
  }

  // Chats automatisch speichern — GEDROSSELT (Throttle, kein Debounce!).
  // WICHTIG (Performance, gemessen 20.11.): während eines Turns ändert sich `chats` bei
  // JEDEM Delta. Das Speichern verschlüsselt den ganzen Bestand per AES-GCM im JS-Thread
  // (331 ms bei 2,2 MB) — hundertfach pro Antwort war das die Ursache für ~2 s verzögerte
  // Taps. Deshalb: beim Streamen nur alle 6 s.
  // Ein echter Timer-Throttle ist hier Pflicht: ein Debounce (clearTimeout bei jedem
  // Delta) würde bei durchlaufendem Stream NIE feuern.
  // Vorher wurde während eines Turns komplett übersprungen → wurde die App im Hintergrund
  // beendet, war der ganze Turn (Frage UND Antwort) nie gespeichert und nach dem
  // Neustart weg ("Antwort wird nicht angezeigt").
  useEffect(() => {
    if (!loadedRef.current || storageBlockedRef.current.has(CHATS_ENC_KEY)) return;
    if (storeTimerRef.current) return; // es ist schon ein Schreibvorgang geplant → nicht neu starten
    const delay = busyChatIds.size > 0 ? 6000 : 1200;
    storeTimerRef.current = setTimeout(() => {
      storeTimerRef.current = null;
      // Verschlüsseln (AES-GCM in JS) + Schreiben blockiert den JS-Thread — gemessen
      // p50 464 ms für den ganzen Bestand; in dieser Zeit frieren Scroll und Animationen
      // ein (Geräte-Messung: der 1,5-s-scroll_settle-Timer feuerte 2,3 s zu spät).
      // Deshalb erst schreiben, wenn keine Interaktion/Animation mehr läuft.
      InteractionManager.runAfterInteractions(() => { void writeChatStore(); });
    }, delay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chats, busyChatIds]);
  useEffect(() => () => {
    if (storeTimerRef.current) { clearTimeout(storeTimerRef.current); storeTimerRef.current = null; }
  }, []);

  // OTA-Update: expo-updates laedt ein Update im Hintergrund und wendet es erst beim
  // NAECHSTEN Start an (checkAutomatically ON_LOAD, fallbackToCacheTimeout 0). Genau
  // daran hing "der Fix kommt nicht an": der erste Start zieht das Bundle, sichtbar
  // wurde es erst beim zweiten. Deshalb: nach dem Laden ein Hinweis + Knopf, der die
  // App mit dem neuen Bundle neu startet (Updates.reloadAsync).
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!Updates.isEnabled || !Updates.isEmbeddedLaunch) return;
        const chk = await Updates.checkForUpdateAsync();
        if (!alive || !chk.isAvailable) return;
        const fetched = await Updates.fetchUpdateAsync();
        if (!alive) return;
        if (fetched.isNew) setUpdateReady(true);
      } catch {
        // Kein Update-Kanal (Dev-Build/Expo Go/offline) ist kein Fehlerfall.
      }
    })();
    return () => { alive = false; };
  }, []);

  // Chat-Ansicht merken: sonst springt jede App-Version wieder auf die Startansicht und
  // Verläufe wirken "verschwunden", obwohl nur der Filter anders stand.
  const filterPickedRef = useRef(false); // Nutzer hat selbst getippt → Restore darf nicht mehr überschreiben
  useEffect(() => {
    AsyncStorage.getItem(CHAT_FILTER_KEY)
      .then((v) => {
        if (filterPickedRef.current) return;
        if (v === "all" || v === "app" || v === "server" || v === "whatsapp" || v === "terminal") {
          setChatFilter(v as ChatFilter);
        }
      })
      .catch(() => {})
      .finally(() => { filterRestoredRef.current = true; });
  }, []);
  useEffect(() => {
    // Auch eine Wahl VOR abgeschlossenem Restore speichern (sonst ging ein frueher
    // Chip-Tap beim naechsten Start verloren: Restore kehrt dann frueh zurueck und
    // der Effekt feuert kein zweites Mal).
    if (!filterRestoredRef.current && !filterPickedRef.current) return;
    AsyncStorage.setItem(CHAT_FILTER_KEY, chatFilter).catch(() => {});
  }, [chatFilter]);

  // Werkzeug-Zeilen-Einstellung laden/speichern (Default an; nur "0" schaltet ab).
  useEffect(() => {
    AsyncStorage.getItem(TURN_TOOL_LINES_KEY)
      .then((raw) => { if (raw === "0") setShowTurnToolLines(false); })
      .catch(() => { /* Storage-Fehler → Default an */ })
      .finally(() => { toolLinesRestoredRef.current = true; });
  }, []);
  useEffect(() => {
    if (!toolLinesRestoredRef.current) return;
    AsyncStorage.setItem(TURN_TOOL_LINES_KEY, showTurnToolLines ? "1" : "0").catch(() => {});
  }, [showTurnToolLines]);

  // Aufgaben automatisch aktualisieren (Plugins → Tasks)
  useEffect(() => {
    if (tab !== "plugins" || pluginsTab !== "tasks") return;
    loadTasks();
    const t = setInterval(loadTasks, 4000);
    return () => {
      clearInterval(t);
      tasksAbortRef.current?.abort();
    };
  }, [tab, pluginsTab, serverUrl, apiToken]);

  // Plugins → Connectoren: Meta inkl. Plattform-Status laden. Der Plattform-Doctor
  // läuft serverseitig asynchron (TTL-Cache), deshalb pollen bis Daten da sind.
  // Review-Fix (25.11.): Abbruch im Interval-Callback prüfen (vorher lief das
  // Intervall nach dem ersten Laden endlos weiter, weil `meta` nicht in den Deps
  // stand) und nach MAX_POLLS aufhören, damit ein leerer/alter Server nicht dauerhaft
  // alle 8 s angefragt wird.
  useEffect(() => {
    if (tab !== "plugins" || pluginsTab !== "connectors") return;
    let cancelled = false;
    let polls = 0;
    const MAX_POLLS = 15; // 2 Minuten
    loadMeta();
    const t = setInterval(() => {
      if (cancelled || polls >= MAX_POLLS) {
        clearInterval(t);
        return;
      }
      polls += 1;
      loadMeta();
    }, 8000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [tab, pluginsTab, serverUrl, apiToken]);

  async function registerPush(url: string, tok?: string) {
    // Push-Token (sensibler Geräte-Credential) nur über HTTPS übertragen — UND nur an den
    // eigenen Origin (Security-Review 01.12.2026: startsWith("https://") liess jeden
    // Fremdhost mit dem Geräte-Token durch).
    let eigener = false;
    try {
      eigener = new URL(url).origin === "https://hashtagweinboehla.de";
    } catch {
      eigener = false;
    }
    if (!eigener) return;
    try {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== "granted") return;
      const token = (await Notifications.getExpoPushTokenAsync()).data;
      await fetch(`${url.replace(/\/+$/, "")}/register-push`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(tok ? { "X-API-Token": tok } : {}) },
        body: JSON.stringify({ token }),
      });
    } catch {
      // In Expo Go sind Push-Benachrichtigungen nicht verfügbar – ignorieren.
    }
  }

  // Push-Antipp öffnet den richtigen Chat: der Server schickt die chatId im
  // data-Payload mit (sendPush). Ohne diesen Listener wäre der Deep-Link wirkungslos.
  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    try {
      sub = Notifications.addNotificationResponseReceivedListener((resp) => {
        const data = resp?.notification?.request?.content?.data as { chatId?: unknown } | undefined;
        const chatId = typeof data?.chatId === "string" ? data.chatId : "";
        if (!chatId) return;
        setTab("chats");
        openChat(chatId);
      });
    } catch {
      // Expo Go / Web: Push-Listener nicht verfügbar → ignorieren.
    }
    return () => { try { sub?.remove(); } catch { /* ignorieren */ } };
  }, []);

  // Anhänge hängen am COMPOSER, nicht am Chat. Wechselt man den Chat, dürfen
  // alte Anhänge nicht mitwandern — sonst gehen sie beim nächsten Senden mit
  // (z. B. altes Foto + neues Foto in einem Turn, ohne dass man es merkt).
  function clearPendingAttachments() {
    setPendingImages([]);
    setPendingFiles([]);
    setPendingDocuments([]);
  }

  // Server-Verläufe holen (App-Chats anderer Geräte, WhatsApp, Terminal) und alles
  // herausfiltern, was auf diesem Gerät schon als lokaler Chat liegt. Der Abgleich
  // läuft über die chatId-Hashes (Parameter `ids`) und die Session-Datei als Schlüssel.
  //
  // Messung 09.12.2026: der Server hielt 479 Chats, lieferte mit `limit=300` aber nur
  // 300 — iPhone und iPad konnten deshalb unterschiedliche Ausschnitte sehen. Zweiter
  // Fehler: `known === true` warf den Server-Eintrag komplett weg, also kam der
  // Server-Titel (chat-titles.json, Priorität manual > llm > derived) nie beim Gerät an.
  // Beides passiert jetzt in `mergeServerChats` (rein, getestet in test/chatsync.test.ts).
  async function syncServerChats() {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const locals = chatsRef.current;
      const ids = locals
        .map((c) => c.id)
        .filter((id) => id && !id.startsWith("file:"));
      // Query manuell bauen: URLSearchParams ist in Hermes unzuverlässig.
      // limit=1000: der Server deckelt selbst auf 1000; 479 Chats passen vollständig
      // hinein. Nur EINE Startanfrage, danach treiben die 45-s-Syncs die Liste nach.
      let qs = "limit=1000";
      if (ids.length) {
        // Nur plausible ids (Hash/Key) und maximal ~4 KB URL — sonst baut ein Gerät
        // mit 1000 kaputten ids einen 500-KB-Query-String (gemessen: 503.012 Zeichen).
        const brauchbar = ids.filter((id) => id.length <= 512).slice(0, 1000);
        let verbunden = "";
        for (const id of brauchbar) {
          const naechster = verbunden ? `${verbunden},${id}` : id;
          if (naechster.length > 4000) break;
          verbunden = naechster;
        }
        if (verbunden) qs += `&ids=${encodeURIComponent(verbunden)}`;
      }
      const res = await fetch(`${base}/api/chats?${qs}`, { headers: authHeaders() });
      if (!res.ok) return;
      // Antwort ist fremdes JSON: Groesse begrenzen, sonst kann eine kompromittierte
      // oder fehlerhafte Instanz die App per Riesen-Body aus dem Speicher werfen.
      // Reihenfolge: Content-Length vorab, dann Streaming-Abbruch bei >5 MB, erst
      // zuletzt der Fallback ohne Reader (dann greift nur die Laengenpruefung).
      const MAX_CHAT_BODY = 5 * 1024 * 1024;
      const cl = Number(res.headers?.get?.("content-length") || 0);
      if (cl > MAX_CHAT_BODY) return;
      let rohText = "";
      const body: any = (res as any).body;
      if (body && typeof body.getReader === "function") {
        const reader = body.getReader();
        const dec = new TextDecoder();
        let bytes = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value?.byteLength || 0;
            if (bytes > MAX_CHAT_BODY) {
              try { await reader.cancel(); } catch { /* egal */ }
              return;
            }
            rohText += dec.decode(value, { stream: true });
          }
          rohText += dec.decode();
        } catch {
          return;
        }
      } else {
        rohText = await res.text();
        if (rohText.length > MAX_CHAT_BODY) return;
      }
      let data: any = null;
      try { data = JSON.parse(rohText); } catch { return; }
      const list: any[] = Array.isArray(data?.chats) ? data.chats : [];
      const r = mergeServerChats(locals, list);

      // Server-Titel/Zeit auf lokale Chats anwenden — race-sicher über prev.
      if (r.stats.bekannt > 0 || r.stats.titelUebernommen > 0) {
        const neu = new Map(r.chats.map((c) => [String(c.id), c]));
        setChats((prev) =>
          prev.map((c) => {
            const n = neu.get(String(c.id));
            if (!n) return c;
            if (n.title === c.title && n.updatedAt === c.updatedAt && n.serverKey === c.serverKey) return c;
            return { ...c, title: n.title ?? c.title, updatedAt: n.updatedAt ?? c.updatedAt, serverKey: n.serverKey ?? c.serverKey };
          }),
        );
      }

      const next: Chat[] = r.remote.map((c: SyncChatLike) => ({
        id: String(c.id),
        title: String(c.title || "(ohne Titel)"),
        messages: [],
        createdAt: Number(c.updatedAt) || 0,
        updatedAt: Number(c.updatedAt) || 0,
        source: (c.source === "whatsapp" ? "whatsapp" : c.source === "terminal" ? "terminal" : "app") as ChatSource,
        readOnly: !!c.readOnly,
        remote: true,
        serverKey: c.serverKey,
        preview: c.preview || undefined,
      }));
      // Deckel gegen Speicher-DoS (Server liefert max. 1000; Bestand 479).
      const gedeckelt = next.slice(0, 1000);
      // Zwei Syncs in Folge leer = Server ist wirklich leer (Nutzer hat aufgeräumt),
      // dann darf die Liste leer werden. Eine einzelne leere Antwort löscht nichts.
      if (gedeckelt.length) leerSyncRef.current = 0;
      else leerSyncRef.current += 1;
      const leerBestaetigt = leerSyncRef.current >= 2;
      setRemoteChats((alt) => naechsteRemoteListe(gedeckelt, alt, leerBestaetigt));
      // Hüllen verschlüsselt ablegen: Grundlage für den Start ohne Netz.
      if (gedeckelt.length && !storageBlockedRef.current.has(REMOTE_CHATS_KEY)) {
        const { payload, anzahl } = remoteCachePayload(gedeckelt);
        if (payload == null) {
          warnWriteFailure(REMOTE_CHATS_KEY);
        } else {
          if (anzahl < gedeckelt.length) warnWriteFailure(REMOTE_CHATS_KEY); // gekürzt
          void secureSet(REMOTE_CHATS_KEY, payload).catch(() => warnWriteFailure(REMOTE_CHATS_KEY));
        }
      }
      void reconcileFromServer();
    } catch {
      // offline → alte Liste behalten
    }
  }

  // Gespeicherte Server-Hüllen beim Start einlesen, BEVOR der erste Sync antwortet.
  async function hydrateRemoteChats() {
    if (storageBlockedRef.current.has(REMOTE_CHATS_KEY)) return;
    try {
      const roh = await secureGetWithRetry(REMOTE_CHATS_KEY);
      if (!roh) return;
      const parsed = JSON.parse(roh);
      if (!Array.isArray(parsed)) return;
      setRemoteChats((alt) => {
        if (alt.length) return alt; // frischer Sync war schneller
        return parsed
          .filter((c: any) => c && typeof c.id === "string" && c.id.trim().length >= 1 && c.id.trim().length <= 512)
          .slice(0, 500)
          .map((c: any) => ({
            id: String(c.id).trim(),
            title: saubererChatTitel(c.title) || "(ohne Titel)",
            messages: [],
            createdAt: Number(c.createdAt) || 0,
            updatedAt: Number(c.updatedAt) || 0,
            source: (c.source === "whatsapp" ? "whatsapp" : c.source === "terminal" ? "terminal" : "app") as ChatSource,
            readOnly: !!c.readOnly,
            remote: true,
            serverKey: saubererServerKey(c.serverKey),
            preview: saubereVorschau(c.preview) || undefined,
          }));
      });
    } catch {
      // Kaputter Blob: ignorieren statt dauerhaft sperren — der nächste Sync schreibt neu.
      return;
    }
  }

  // Pull-to-Refresh im Chat: Verlauf komplett vom Server nachladen (z. B. Antwort kam,
  // während die App im Hintergrund war). Laufender Turn wird NICHT überschrieben.
  async function refreshActiveChat() {
    const chatId = activeChatId;
    if (!chatId || busyChatIds.has(chatId) || refreshingChat) return;
    setRefreshingChat(true);
    haptic("light");
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/session/${encodeURIComponent(chatId)}`, { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        const msgs: Msg[] = Array.isArray(data?.messages)
          ? data.messages.slice(-300).map((m: any, i: number) => ({
              id: String(m.id || `r${i}`),
              role: m.role === "user" ? "user" : "assistant",
              text: String(m.text || ""),
              images: Array.isArray(m.images) && m.images.length ? m.images : undefined,
            }))
          : [];
        // Leere Server-Antwort nie über den lokalen Verlauf legen.
        // MERGE statt Ersetzen: die Server-Antwort kennt nur id/role/text/images —
        // ein Voll-Ersetzen würde Tool-Karten (activity), DIL-Blöcke, Fehler- und
        // Freigabe-Karten aus dem sichtbaren Verlauf löschen.
        if (msgs.length) {
          setChats((cs) =>
            cs.map((c) => {
              if (c.id !== chatId) return c;
              const serverUsers = msgs.filter((m) => m.role === "user").length;
              const localUsers = c.messages.filter((m) => m.role === "user").length;
              if (serverUsers < localUsers) return c; // Server hinterher → nichts anwenden
              const local = new Map(c.messages.map((m) => [m.id, m]));
              const merged = msgs.map((m) => {
                const prev = local.get(m.id);
                if (!prev) return m;
                const text = (m.text?.length ?? 0) > (prev.text?.length ?? 0) ? m.text : prev.text;
                return { ...prev, text, images: m.images ?? prev.images };
              });
              return { ...c, messages: merged };
            }),
          );
        }
      }
      void syncServerChats();
    } catch {
      // offline → lokaler Verlauf bleibt stehen
    } finally {
      setRefreshingChat(false);
    }
  }

  // Verlauf eines Server-Chats laden und als lokalen Chat übernehmen.
  async function adoptRemoteChat(r: Chat) {
    const chat: Chat = { ...r, remote: false, createdAt: Date.now() };
    setChats((cs) => [chat, ...cs.filter((c) => c.id !== chat.id)]);
    setRemoteChats((rs) => rs.filter((c) => c.id !== chat.id));
    setActiveChatId(chat.id);
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/session/${encodeURIComponent(chat.id)}`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      const msgs: Msg[] = Array.isArray(data?.messages)
        ? data.messages.slice(-300).map((m: any, i: number) => ({
            id: String(m.id || `s${i}`),
            role: m.role === "user" ? "user" : "assistant",
            text: String(m.text || ""),
            images: Array.isArray(m.images) && m.images.length ? m.images : undefined,
          }))
        : [];
      if (!msgs.length) return;
      setChats((cs) => cs.map((c) => (c.id === chat.id ? { ...c, messages: msgs } : c)));
    } catch {
      // Verlauf bleibt leer — beim nächsten Öffnen erneut
    }
  }

  // Nur-lesbaren Verlauf als Kopie in die App übernehmen (Server kopiert die Session-Datei,
  // der Original-Verlauf bleibt unangetastet).
  async function forkReadOnlyChat(c: Chat) {
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/fork`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ chatId: c.id }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data?.chatId) throw new Error("keine Chat-ID zurückgegeben");
      const copy: Chat = {
        id: String(data.chatId),
        title: `${c.title} (Kopie)`,
        messages: c.messages,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: "app",
      };
      setChats((cs) => [copy, ...cs]);
      setActiveChatId(copy.id);
      Alert.alert("Übernommen", "Der Verlauf liegt jetzt als eigener Chat in der App — hier kannst du weiterschreiben.");
    } catch (e) {
      Alert.alert("Übernehmen fehlgeschlagen", e instanceof Error ? e.message : String(e));
    }
  }

  function openChat(id: string | null) {
    clearPendingAttachments();
    if (id) {
      const remote = remoteChats.find((c) => c.id === id);
      if (remote) {
        adoptRemoteChat(remote);
        return;
      }
    }
    setActiveChatId(id);
  }

  // Geteilter Inhalt aus der Share-Extension (App Group "group.com.meister.piapp").
  // Die Extension legt JSON unter "kittyai.pendingShare" ab, hier wird es beim
  // naechsten Vordergrund-Wechsel gelesen und in den Eingabetext uebernommen.
  const shareStore = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require("@bacons/apple-targets/build/ExtensionStorage");
      return new mod.ExtensionStorage("group.com.meister.piapp") as {
        get: (k: string) => string | null;
        remove: (k: string) => void;
      };
    } catch {
      return null;
    }
  }, []);
  // Geteilte Dateien aus der Share-Extension: Bilder -> pendingImages, PDF/Office ->
  // pendingDocuments, Text -> pendingFiles. Die Dateien liegen im App-Group-Container,
  // im Payload steht nur der Pfad (Base64 waere fuer UserDefaults zu gross).
  const attachSharedFiles = useCallback(async (files: { path: string; name?: string }[]) => {
    const imageMime: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", heif: "image/heic", gif: "image/gif", webp: "image/webp" };
    const docMime: Record<string, string> = {
      pdf: "application/pdf",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
    const textExt = new Set(["txt", "md", "markdown", "csv", "json", "log", "html", "xml", "yml", "yaml", "tsv"]);
    const MAX_SHARE_BYTES = 8 * 1024 * 1024;
    let skipped = 0;
    for (const f of files.slice(0, 5)) {
      try {
        const uri = f.path.startsWith("file://") ? f.path : "file://" + f.path;
        const name = f.name || f.path.split("/").pop() || "datei";
        const ext = (name.split(".").pop() || "").toLowerCase();
        const file = new File(uri);
        const size = typeof file.size === "number" ? file.size : 0;
        if (size > MAX_SHARE_BYTES) {
          skipped += 1;
          continue;
        }
        if (imageMime[ext]) {
          const b64 = await file.base64();
          if (b64) setPendingImages((p) => [...p, { data: b64, mediaType: imageMime[ext], uri }].slice(0, 5));
        } else if (docMime[ext]) {
          const b64 = await file.base64();
          if (b64) setPendingDocuments((p) => [...p, { name, data: b64, mimeType: docMime[ext] }].slice(0, 5));
          try { file.delete(); } catch { /* ignorieren */ }
        } else if (textExt.has(ext)) {
          const text = await file.text();
          if (text) setPendingFiles((p) => [...p, { name, content: text.slice(0, 20000) }].slice(0, 5));
          try { file.delete(); } catch { /* ignorieren */ }
        } else {
          skipped += 1;
        }
      } catch {
        skipped += 1;
      }
    }
    if (skipped) {
      Alert.alert("Nicht übernommen", skipped + " Anhang/Anhänge passten nicht (max. 8 MB, erlaubt: Bilder, PDF, Word, PowerPoint, Excel, Text).");
    }
  }, []);
  const pullPendingShare = useCallback(() => {
    if (!shareStore) return;
    let raw: string | null = null;
    try {
      raw = shareStore.get("kittyai.pendingShare");
    } catch {
      return;
    }
    if (!raw) return;
    shareStore.remove("kittyai.pendingShare");
    try {
      const payload = JSON.parse(raw) as { text?: string; url?: string; files?: { path: string; name?: string }[] };
      const shared = [payload.url, payload.text].filter((v): v is string => !!v && v.length > 0).join("\n");
      const sharedFiles = Array.isArray(payload.files) ? payload.files.filter((f) => f && typeof f.path === "string" && f.path) : [];
      if (!shared && !sharedFiles.length) return;
      newChat();
      if (shared) {
        setTimeout(() => {
          setInput((prev) => (prev.trim() ? prev + "\n" + shared : shared));
        }, 50);
      }
      if (sharedFiles.length) void attachSharedFiles(sharedFiles);
      haptic("light");
    } catch {
      /* kaputter Eintrag: ignorieren */
    }
  }, [attachSharedFiles, shareStore]);

  // Deeplinks aus Widget, Shortcuts und Extensions: kittyai://new | voice | chats
  const deepLinkRef = useRef<(url: string | null) => void>(() => {});
  useEffect(() => {
    deepLinkRef.current = (url: string | null) => {
      if (!url) return;
      const m = /^kittyai:\/\/([a-z]+)/i.exec(url);
      if (!m) return;
      const action = m[1].toLowerCase();
      haptic("light");
      if (action === "new") {
        newChat();
      } else if (action === "voice") {
        newChat();
        setTimeout(() => { void toggleMic(); }, 400);
      } else if (action === "chats") {
        setActiveChatId(null);
        setTab("chats");
      }
    };
  });
  useEffect(() => {
    pullPendingShare();
    const appStateSub = AppState.addEventListener("change", (st) => {
      if (st === "active") pullPendingShare();
      // Beim Wegschalten SOFORT speichern (nicht auf den 1,2-s/6-s-Debounce warten):
      // iOS beendet die App im Hintergrund oft ohne weitere JS-Ausführung. Vorher war
      // eine gerade gestreamte Antwort dadurch komplett ungespeichert.
      else if (loadedRef.current) void writeChatStore();
    });
    Linking.getInitialURL().then((u) => deepLinkRef.current(u)).catch(() => {});
    const sub = Linking.addEventListener("url", (e) => deepLinkRef.current(e.url));
    return () => {
      sub.remove();
      appStateSub.remove();
    };
  }, [pullPendingShare]);

  function newChat(): string {
    const id = uid("c");
    const chat: Chat = { id, title: "Neuer Chat", messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    setChats((cs) => [chat, ...cs]);
    clearPendingAttachments();
    setActiveChatId(id);
    setTab("chats");
    // Gemerkte Ansicht kann "Server"/"Terminal" sein — der neue lokale Chat waere dort
    // unsichtbar. Deshalb beim Anlegen auf "Alle" zurueckschalten.
    // Nur umschalten, wenn der neue lokale Chat sonst unsichtbar waere ("Server"/
    // "Terminal"/"WhatsApp") — kein sinnloser Render/Persist beim Senden aus "Alle".
    if (chatFilter !== "all" && chatFilter !== "app") {
      filterPickedRef.current = true; // ein evtl. noch laufender Restore darf das nicht kippen
      setChatFilter("all");
    }
    return id;
  }

  /** Chat entfernen — NUR nach Rückfrage.
   *  Vorher löschte der Papierkorb-Button im Chat-Kopf sofort und rief zusätzlich
   *  `/api/new-session` auf — der Server UNLINKT dabei die Session-Datei
   *  (server.js resetChat). Ein Fehltap war damit unwiderruflich: Chat weg, Server-
   *  Verlauf weg. Jetzt: Auswahl „Nur in der App“ (Standard, Server bleibt) oder
   *  „Auch auf dem Server löschen“ (destruktiv) plus „Rückgängig“ nach dem Löschen. */
  function deleteChat(chatId: string, opts: { skipConfirm?: boolean } = {}) {
    const victim = chatsRef.current.find((c) => c.id === chatId);
    if (!victim) return;
    const doDelete = (alsoServer: boolean) => {
      setChats((cs) => cs.filter((c) => c.id !== chatId));
      if (activeChatId === chatId) {
        setActiveChatId(null);
        clearPendingAttachments();
      }
      // Laufende lokale Antwort immer abbrechen (der pi-Prozess soll nicht weiterrechnen).
      const running = abortControllersRef.current.get(chatId);
      running?.abort();
      abortControllersRef.current.delete(chatId);
      if (running) abortedRef.current.add(chatId); // nur bei laufendem Stream signalisieren (kein Leak)
      fetch(`${serverUrl.replace(/\/+$/, "")}/api/abort`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ chatId }),
      }).catch(() => {});
      if (alsoServer) {
        // Destruktiv: löscht die Server-Session (Verlauf endgültig weg).
        fetch(`${serverUrl.replace(/\/+$/, "")}/api/new-session`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ chatId }),
        }).catch(() => {});
      }
      // Rückgängig anbieten (8 s) — der Chat wird nur aus der Liste genommen.
      const restore = () => {
        setChats((cs) => (cs.some((c) => c.id === victim.id) ? cs : [victim, ...cs]));
      };
      Alert.alert(
        alsoServer ? "Chat überall gelöscht" : "Chat aus der Liste entfernt",
        alsoServer ? "Der Verlauf wurde auch auf dem Server gelöscht." : "Der Verlauf bleibt auf dem Server erhalten.",
        [{ text: "Rückgängig", onPress: restore }, { text: "OK", style: "cancel" }],
      );
    };
    if (opts.skipConfirm) {
      doDelete(false);
      return;
    }
    Alert.alert(
      "Chat löschen?",
      `„${victim.title || "Chat"}“\n\nNur in der App entfernen (Server-Verlauf bleibt) oder überall löschen?`,
      [
        { text: "Abbrechen", style: "cancel" },
        { text: "Nur in App", onPress: () => doDelete(false) },
        { text: "Überall", style: "destructive", onPress: () => doDelete(true) },
      ],
    );
  }

  async function speakReply(text: string) {
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/tts`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.audioBase64) {
        const file = new File(Paths.cache, `tts-${Date.now()}.mp3`);
        file.create({ overwrite: true, intermediates: true });
        await file.write(data.audioBase64, { encoding: "base64" });
        player.replace({ uri: file.uri });
        player.play();
        return;
      }
    } catch {
      // ElevenLabs/Edge nicht erreichbar → Fallback
    }
    Speech.speak(text, { language: "de-DE" });
  }

  const MAX_IMG_BYTES = 5 * 1024 * 1024;

  // Läuft NUR, wenn der PHPicker gar nicht erst öffnet (Fehler/fehlende Berechtigung).
  function offerPhotoSettings(err?: unknown) {
    const detail = err instanceof Error && err.message ? `\n\n${err.message}` : "";
    Alert.alert(
      "Galerie lässt sich nicht öffnen",
      `Wenn der Foto-Picker nicht erscheint: iOS-Einstellungen → KittyAI → Fotos → „Alle Fotos“ erlauben.${detail}`,
      [
        { text: "Einstellungen öffnen", onPress: () => Linking.openSettings().catch(() => {}) },
        { text: "Abbrechen", style: "cancel" },
      ],
    );
  }

  async function pickImage() {
    try {
      // WICHTIG (iOS): `allowsEditing: true` zwingt expo-image-picker auf den alten
      // UIImagePickerController — der BRAUCHT die Foto-Berechtigung. Ist sie früher
      // verweigert oder auf „limitiert“ gesetzt worden, öffnet er stumm nichts.
      // Ohne allowsEditing nutzt expo-image-picker den PHPickerViewController: der läuft
      // out-of-process und zeigt die Galerie IMMER (auch ohne/bei verweigerter Freigabe).
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        base64: true,
        quality: 0.7,
        allowsEditing: false,
        allowsMultipleSelection: true,
        selectionLimit: 5,
        exif: false,
      });
      if (res.canceled || !res.assets?.length) return;

      const added: { data: string; mediaType: string; uri: string }[] = [];
      let tooBig = 0;
      let unreadable = 0;
      for (const a of res.assets) {
        if (a.fileSize && a.fileSize > MAX_IMG_BYTES) {
          tooBig += 1;
          continue;
        }
        const b64 = a.base64 ?? "";
        if (!b64) {
          unreadable += 1;
          continue;
        }
        if (b64.length > (MAX_IMG_BYTES * 4) / 3) {
          tooBig += 1;
          continue;
        }
        added.push({ data: b64, mediaType: a.mimeType || "image/jpeg", uri: a.uri });
      }
      if (added.length) setPendingImages((p) => [...p, ...added].slice(0, 5));
      if (tooBig) {
        Alert.alert("Bild zu groß", `${tooBig} Bild(er) über 5 MB wurden übersprungen — bitte kleinere wählen.`);
      } else if (unreadable) {
        Alert.alert("Bild konnte nicht gelesen werden", "Bitte ein anderes Bild wählen (JPG/PNG/HEIC).");
      }
    } catch (e) {
      offerPhotoSettings(e);
    }
  }

  async function pickCameraImage() {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          "Keine Kamera-Freigabe",
          "iOS-Einstellungen → KittyAI → Kamera erlauben, dann Foto aufnehmen.",
          [
            { text: "Einstellungen öffnen", onPress: () => Linking.openSettings().catch(() => {}) },
            { text: "Abbrechen", style: "cancel" },
          ],
        );
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.7, exif: false });
      if (res.canceled || !res.assets?.length) return;
      const a = res.assets[0];
      const b64 = a.base64 ?? "";
      if (!b64) {
        Alert.alert("Foto konnte nicht gelesen werden", "Bitte nochmal aufnehmen.");
        return;
      }
      if (b64.length > (MAX_IMG_BYTES * 4) / 3) {
        Alert.alert("Foto zu groß", "Maximal 5 MB — bitte näher heran / niedrigere Auflösung.");
        return;
      }
      setPendingImages((p) => [...p, { data: b64, mediaType: a.mimeType || "image/jpeg", uri: a.uri }].slice(0, 5));
    } catch (e) {
      Alert.alert("Foto aufnehmen fehlgeschlagen", e instanceof Error ? e.message : String(e));
    }
  }

  async function pickFile() {
    try {
      // Mehrfachauswahl: bis zu 5 Dateien in einem Zug (Server-Limit: 5 Dokumente).
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
      if (res.canceled || !res.assets?.length) return;
      const docs: { name: string; data: string; mimeType: string }[] = [];
      const files: { name: string; content: string }[] = [];
      let skippedFormat = 0;
      let skippedSize = 0;
      for (const a of res.assets) {
        const lower = (a.name || "").toLowerCase();
        const isPdf = a.mimeType === "application/pdf" || lower.endsWith(".pdf");
        // Word/PowerPoint/Excel sind ZIP-Container: als Text gelesen käme Binärmüll
        // beim Modell an. Sie gehen wie PDFs als Base64 an den Server, der den Text
        // mit scripts/office_extract.py herausholt.
        const officeMime = lower.endsWith(".docx")
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : lower.endsWith(".pptx")
            ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            : lower.endsWith(".xlsx")
              ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              : "";
        if (/(?:^|\.)(?:doc|xls|ppt)$/i.test(lower)) {
          skippedFormat += 1;
          continue;
        }
        // Audio (Sprachnotiz, Interview): der Server transkribiert per Gemini.
        const audioMime = /^audio\//.test(a.mimeType || "") ? String(a.mimeType) : "";
        const isDocument = isPdf || !!officeMime || !!audioMime;
        const maxBytes = isDocument ? 8 * 1024 * 1024 : 2 * 1024 * 1024;
        if (a.size && a.size > maxBytes) {
          skippedSize += 1;
          continue;
        }
        const f = new File(a.uri);
        if (isDocument) {
          const b64 = await f.base64();
          if (b64.length * 0.75 > maxBytes) {
            skippedSize += 1;
            continue;
          }
          docs.push({
            name: a.name || "dokument.pdf",
            data: b64,
            mimeType: isPdf ? "application/pdf" : officeMime || audioMime,
          });
        } else {
          const content = await f.text();
          files.push({ name: a.name || "datei", content: content.slice(0, 20000) });
        }
      }
      if (skippedFormat) {
        Alert.alert(
          "Format nicht unterstützt",
          `${skippedFormat} Datei(en) im alten .doc/.xls/.ppt-Format wurden übersprungen — bitte als .docx/.xlsx/.pptx exportieren.`,
        );
      }
      if (skippedSize) {
        Alert.alert(
          "Datei zu groß",
          `${skippedSize} Datei(en) übersprungen — maximal 8 MB pro Dokument/Audio, 2 MB für Textdateien.`,
        );
      }
      if (docs.length) {
        const overflow = docs.length + pendingDocuments.length - 5;
        if (overflow > 0) Alert.alert("Maximal 5 Dokumente", `${overflow} Datei(en) wurden nicht übernommen.`);
        if (docs.length + pendingDocuments.length > 0) setPendingDocuments((p) => [...p, ...docs].slice(0, 5));
      }
      if (files.length) setPendingFiles((p) => [...p, ...files].slice(0, 8));
    } catch (e) {
      Alert.alert("Datei anhängen fehlgeschlagen", e instanceof Error ? e.message : String(e));
    }
  }

  // Kleiner Text-Dialog (iOS Alert.prompt); Fallback: Hinweis, wenn nicht verfügbar.
  function askText(title: string, placeholder: string): Promise<string | null> {
    return new Promise((resolve) => {
      const anyAlert = Alert as unknown as {
        prompt?: (
          t: string,
          p?: string,
          cb?: (text: string) => void,
          type?: { placeholder?: string; cancelButtonText?: string; okButtonText?: string },
        ) => void;
      };
      if (typeof anyAlert.prompt === "function") {
        anyAlert.prompt(
          title,
          placeholder,
          (text: string) => resolve(text && text.trim() ? text.trim() : null),
          { placeholder, cancelButtonText: "Abbrechen", okButtonText: "Erstellen" },
        );
      } else {
        resolve(null);
      }
    });
  }

  // Führt den Bild-Request aus und befüllt eine BESTEHENDE Bubble (auch für „Erneut versuchen“).
  async function regenerateImage(chatId: string, aiId: string, prompt: string) {
    markBusy(chatId, true);
    const ctrl = new AbortController();
    abortControllersRef.current.set(chatId, ctrl);
    // Der Server wiederholt selbst (Pollinations-Limit: 1 Bild / 45 s) → großzügiger Timeout.
    const timer = setTimeout(() => ctrl.abort(), 300000);
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/image`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ prompt }),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({} as { url?: string; error?: string; retryable?: boolean }));
      if (!res.ok) {
        const hint = typeof data.error === "string" && data.error ? data.error : `HTTP ${res.status}`;
        throw new Error(hint);
      }
      // Nur gültige Bild-URLs übernehmen (relativer Pfad oder http(s)) — kein Schema-/Host-Injection.
      const rawUrl = typeof data.url === "string" ? data.url : "";
      const imgUri = /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : rawUrl.startsWith("/")
          ? `${serverUrl.replace(/\/+$/, "")}${rawUrl}`
          : "";
      if (!imgUri) throw new Error("Ungültige Bild-URL vom Server");
      patchMsg(chatId, aiId, (m) => ({ ...m, text: "", images: [{ uri: imgUri }], error: undefined }));
      if (speak) speakReply("Hier ist das Bild.");
    } catch (e) {
      if (abortedRef.current.has(chatId)) {
        // Nutzer-Stop (nicht Timeout): leere KI-Bubble entfernen statt Fehlerkarte.
        abortedRef.current.delete(chatId);
        patchChat(chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== aiId) }));
      } else if (wentBackgroundRef.current) {
        // App ging in den Hintergrund → wir haben selbst abgebrochen. Kein Netzwerk-
        // Fehlalarm, aber ehrlich benennen: die Generierung ist nicht fertig geworden.
        setErrorCard(chatId, aiId, "Bild-Generierung unterbrochen (App im Hintergrund)", true, "image_background");
      } else {
        const msg = ctrl.signal.aborted ? "Zeitüberschreitung bei der Bild-Generierung" : (e instanceof Error ? e.message : String(e));
        setErrorCard(chatId, aiId, `Bild-Generierung fehlgeschlagen: ${msg}`, true, "image_failed", msg);
      }
    } finally {
      clearTimeout(timer);
      if (abortControllersRef.current.get(chatId) === ctrl) abortControllersRef.current.delete(chatId);
      markBusy(chatId, false);
    }
  }

  async function generateImageInChat() {
    let prompt = input.trim();
    if (!prompt) {
      const asked = await askText("Was soll ich zeichnen?", "z. B. eine Katze auf einem Skateboard");
      if (!asked) {
        Alert.alert("Kein Motiv", "Schreibe kurz ins Textfeld, was ich zeichnen soll – dann nochmal auf „Bild erstellen“ tippen.");
        return;
      }
      prompt = asked;
    }
    if (isThisChatBusy) return;
    let chatId = activeChatId;
    if (!chatId) chatId = newChat();
    setInput("");
    const userMsg: Msg = { id: uid("u"), role: "user", text: prompt };
    const aiId = uid("a");
    const aiMsg: Msg = { id: aiId, role: "assistant", text: "Bild wird erstellt …", images: [] };
    patchChat(chatId, (c) => ({
      ...c,
      title: c.messages.length === 0 ? (deriveTitle(prompt) || c.title) : c.title,
      messages: [...c.messages, userMsg, aiMsg],
      updatedAt: Date.now(),
    }));
    await regenerateImage(chatId, aiId, prompt);
  }

  async function send(text?: string, voice?: boolean) {
    const message = (text ?? input).trim();
    // Nur-lesbare Verläufe (WhatsApp, Terminal) nie anschreiben — der Verlauf gehört
    // einem anderen Prozess/Kanal. Stattdessen den Übernehmen-Weg anbieten.
    const activeMeta = chatsRef.current.find((c) => c.id === activeChatId);
    if (activeMeta?.readOnly) {
      Alert.alert(
        activeMeta.source === "whatsapp" ? "WhatsApp-Verlauf" : "Terminal-Verlauf",
        activeMeta.source === "whatsapp"
          ? "Antworten laufen über WhatsApp. Du kannst den Verlauf hier lesen oder als Kopie in die App übernehmen."
          : "Dieser Verlauf gehört dem pi-Prozess im Terminal. Über 'Übernehmen' wird eine Kopie erstellt, in der du hier weiterschreiben kannst.",
        [
          { text: "Schließen", style: "cancel" },
          { text: "Als Kopie übernehmen", onPress: () => { if (activeMeta) forkReadOnlyChat(activeMeta); } },
        ],
      );
      return;
    }
    if (!message && pendingImages.length === 0 && pendingFiles.length === 0 && pendingDocuments.length === 0) return;
    let chatId = activeChatId;
    if (!chatId) chatId = newChat();
    perfStart("send.firstText"); // Tap -> erster sichtbarer Antwort-Text
    if (busyChatIds.has(chatId)) return; // nur dieser Chat ist gerade beschäftigt
    haptic("light"); // Senden quittiert wie ChatGPT (UIImpactFeedbackGenerator.light)
    wentBackgroundRef.current = false; // neuer Turn → Hintergrund-Flag zurücksetzen
    let turnStillRunning = false; // Server-Turn läuft noch → kein Fehler, Busy-Polling übernimmt
    const isFirst = !chats.find((c) => c.id === chatId)?.messages.length;
    let finalMessage = message;
    const replyTo = replyingTo ? { text: replyingTo.text.replace(/\n+/g, " ").trim().slice(0, 200) } : undefined;
    if (replyTo) {
      finalMessage = `[Antwort auf: "${replyTo.text}"]\n${finalMessage}`;
    }
    if (pendingFiles.length) {
      const fileText = pendingFiles.map((f) => {
        // Dateinamen sind Nutzer-Eingaben → Control-Chars strippen + Länge deckeln,
        // damit kein Prompt-Injection-/Formatierungs-Bruch über den Namen entsteht.
        const name = (f.name || "Datei").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) || "Datei";
        return `### ${name}\n${f.content}`;
      }).join("\n\n");
      finalMessage = finalMessage ? `${finalMessage}\n\n[Angehängte Dateien]\n${fileText}` : `[Angehängte Dateien]\n${fileText}`;
    }
    const images = pendingImages.map((im) => ({ data: im.data, mediaType: im.mediaType }));
    const documents = pendingDocuments.map((d) => ({ name: d.name, data: d.data, mimeType: d.mimeType }));
    if (!message && (images.length || documents.length)) {
      const hint = images.length ? "[Bild angehängt – analysiere es]" : "[PDF-Dokument angehängt – analysiere es]";
      finalMessage = finalMessage ? `${finalMessage}\n${hint}` : hint;
    }
    const imageUris = pendingImages.map((im) => ({ uri: im.uri }));
    setInput("");
    setChatThinking(chatId, "");
    setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
    // Anhänge mit Namen/Größe an der Blase festhalten (Bilder zeigen schon die
    // Thumbnails): so ist nach Chatwechsel/Reload sichtbar, was mitgeschickt wurde.
    // Bilder als Anhang mit LOKALER URI: die Blase zeigt sie sofort als kleine Vorschau
    // (vorher: Riesenbild über die volle Breite bzw. nach Reload nur ein Text-Chip).
    const attList: { kind: string; name: string; sizeKB?: number; url?: string; mime?: string }[] = [
      ...pendingImages.map((im, i) => ({
        kind: "image",
        name: `Bild ${i + 1}`,
        sizeKB: Math.round(((im.data || "").length * 0.75) / 1024),
        url: im.uri,
        mime: im.mediaType,
      })),
      ...pendingDocuments.map((d) => ({
        kind: /^audio\//.test(d.mimeType || "") ? "audio" : "document",
        name: d.name,
        sizeKB: Math.round(((d.data || "").length * 0.75) / 1024),
      })),
      ...pendingFiles.map((f) => ({ kind: "file", name: f.name })),
    ];
    // `images` NICHT mehr setzen: die Vorschau kommt aus attList (klein), sonst stünde
    // dasselbe Bild zweimal in der Blase (260 pt hoch + Thumbnail).
    const userMsg: Msg = { id: uid("u"), role: "user", text: message || (imageUris.length ? "Bild" : documents.length ? "Dokument" : "Datei"), attachments: attList.length ? attList : undefined, replyTo };
    const aiId = uid("a");
    setPendingImages([]);
    setPendingFiles([]);
    setPendingDocuments([]);
    setReplyingTo(null);
    const aiMsg: Msg = { id: aiId, role: "assistant", text: "", activity: [], turnId: userMsg.id };
    patchChat(chatId, (c) => ({
      ...c,
      title: c.messages.length === 0 ? (deriveTitle(message) || c.title) : c.title,
      messages: [...c.messages, userMsg, aiMsg],
      updatedAt: Date.now(),
    }));
    // KI schlägt einen passenden Projektordner vor (nur beim ersten Turn, nicht-blockierend).
    if (isFirst && message.trim()) suggestFolder(chatId, message.trim());
    abortedRef.current.delete(chatId);
    const clientMessageId = uid("m");
    streamStateRef.current[chatId] = { turnId: "", lastSeq: 0, clientMessageId };
    persistStreamState(chatId);
    markBusy(chatId, true);
    setTurnStartLocal(chatId);
    // Nach dem Senden zur letzten Nachricht scrollen (einmalig, nicht bei jedem Stream-Zeichen).
    setTimeout(() => {
      pilot.suppressMeasure(800);
      pilot.setNearBottom(chatId, true);
      // Nicht mehr scrollToEnd(): das ignoriert das paddingBottom des contentContainerStyle
      // und ließ die Liste 16 pt über dem Ende stehen (gemessen 26.11.2026, build 136).
      pilot.jumpNow(chatId);
    }, 60);

    try {
      await streamChat(finalMessage, chatId, aiId, images, documents, undefined, clientMessageId, voice);
    } catch (e) {
      if (abortedRef.current.has(chatId)) {
        abortedRef.current.delete(chatId);
        return; // Nutzer-Abbruch → kein Fallback
      }
      // Der AppState-Handler bricht beim Wechsel in den Hintergrund selbst ab — das wirft
      // im offenen fetch/read einen AbortError, NICHT BackgroundDetached. Vorher landete
      // das im "echter Server-Fehler"-Zweig: Fehlerkarte, busy weg, kein Polling →
      // die serverseitig fertig gerechnete Antwort kam nie mehr an (Befund 23.11.2026).
      // Ein AbortError kann NUR von uns kommen (abortControllersRef): Nutzer-Abbruch wird
      // oben über abortedRef abgefangen, deleteChat ebenso — hier bleibt Hintergrund/Timeout.
      const istEigenerAbbruch = (e as { name?: string })?.name === "AbortError";
      if (e instanceof BackgroundDetached || istEigenerAbbruch) {
        // Erwarteter Vorgang: App war im Hintergrund, iOS hat die Verbindung gekillt.
        // Der Server-Turn läuft weiter. KEIN Fehler, KEIN Retry-Sturm — beim
        // Zurückkehren lädt der Vordergrund-Sync die Antwort per REST nach.
        turnStillRunning = true;
        // KEINE Lade-Meldung: beim Zurückkehren setzt resumeLiveTurn (SSE-Resume ab
        // lastSeq) den Turn live fort — der Chat ist sofort wieder verbunden statt
        // "Antwort wird geladen …" zu zeigen (Per, 26.11.2026).
        setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
        return;
      }
      if (e instanceof StreamInterrupted) {
        // Stream still beendet (EOF ohne done/error): den durabelen Turn abholen
        // statt eine neue SSE-Verbindung aufzubauen (Sprint 02.12.2026).
        setStatusByChat((prev) => ({ ...prev, [chatId]: "Antwort wird geladen …" }));
        const r = await resumeByFetch(chatId, aiId, { who: "stream_interrupted" });
        if (r === "done") return;
        if (r === "running") {
          turnStillRunning = true;
          return;
        }
        // gone: Server kennt den Turn nicht mehr -> Session laden (Teilantwort sichtbar).
        if (await reloadFromServer(chatId)) {
          setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
          return;
        }
        if (await serverTurnStillRunning(chatId)) {
          turnStillRunning = true;
          setStatusByChat((prev) => ({ ...prev, [chatId]: "Antwort wird geladen …" }));
          return;
        }
        setErrorCard(chatId, aiId, "Verbindung unterbrochen – Antwort wird nachgeliefert.", true, "stream_interrupted");
        voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
        return;
      }
      // Auto-Wiederherstellung: bei Stream-Abbruch (Server-Neustart/Netz) mehrfach
      // retryen, damit sich der Chat von selbst fängt statt abzubrechen.
      const rawErr = e instanceof Error ? e.message : String(e);
      const retriable = /network|fetch failed|connection lost|timed out|request failed|prematurely closed|aborted|econnreset|socket hang up|bad gateway|502|503|504|5[0-9][0-9]/i.test(rawErr);
      if (retriable) {
        // Im Hintergrund NICHT retryen: iOS tötet die Socket-Verbindung beim Verlassen
        // der App. Erst auf Vordergrund warten — der Server-Turn läuft unabhängig weiter
        // und wird über turnRegistry gepuffert; Resume knüpft dann nahtlos an.
        if (appStateRef.current !== "active") {
          setStatusByChat((prev) => ({ ...prev, [chatId]: "Antwort wird geladen …" }));
        }
        await waitForForeground();
        if (abortedRef.current.has(chatId)) { setStatusByChat((prev) => ({ ...prev, [chatId]: "" })); return; }
        // EIN Abruf auf den durabelen Turn statt drei neuer Streams.
        const r = await resumeByFetch(chatId, aiId, { who: "network" });
        if (r === "done") return;
        if (r === "running") {
          turnStillRunning = true;
          return;
        }
      }
      setStatusByChat((prev) => ({ ...prev, [chatId]: "" })); // Status nach fehlgeschlagenem Retry löschen (Fallback übernimmt)
      // Letzter Weg: KEIN neuer Turn und KEIN neuer Stream. Antwort aus der
      // Server-Session-Datei holen (falls der Turn serverseitig doch fertig wurde).
      await waitForForeground();
      if (abortedRef.current.has(chatId)) return;
      try {
        if (await reloadFromServer(chatId)) {
          setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
          return;
        }
      } catch { /* naechster Schritt */ }
      {
        // Turn läuft serverseitig noch (letzte Session-Nachricht ist die User-Nachricht)?
        // Dann ist das KEIN Netzwerkfehler — der Server verarbeitet weiter. Busy behalten,
        // das Session-Polling lädt die Antwort, sobald sie fertig ist (kein „Verbindung unterbrochen").
        if (await serverTurnStillRunning(chatId)) {
          turnStillRunning = true;
          setStatusByChat((prev) => ({ ...prev, [chatId]: "Antwort wird geladen …" }));
          return;
        }
        const rawMsg = e instanceof Error ? e.message : String(e);
        // Netzwerk-/Stream-Fehler: NICHT aufgeben. iOS tötet die SSE-Verbindung beim
        // App-Wechsel, der Server-Turn läuft unabhängig weiter. Statt „Verbindung
        // unterbrochen" den Chat busy halten und automatisch neu verbinden — das
        // Session-Polling (alle 3 s) holt die Antwort, sobald das Netz zurück ist.
        if (/network|fetch failed|connection lost|request failed|prematurely closed|econnreset|socket hang up|timed out/i.test(rawMsg)) {
          // Ausnahme: die Nachricht hat den Server NACHWEISLICH nie erreicht (Send
          // während Offline). Dann existiert kein Server-Turn, der weiterlaufen könnte —
          // ewig pollen wäre falsch. Retry-Karte statt Reconnect.
          if (!(await messageReachedServer(chatId))) {
            setErrorCard(chatId, aiId, "Nicht gesendet — Netzwerk unterbrochen. Bitte erneut senden.", true, "send_offline");
            voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
            return;
          }
          turnStillRunning = true;
          setStatusByChat((prev) => ({ ...prev, [chatId]: "Antwort wird geladen …" }));
          return;
        }
        // Echter Server-Fehler (kein Netzproblem) → Fehler-Karte statt Text-Suffix.
        setErrorCard(chatId, aiId, classifyError(rawMsg), isRetryable(rawMsg), "send_failed", rawMsg);
        // "Server wurde neu gestartet" ist kein Endzustand: Teilantwort nachladen.
        if (isRestartErrorText(rawMsg)) {
          void reloadAfterRestart(chatId, aiId);
        }
        // Anhänge zurück in die Eingabezeile: nach einem echten Fehler muss der
        // Nutzer Bild/PDF/Audio nicht neu auswählen — ein Tippen auf Senden reicht.
        if (pendingImages.length) setPendingImages(pendingImages);
        if (pendingDocuments.length) setPendingDocuments(pendingDocuments);
        if (pendingFiles.length) setPendingFiles(pendingFiles);
        voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
      }
    } finally {
      setChatThinking(chatId, "");
      if (turnStillRunning) {
        // Turn läuft serverseitig noch → busy behalten (Session-Polling holt die Antwort)
        // und die leere KI-Bubble NICHT entfernen (reloadFromServer füllt sie gleich).
        return;
      }
      markBusy(chatId, false);
      // Weißen Balken vermeiden: nach JEDEM Turn (normal, Fehler, Abbruch, Timeout)
      // verwaiste leere KI-Bubbles entfernen — Nachrichten ohne sichtbaren Inhalt
      // bleiben sonst als leerer weißer Block stehen, auch bei neuen Nachrichten.
      setChats((cs) =>
        cs.map((c) =>
          c.id === chatId
            ? { ...c, messages: c.messages.filter((m) => !isEmptyAi(m)) }
            : c,
        ),
      );
    }
  }

  async function streamChat(message: string, chatId: string, aiId: string, images: { data: string; mediaType: string }[] = [], documents: { name: string; data: string; mimeType: string }[] = [], resume?: { turnId: string; lastSeq: number; canReset?: boolean }, clientMessageId?: string, voice?: boolean, attach = false) {
    const controller = new AbortController();
    abortControllersRef.current.set(chatId, controller);
    const timer = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);
    let lastSeq = resume?.lastSeq ?? 0;
    let turnId = resume?.turnId ?? "";
    // Deaktivierte Slugs nie senden — der Server würde sie still auf flash biegen,
    // dann liefe der Chat mit einem anderen Modell als der Chip anzeigt.
    const requested = chatsRef.current.find((c) => c.id === chatId)?.model || chatModel;
    const model = isModelDeactivated(requested) ? fallbackModelKey() : requested;
    // Voll-Replay (lastSeq=0): bereits gestreamten Teiltext zurücksetzen, damit
    // die Deltas beim Replay nicht doppelt angehängt werden.
    if (resume && lastSeq === 0) {
      patchMsg(chatId, aiId, (m) => ({ ...m, text: "", activity: [] }));
    }
    try {
    // Zwei Wege, EIN Event-Handler (Sprint S6):
    //   attach=true  -> GET /api/chat/<id>/stream?turnId=&since=  (nur lesen, haengt an)
    //   sonst        -> POST /api/chat/stream                     (senden oder Resume)
    // Der Attach-Pfad kann keinen neuen Turn starten — genau das war die Gefahr im
    // POST-Resume, wenn der Server den Turn schon aufgeraeumt hatte.
    const lesend = Boolean(attach && resume && resume.turnId);
    const ziel = lesend
      ? attachUrl(serverUrl, chatId, String(resume?.turnId || ""), lastSeq)
      : `${serverUrl.replace(/\/+$/, "")}/api/chat/stream`;
    const res = await fetch(ziel, {
      method: lesend ? "GET" : "POST",
      headers: authHeaders(),
      body: lesend ? undefined : JSON.stringify(resume ? { chatId, resume, clientMessageId } : { message, chatId, images, documents, clientMessageId, model, ...(voice ? { voice: true } : {}) }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = (await res.text().catch(() => "")).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
      throw new Error(`HTTP ${res.status} ${errText}`);
    }

    const body = res.body;
    if (!body) throw new Error("Kein Streaming-Body verfügbar");

    const reader = body.getReader();
    const decoder = new Utf8Decoder();
    const parser = new SseParser(MAX_BUFFER_CHARS);
    let finalReply = "";
    let finalActivity: Activity[] = [];
    let finalDil: unknown[] | undefined;
    let finalImages: { uri: string }[] | undefined;
    let doneReceived = false;
    let errorReceived = false;

    const apply = (evt: unknown) => {
      const e = evt as { type?: string; data?: unknown };
      const t = e?.type;
      if (t === "text") {
        const delta = typeof e.data === "string" ? e.data : "";
        perfEnd("send.firstText"); // nur der ERSTE Delta schliesst die Messung ab
        patchMsg(chatId, aiId, (m) => ({ ...m, text: (m.text + delta).slice(0, MAX_REPLY_CHARS) }));
        // Sprachmodus liest mit (satzweise Sprachausgabe schon waehrend des Streams)
        if (delta) voiceHooks.delta?.(delta);
      } else if (t === "dil") {
        patchMsg(chatId, aiId, (m) => ({ ...m, dil: Array.isArray(e.data) ? e.data : [] }));
      } else if (t === "thinking") {
        const delta = typeof e.data === "string" ? e.data : "";
        setThinkingByChat((prev) => ({ ...prev, [chatId]: ((prev[chatId] || "") + delta).slice(-MAX_THINKING_CHARS) }));
      } else if (t === "reset") {
        // Server hat den abgebrochenen Turn nach einem Neustart neu gestartet: die
        // bisher gesammelten Fragmente (Text/Denkvorgang/Activity) gehoeren zu einem
        // toten pi-Prozess und wuerden den neuen Text verfaelschen -> Bubble leeren.
        patchMsg(chatId, aiId, (m) => ({ ...m, text: "", activity: [], dil: undefined }));
        setThinkingByChat((prev) => ({ ...prev, [chatId]: "" }));
        setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
      } else if (t === "status") {
        const msg = typeof e.data === "string" ? e.data : "";
        setStatusByChat((prev) => ({ ...prev, [chatId]: msg }));
      } else if (t === "tool_start") {
        const d = (e.data || {}) as { id?: string; tool?: string; args?: unknown };
        const a: Activity = {
          id: d.id || `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
          tool: d.tool || "?",
          status: "running",
          args: d.args,
        };
        patchMsg(chatId, aiId, (m) => ({ ...m, activity: [...(m.activity || []), a] }));
      } else if (t === "tool_update") {
        // Live-Ausgabe eines noch laufenden Tools (Claude zeigt partielles Ergebnis
        // während der Ausführung, nicht erst beim Abschluss).
        const d = (e.data || {}) as { id?: string; tool?: string; partial?: string };
        patchMsg(chatId, aiId, (m) => ({
          ...m,
          activity: (m.activity || []).map((x) =>
            x.id === d.id || (x.status === "running" && x.tool === d.tool)
              ? { ...x, result: (d.partial || "").slice(0, 2000) }
              : x,
          ),
        }));
      } else if (t === "tool_end") {
        const d = (e.data || {}) as { id?: string; tool?: string; error?: boolean; result?: string };
        const err = !!d.error;
        const result = (d.result || "").slice(0, 4000);
        patchMsg(chatId, aiId, (m) => ({
          ...m,
          activity: (m.activity || []).map((x) =>
            x.id === d.id || (x.status === "running" && x.tool === d.tool)
              ? { ...x, status: err ? ("error" as const) : ("ok" as const), result }
              : x,
          ),
        }));
      } else if (t === "permission_required" || t === "permission_resolved") {
        patchMsg(chatId, aiId, (m) => ({ ...m, permissions: applyPermission(m.permissions, t, e.data) }));
      } else if (t === "compaction_start") {
        setStatusByChat((prev) => ({ ...prev, [chatId]: "kompaktiere Kontext …" }));
      } else if (t === "compaction_end") {
        const d = (e.data || {}) as {
          aborted?: boolean;
          tokensBefore?: number | null;
          estimatedTokensAfter?: number | null;
          errorMessage?: string;
        };
        // Kein Erfolg melden, wenn gar nichts kompaktiert wurde: pi antwortet z. B. bei
        // einer bereits kompaktierten Session mit "Nothing to compact (session too small)"
        // und liefert keine Token-Zahlen. Vorher stand dann 4 s "Kontext kompaktiert
        // (0k → 0k Tokens)" in der Statuszeile (gemessen 18.11.2026).
        const hasNumbers = typeof d.tokensBefore === "number" && typeof d.estimatedTokensAfter === "number";
        const ok = !d.aborted && !d.errorMessage && hasNumbers;
        setStatusByChat((prev) => ({ ...prev, [chatId]: ok ? `Kontext kompaktiert (${Math.round((d.tokensBefore as number) / 1000)}k → ${Math.round((d.estimatedTokensAfter as number) / 1000)}k Tokens)` : "" }));
        if (!ok) return;
        setTimeout(() => setStatusByChat((prev) => (prev[chatId]?.startsWith("Kontext kompaktiert") ? { ...prev, [chatId]: "" } : prev)), 4000);
      } else if (t === "auto_retry_start" || t === "summarization_retry_attempt_start") {
        const d = (e.data || {}) as { attempt?: number; maxAttempts?: number };
        setStatusByChat((prev) => ({ ...prev, [chatId]: `Retry ${d.attempt ?? 0}/${d.maxAttempts ?? 0} …` }));
      } else if (t === "auto_retry_end" || t === "summarization_retry_finished") {
        setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
      } else if (t === "done") {
        doneReceived = true;
        const d = (e.data || {}) as { reply?: string; activity?: Activity[]; dil?: unknown[]; images?: { uri?: string }[]; thinking?: string };
        // `incomplete` kommt von der Restart-Rettung: der Server hat beim Shutdown den
        // bis dahin gestreamten Teiltext gespeichert. Der Hinweis macht sichtbar, dass
        // die Antwort nicht zu Ende lief (statt sie als vollständig auszugeben).
        const doneReply = (d.reply || "").trim();
        finalReply = ((d as { incomplete?: boolean }).incomplete === true && doneReply
          ? doneReply + TURN_SEGMENT_SEP + INCOMPLETE_TURN_HINT
          : doneReply).slice(0, MAX_REPLY_CHARS);
        // Nach einem Resume (App im Hintergrund/getötet) kommen keine thinking-Deltas mehr:
        // der Server schickt den Denkvorgang im done-Snapshot. Nur setzen, wenn lokal
        // noch nichts da ist — sonst würde ein doppelter Text angehängt.
        if (typeof d.thinking === "string" && d.thinking.trim()) {
          const t2 = d.thinking.slice(-MAX_THINKING_CHARS);
          setThinkingByChat((prev) => ((prev[chatId] || "").trim() ? prev : { ...prev, [chatId]: t2 }));
        }
        finalActivity = (Array.isArray(d.activity) ? d.activity : []).map((a) => ({ ...a, result: (a.result || "").slice(0, 4000) }));
        finalDil = Array.isArray(d.dil) ? d.dil : undefined;
        // Vom Server aus dem Antworttext gehobene Bilder (/generated/…) — relative
        // URIs gegen die Server-URL auflösen, sonst lädt iOS das Bild nicht.
        finalImages = resolveImageList(d.images, serverUrl);
        setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
        // Turn abgeschlossen: keinen Resume-Anker mehr hinterlassen (Auto-Resume idempotent).
        delete streamStateRef.current[chatId];
        persistStreamState(chatId);
      } else if (t === "resume_unavailable") {
        // Kein neuer Fehler, sondern "der Server kennt diesen Turn nicht mehr": Session
        // laden (Teilantwort sichtbar), keine Fehlerkarte.
        //   stale_failure     = alter, endgültig gescheiterter Turn
        //   unknown_turn      = Turn nach Neustart/TTL/Aufräumung weg
        //   not_running       = gepuffertes Fenster überschritten
        //   too_many_followers = Verbindungslimit (Turn läuft weiter)
        // Vorher warf nur stale_failure keinen Fehler; die anderen drei erzeugten eine
        // rote "Fehler erneut versuchen"-Karte, obwohl die Antwort Sekunden später im
        // Serverstand stand (gemessen 01.12.2026: Push "fertig", App zeigte Fehler,
        // Antwort kam erst nach erneutem Öffnen des Chats).
        const grund = String((e as { reason?: unknown }).reason || "");
        if (grund === "stale_failure" || grund === "unknown_turn" || grund === "not_running" || grund === "too_many_followers") {
          throw new StaleFailureDetached();
        }
        // Unbekannter Grund: Voll-Replay erzwingen (wie bisher).
        throw new Error("resume_unavailable");
      } else if (t === "error") {
        errorReceived = true;
        const raw = typeof e.data === "string" ? e.data : String(e.data || "Fehler");
        // Server schickt optional eine praezise Ursache (kind) mit — die hat Vorrang
        // vor der Text-Heuristik, damit z. B. ein Compaction-Race nicht als
        // "Netzwerk unterbrochen" erscheint.
        const kind = typeof (e as { kind?: unknown }).kind === "string" ? String((e as { kind?: string }).kind) : "";
        const KIND_LABEL: Record<string, string> = {
          compaction_busy: "Kontext wird kompaktiert",
          progress_timeout: "Keine Antwort erhalten",
          empty_reply: "Keine Textantwort vom Modell",
          turn_timeout: "Zeitüberschreitung",
          session_reset: "Session zurückgesetzt",
          rate_limit: "Limit erreicht",
          quota: "Konto/Guthaben",
          context_too_long: "Kontext zu lang",
          engine_down: "Server nicht bereit",
          capacity: "Server ausgelastet",
          server_restart: "Server neu gestartet",
        };
        // Sprint S6: beim LESENDEN Anhaengen ist "Turn ist vorbei" kein Fehler des
        // Nutzers, sondern ein Zustand. Der Server erzeugt den Turn selbst neu
        // (Orphan-Retry) — deshalb Statuszeile statt roter Karte.
        if (kind === "attach_terminal") {
          const zustand = typeof (e as { state?: unknown }).state === "string" ? String((e as { state?: string }).state) : "";
          setStatusByChat((prev) => ({ ...prev, [chatId]: zustand === "interrupted" ? "Antwort wird neu erzeugt …" : raw }));
          return;
        }
        const label = KIND_LABEL[kind] || classifyError(raw);
        setErrorCard(chatId, aiId, label, isRetryable(raw), "sse_error", raw);
        // Neustart/Engine weg: der Turn kann serverseitig weiterlaufen bzw. die
        // Teilantwort steht schon in der Session-Datei → automatisch nachladen.
        if (isRestartErrorKind(kind, raw)) {
          setStatusByChat((prev) => ({ ...prev, [chatId]: "Server neu gestartet — Antwort wird nachgeladen …" }));
          void reloadAfterRestart(chatId, aiId).then((ok) => {
            setStatusByChat((prev) => (prev[chatId]?.startsWith("Server neu gestartet") ? { ...prev, [chatId]: "" } : prev));
            if (!ok) voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
          });
          return;
        }
        voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
      }
    };

    const handle = (evt: unknown) => {
      const e0 = evt as { type?: string; data?: { turnId?: string }; seq?: number };
      if (typeof e0.seq === "number" && e0.seq > lastSeq) lastSeq = e0.seq;
      if (e0.type === "turn_start" && e0.data && e0.data.turnId) turnId = e0.data.turnId;
      // Sofort-ACK des Servers: die Turn-Id ist schon vergeben, waehrend die Nachricht
      // noch in der Warteschlange steht. Damit hat die App den Resume-Anker sofort
      // (App-Kill/Netzabbruch direkt nach dem Senden verliert nichts mehr).
      if (e0.type === "queued" && e0.data && e0.data.turnId) turnId = e0.data.turnId;
      streamStateRef.current[chatId] = { turnId, lastSeq, clientMessageId };
      if (e0.type === "turn_start" || e0.type === "queued") persistStreamState(chatId);
      apply(evt);
    };

    // Watchdog gegen still gestorbene Verbindungen: Der Server sendet alle 15 s
    // ein Keepalive (SSE-Kommentar `: ping`). Kommen 45 s lang keinerlei Bytes an,
    // ist die Socket-Verbindung still weg (iOS-Hintergrund, Mobilfunk-NAT, WLAN-Roaming)
    // — reader.read() würde sonst ewig hängen. Dann lieber als Netzwerkfehler
    // abbrechen, damit send() den Resume-/Reconnect-Flow anstößt.
    const readWithStallGuard = () => {
      let stallTimer: ReturnType<typeof setTimeout> | null = null;
      const stall = new Promise<never>((_, reject) => {
        stallTimer = setTimeout(() => {
          // War die App zwischenzeitlich im Hintergrund, ist die Stille ERWARTET
          // (iOS friert Timer UND Socket ein). Dann kein Netzwerkfehler, sondern
          // bewusste Trennung → send() synct beim Vordergrund per REST.
          if (wentBackgroundRef.current) reject(new BackgroundDetached());
          else reject(new Error("Kein Datenfluss — Verbindung still beendet (network)"));
        }, STREAM_STALL_MS);
      });
      return Promise.race([reader.read(), stall]).finally(() => {
        if (stallTimer) clearTimeout(stallTimer);
      });
    };

    while (true) {
      const { done, value } = await readWithStallGuard();
      if (done) break;
      for (const evt of parser.push(decoder.decode(value as Uint8Array))) handle(evt);
    }
    // Stream zu Ende: Rest im Puffer noch verarbeiten (Event ohne finales \n\n).
    for (const evt of parser.flush()) handle(evt);

    // Weder "done" noch "error" empfangen → der Stream wurde still beendet
    // (iOS tötet die SSE-Verbindung im Hintergrund; read() liefert dann oft ein
    // sauberes EOF statt zu rejecten). Als Netzwerkfehler behandeln, damit send()
    // die Resume-/Reload-Logik anstößt — statt die Antwort mit "(keine Antwort)"
    // zu verwerfen. Der Server schreibt IMMER done ODER error vor Stream-Ende.
    if (!doneReceived && !errorReceived) {
      throw new StreamInterrupted(lastSeq);
    }

    const finalText = finalReply.trim() || "(keine Antwort)";
    patchMsg(chatId, aiId, (m) => ({
      ...m,
      // done-Event trägt die VOLLSTÄNDIGE Antwort (Snapshot) — die hat Vorrang vor
      // dem evtl. unvollständigen Stream-Text (abgebrochener Stream/Resume-Lücke).
      text: finalReply.trim() ? finalText : (m.text || finalText),
      activity: m.activity && m.activity.length ? m.activity : finalActivity,
      dil: finalDil !== undefined ? finalDil : m.dil,
      images: finalImages && finalImages.length ? finalImages : m.images,
      // Fehlerkarte eines Zwischenfehlers (Provider-Retry, Tool-Fehler) darf nicht
      // über der fertigen Antwort stehen bleiben → beim Abschluss immer löschen.
      error: undefined,
    }));
    voiceHooks.done?.(finalReply.trim());
    // Leerer Turn: der Sprachmodus wuerde sonst stumm bleiben -> Fehlerkanal.
    // Nur wenn der Server selbst mit done abgeschlossen hat; nach einem error-Event
    // hat der Handler oben schon gemeldet (kein Doppel-Feuern).
    if (doneReceived && !finalReply.trim()) voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
    // Im Sprachmodus liest VoiceMode selbst vor - speakReply wuerde doppelt sprechen
    if (speak && !voiceOpenRef.current && finalReply.trim()) speakReply(finalReply.trim());
    } catch (e) {
      // Nutzer-Abbruch (Stop gedrückt): nur WIRKLICH leere KI-Nachricht entfernen,
      // bereits gestreamten Teilext behalten.
      if (abortedRef.current.has(chatId)) {
        abortedRef.current.delete(chatId); // Cleanup nicht vom return/throw-Flow abhängig machen
        setChats((cs) =>
          cs.map((c) =>
            c.id === chatId
              ? {
                  ...c,
                  messages: c.messages.filter(
                    (m) =>
                      m.id !== aiId ||
                      (m.text && m.text.trim()) ||
                      (m.activity && m.activity.length) ||
                      (m.permissions && m.permissions.length) ||
                      (m.images && m.images.length),
                  ),
                }
              : c,
          ),
        );
        return;
      }
      // Timeout (65 min): partiell gestreamten Text behalten + Meldung anhängen.
      if (controller.signal.aborted) {
        // Bewusst getrennt (App ging in den Hintergrund) → KEIN Fehler.
        if (wentBackgroundRef.current) throw new BackgroundDetached();
        patchMsg(chatId, aiId, (m) => ({ ...m, error: { type: "Zeitüberschreitung", retryable: true } }));
        voiceHooks.error?.("Keine Antwort vom Server — bitte nochmal.");
        return;
      }
      // Veralteter Turn (reason=stale_failure): zentral hier behandeln, damit JEDER
      // Resume-Pfad (send, auto-resume, StreamInterrupted-Retry) ohne Fehlerkarte
      // auskommt — die inneren catch-Blöcke der Aufrufer schlucken die Klasse sonst
      // still und melden am Ende "Verbindung unterbrochen" (Review HIGH 26.11.).
      if (e instanceof StaleFailureDetached) {
        // Session laden: klappt das, ist die Teilantwort da und der Status verschwindet.
        // Schlägt es fehl (offline), bleibt ein ruhiger Ladehinweis stehen statt einer
        // leeren Bubble ohne Text — der Vordergrund-Sync holt die Antwort später.
        let filled = await reloadFromServer(chatId);
        // Nach einem Server-Neustart wird die Session-Datei oft erst einen Moment
        // später geschrieben — ein zweiter Versuch erspart die Fehlerkarte.
        if (!filled) {
          await new Promise((r) => setTimeout(r, 2000));
          filled = await reloadFromServer(chatId);
        }
        setStatusByChat((prev) => ({ ...prev, [chatId]: filled ? "" : "Antwort wird geladen …" }));
        return;
      }
      // Netzwerk-/HTTP-Fehler: nicht verschlucken → sendChat-Retry + /chat-Fallback greifen.
      throw e;
    } finally {
      clearTimeout(timer);
      if (abortControllersRef.current.get(chatId) === controller) abortControllersRef.current.delete(chatId);
    }
  }

  // Freigabe-Entscheidung des Nutzers an den Server senden (Tool allow/deny).
  async function decidePermission(chatId: string, turnId: string, permissionId: string, decision: "allow" | "deny") {
    const nextStatus: PermissionRequest["status"] = decision === "allow" ? "allowed" : "denied";
    // Optimistisch markieren, damit die Karte sofort reagiert.
    patchChat(chatId, (c) => ({
      ...c,
      messages: c.messages.map((m) => ({
        ...m,
        permissions: (m.permissions || []).map((p) =>
          p.permissionId === permissionId ? { ...p, status: nextStatus } : p,
        ),
      })),
    }));
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/api/chat/permission`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ chatId, turnId, permissionId, decision }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      // POST fehlgeschlagen → optimistische Markierung zurücknehmen, damit der
      // Nutzer es erneut versuchen kann (Server-Timeout → deny).
      patchChat(chatId, (c) => ({
        ...c,
        messages: c.messages.map((m) => ({
          ...m,
          permissions: (m.permissions || []).map((p) =>
            p.permissionId === permissionId ? { ...p, status: "pending" } : p,
          ),
        })),
      }));
    }
  }

  async function abort(chatId?: string) {
    if (chatId) {
      abortedRef.current.add(chatId);
      abortControllersRef.current.get(chatId)?.abort();
      abortControllersRef.current.delete(chatId);
      // Stop räumt auch den „verbinde automatisch neu"-Zustand auf (im Polling-Modus
      // gibt es keinen aktiven AbortController) → busy + Status sofort beenden.
      markBusy(chatId, false);
      setStatusByChat((prev) => ({ ...prev, [chatId]: "" }));
    }
    try {
      await fetch(`${serverUrl.replace(/\/+$/, "")}/api/abort`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ chatId: chatId || "" }),
      });
    } catch {
      // ignorieren
    }
  }

  // Native Spracherkennung (Diktieren) — transkribiert ins Eingabefeld.
  // Der Text bleibt stehen und editierbar; der Nutzer schickt manuell mit ➤ ab.
  useSpeechRecognitionEvent("start", () => {
    setListening(true);
    finalSegmentsRef.current = "";
    dictationBaseRef.current = inputRef.current.trim(); // schon Getipptes behalten
  });
  useSpeechRecognitionEvent("result", (event) => {
    // Laeuft kein Diktat (z. B. Events des Sprachmodus), nichts ins Feld schreiben.
    if (!dictationActiveRef.current) return;
    // event.results sind Alternativen (maxAlternatives) — results[0] ist die beste.
    const transcript = (event.results[0]?.transcript ?? "").trim();
    const base = dictationBaseRef.current;
    if (event.isFinal) {
      // iOS 18 liefert Finals segmentweise (mit prependetem Leerzeichen ab dem
      // 2. Segment), Android ebenso → in beiden Fällen anhängen statt überschreiben.
      finalSegmentsRef.current = finalSegmentsRef.current
        ? `${finalSegmentsRef.current} ${transcript}`
        : transcript;
      setInput([base, finalSegmentsRef.current].filter(Boolean).join(" "));
    } else {
      // Interim live anzeigen: bisherige finale Segmente + aktuelles Partial
      const interim = [finalSegmentsRef.current, transcript].filter(Boolean).join(" ");
      setInput([base, interim].filter(Boolean).join(" "));
    }
  });
  useSpeechRecognitionEvent("end", () => {
    // Nachzuegler-`end` der vorherigen Session (kein eigenes stop(), < 800 ms
    // nach dem neuen start): nicht als Ende des laufenden Diktats werten.
    if (Date.now() - dictationStartedAtRef.current < 800 && dictationActiveRef.current) return;
    setListening(false);
    const base = dictationBaseRef.current;
    const text = [base, finalSegmentsRef.current].filter(Boolean).join(" ").trim();
    // Text bleibt im Eingabefeld – Nutzer kann korrigieren und dann ➤ drücken
    if (text) setInput(text);
    finalSegmentsRef.current = "";
    dictationBaseRef.current = "";
    // iOS beendet Dauer-Erkennung nach ~60 s auch OHNE error (nur `end`).
    // Laeuft das Diktat noch: weiterhoeren statt still zu bleiben.
    if (dictationActiveRef.current) {
      scheduleDictationRestart();
      return;
    }
    // Session zu Ende, Nutzer will nicht mehr diktieren: Flag loeschen, damit ein
    // spaeteres 209/216 aus einer FREMDEN Session (Sprachmodus) kein Diktat
    // startet -> zwei Mikros.
    dictationActiveRef.current = false;
    // Hier endet das Diktat zuverlaessig (egal ob stop(), Fehler oder Abbruch:
    // iOS schickt danach immer `end`). Session freigeben, damit Musik weiterlaeuft.
    // ABER nur fuer UNSERE Diktat-Session: dieser Handler empfaengt auch die
    // `end`-Events des Sprachmodus (eigene Session) — dort darf die Session NICHT
    // abgeschaltet werden, sonst reisst dem Sprachmodus Mikro/TTS ab.
    // dictationEndsRef wird ausschliesslich beim von uns eingeleiteten Ende gesetzt
    // (Mikro-Stop / Fehler-Ende) — ein fremdes `end` laesst es unberuehrt.
    if (dictationEndsRef.current) {
      dictationEndsRef.current = false;
      // Nicht abwuergen, wenn gerade gesprochen wird — expo-audio-Player ODER der
      // expo-speech-Fallback (siehe speakReply) — und nicht, solange der Sprachmodus
      // offen ist: er fuehrt die Session selbst (sonst reisst ihm setActive(false)
      // Mikro/TTS ab). setActive(false) schneidet laufende Wiedergabe ab.
      if (!player.playing && !voiceOpenRef.current) {
        // Nach dem await kann bereits eine NEUE Diktat-Session oder der Sprachmodus
        // laufen -> dann nicht mehr abschalten (sonst ist das Mikro stumm bzw. der
        // Sprachmodus verliert die Session).
        const releaseIfStillIdle = () => {
          if (dictationActiveRef.current || voiceOpenRef.current) return;
          releaseDictationAudioSession();
        };
        Speech.isSpeakingAsync()
          .then((speaking) => { if (!speaking) releaseIfStillIdle(); })
          .catch(releaseIfStillIdle); // Status unklar -> Musik geht vor
      }
    }
  });
  useSpeechRecognitionEvent("error", (event) => {
    const base = dictationBaseRef.current;
    const recognized = finalSegmentsRef.current;
    // 209/216/1100/1101/1107 & Co.: iOS hat die Session beendet (Limit ~60 s,
    // Teardown nach stop(), alte Instanz noch aktiv). Das ist KEIN Fehler und
    // gehoert nicht als NSError-Text ins Eingabefeld.
    const msg = speechErrorText(event);
    if (msg === null) {
      const text = [base, recognized].filter(Boolean).join(" ").trim();
      if (text) setInput(text);
      dictationBaseRef.current = text;
      finalSegmentsRef.current = "";
      // Laeuft das Diktat noch: nach dem Teardown automatisch weiterhoeren,
      // damit lange Saetze nicht am 60-s-Limit abreissen.
      if (dictationActiveRef.current && dictationRestartsRef.current < 3) {
        scheduleDictationRestart();
        return;
      }
      setListening(false);
      dictationActiveRef.current = false;
      // Diktat endgueltig vorbei (Deckel erreicht): das folgende `end` darf die
      // Audio-Session freigeben.
      dictationEndsRef.current = true;
      return;
    }
    setListening(false);
    dictationActiveRef.current = false;
    dictationEndsRef.current = true; // echtes Fehler-Ende -> `end` gibt die Session frei
    // Erkannte Finals behalten, Meldung anhängen statt Feldinhalt ersetzen
    const text = [base, recognized].filter(Boolean).join(" ");
    setInput(text ? `${text}\nSpracherkennung: ${msg}` : `Spracherkennung: ${msg}`);
    finalSegmentsRef.current = "";
    dictationBaseRef.current = "";
  });

  /** Session starten (ohne Permission-Abfrage) — auch fuer Auto-Neustarts. */
  function startDictationSession() {
    if (dictationRestartTimerRef.current) { clearTimeout(dictationRestartTimerRef.current); dictationRestartTimerRef.current = null; }
    dictationStartedAtRef.current = Date.now();
    // Neue Session = nichts freizugeben: ein evtl. haengengebliebenes Flag einer
    // alten Session darf ein spaeteres fremdes `end` nicht als unseres ausgeben.
    dictationEndsRef.current = false;
    ExpoSpeechRecognitionModule.start({
      lang: SPEECH_LANG,
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      iosTaskHint: "dictation",
      // Ohne mixWithOthers setzt der Erkenner playAndRecord NICHT mischbar und
      // aktiviert die Session -> fremde Musik (Spotify) stoppt beim Diktieren.
      iosCategory: {
        category: "playAndRecord",
        categoryOptions: ["mixWithOthers", "defaultToSpeaker", "allowBluetooth"],
        mode: "measurement",
      },
    });
  }

  /**
   * iOS-Audio-Session freigeben, sobald das Diktat wirklich zu Ende ist.
   * Ohne setActive(false) bleibt die playAndRecord-Session aktiv und fremde
   * Musik (Spotify/Apple Music) bleibt stumm/gestoppt.
   * Hinweis: setAudioSessionActiveIOS() liefert KEIN Promise (Deklaration
   * `: void`, Swift-Function ohne Rueckgabe) -> try/catch statt .catch().
   */
  function releaseDictationAudioSession() {
    try {
      ExpoSpeechRecognitionModule.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
    } catch {
      // nicht kritisch (z. B. Session war schon inaktiv)
    }
  }

  /** Auto-Neustart mit Deckel (max. 3 pro Diktat), verzoegert um das iOS-Teardown. */
  function scheduleDictationRestart() {
    if (!dictationActiveRef.current || dictationRestartsRef.current >= 3) return;
    dictationRestartsRef.current += 1;
    if (dictationRestartTimerRef.current) clearTimeout(dictationRestartTimerRef.current);
    dictationRestartTimerRef.current = setTimeout(() => {
      dictationRestartTimerRef.current = null;
      if (!dictationActiveRef.current) return;
      try {
        startDictationSession();
      } catch {
        setListening(false);
        dictationActiveRef.current = false;
      }
    }, SPEECH_RESTART_MS);
  }

  async function startDictation() {
    // Laufenden Neustart-Timer abraeumen, sonst startet er in diese Session hinein.
    if (dictationRestartTimerRef.current) { clearTimeout(dictationRestartTimerRef.current); dictationRestartTimerRef.current = null; }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      const base = inputRef.current.trim();
      setInput(base ? `${base}\nBitte Mikrofon & Spracherkennung in den Einstellungen erlauben.` : "Bitte Mikrofon & Spracherkennung in den Einstellungen erlauben.");
      return;
    }
    dictationActiveRef.current = true;
    dictationRestartsRef.current = 0;
    startDictationSession();
  }

  async function toggleMic() {
    if (listening) {
      dictationActiveRef.current = false;
      dictationEndsRef.current = true; // eigenes stop() -> `end` gibt die Session frei
      if (dictationRestartTimerRef.current) { clearTimeout(dictationRestartTimerRef.current); dictationRestartTimerRef.current = null; }
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    try {
      await startDictation();
    } catch (e) {
      setListening(false);
      dictationActiveRef.current = false;
      const base = inputRef.current.trim();
      const msg = `Spracherkennung konnte nicht gestartet werden: ${e instanceof Error ? e.message : String(e)}`;
      setInput(base ? `${base}\n${msg}` : msg);
    }
  }

  async function loadTasks() {
    tasksAbortRef.current?.abort(); // vorherigen Poll abbrechen (kein konkurrierendes setTaskList)
    const ctrl = new AbortController();
    tasksAbortRef.current = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/tasks`, {
        headers: authHeaders(),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTaskList(Array.isArray(data.tasks) ? data.tasks : []);
      setScheduleList(Array.isArray(data.schedules) ? data.schedules : []);
    } catch {
      // Server nicht erreichbar – ignorieren
    } finally {
      clearTimeout(timer);
      if (tasksAbortRef.current === ctrl) tasksAbortRef.current = null;
    }
  }

  async function addTask() {
    const message = taskInput.trim();
    if (!message) return;
    setTaskInput("");
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/task`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ message }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      loadTasks();
    } catch {
      setTaskInput(message); // Eingabe wiederherstellen – nichts verlieren
    }
  }

  async function addSchedule() {
    const message = schedInput.trim();
    if (!message) return;
    const cron =
      schedPreset === "custom"
        ? schedCustomCron.trim()
        : presetCron(schedPreset, { time: schedTime, day: schedDay, dayOfMonth: Number(schedDom) || 1 });
    if (!cron) {
      Alert.alert("Zeitplan fehlerhaft", "Bitte einen gültigen Cron-Ausdruck angeben (5 Felder: Minute Stunde Tag Monat Wochentag).");
      return;
    }
    if (schedPreset === "custom" && !/^(\S+\s+){4}\S+$/.test(cron)) {
      Alert.alert("Zeitplan fehlerhaft", "Ungültiger Cron-Ausdruck — 5 Felder erwartet (Minute Stunde Tag Monat Wochentag).");
      return;
    }
    try {
      const res = await fetch(`${serverUrl.replace(/\/+$/, "")}/schedule`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ message, cron }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        Alert.alert("Zeitplan fehlerhaft", (err && err.error) || `HTTP ${res.status}`);
        return;
      }
      setSchedInput("");
      loadTasks();
    } catch {
      // Server nicht erreichbar – Eingabe stehen lassen
    }
  }

  async function deleteSchedule(id: string) {
    try {
      await fetch(`${serverUrl.replace(/\/+$/, "")}/schedule/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
    } catch {
      // ignorieren
    }
    loadTasks();
  }

  // Fehlgeschlagene KI-Antwort erneut anstoßen: gleiche Bubble wiederverwenden (kein Duplikat).
  function retryMessage(aiMsg: Msg) {
    const chat = chats.find((c) => c.id === activeChatId);
    if (!chat || busyChatIds.has(chat.id)) return;
    const idx = chat.messages.findIndex((m) => m.id === aiMsg.id);
    const userMsg = [...chat.messages.slice(0, idx)].reverse().find((m) => m.role === "user");
    if (!userMsg) return;
    // Bild-Generierung: nicht als Chat-Turn wiederholen, sondern Bild neu erzeugen.
    if (aiMsg.error?.type?.startsWith("Bild-Generierung")) {
      patchMsg(chat.id, aiMsg.id, (m) => ({ ...m, text: "Bild wird erstellt …", images: undefined, error: undefined }));
      regenerateImage(chat.id, aiMsg.id, userMsg.text.trim());
      return;
    }
    const text = userMsg.text.trim();
    // Reine Anhang-Nachrichten ("Bild"/"PDF"/"Datei") können ohne
    // die Base64-Anhänge nicht korrekt wiederholt werden → Retry unterdrücken.
    if (!text || /^(Bild|PDF|Datei)$/.test(text)) return;
    // Reply-Kontext wiederherstellen (wie in send()) und die Bubble vollständig zurücksetzen
    // (auch alte images/dil/permissions der vorherigen Antwort, sonst erscheinen sie erneut).
    const fullText = userMsg.replyTo
      ? `[Antwort auf: "${userMsg.replyTo.text.replace(/\n+/g, " ").trim().slice(0, 200)}"]\n${text}`
      : text;
    patchMsg(chat.id, aiMsg.id, (m) => ({ ...m, text: "", activity: [], images: undefined, dil: undefined, permissions: undefined, error: undefined }));
    markBusy(chat.id, true);
    setChatThinking(chat.id, "");
    abortedRef.current.delete(chat.id);
    // Resume-Anker setzen, damit ein abgebrochener Retry-Stream fortgesetzt werden kann.
    const clientMessageId = uid("m");
    streamStateRef.current[chat.id] = { turnId: "", lastSeq: 0, clientMessageId };
    persistStreamState(chat.id);
    streamChat(fullText, chat.id, aiMsg.id, [], [], undefined, clientMessageId).catch((e) => {
      const raw = e instanceof Error ? e.message : String(e);
      patchMsg(chat.id, aiMsg.id, (m) => ({ ...m, error: { type: classifyError(raw), retryable: isRetryable(raw) } }));
    }).finally(() => {
      markBusy(chat.id, false);
      setChatThinking(chat.id, "");
    });
  }

  // Selbst-Diagnose: eine Blase, die die Höhengrenze reißt, wird EINMAL an den
  // Server gemeldet (Log: /opt/kitty/logs/app-diag.log). Damit ist ohne Screenshot
  // nachweisbar, WELCHE Nachricht den weißen Riesenblock erzeugt.
  const diagSentRef = useRef<Set<string>>(new Set());
  function reportTooBig(m: Msg, height: number) {
    const chatId = activeChatId || "";
    const key = `${chatId}:${m.id}`;
    if (diagSentRef.current.has(key)) return;
    diagSentRef.current.add(key);
    const text = m.text || "";
    const payload = {
      chatId,
      msgId: m.id,
      role: m.role,
      height: Math.round(height),
      textLen: text.length,
      lineCount: text.split("\n").length,
      maxToken: Math.max(0, ...text.split(/\s+/).map((w) => w.length)),
      activity: (m.activity || []).length,
      permissions: (m.permissions || []).length,
      dil: Array.isArray(m.dil) ? m.dil.length : 0,
      images: (m.images || []).length,
      head: text.slice(0, 160),
    };
    fetch(`${serverUrl.replace(/\/+$/, "")}/api/diag`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    }).catch(() => {
      // Diagnose darf die UI nie stören
    });
  }

  function renderMessage({ item }: { item: Msg }) {
    const messages = activeChat?.messages || [];
    const isLast = messages.length > 0 && messages[messages.length - 1].id === item.id;
    return (
      <MessageBubble
        item={item}
        chatId={activeChat?.id}
        isLast={isLast}
        isBusy={isThisChatBusy}
        onReply={setReplyingTo}
        onRetry={retryMessage}
        onDilAction={(t) => void send(t)}
        onTooBig={reportTooBig}
        onPermission={(p, decision) => decidePermission(activeChat?.id || "", p.turnId, p.permissionId, decision)}
      />
    );
  }

  function renderChatItem({ item }: { item: Chat }) {
    // Defensiv: ein Chat ohne `messages` (z. B. halb geschriebener Speicherstand oder
    // ein Server-Chat, den eine ältere Version angelegt hat) darf die ganze Liste
    // nicht abschießen — genau das war der Verdacht für „alle Chats stürzen ab“.
    const msgs = Array.isArray(item.messages) ? item.messages : [];
    const last = msgs[msgs.length - 1];
    const preview = last
      ? String(last.text || "").replace(/\n/g, " ").slice(0, 80)
      : item.preview
        ? item.preview.replace(/\n/g, " ").slice(0, 80)
        : item.remote
          ? "Verlauf vom Server"
          : "Neue Unterhaltung";
    const isActive = item.id === activeChatId;
    // Status-Ampel: rot = arbeitet (busy), grün = fertig (hat Nachrichten), weiß = unbenutzt (leer)
    const isBusy = busyChatIds.has(item.id);
    const hasMessages = msgs.length > 0;
    const statusColor = isBusy ? colors.danger : hasMessages ? colors.success : "#ffffff";
    // Herkunft: WhatsApp / Terminal / anderes Gerät. Ohne Markierung sieht man nicht,
    // welcher Verlauf von wo kommt — und genau das war der Punkt.
    const srcBadge =
      item.source === "whatsapp"
        ? { text: "WhatsApp", color: "#25D366" }
        : item.source === "terminal"
          ? { text: "Terminal", color: "#8A8A8E" }
          : item.remote
            ? { text: "Server", color: colors.accent }
            : null;
    // Quellen-Name für die Metazeile (Badge gibt es nur für Nicht-App-Quellen).
    const srcLabel = srcBadge?.text ?? "App";
    const avatarIcon = item.source === "whatsapp" ? "logo-whatsapp" : item.source === "terminal" ? "terminal-outline" : "chatbubbles-outline";
    return (
      <Pressable
        onPress={() => openChat(item.id)}
        onLongPress={() => (item.readOnly ? undefined : setAssignChatId(item.id))}
        accessibilityLabel={`${item.title || "Chat"}${item.source && item.source !== "app" ? `, ${item.source === "whatsapp" ? "WhatsApp" : "Terminal"}-Verlauf` : ""}`}
        accessibilityHint={item.readOnly ? "Nur lesbar" : "Öffnet den Verlauf; lange drücken zum Verschieben in einen Ordner"}
        selected={isActive}
        style={[styles.chatItem, isActive && styles.chatItemActive]}
      >
        <View style={[styles.chatAvatar, item.source === "whatsapp" && { backgroundColor: "#E7F9EE" }, item.source === "terminal" && { backgroundColor: "#EFEFF2" }]}>
          <Ionicons name={avatarIcon as any} size={20} color={item.source === "whatsapp" ? "#128C4A" : item.source === "terminal" ? "#5D5D5D" : colors.accent} />
          <View style={[styles.chatStatusDot, { backgroundColor: statusColor }]} />
        </View>
        <View style={styles.chatInfo}>
          {/* Titel darf 2 Zeilen nutzen (viele Titel sind lang und waren vorher
              abgeschnitten identisch) — feste Blockhöhe verhindert Springen. */}
          <Text style={styles.chatTitle} numberOfLines={2} ellipsizeMode="tail">{item.title || "Chat"}</Text>
          {/* Eine Metazeile, die auch ohne langen Titel unterscheidbar macht:
              Quelle + relative Zeit. */}
          <View style={styles.chatMetaRow}>
            {srcBadge ? (
              <View style={[styles.srcBadge, { borderColor: srcBadge.color }]}>
                <Text style={[styles.srcBadgeText, { color: srcBadge.color }]}>{srcBadge.text}</Text>
              </View>
            ) : null}
            {item.readOnly ? <Ionicons name="lock-closed" size={10} color={colors.muted} /> : null}
            <Text style={styles.chatMeta} numberOfLines={1} ellipsizeMode="tail">{`${srcLabel} · ${relativeTime(item.updatedAt)}`}</Text>
          </View>
          <Text style={styles.chatPreview} numberOfLines={1} ellipsizeMode="tail">{preview}</Text>
        </View>
        <View style={styles.chatRight}>
          <View style={styles.chatRightRow}>
            {item.readOnly ? null : (
              <Pressable onPress={() => { setRenameChatId(item.id); setRenameInput(item.title); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Bearbeiten">
                <Ionicons name="pencil" size={13} color={colors.muted} />
              </Pressable>
            )}
            <Pressable onPress={() => (item.remote || item.readOnly ? deleteRemoteChat(item) : deleteChat(item.id))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Chat löschen">
              <Ionicons name="close" size={14} color={colors.danger} />
            </Pressable>
          </View>
        </View>
      </Pressable>
    );
  }

  function renderTask(task: Task) {
    const statusInfo: Record<string, { label: string; color: string }> = {
      pending: { label: "wartet", color: colors.muted },
      running: { label: "läuft…", color: colors.accent },
      done: { label: "fertig", color: colors.success },
      error: { label: "fehler", color: colors.danger },
    };
    const s = statusInfo[task.status] || statusInfo.pending;
    return (
      <View key={task.id} style={styles.taskCard}>
        <View style={styles.taskHeader}>
          <Text style={styles.taskMessage} numberOfLines={2}>{task.message}</Text>
          <View style={[styles.taskBadge, { backgroundColor: s.color }]}>
            <Text style={styles.taskBadgeText}>{s.label}</Text>
          </View>
        </View>
        {task.result ? (
          <Text style={styles.taskResult} numberOfLines={4}>{task.result}</Text>
        ) : null}
      </View>
    );
  }

  const sortedChats = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
  const folderScoped = folderFilter ? sortedChats.filter((c) => c.folderId === folderFilter) : sortedChats;
  // Server-Verläufe (andere Geräte, WhatsApp, Terminal) hinten dran; in einem Ordner
  // haben sie nichts zu suchen (sie gehören keinem Projektordner).
  // Ein Chat, den es lokal UND als Server-Huelle gibt, darf nur EINMAL in der Liste stehen:
  // vorher stand er doppelt (einmal mit Verlauf, einmal ohne) — ein Klick auf die
  // Huelle oeffnete dann scheinbar einen leeren Chat (gemessen im Web-Export, iPad).
  const lokalIds = new Set(folderScoped.map((c) => c.id));
  const nurServer = (folderFilter ? [] : remoteChats).filter((c) => !lokalIds.has(c.id));
  const mergedChats = [...folderScoped, ...nurServer].sort((a, b) => b.updatedAt - a.updatedAt);
  // Filter + Zaehler kommen aus lib.ts (getestet). Die Zähler stehen im Chip, damit
  // sofort sichtbar ist, wie viele Verläufe hinter welcher Ansicht liegen.
  const sourceCounts = chatSourceCounts(mergedChats);
  const filteredChats = filterChatsBySource(mergedChats, chatFilter);

  // Titel-/Vorschau-Suche ueber der Liste: Titel + letzte Nachricht, Gross-/Kleinschreibung egal.
  // Volltext ueber alle Nachrichten folgt in Welle 2 (Index + Treffer-Snippets).
  // Volltext-Index ueber Titel, Vorschau und Nachrichten (nur lokale Verlaeufe —
  // Server-Verlaeufe haben hier keinen Text, sie bleiben ueber /api/chats suchbar).
  const searchDocs = useMemo(
    () => buildIndex([...folderScoped, ...nurServer].map((c) => ({
      id: c.id,
      title: c.title,
      preview: c.preview,
      updatedAt: c.updatedAt,
      messages: c.messages,
    }))),
    [folderScoped, nurServer, folderFilter],
  );
  const searchedChats = (() => {
    const q = chatSearch.trim();
    if (!q) return filteredChats;
    const lower = q.toLowerCase();
    const fullText = matchingChatIds(searchDocs, q);
    return filteredChats.filter(
      (c) => ((c.title || "") + " " + (c.preview || "")).toLowerCase().includes(lower) || fullText.has(c.id),
    );
  })();

  // Tastatur oeffnen: die Liste selbst resized nicht (der Eingabebalken macht das),
  // deshalb bleibt die letzte Bubble sonst hinter der Tastatur. ChatGPT haelt sie
  // sichtbar — nur wenn man schon unten stand, nie beim Lesen alter Nachrichten.
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      if (!activeChatId) return;
      // Beim Öffnen (Stick-Modus) immer ans Ende — sonst nur, wenn man schon unten stand.
      if (!pilot.isSticking(activeChatId) && !pilot.isNearBottom(activeChatId)) return;
      pilot.jumpNow(activeChatId);
    });
    return () => sub.remove();
  }, [activeChatId]);
  // Server-Verlauf löschen: liegt nur auf dem Hetzner (anderes Gerät, WhatsApp-Bot,
  // Terminal-Historie). Immer mit Rückfrage, denn löschen ist endgültig — bei
  // Terminal-Sessions ist es echte pi-Historie.
  function deleteRemoteChat(chat: Chat) {
    Alert.alert(
      chat.source === "terminal" ? "Terminal-Verlauf löschen?" : "Server-Verlauf löschen?",
      chat.source === "terminal"
        ? `"${chat.title}" wird auf dem Server gelöscht (pi-Historie ist danach weg).`
        : `"${chat.title}" wird auf dem Server gelöscht.`,
      [
        { text: "Abbrechen", style: "cancel" },
        {
          text: "Löschen",
          style: "destructive",
          onPress: async () => {
            const base = serverUrl.replace(/\/+$/, "");
            const url = `${base}/api/session/${encodeURIComponent(chat.id)}`;
            try {
              let r = await fetch(url, { method: "DELETE", headers: authHeaders() });
              if (r.status === 409) {
                // Laufender Chat: erst abbrechen, dann erneut versuchen.
                await fetch(`${base}/api/abort`, {
                  method: "POST",
                  headers: authHeaders(),
                  body: JSON.stringify({ chatId: chat.id }),
                }).catch(() => {});
                r = await fetch(url, { method: "DELETE", headers: authHeaders() });
              }
              if (!r.ok) {
                const d = await r.json().catch(() => ({} as any));
                Alert.alert("Löschen fehlgeschlagen", String(d?.error || `HTTP ${r.status}`));
                return;
              }
              setRemoteChats((cs) => cs.filter((c) => c.id !== chat.id));
              if (activeChatId === chat.id) setActiveChatId(null);
            } catch (e: any) {
              Alert.alert("Löschen fehlgeschlagen", String(e?.message || e));
            }
          },
        },
      ],
    );
  }

  function renderMetaList(list: { id: string; name: string; description?: string; cron?: string }[], title: string) {
    if (list.length === 0) {
      return (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Keine {title}</Text>
          <Text style={styles.emptyText}>Auf dem Server sind aktuell keine {title} verfügbar.</Text>
        </View>
      );
    }
    return (
      <View style={styles.metaList}>
        {list.map((m) => (
          <View key={m.id} style={styles.metaCard}>
            <Text style={styles.metaName}>{m.name}</Text>
            {m.description ? <Text style={styles.metaDesc} numberOfLines={3}>{m.description}</Text> : null}
            {m.cron ? <Text style={styles.metaCron}>{cronLabel(m.cron)}</Text> : null}
          </View>
        ))}
      </View>
    );
  }

  // Grün darf nur eins heißen: der Connector hat auf initialize + tools/list geantwortet.
  function connectorStatusLabel(c: Connector): string {
    if (c.status === "ok") {
      const tools = typeof c.tools === "number" ? ` · ${c.tools} Tools` : "";
      return `verbunden${tools}${c.server ? ` · ${c.server}` : ""}`;
    }
    if (c.status === "disabled") return "deaktiviert (mcp.json)";
    if (c.status === "timeout") return `keine Antwort${c.detail ? `: ${c.detail}` : ""}`;
    if (c.status === "unknown" || c.status === undefined) return "Status unbekannt";
    return `nicht verbunden${c.detail ? `: ${c.detail}` : ""}`;
  }

  function connectorDotColor(c: Connector): string {
    if (c.status === "ok") return colors.success;
    if (c.status === "error") return colors.danger;
    if (c.status === "timeout") return colors.warning;
    return colors.muted;
  }

  function platformStatusLabel(p: ConnectedPlatform): string {
    if (p.status === "ok") return "verbunden";
    if (p.status === "warning") return "teilweise verbunden";
    if (p.status === "unknown" || p.status === undefined) return "ungeprüft";
    return "nicht verbunden";
  }

  function platformDotColor(p: ConnectedPlatform): string {
    if (p.status === "ok") return colors.success;
    if (p.status === "warning") return colors.warning;
    if (p.status === "unknown" || p.status === undefined) return colors.muted;
    return colors.danger;
  }

  function renderConnectors() {
    return (
      <View style={styles.connectorsWrap}>
        <Text style={styles.pluginsHint}>Verbundene Apps & Connectoren. Grün = geprüfter Handshake (initialize + tools/list), nicht bloß ein Eintrag in der Konfiguration.</Text>
        <Text style={styles.pluginsSectionTitle}>Verbundene Plattformen</Text>
        {meta.platforms.length === 0 ? (
          <Text style={styles.pluginsEmpty}>Status wird geladen …</Text>
        ) : (
          <View style={styles.metaList}>
            {meta.platforms.map((p) => {
              const backend = loginBackendFor(p.name);
              return (
                <View key={p.id} style={styles.metaCard}>
                  <View style={styles.metaCardHeader}>
                    <Text style={styles.metaName}>{p.name}</Text>
                    <View style={[styles.metaDot, { backgroundColor: platformDotColor(p) }]} />
                  </View>
                  <Text style={styles.metaStatus}>{platformStatusLabel(p)}</Text>
                  {p.detail ? <Text style={styles.metaDesc} numberOfLines={2}>{p.detail}</Text> : null}
                  {backend ? (
                    <Pressable
                      onPress={() => startLogin(backend, p.name)}
                      disabled={loginBusy}
                      style={styles.loginBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${p.name}: im Remote-Browser anmelden`}
                    >
                      <Ionicons name="log-in-outline" size={14} color={colors.accent} />
                      <Text style={styles.loginBtnText}>{p.status === "ok" ? "Neu anmelden" : "Anmelden"}</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
        <Text style={styles.pluginsSectionTitle}>Verfügbare Connectoren</Text>
        {meta.connectors.length === 0 ? (
          <Text style={styles.pluginsEmpty}>Keine MCP-Connectoren konfiguriert.</Text>
        ) : (
          <View style={styles.metaList}>
            {meta.connectors.map((c) => (
              <View key={c.id} style={styles.metaCard}>
                <View style={styles.metaCardHeader}>
                  <Text style={styles.metaName}>{c.name}</Text>
                  <View style={[styles.metaDot, { backgroundColor: connectorDotColor(c) }]} />
                </View>
                <Text style={styles.metaStatus}>{connectorStatusLabel(c)}</Text>
                {c.description ? <Text style={styles.metaDesc} numberOfLines={3}>{c.description}</Text> : null}
              </View>
            ))}
          </View>
        )}
        <Text style={styles.pluginsSectionTitle}>Eigene Connectors</Text>
        {connectorsList.length === 0 ? (
          <Text style={styles.pluginsEmpty}>Noch keine eigenen Connectors.</Text>
        ) : (
          <View style={styles.metaList}>
            {connectorsList.map((c) => (
              <View key={c.id} style={styles.metaCard}>
                <View style={styles.metaCardHeader}>
                  <Text style={styles.metaName}>{c.name}</Text>
                  <Pressable onPress={() => deleteConnector(c.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Connector löschen">
                    <Ionicons name="close" size={14} color={colors.danger} />
                  </Pressable>
                </View>
                {c.agent ? <Text style={styles.metaAgent}>Agent: {c.agent}</Text> : null}
                {c.description ? <Text style={styles.metaDesc} numberOfLines={3}>{c.description}</Text> : null}
              </View>
            ))}
          </View>
        )}
        <View style={styles.connectorForm}>
          <Text style={styles.pluginsSectionTitle}>Neuen Connector anlegen</Text>
          <TextInput
            style={styles.schedMessageInput}
            value={connectorForm.name}
            onChangeText={(t) => setConnectorForm((f) => ({ ...f, name: t }))}
            placeholder="Name (z. B. „Instagram-Connector“)"
            placeholderTextColor={colors.muted}
          />
          <TextInput
            style={styles.schedMessageInput}
            value={connectorForm.agent}
            onChangeText={(t) => setConnectorForm((f) => ({ ...f, agent: t }))}
            placeholder="Spezialisierter Agent (z. B. „instagram“)"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextInput
            style={styles.schedMessageInput}
            value={connectorForm.description}
            onChangeText={(t) => setConnectorForm((f) => ({ ...f, description: t }))}
            placeholder="Beschreibung (optional)"
            placeholderTextColor={colors.muted}
            multiline
          />
          <Pressable onPress={addConnector} disabled={!connectorForm.name.trim()} style={[styles.schedAddBtn, !connectorForm.name.trim() && styles.sendBtnDisabled]} accessibilityRole="button" accessibilityLabel="Connector anlegen">
            <View style={styles.chipRow}>
              <Ionicons name="add" size={15} color="#fff" />
              <Text style={styles.schedAddText}>Connector anlegen</Text>
            </View>
          </Pressable>
        </View>
      </View>
    );
  }

  function renderFolders() {
    if (folders.length === 0) {
      return (
        <View style={styles.foldersBar}>
          <Pressable onPress={() => openFolderModal("create")} style={styles.folderChip} accessibilityRole="button" accessibilityLabel="Neuer Ordner">
            <Ionicons name="folder-open-outline" size={14} color={colors.accent} />
            <Text style={styles.folderChipText}>Ordner anlegen</Text>
          </Pressable>
        </View>
      );
    }
    const ordered = [...folders].sort((a, b) => a.order - b.order);
    return (
      <View style={styles.foldersBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.foldersBarContent}>
          <Pressable onPress={() => setFolderFilter(null)} style={[styles.folderChip, folderFilter === null && styles.folderChipActive]} accessibilityRole="button" accessibilityLabel="Ordner-Filter aufheben">
            <Text style={[styles.folderChipText, folderFilter === null && styles.folderChipTextActive]}>Alle</Text>
          </Pressable>
          {ordered.map((f) => (
            <Pressable key={f.id} onPress={() => setFolderFilter(folderFilter === f.id ? null : f.id)} onLongPress={() => openFolderModal("edit", f.id)} style={[styles.folderChip, folderFilter === f.id && styles.folderChipActive]} accessibilityRole="button" accessibilityLabel={`Ordner ${f.name}`} accessibilityState={{ selected: folderFilter === f.id }}>
              <Text style={[styles.folderChipText, folderFilter === f.id && styles.folderChipTextActive]}>{f.parentId ? "↳ " : ""}{f.name}</Text>
            </Pressable>
          ))}
          <Pressable onPress={() => openFolderModal("create")} style={styles.folderChip} accessibilityRole="button" accessibilityLabel="Neu">
            <Ionicons name="add" size={14} color={colors.accent} />
            <Text style={styles.folderChipText}>Ordner</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  // Breite Geraete (iPad, Split-View, quer): Chatliste links, Unterhaltung rechts.
  // Vorher gab es nur entweder/oder — auf 1024 px stand entweder die Liste oder ein
  // einzelner Chat ueber die volle Breite.
  const breit = istBreitLayout(win.width);
  const splitBreite = splitListenBreite(win.width);
  const chatAnsicht = (chat: Chat) => (
    <>
            {/* Kein maintainVisibleContentPosition mehr: es hielt den Offset beim Nachrendern
                fest und arbeitete damit gegen das „ans Ende springen" (Befund 26.11.2026). */}
            <FlatList ref={listRef}
              onLayout={(e) => {
                const vp = e.nativeEvent.layout.height;
                viewportRef.current = vp;
                pilot.setViewport(chat.id, vp);
              }}
              data={listData}
              inverted
              // Web: refreshControl NICHT setzen — react-native-web rendert den RefreshControl
              // als Inhalt des ScrollView und die FlatList bleibt dann leer (gemessen 11.12.2026:
              // ohne Prop h=1144 mit Nachrichten, mit Prop h=0 ohne Kinder). Nativ unverändert.
              refreshControl={
                Platform.OS === "web" ? undefined : (
                  <PullToRefresh refreshing={refreshingChat} onRefresh={() => { void refreshActiveChat(); }} />
                )
              }
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"

              keyExtractor={(m) => m.id}
              ListFooterComponent={
                hiddenMessages > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${hiddenMessages} ältere Nachrichten laden`}
                    onPress={() => {
                      // Wie der Auto-Pfad: Höhe+Offset merken, sonst springt der gelesene
                      // Text um die Höhe der einsetzenden 60 Bubbles (Review Runde 3).
                      pilot.beginPrepend(chat.id);
                      setChatWindow((w) => nextManualWindow(w, chat.messages.length));
                    }}
                    style={styles.loadOlder}
                  >
                    <Text style={styles.loadOlderText}>
                      {hiddenMessages} ältere Nachrichten laden
                    </Text>
                  </Pressable>
                ) : null
              }
              renderItem={(p) => (
                <SichererBlock bereich="nachricht" kompakt resetKey={p.item.id}>
                  {renderMessage(p)}
                </SichererBlock>
              )}
              // Speicherspitzen beim Öffnen langer Verläufe begrenzen (Befund 23.11.2026:
              // Build 132 beendete sich beim Öffnen eines Verlaufs mit 114 Nachrichten,
              // 31 DIL-Blöcken und einer KaTeX-WebView ohne JS-Fehler — also nativ.
              // RN-Defaults rendern 10 + 10 pro Batch; hier bewusst kleiner, damit die
              // Charts/Formulare nicht alle gleichzeitig im Speicher landen.
              // Invertiert: die ersten 24 Eintraege sind die NEUESTEN — sie stehen sofort
              // unten, ohne dass gescrollt werden muss. Aeltere ruecken oben nach (unsichtbar).
              // Der Batch bleibt klein: Build 132 starb an zu vielen gleichzeitig
              // gerenderten DIL-WebViews, das ist nicht widerlegt.
              initialNumToRender={24}
              maxToRenderPerBatch={10}
              updateCellsBatchingPeriod={60}
              windowSize={11}
              style={styles.list}
              contentContainerStyle={styles.listContentInverted}
              // Cleaner Look (wie ChatGPT/Claude): der Balken blitzte bei jedem Öffnen auf,
              // weil der Initial-Sprung ihn einblendet — in der Unterhaltung stört er nur.
              showsVerticalScrollIndicator={false}
              onScroll={(e) => {
                const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
                // inverted: contentOffset.y = 0 ist das Ende. Der Pilot denkt in normalen
                // Listen-Koordinaten (0 = oben) — deshalb spiegeln, sonst meldet jede
                // Messung „unten" als „oben" und der Auto-Nachlade-Pfad feuert falsch.
                const max = Math.max(0, contentSize.height - layoutMeasurement.height);
                maxScrollRef.current = max;
                const logical = mirrorOffset(max, contentOffset.y);
                // Messwerte während eines Sprungs/Stick-Modus verwirft der Pilot selbst.
                pilot.onScroll(chat.id, {
                  offsetY: logical,
                  height: contentSize.height,
                  viewport: layoutMeasurement.height,
                });
                // Oben angekommen und NICHT im Stick-Modus? Dann den nächsten Verlaufsblock
                // nachladen, statt auf den Knopf zu warten. Der Stick-Guard ist Pflicht:
                // direkt nach pilot.open() steht die Liste bei offsetY≈0 (erster Sprung kommt
                // erst bei 0/120/500 ms) — ohne Guard lud das Öffnen selbst 1–2 Stufen nach,
                // genau die Speicherspitze aus Build 132 (Review HIGH, 27.11.).
                const nowMs = Date.now();
                if (
                  !pilot.isSticking(chat.id) &&
                  pilot.hasUserScrolled(chat.id) &&
                  shouldAutoLoadOlder({
                    offsetY: logical,
                    hidden: hiddenMessages,
                    now: nowMs,
                    last: autoOlderRef.current,
                    window: chatWindow,
                  })
                ) {
                  autoOlderRef.current = nowMs;
                  // beginPrepend merkt Höhe+Offset, damit der gelesene Text beim Einsetzen
                  // nicht springt (ScrollPilot.onContentSizeChange korrigiert).
                  pilot.beginPrepend(chat.id);
                  // Deckel: automatisch höchstens bis CHAT_WINDOW_MAX laden, nie zurück
                  // unter ein bereits größeres Fenster (Review HIGH, Runde 2). Alles
                  // darüber nur per Knopf — sonst zieht ein einziger Wisch den ganzen
                  // Verlauf in die FlatList (OOM-Risiko, Build-132-Klasse).
                  setChatWindow((w) => nextAutoWindow(w));
                }
              }}
              onScrollBeginDrag={() => {
                // Echte Geste = der Nutzer übernimmt: Stick-Modus aus und alle geplanten
                // Sprünge abbrechen (sonst reißt ein offener Timer zurück).
                pilot.drag(chat.id);
              }}
              onScrollEndDrag={() => {
                // Ohne Bewegung war es nur ein Antippen: der gemerkte Startwert darf danach
                // keine Layout-Änderung mehr als „gescrollt“ auslegen.
                pilot.endDrag(chat.id);
              }}
              onContentSizeChange={(_w, h) => {
                // Höhe geändert (Batch nachgerendert, Server-Verlauf, Bild/DIL-Layout):
                // der Pilot entscheidet kleben / 40-ms-Sprung / Prepend-Offset / nichts.
                // maxScrollRef mitfuehren: sonst rechnet die Offset-Uebersetzung der
                // invertierten Liste (mirrorOffset) mit einem veralteten Maximum, sobald
                // die Hoehe waechst (Nachladen, Bilder, DIL) — der Sprung landete daneben.
                maxScrollRef.current = Math.max(0, h - viewportRef.current);
                pilot.onContentSizeChange(chat.id, h);
                // Erstes Layout nach dem Öffnen = fertig gezeichnet: echte Millisekunden
                // melden (das alte scroll_settle-ms war ein fester 1,5-s-Timer und damit
                // als Latenz unbrauchbar).
                if (paintStartRef.current > 0 && !paintReportedRef.current.has(chat.id)) {
                  paintReportedRef.current.add(chat.id);
                  if (paintReportedRef.current.size > 500) paintReportedRef.current.clear();
                  const ms = Date.now() - paintStartRef.current;
                  paintStartRef.current = 0;
                  reportChatPaint(ms, visibleMessages.length, hiddenMessages);
                }
              }}
              scrollEventThrottle={32}
              ListEmptyComponent={
                <View style={styles.empty}>
                  <Text style={styles.emptyTitle}>Hallo</Text>
                  <Text style={styles.emptyText}>Wie kann ich dir heute helfen?</Text>
                  <View style={styles.suggestionRow}>
                    {["Fasse den Tag zusammen", "Recherchiere etwas für mich", "Schreibe mir eine Nachricht", "Erkläre mir ein Thema"].map((s) => (
                      <Pressable key={s} accessibilityRole="button" accessibilityLabel={`Vorschlag: ${s}`} onPress={() => send(s)} style={styles.suggestionChip}>
                        <Text style={styles.suggestionChipText}>{s}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              }
              // inverted: der Header steht visuell UNTEN — genau richtig fuer den
              // Denk-/Statusblock unter der letzten Nachricht.
              ListHeaderComponent={
                isThisChatBusy ? (
                  thisThinking ? (
                    <ThinkingBlock text={thisThinking} />
                  ) : (
                    <View style={styles.thinking}>
                      <ActivityIndicator color={colors.accent} size="small" />
                      {thisStatus.startsWith("kompaktiere Kontext") ? (
                        <CompactionBar />
                      ) : thisStatus === "pi denkt …" ? (
                        // Standard-Denkphase (lange Prefill-/Reasoning-Stille bei den
                        // Goeran-Modellen): tickende Sekunden statt statischem Text, damit
                        // klar ist, dass die App lebt und NICHT die Verbindung abgebrochen ist.
                        <ElapsedLabel style={styles.thinkingText} startedAt={thisTurnStartedAt} waitMs={thisTurnWaitMs} queued={thisTurnQueued} />
                      ) : thisStatus ? (
                        <RotatingShimmerText messages={[thisStatus]} intervalMs={2000} style={styles.thinkingText} />
                      ) : listening ? (
                        <ShimmerText style={styles.thinkingText} durationMs={1400}>höre zu …</ShimmerText>
                      ) : (
                        <ElapsedLabel style={styles.thinkingText} startedAt={thisTurnStartedAt} waitMs={thisTurnWaitMs} queued={thisTurnQueued} />
                      )}
                    </View>
                  )
                ) : null
              }
            />

            {folderSuggestion && folderSuggestion.chatId === activeChatId ? (
              <View style={styles.folderSuggestion}>
                <Ionicons name="folder-open-outline" size={16} color={colors.accent} />
                <Text style={styles.folderSuggestionText} numberOfLines={1}>In Ordner „{folderSuggestion.name}“ verschieben?</Text>
                <Pressable onPress={() => assignChatToFolder(folderSuggestion.chatId, folderSuggestion.folderId)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Vorschlag annehmen">
                  <Text style={styles.folderSuggestionYes}>Ja</Text>
                </Pressable>
                <Pressable onPress={() => setFolderSuggestion(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Schließen">
                  <Ionicons name="close" size={16} color={colors.muted} />
                </Pressable>
              </View>
            ) : null}

            {chat.readOnly ? (
              <View style={styles.readOnlyBar}>
                <Ionicons name="lock-closed-outline" size={14} color={colors.muted} />
                <Text style={styles.readOnlyText} numberOfLines={2}>
                  {chat.source === "terminal"
                    ? "Terminal-Verlauf — hier nur lesbar. Weiterschreiben im Terminal (pi --resume)."
                    : "WhatsApp-Verlauf — Antworten laufen über WhatsApp."}
                </Text>
                <Pressable onPress={() => forkReadOnlyChat(chat)} hitSlop={8} style={styles.readOnlyBtn} accessibilityRole="button" accessibilityLabel="Als eigenen Chat fortsetzen">
                  <Text style={styles.readOnlyBtnText}>Übernehmen</Text>
                </Pressable>
              </View>
            ) : null}

            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
              {replyingTo ? (
                <View style={styles.replyBar}>
                  <View style={styles.replyBarQuote}>
                    <Text style={styles.replyBarLabel}>Antwort auf:</Text>
                    <Text style={styles.replyBarText} numberOfLines={1}>
                      {replyingTo.text.replace(/\n+/g, " ").trim().slice(0, 120)}
                    </Text>
                  </View>
                  <Pressable onPress={() => setReplyingTo(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Antwort abbrechen">
                    <Ionicons name="close" size={16} color={colors.danger} />
                  </Pressable>
                </View>
              ) : null}
              {(pendingImages.length > 0 || pendingFiles.length > 0 || pendingDocuments.length > 0) && (
                <View style={styles.attachPreview}>
                  {pendingImages.map((im, i) => (
                    <View key={`img${i}`} style={styles.attachChipWrap}>
                      <Image source={{ uri: im.uri }} style={styles.attachThumb} resizeMode="cover" />
                    </View>
                  ))}
                  {pendingDocuments.map((d, i) => (
                    <View key={`doc${i}`} style={styles.attachChipWrap}>
                      <Ionicons name="document-text-outline" size={15} color={colors.accent} />
                      <Text style={styles.attachChip} numberOfLines={1}>{d.name}</Text>
                    </View>
                  ))}
                  {pendingFiles.map((f, i) => (
                    <View key={`file${i}`} style={styles.attachChipWrap}>
                      <Ionicons name="attach-outline" size={15} color={colors.accent} />
                      <Text style={styles.attachChip} numberOfLines={1}>{f.name}</Text>
                    </View>
                  ))}
                  <Pressable onPress={clearPendingAttachments} hitSlop={8} accessibilityRole="button" accessibilityLabel="Anhänge entfernen">
                    <Ionicons name="close" size={16} color={colors.danger} />
                  </Pressable>
                </View>
              )}
              <Modal
                visible={attachOpen}
                transparent
                animationType="fade"
                onDismiss={runPendingAttachAction}
                onRequestClose={() => setAttachOpen(false)}
              >
                <Pressable style={styles.sheetBackdrop} onPress={() => setAttachOpen(false)} accessibilityRole="button" accessibilityLabel="Anhang-Menü schließen">
                  <Pressable style={styles.attachSheet} onPress={() => {}} >
                    <View style={styles.attachSheetHandle} />
                    <Text style={styles.attachSheetTitle}>Anhang hinzufügen</Text>
                    <View style={styles.attachSheetRow}>
                      <Pressable onPress={() => presentAfterSheet(() => { void pickImage(); })} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Bilder">
                        <View style={styles.attachSheetIcon}><Ionicons name="image-outline" size={22} color={colors.accent} /></View>
                        <Text style={styles.attachSheetLabel}>Bilder</Text>
                      </Pressable>
                      <Pressable onPress={() => presentAfterSheet(() => { void pickCameraImage(); })} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Kamera">
                        <View style={styles.attachSheetIcon}><Ionicons name="camera-outline" size={22} color={colors.accent} /></View>
                        <Text style={styles.attachSheetLabel}>Kamera</Text>
                      </Pressable>
                      <Pressable onPress={() => presentAfterSheet(() => { void pickFile(); })} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Datei">
                        <View style={styles.attachSheetIcon}><Ionicons name="attach-outline" size={22} color={colors.accent} /></View>
                        <Text style={styles.attachSheetLabel}>Datei</Text>
                      </Pressable>
                      <Pressable onPress={() => presentAfterSheet(() => { void generateImageInChat(); })} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Bild erstellen">
                        <View style={styles.attachSheetIcon}><Ionicons name="color-palette-outline" size={22} color={colors.accent} /></View>
                        <Text style={styles.attachSheetLabel}>Bild erstellen</Text>
                      </Pressable>
                    </View>
                    <Pressable onPress={() => setAttachOpen(false)} style={styles.attachSheetCancel} accessibilityRole="button" accessibilityLabel="Abbrechen">
                      <Text style={styles.attachSheetCancelText}>Abbrechen</Text>
                    </Pressable>
                  </Pressable>
                </Pressable>
              </Modal>
              <View style={styles.counterRow}>
                <CharacterCounter value={input} />
              </View>
              <View style={styles.inputBar}>
                {isThisChatBusy ? (
                  <Pressable onPress={() => abort(activeChatId || undefined)} style={[styles.micBtn, styles.stopBtn]} accessibilityLabel="Antwort stoppen">
                    <Ionicons name="stop" size={16} color="#ffffff" />
                  </Pressable>
                ) : (
                  <Animated.View style={{ transform: [{ scale: micPulse }] }}>
                    <Pressable onPress={toggleMic} style={[styles.micBtn, listening && styles.micBtnActive]} accessibilityLabel={listening ? "Diktat beenden" : "Diktieren"}>
                      <Ionicons name="mic" size={18} color={listening ? "#ffffff" : colors.text} />
                    </Pressable>
                  </Animated.View>
                )}
                {/* Sprachmodus (Sprache-zu-Sprache): antippen -> zuhoeren -> Antwort wird
                    gesprochen -> Mikro geht wieder auf. Sitzt bewusst NEBEN dem Diktat-Mikrofon. */}
                <Pressable
                  onPress={() => { haptic("light"); setVoiceOpen(true); }}
                  style={[styles.micBtn, voiceOpen && styles.micBtnActive]}
                  accessibilityLabel="Sprachmodus: Sprache zu Sprache"
                >
                  <Ionicons name="radio-outline" size={18} color={voiceOpen ? "#ffffff" : colors.accent} />
                </Pressable>
                <Pressable onPress={() => setAttachOpen((o) => !o)} style={styles.micBtn} accessibilityLabel={attachOpen ? "Anhang-Menü schließen" : "Anhang hinzufügen"}>
                  <Ionicons name={attachOpen ? "close" : "add"} size={22} color={colors.accent} />
                </Pressable>
                <TextInput
                  style={styles.input}
                  value={input}
                  onChangeText={setInput}
                  placeholder="Nachricht an KittyAI …"
                  placeholderTextColor={colors.muted}
                  multiline
                  textAlignVertical="top"
                  autoCapitalize="sentences"
                  autoCorrect
                  spellCheck
                  scrollEnabled
                  onSubmitEditing={() => send()}
                  // ChatGPT-Verhalten: Return SENDET (statt Zeilenumbruch einzufügen),
                  // Tastatur bleibt offen. Zeilenumbruch weiter über die Grow-Höhe (max 120pt).
                  submitBehavior="submit"
                  returnKeyType="send"
                  accessibilityLabel="Nachricht an KittyAI"
                />
                <Animated.View style={{ transform: [{ scale: sendScale }] }}>
                  <Pressable
                    onPress={() => send()}
                    accessibilityLabel="Nachricht senden"
                    onPressIn={() => Animated.spring(sendScale, { toValue: 0.88, useNativeDriver: true, friction: 6 }).start()}
                    onPressOut={() => Animated.spring(sendScale, { toValue: 1, useNativeDriver: true, friction: 6 }).start()}
                    disabled={isThisChatBusy || (!input.trim() && !pendingImages.length && !pendingFiles.length && !pendingDocuments.length)}
                    style={[styles.sendBtn, (isThisChatBusy || (!input.trim() && !pendingImages.length && !pendingFiles.length && !pendingDocuments.length)) && styles.sendBtnDisabled]}
                  >
                    <Ionicons name="arrow-up" size={20} color="#ffffff" />
                  </Pressable>
                </Animated.View>
              </View>
              <View style={styles.modelBar}>
                <Pressable onPress={() => setModelMenuOpen(true)} style={styles.modelBarChip} hitSlop={6} accessibilityRole="button" accessibilityLabel="Modell wählen">
                  <Ionicons name="hardware-chip-outline" size={13} color={colors.muted} />
                  <Text style={styles.modelBarText} numberOfLines={1}>{modelOptions().find((o) => o.key === activeModel)?.label ?? "FLASH"}</Text>
                  <Ionicons name="chevron-down" size={12} color={colors.muted} />
                </Pressable>
                {/* Auto-Modus (wie Claude Codes auto mode): an = Werkzeuge laufen ohne
                    Freigabe-Karten. Punkt + Farbe als Zustandsanzeige, Rest wie der
                    Modell-Chip — bewusst kein zusaetzliches Menue. */}
                <Pressable
                  onPress={() => void toggleAutoMode()}
                  style={[styles.modelBarChip, autoMode && styles.autoModeChipOn]}
                  hitSlop={6}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: autoMode }}
                  accessibilityLabel="Auto-Modus"
                  accessibilityHint="Werkzeuge ohne Freigabe-Karten ausführen"
                >
                  <View style={[styles.autoModeDot, autoMode && styles.autoModeDotOn]} />
                  <Text style={[styles.modelBarText, autoMode && styles.autoModeTextOn]}>Auto</Text>
                </Pressable>
              </View>
              <Text style={styles.disclaimer}>KittyAI kann Fehler machen — wichtige Informationen prüfen.</Text>
            </KeyboardAvoidingView>
    </>
  );
  const listenAnsicht = (
    <>
            {updateReady ? (
              <Pressable
                onPress={() => { void Updates.reloadAsync().catch(() => {}); }}
                style={styles.updateBar}
                accessibilityRole="button"
                accessibilityLabel="Update laden und App neu starten"
              >
                <Ionicons name="cloud-download-outline" size={15} color={colors.accent} />
                <Text style={styles.updateBarText}>Neue Version geladen — antippen zum Neustart</Text>
              </Pressable>
            ) : null}
            <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
              <SearchField value={chatSearch} onChangeText={setChatSearch} placeholder="Chats durchsuchen" />
            </View>
            {renderFolders()}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.srcFilterScroll} contentContainerStyle={styles.srcFilterRow}>
              {([["all", "Alle"], ["app", "Gerät"], ["server", "Server"], ["whatsapp", "WhatsApp"], ["terminal", "Terminal"]] as const).map(([k, label]) => (
                <Pressable key={k} onPress={() => { filterPickedRef.current = true; setChatFilter(k as ChatFilter); }} style={[styles.srcFilterChip, chatFilter === k && styles.srcFilterChipActive]} hitSlop={4} accessibilityRole="tab" accessibilityLabel={`${label} (${sourceCounts[k]} Chats)`} accessibilityState={{ selected: chatFilter === k }}>
                  <Text style={[styles.srcFilterText, chatFilter === k && styles.srcFilterTextActive]}>{`${label} ${sourceCounts[k]}`}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => syncServerChats()} style={styles.srcFilterChip} hitSlop={6} accessibilityRole="button" accessibilityLabel="Server-Chats neu laden">
                <Ionicons name="refresh" size={13} color={colors.muted} />
              </Pressable>
              {/* Werkzeug-Zeilen im Turn-Volltext ("· Werkzeug: bash") an/aus */}
              <Pressable
                onPress={() => setShowTurnToolLines((v) => !v)}
                style={[styles.srcFilterChip, showTurnToolLines && styles.srcFilterChipActive]}
                hitSlop={4}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: showTurnToolLines }}
                accessibilityLabel={showTurnToolLines ? "Werkzeug-Zeilen im Antworttext ausblenden" : "Werkzeug-Zeilen im Antworttext einblenden"}
              >
                <Text style={[styles.srcFilterText, showTurnToolLines && styles.srcFilterTextActive]}>· Werkzeug</Text>
              </Pressable>
            </ScrollView>
            <FlatList
              data={searchedChats}
              keyExtractor={(c) => c.id}
              renderItem={(p) => (
                <SichererBlock bereich="chatzeile" kompakt resetKey={p.item.id}>
                  {renderChatItem(p)}
                </SichererBlock>
              )}
              initialNumToRender={12}
              maxToRenderPerBatch={12}
              updateCellsBatchingPeriod={50}
              windowSize={7}
              removeClippedSubviews
              style={styles.list}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <View style={styles.empty}>
                  <Text style={styles.emptyTitle}>Noch keine Chats</Text>
                  <Text style={styles.emptyText}>
                    Starte deine erste Unterhaltung –{"\n"}tippe oben auf „Neu".
                  </Text>
                </View>
              }
            />
    </>
  );
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <VoiceMode
        visible={voiceOpen}
        serverUrl={serverUrl}
        authHeaders={authHeaders}
        busy={activeChatId ? busyChatIds.has(activeChatId) : false}
        colors={colors}
        onSend={(text: string, voice?: boolean) => { void send(text, voice); }}
        onInterrupt={() => { if (activeChatId) void abort(activeChatId); }}
        onClose={() => setVoiceOpen(false)}
      />

      <View style={styles.header}>
        {activeChatId && tab === "chats" ? (
          <Pressable onPress={() => openChat(null)} style={styles.backBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück">
            <Ionicons name="chevron-back" size={24} color={colors.accent} />
          </Pressable>
        ) : (
          <View style={styles.logo}>
            <Text style={styles.logoText}>K</Text>
          </View>
        )}
        <View style={styles.headerTitles}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {activeChatId && tab === "chats" ? activeChat?.title || "Chat" : "KittyAI"}
            </Text>
            {activeChatId && tab === "chats" && chatUsage && chatUsage.tokens > 0 ? (
              <Pressable onPress={() => { void refreshUsage(activeChatId, true); }} style={styles.usagePill} hitSlop={6} accessibilityRole="button" accessibilityLabel="Verbrauch dieses Chats, antippen zum Aktualisieren">
                <Text style={styles.usagePillText} numberOfLines={1}>
                  {fmtTokens(chatUsage.tokens)} · {fmtUsd(chatUsage.cost)}
                </Text>
              </Pressable>
            ) : null}
          </View>
          {activeChatId && tab === "chats" ? (
            <Text style={styles.usageSub} numberOfLines={1}>
              {balance && balance.ok && balance.total != null
                ? `DeepSeek-Guthaben ${fmtUsd(balance.total)}`
                : usageLoading ? "Verbrauch wird geladen …"
                  : balance && balance.error ? `Guthaben nicht abrufbar: ${balance.error}` : "DeepSeek-Guthaben nicht abrufbar"}
            </Text>
          ) : (
            <Text style={styles.usageSub} numberOfLines={1} onPress={() => { void refreshUsage(null, true); }}>
              {balance && balance.ok && balance.total != null
                ? `DeepSeek ${fmtUsd(balance.total)} übrig${totalUsage && totalUsage.byProvider && totalUsage.byProvider.deepseek ? ` · ${fmtUsd(totalUsage.byProvider.deepseek.cost)} verbraucht` : ""}`
                : usageLoading ? "Guthaben wird geladen …"
                  : balance && balance.error ? `Guthaben nicht abrufbar: ${balance.error}` : "Guthaben nicht abrufbar"}
            </Text>
          )}
        </View>
        <View style={styles.headerActions}>
          {activeChatId && tab === "chats" ? (
            <Pressable onPress={() => deleteChat(activeChatId)} style={styles.chip} hitSlop={6} accessibilityLabel="Chat löschen">
              <Ionicons name="trash-outline" size={16} color={colors.danger} />
            </Pressable>
          ) : (
            <Pressable onPress={() => newChat()} style={[styles.chip, styles.chipNew]} hitSlop={6} accessibilityLabel="Neuer Chat">
              <View style={styles.chipRow}>
                <Ionicons name="add" size={15} color="#fff" />
                <Text style={styles.chipNewText}>Neu</Text>
              </View>
            </Pressable>
          )}
          <Pressable onPress={() => setSpeak((s) => !s)} style={[styles.iconBtn, speak && styles.chipActive]} hitSlop={6} accessibilityLabel={speak ? "Antworten vorlesen: an" : "Antworten vorlesen: aus"}>
            <Ionicons name={speak ? "volume-high-outline" : "chatbubble-outline"} size={17} color={speak ? colors.accent : colors.text} />
          </Pressable>
        </View>
      </View>

      <TabsHeader
        items={[
          { key: "chats", label: "Chats", icon: "chatbubbles-outline" },
          { key: "plugins", label: "Plugins", icon: "grid-outline" },
          { key: "reha", label: "Reha", icon: "fitness-outline" },
        ]}
        value={tab === "plugins" ? "plugins" : tab === "reha" ? "reha" : "chats"}
        onChange={(k) => setTab(k)}
      />

      {tab === "reha" ? (
        <RehaTab serverUrl={serverUrl} authHeaders={authHeaders} />
      ) : tab === "chats" ? (
        breit ? (
          // Zwei Spalten: links bleibt die Liste sichtbar, rechts der offene Chat.
          <View style={styles.splitRow}>
            <View style={[styles.splitListe, { width: splitBreite }]}>{listenAnsicht}</View>
            <View style={styles.splitChat}>
              {activeChat ? (
                chatAnsicht(activeChat)
              ) : (
                <View style={styles.splitLeer}>
                  <Ionicons name="chatbubbles-outline" size={30} color={colors.muted} />
                  <Text style={styles.splitLeerText}>Chat links auswählen</Text>
                </View>
              )}
            </View>
          </View>
        ) : activeChat ? (
          chatAnsicht(activeChat)
        ) : (
          listenAnsicht
        )
      ) : (
        <>
          <View style={styles.pluginsSubTabs}>
            {PLUGIN_TABS.map((p) => (
              <Pressable key={p.key} accessibilityRole="tab" accessibilityLabel={p.label} accessibilityState={{ selected: pluginsTab === p.key }} onPress={() => setPluginsTab(p.key)} style={[styles.pluginsSubTab, pluginsTab === p.key && styles.pluginsSubTabActive]}>
                <Text style={[styles.pluginsSubTabText, pluginsTab === p.key && styles.pluginsSubTabTextActive]}>{p.label}</Text>
              </Pressable>
            ))}
          </View>
          {pluginsTab === "tasks" ? (
          <>
          <View style={styles.taskInputBar}>
            <TextInput
              style={styles.input}
              value={taskInput}
              onChangeText={setTaskInput}
              placeholder="Langzeit-Aufgabe an KittyAI …"
              placeholderTextColor={colors.muted}
              multiline
            />
            <Pressable onPress={addTask} disabled={!taskInput.trim()} style={[styles.sendBtn, !taskInput.trim() && styles.sendBtnDisabled]} accessibilityRole="button" accessibilityLabel="Aufgabe hinzufügen">
              <Ionicons name="arrow-up" size={20} color="#ffffff" />
            </Pressable>
          </View>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            <Text style={styles.taskHint}>
              Aufgaben laufen im Hintergrund auf dem Server. Du bekommst eine Push-Nachricht, wenn eine fertig ist.
            </Text>
            {taskList.length === 0 ? (
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>Noch keine Aufgaben</Text>
              </View>
            ) : (
              taskList.map(renderTask)
            )}

            <View style={styles.schedSection}>
              <Text style={styles.schedHeader}>Routinen (wiederkehrend)</Text>
              <TextInput
                style={styles.schedMessageInput}
                value={schedInput}
                onChangeText={setSchedInput}
                placeholder="Routine, z. B. „Fasse jeden Morgen meine Termine zusammen“"
                placeholderTextColor={colors.muted}
                multiline
              />
              <View style={styles.schedPresets}>
                {SCHEDULE_PRESETS.map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() => setSchedPreset(p.id)}
                    style={[styles.schedChip, schedPreset === p.id && styles.schedChipActive]}
                   accessibilityRole="button" accessibilityLabel={p.label} accessibilityState={{ selected: schedPreset === p.id }}>
                    <Text style={[styles.schedChipText, schedPreset === p.id && styles.schedChipTextActive]}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>
              {schedPreset !== "hourly" && schedPreset !== "custom" ? (
                <View style={styles.schedRow}>
                  <Text style={styles.schedLabel}>Uhrzeit</Text>
                  <TextInput
                    style={styles.schedField}
                    value={schedTime}
                    onChangeText={setSchedTime}
                    placeholder="09:00"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  {schedPreset === "weekly" ? (
                    <View style={styles.schedDays}>
                      {WEEKDAYS_DE.map((d, i) => (
                        <Pressable
                          key={d} accessibilityRole="button" accessibilityLabel={`Wochentag ${d}`} accessibilityState={{ selected: schedDay === i }}
                          onPress={() => setSchedDay(i)}
                          style={[styles.dayChip, schedDay === i && styles.dayChipActive]}
                        >
                          <Text style={[styles.dayChipText, schedDay === i && styles.dayChipTextActive]}>{d}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  {schedPreset === "monthly" ? (
                    <TextInput
                      style={styles.schedField}
                      value={schedDom}
                      onChangeText={setSchedDom}
                      placeholder="Tag"
                      keyboardType="number-pad"
                    />
                  ) : null}
                </View>
              ) : null}
              {schedPreset === "custom" ? (
                <TextInput
                  style={styles.schedField}
                  value={schedCustomCron}
                  onChangeText={setSchedCustomCron}
                  placeholder="Cron: Minute Stunde Tag Monat Wochentag (z. B. 30 7 * * *)"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              ) : null}
              <Pressable
                onPress={addSchedule}
                disabled={!schedInput.trim()}
                style={[styles.schedAddBtn, !schedInput.trim() && styles.sendBtnDisabled]}
               accessibilityRole="button" accessibilityLabel="Zeitplan">
                <View style={styles.chipRow}>
                  <Ionicons name="time-outline" size={15} color="#fff" />
                  <Text style={styles.schedAddText}>Routine anlegen</Text>
                </View>
              </Pressable>
              {scheduleList.length > 0 ? (
                <View style={styles.schedList}>
                  {scheduleList.map((s) => (
                    <View key={s.id} style={styles.schedCard}>
                      <View style={styles.schedCardText}>
                        <Text style={styles.schedCardLabel}>{cronLabel(s.cron)}</Text>
                        <Text style={styles.schedCardMsg} numberOfLines={2}>{s.message}</Text>
                      </View>
                      <Pressable onPress={() => deleteSchedule(s.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zeitplan löschen">
                        <Ionicons name="close" size={14} color={colors.danger} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </ScrollView>
          </>
          ) : (
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {pluginsTab === "connectors" ? renderConnectors() : pluginsTab === "skills" ? renderMetaList(meta.skills, "Skills") : pluginsTab === "agents" ? renderMetaList(meta.agents, "Agenten") : renderMetaList(meta.workflows, "Workflows")}
          </ScrollView>
          )}
        </>
      )}

      {/* Modell-Auswahl (Bottom-Sheet) */}
      <Modal visible={modelMenuOpen} transparent animationType="fade" onRequestClose={() => setModelMenuOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setModelMenuOpen(false)} accessibilityRole="button" accessibilityLabel="Modell-Menü schließen">
          <Pressable style={styles.attachSheet} onPress={() => {}} accessibilityElementsHidden>
            <View style={styles.attachSheetHandle} />
            <Text style={styles.attachSheetTitle}>Modell auswählen</Text>
            <ScrollView style={{ maxHeight: modelSheetMaxH }} showsVerticalScrollIndicator contentContainerStyle={styles.modelMenuContent}>
              {modelSectionsForSheet().map((sec) => (
                <View key={sec.title || "alle"}>
                  {sec.title ? <Text style={styles.modelGroupTitle}>{sec.title}</Text> : null}
                  {sec.items.map((o) => (
                    <Pressable
                      key={o.key}
                      disabled={!!o.deactivated}
                      onPress={() => { setActiveModel(o.key); setModelMenuOpen(false); }}
                      style={[styles.modelMenuItem, activeModel === o.key && styles.modelMenuItemActive]}
                      accessibilityRole="button" accessibilityLabel={`Modell ${o.label}`} accessibilityState={{ selected: activeModel === o.key }}>
                      <Text style={[styles.modelMenuItemText, activeModel === o.key && styles.modelMenuItemTextActive, o.deactivated && styles.modelMenuItemTextDeactivated]}>
                        {o.label}{o.deactivated ? "  ·  INAKTIV" : ""}
                      </Text>
                      {activeModel === o.key ? <Ionicons name="checkmark" size={18} color={colors.accent} /> : o.deactivated ? <Ionicons name="close-circle-outline" size={16} color={colors.muted} /> : null}
                    </Pressable>
                  ))}
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Chat umbenennen */}
      <Modal visible={!!renameChatId} transparent animationType="fade" onRequestClose={() => setRenameChatId(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Chat umbenennen</Text>
            <TextInput
              style={styles.urlInput}
              value={renameInput}
              onChangeText={setRenameInput}
              placeholder="Name (max. 22 Zeichen)"
              placeholderTextColor={colors.muted}
              autoFocus
              maxLength={MAX_TITLE_CHARS}
            />
            <View style={styles.modalButtons}>
              <Pressable onPress={() => setRenameChatId(null)} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Abbrechen"><Text style={styles.modalCancelText}>Abbrechen</Text></Pressable>
              <Pressable onPress={() => { if (renameChatId) patchChat(renameChatId, (c) => ({ ...c, titleManual: true, title: deriveTitle(renameInput) || c.title })); setRenameChatId(null); }} style={styles.modalSave} accessibilityRole="button" accessibilityLabel="Speichern"><Text style={styles.modalSaveText}>Speichern</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Ordner anlegen/bearbeiten */}
      <Modal visible={!!folderModal} transparent animationType="fade" onRequestClose={() => setFolderModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{folderModal?.mode === "create" ? (folderModal.parentId ? "Unterordner anlegen" : "Ordner anlegen") : "Ordner bearbeiten"}</Text>
            <TextInput
              style={styles.urlInput}
              value={folderInput}
              onChangeText={setFolderInput}
              placeholder="Name (max. 40 Zeichen)"
              placeholderTextColor={colors.muted}
              maxLength={MAX_FOLDER_NAME_CHARS}
            />
            <TextInput
              style={styles.urlInput}
              value={folderDescInput}
              onChangeText={setFolderDescInput}
              placeholder="Beschreibung (für die KI-Zuordnung)"
              placeholderTextColor={colors.muted}
              multiline
              maxLength={MAX_FOLDER_DESC_CHARS}
            />
            <View style={styles.modalButtons}>
              {folderModal?.mode === "edit" ? (
                <>
                  <Pressable onPress={() => openFolderModal("create", undefined, folderModal.folderId)} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Unterordner anlegen">
                    <Text style={styles.folderSubBtn}>↳ Unterordner</Text>
                  </Pressable>
                  <Pressable onPress={() => { if (folderModal.folderId) deleteFolder(folderModal.folderId); setFolderModal(null); }} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Löschen">
                    <Text style={styles.modalCancelText}>Löschen</Text>
                  </Pressable>
                </>
              ) : null}
              <Pressable onPress={() => setFolderModal(null)} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Abbrechen"><Text style={styles.modalCancelText}>Abbrechen</Text></Pressable>
              <Pressable onPress={submitFolder} style={styles.modalSave} accessibilityRole="button" accessibilityLabel="Speichern"><Text style={styles.modalSaveText}>Speichern</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Chat einem Ordner zuordnen */}
      <Modal visible={!!assignChatId} transparent animationType="fade" onRequestClose={() => setAssignChatId(null)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setAssignChatId(null)} accessibilityRole="button" accessibilityLabel="Ordner-Menü schließen">
          <Pressable style={styles.attachSheet} onPress={() => {}} accessibilityElementsHidden>
            <View style={styles.attachSheetHandle} />
            <Text style={styles.attachSheetTitle}>In Ordner verschieben</Text>
            <Pressable onPress={() => { if (assignChatId) assignChatToFolder(assignChatId, null); }} style={styles.modelMenuItem} accessibilityRole="button" accessibilityLabel="Aus Ordner entfernen">
              <Text style={styles.modelMenuItemText}>Kein Ordner</Text>
            </Pressable>
            {folders.map((f) => (
              <Pressable key={f.id} onPress={() => { if (assignChatId) assignChatToFolder(assignChatId, f.id); }} style={styles.modelMenuItem} accessibilityRole="button" accessibilityLabel={`In Ordner ${f.name} verschieben`}>
                <Text style={styles.modelMenuItemText}>{f.name}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
      {/* Login-Screen: Remote-Browser (noVNC) fuer Connectoren */}
      <LoginScreen
        visible={!!loginSessionState}
        title={loginSessionState ? `Anmelden: ${loginSessionState.title}` : ""}
        url={loginSessionState ? loginSessionState.url : null}
        busy={loginBusy}
        status={loginStatus}
        onFinish={finishLogin}
        onCancel={cancelLogin}
      />
      {/* Geräte-Kopplung — erscheint ohne gültiges Geräte-Token */}
      <Modal visible={pairGate} transparent animationType="fade" onRequestClose={() => { /* erst nach Kopplung */ }}>
        <View style={styles.pairBackdrop}>
          <View style={styles.pairCard}>
            <Text style={styles.pairTitle}>Mit Server koppeln</Text>
            <Text style={styles.pairHint}>
              Auf dem Server einen Code erzeugen und hier eingeben. Danach merkt sich dieses Gerät sein eigenes Token.
            </Text>
            {Platform.OS === "ios" ? (
              <View style={styles.appleWrap}>
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                  buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE}
                  cornerRadius={12}
                  style={styles.appleButton}
                  onPress={submitAppleLogin}
                />
                <Text style={styles.pairSwitchHint}>Oder Code vom Server eingeben:</Text>
              </View>
            ) : null}
            <TextInput
              style={styles.pairInput}
              value={pairName}
              onChangeText={setPairName}
              placeholder="Name des Geräts"
              placeholderTextColor="#7c8698"
              maxLength={40}
            />
            <TextInput
              style={styles.pairCodeInput}
              value={pairCode}
              onChangeText={(t) => setPairCode(t.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              placeholderTextColor="#7c8698"
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
            />
            {pairErr ? <Text style={styles.pairError}>{pairErr}</Text> : null}
            <Pressable style={styles.pairButton} onPress={submitPairCode} disabled={pairBusy} accessibilityRole="button" accessibilityLabel="Koppeln">
              <Text style={styles.pairButtonText}>{pairBusy ? "Koppeln …" : "Koppeln"}</Text>
            </Pressable>
            <Pressable onPress={() => setPairGate(false)} style={styles.pairSkip} accessibilityRole="button" accessibilityLabel="Später koppeln">
              <Text style={styles.pairSkipText}>Später</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  attRow: { flexDirection: "row", flexWrap: "wrap", marginTop: 6, gap: 6 },
  attThumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: "rgba(127,127,127,0.12)" },
  imgViewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.93)", justifyContent: "center", alignItems: "center" },
  imgViewerImg: { width: "100%", height: "82%" },
  imgViewerHint: { color: "#fff", opacity: 0.7, fontSize: 12, marginTop: 10 },
  attChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: "rgba(127,127,127,0.16)",
  },
  attChipText: { fontSize: 11, color: colors.muted, maxWidth: 200 },

  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  logo: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: { color: "#fff", fontWeight: "800", fontSize: 18 },
  backBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, marginLeft: 10 },
  headerTitle: { fontSize: 17, fontWeight: "700", color: colors.text },
  headerTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  usagePill: { flexShrink: 0, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.surface2 },
  usagePillText: { fontSize: 11, fontWeight: "600", color: colors.muted },
  usageSub: { fontSize: 11, color: colors.muted, marginTop: 1 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.success },
  headerSub: { fontSize: 12, color: colors.muted },
  headerActions: { flexDirection: "row", gap: 7 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.surface2 },
  chipActive: { backgroundColor: colors.accentSoft },
  chipNew: { backgroundColor: colors.accent },
  chipNewText: { fontSize: 13, color: "#fff", fontWeight: "600" },
  chipRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  modelChipText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 },
  tabs: { flexDirection: "row", backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, alignItems: "center", paddingVertical: 11 },
  tabActive: { borderBottomWidth: 2, borderBottomColor: colors.accent },
  tabText: { fontSize: 15, color: colors.muted },
  tabTextActive: { color: colors.accent, fontWeight: "700" },
  tabRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  list: { flex: 1 },
  // Breite Geraete: zwei Spalten (iPad 1024 px, Split-View, quer).
  splitRow: { flex: 1, flexDirection: "row" },
  splitListe: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  splitChat: { flex: 1 },
  splitLeer: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  splitLeerText: { color: colors.muted, fontSize: 13 },
  loadOlder: {
    alignSelf: "center",
    marginVertical: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
  },
  loadOlderText: { fontSize: 13, color: colors.muted, textAlign: "center" },
  listContent: { padding: 12, paddingBottom: 16 },
  // inverted-Liste: der Inhalt ist gespiegelt, deshalb liegt der Abstand unter der
  // letzten Nachricht hier oben (paddingTop) statt unten.
  listContentInverted: { padding: 12, paddingTop: 16 },
  // overflow:hidden ist der letzte Schutz: ein Kind mit zu großer intrinsischer Breite
  // (langer unbrechbarer String in einem Widget) darf nicht mehr aus der Blase malen.
  bubble: { maxWidth: "86%", padding: 12, borderRadius: 18, marginBottom: 8, overflow: "hidden" },
  // ChatGPT-Look: User rechts in hellgrauer Blase (oai-bg-user-message #0000000D), KI flach.
  userBubble: { alignSelf: "flex-end", backgroundColor: oaicolors.bgUserMessage },
  aiBubble: { backgroundColor: "transparent", borderBottomLeftRadius: 5 },
  aiBubbleRunning: { backgroundColor: "transparent" },
  aiBubbleDone: { backgroundColor: "transparent" },
  msgImage: { width: "100%", height: 260, borderRadius: 12, marginTop: 8, backgroundColor: "transparent" },
  imgFailedRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  imgFailedText: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
  tooBigRow: { flexDirection: "row", alignItems: "flex-start", gap: 6, marginTop: 6, marginBottom: 8, maxWidth: "86%", paddingHorizontal: 4 },
  msgActions: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 2, marginBottom: 10, paddingHorizontal: 6 },
  msgActionsUser: { alignSelf: "flex-end" },
  msgActionBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 3, paddingHorizontal: 2 },
  msgActionText: { color: colors.muted, fontSize: 12 },
  tooBigText: { flex: 1, color: colors.accent, fontSize: 12, lineHeight: 16 },
  userText: { color: colors.text, fontSize: 16, lineHeight: 22, fontFamily: uiFontFamily },
  aiText: { color: colors.text, fontSize: 17, lineHeight: 24, fontFamily: aiFontFamily },
  activityWrap: { gap: 6, marginTop: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  activitySummary: { color: colors.muted, fontSize: 12, fontWeight: "600", marginBottom: 2 },
  activityToggle: { paddingVertical: 4 },
  toolCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  toolCardErr: { borderColor: colors.danger, backgroundColor: "#fdf3f1" },
  toolCardHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  toolCardIcon: { fontSize: 14 },
  toolCardLabel: { color: colors.text, fontSize: 13, fontWeight: "600", flex: 1 },
  toolCardStatus: { fontSize: 13 },
  toolDot: { width: 8, height: 8, borderRadius: 4 },
  toolCardArgs: { color: colors.muted, fontSize: 11, fontFamily: monoFontFamily, marginTop: 1 },
  activityResult: { color: colors.muted, fontSize: 11, fontFamily: monoFontFamily, marginTop: 2, lineHeight: 16 },
  permissionWrap: { gap: 6, marginTop: 8 },
  permissionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  permissionHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  permissionTitle: { color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 },
  permissionDesc: { color: colors.muted, fontSize: 12, fontFamily: monoFontFamily, lineHeight: 17 },
  permissionActions: { flexDirection: "row", gap: 8, marginTop: 2 },
  permissionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  permissionAllow: { backgroundColor: colors.success },
  permissionDeny: { backgroundColor: colors.danger },
  permissionBtnDisabled: { opacity: 0.5 },
  permissionBtnText: { color: "#ffffff", fontSize: 13, fontWeight: "700" },
  permissionStatus: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  empty: { alignItems: "center", marginTop: 70, paddingHorizontal: 28 },
  emptyTitle: { fontSize: 22, fontWeight: "800", color: colors.text, textAlign: "center" },
  emptyText: { fontSize: 15, color: colors.muted, textAlign: "center", marginTop: 10, lineHeight: 22 },
  suggestionRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 20 },
  suggestionChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  suggestionChipText: { fontSize: 14, color: colors.text },
  thinking: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 4 },
  thinkingText: { color: colors.muted, fontSize: 13, flex: 1 },
  thinkingBlock: { backgroundColor: colors.surface2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  thinkingHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  thinkingScroll: { maxHeight: 220, marginTop: 8 },
  thinkingDetail: { color: colors.muted, fontSize: 13, lineHeight: 19, fontFamily: monoFontFamily },
  errorCard: { marginTop: 8, padding: 12, borderRadius: 12, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, gap: 8 },
  errorCardText: { color: colors.danger, fontSize: 13, fontWeight: "600" },
  errorCardTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  errorRetryBtn: { alignSelf: "flex-start", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.accent },
  errorRetryText: { color: "#ffffff", fontSize: 13, fontWeight: "700" },
  errorRetryRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  compactionWrap: { alignItems: "center", gap: 6, flex: 1 },
  compactionTrack: { width: "100%", height: 4, borderRadius: 2, backgroundColor: colors.border },
  compactionFill: { height: "100%", borderRadius: 2, backgroundColor: colors.accent },
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  taskInputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  taskHint: { fontSize: 13, color: colors.muted, lineHeight: 18, marginBottom: 4 },
  taskCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  taskHeader: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  taskMessage: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.text },
  taskBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  taskBadgeText: { color: "#ffffff", fontSize: 11, fontWeight: "700" },
  taskResult: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  schedSection: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, marginTop: 8, gap: 8 },
  schedHeader: { fontSize: 15, fontWeight: "700", color: colors.text },
  schedMessageInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.surface,
    minHeight: 44,
  },
  schedPresets: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  schedChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  schedChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  schedChipText: { fontSize: 12, color: colors.text },
  schedChipTextActive: { color: "#ffffff", fontWeight: "700" },
  schedRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  schedLabel: { fontSize: 13, color: colors.muted },
  schedField: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.surface2,
    minWidth: 72,
    textAlign: "center",
  },
  schedDays: { flexDirection: "row", gap: 4 },
  dayChip: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  dayChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  dayChipText: { fontSize: 12, color: colors.text },
  dayChipTextActive: { color: "#ffffff", fontWeight: "700" },
  schedAddBtn: { alignSelf: "flex-start", backgroundColor: colors.accent, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999 },
  schedAddText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  schedList: { gap: 6, marginTop: 4 },
  schedCard: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10 },
  schedCardText: { flex: 1 },
  schedCardLabel: { fontSize: 12, color: colors.accent, fontWeight: "700" },
  schedCardMsg: { fontSize: 14, color: colors.text, marginTop: 2 },
  chatItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 96,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chatItemActive: { borderColor: colors.accent },
  chatAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center", position: "relative" },
  chatStatusDot: { position: "absolute", top: -1, right: -1, width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: colors.surface },
  // Feste Blockhöhe = kein Layout-Sprung zwischen 1- und 2-zeiligen Titeln.
  chatInfo: { flex: 1, minHeight: 68, justifyContent: "center" },
  chatTitle: { fontSize: 15, fontWeight: "600", lineHeight: 19, color: colors.text },
  chatPreview: { fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 2 },
  chatTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  chatMetaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3, height: 16 },
  chatMeta: { fontSize: 11, lineHeight: 15, color: colors.muted, flexShrink: 1 },
  srcBadge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  srcBadgeText: { fontSize: 9, fontWeight: "700", letterSpacing: 0.3 },
  srcFilterRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingBottom: 8 },
  srcFilterScroll: { flexGrow: 0 },
  updateBar: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentSoft },
  updateBarText: { flex: 1, fontSize: 13, fontWeight: "600", color: colors.accent },
  srcFilterChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  srcFilterChipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  srcFilterText: { fontSize: 12, color: colors.muted, fontWeight: "600" },
  srcFilterTextActive: { color: colors.accent },
  readOnlyBar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface2 },
  readOnlyText: { flex: 1, fontSize: 12, color: colors.muted },
  readOnlyBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.accentSoft },
  readOnlyBtnText: { fontSize: 12, fontWeight: "700", color: colors.accent },
  chatRight: { alignItems: "flex-end", gap: 6 },
  chatTime: { fontSize: 11, color: colors.muted },
  micBtn: { width: 42, height: 42, borderRadius: 999, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  micBtnActive: { backgroundColor: colors.danger },
  attachPreview: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, padding: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  sheetBackdrop: { flex: 1, backgroundColor: "rgba(26,25,24,0.4)", justifyContent: "flex-end" },
  attachSheet: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, paddingBottom: 30, paddingHorizontal: 20 },
  attachSheetHandle: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 14 },
  attachSheetTitle: { fontSize: 13, fontWeight: "600", color: colors.muted, textAlign: "center", marginBottom: 18 },
  attachSheetRow: { flexDirection: "row", justifyContent: "space-around", flexWrap: "wrap", rowGap: 14, marginBottom: 18 },
  attachSheetItem: { alignItems: "center", gap: 8 },
  attachSheetIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  attachSheetLabel: { fontSize: 13, color: colors.text },
  attachSheetCancel: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14, alignItems: "center" },
  attachSheetCancelText: { fontSize: 16, color: colors.danger },
  attachChip: { color: colors.text, fontSize: 13, maxWidth: 200 },
  attachChipWrap: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, maxWidth: 220 },
  attachThumb: { width: 46, height: 46, borderRadius: 8 },
  replyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface2,
  },
  replyBarQuote: { flex: 1 },
  replyBarLabel: { fontSize: 11, color: colors.accent, fontWeight: "700" },
  replyBarText: { fontSize: 13, color: colors.muted, marginTop: 1 },
  replyQuote: {
    backgroundColor: "rgba(0,0,0,0.05)",
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  replyQuoteText: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
  stopBtn: { backgroundColor: colors.danger },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    borderWidth: 0,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface2,
  },
  counterRow: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", minHeight: 0 },
  sendBtn: { width: 42, height: 42, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  sendBtnDisabled: { backgroundColor: colors.muted },
  disclaimer: { textAlign: "center", color: colors.muted, fontSize: 11, paddingTop: 2, paddingBottom: 6 },
  modelBar: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingBottom: 4, backgroundColor: colors.surface },
  modelBarChip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: colors.border, alignSelf: "flex-start" },
  // Auto-Modus-Chip: gleiche Form wie der Modell-Chip, Farbe/Punkt zeigen den Zustand.
  autoModeChipOn: { borderColor: colors.accent, backgroundColor: "rgba(2,133,255,0.10)" },
  autoModeDot: { width: 7, height: 7, borderRadius: 999, backgroundColor: colors.border },
  autoModeDotOn: { backgroundColor: colors.accent },
  autoModeTextOn: { color: colors.accent },
  modelBarText: { fontSize: 11, fontWeight: "700", color: colors.muted, letterSpacing: 0.4 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(26,25,24,0.35)", justifyContent: "center", padding: 24 },
  modalCard: { backgroundColor: colors.surface, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: colors.border },
  modalTitle: { fontSize: 18, fontWeight: "700", color: colors.text },
  modalHint: { fontSize: 13, color: colors.muted, marginTop: 12, lineHeight: 18 },
  urlInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.surface2,
    marginTop: 6,
  },
  modalButtons: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 16 },
  modalCancel: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
  modalCancelText: { color: colors.muted, fontSize: 15 },
  folderSubBtn: { color: colors.accent, fontSize: 15, fontWeight: "600" },
  modalSave: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.accent },
  modalSaveText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },
  chatRightRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  // Ordner/Projekte
  foldersBar: { paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  foldersBarContent: { gap: 8, alignItems: "center" },
  folderChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  folderChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  folderChipText: { fontSize: 13, color: colors.text },
  folderChipTextActive: { color: "#ffffff", fontWeight: "700" },
  folderSuggestion: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.accentSoft },
  folderSuggestionText: { flex: 1, fontSize: 13, color: colors.text },
  folderSuggestionYes: { fontSize: 13, fontWeight: "700", color: colors.accent },
  // Plugins
  pluginsSubTabs: { flexDirection: "row", flexWrap: "wrap", gap: 6, padding: 10, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  pluginsSubTab: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border },
  pluginsSubTabActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  pluginsSubTabText: { fontSize: 13, color: colors.text },
  pluginsSubTabTextActive: { color: "#ffffff", fontWeight: "700" },
  pluginsHint: { fontSize: 13, color: colors.muted, lineHeight: 18, marginBottom: 12 },
  pluginsSectionTitle: { fontSize: 14, fontWeight: "700", color: colors.text, marginTop: 10, marginBottom: 6 },
  pluginsEmpty: { fontSize: 13, color: colors.muted, marginBottom: 6 },
  connectorsWrap: { gap: 4 },
  connectorForm: { marginTop: 8, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 },
  metaList: { gap: 8 },
  metaCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 4 },
  metaCardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  metaName: { fontSize: 15, fontWeight: "700", color: colors.text, flex: 1 },
  metaDesc: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  metaStatus: { fontSize: 12, color: colors.muted, marginTop: 2, lineHeight: 16 },
  metaCron: { fontSize: 12, color: colors.accent, fontWeight: "700" },
  metaAgent: { fontSize: 12, color: colors.accent },
  loginBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  loginBtnPressed: { opacity: 0.6 },
  loginBtnText: { fontSize: 12, fontWeight: "700", color: colors.accent },
  metaDot: { width: 9, height: 9, borderRadius: 5 },
  // Modell-Menü
  modelMenuContent: { paddingBottom: 6 },
  modelGroupTitle: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: colors.muted, textTransform: "uppercase", marginTop: 10, marginBottom: 2, paddingHorizontal: 6 },
  modelMenuItem: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13, paddingHorizontal: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  modelMenuItemActive: { backgroundColor: colors.accentSoft, borderRadius: 10, paddingHorizontal: 10 },
  modelMenuItemText: { fontSize: 15, color: colors.text },
  modelMenuItemTextActive: { color: colors.accent, fontWeight: "700" },
  // deaktiviert (z. B. Robotron via Laptop-Tunnel): sichtbar, aber ausgegraut
  modelMenuItemTextDeactivated: { color: colors.muted, opacity: 0.7 },
  // Geräte-Kopplung
  pairBackdrop: { flex: 1, backgroundColor: "rgba(6,8,12,0.92)", alignItems: "center", justifyContent: "center", paddingHorizontal: 22 },
  pairCard: { width: "100%", maxWidth: 420, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 20, gap: 10 },
  pairTitle: { fontSize: 19, fontWeight: "700", color: colors.text },
  pairHint: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  pairInput: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, color: colors.text, fontSize: 15 },
  pairCodeInput: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, color: colors.text, fontSize: 24, letterSpacing: 8, textAlign: "center" },
  appleWrap: { marginBottom: 10, gap: 8 },
  appleButton: { width: "100%", height: 48 },
  pairSwitchHint: { fontSize: 13, color: colors.muted, textAlign: "center" },
  pairError: { fontSize: 13, color: "#ff8a8a" },
  pairButton: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 13, alignItems: "center", marginTop: 4 },
  pairButtonText: { color: "#ffffff", fontWeight: "700", fontSize: 15 },
  pairSkip: { alignItems: "center", paddingVertical: 6 },
  pairSkipText: { color: colors.muted, fontSize: 13 },
});
