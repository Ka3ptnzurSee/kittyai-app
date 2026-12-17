/**
 * ui/MessageBubble.tsx — Nachrichtenblase + Tool-/Freigabe-/Aktivitaets-Karten.
 * Aus App.tsx herausgezogen (Sprint S8, 17.12.2026), damit App.tsx nur noch
 * Navigation und State haelt.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, Linking, Modal, PanResponder, Share, Text, TextStyle, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Speech from "expo-speech";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import { Dil, DilBereich, DilRichText } from "../Dil";
import { Markdown } from "../Markdown";
import { SichererBlock } from "../SichererBlock";
import { argSummary, breakLongLines, breakUnbreakable, toolMeta, shouldCollapseBubble, stripDilFences, normalizeBlankRuns, tooTall, BUBBLE_PREVIEW_PT, COLLAPSED_HINT, MAX_BUBBLE_PT, createOpenedRegistry, formatTurnDuration, sourceDomain, type PermissionRequest } from "../lib";
import { haptic, ShimmerText } from "../components";
import { useUiPrefs } from "./UiPrefs";
import { SPEECH_LANG, cleanForSpeech } from "../voice";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type UiActivity = { id: string; tool: string; status: "running" | "ok" | "error"; args?: unknown; result?: string };
export type UiMsg = { id: string; role: "user" | "assistant"; text: string; activity?: UiActivity[]; permissions?: PermissionRequest[]; images?: { uri: string }[]; attachments?: { kind: string; name: string; sizeKB?: number; url?: string; mime?: string }[]; replyTo?: { text: string }; error?: { type: string; retryable: boolean }; dil?: unknown[]; turnId?: string; incomplete?: boolean; /** Turn-Laufzeit aus dem done-Event (Sprint v04-rest). */ durationMs?: number; /** Quellen des done-Events (max. 8, nur http(s)). */ sources?: { url: string; title: string }[] };

type Activity = UiActivity;
type Msg = UiMsg;

const openedRegistry = createOpenedRegistry(AsyncStorage);

export function ToolCard({ a }: { a: Activity }) {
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
export function ActivityList({ activity }: { activity: Activity[] }) {
  // Werkzeug-Karten standardmaessig ZUGEKLAPPT (Wunsch 18.12.2026): die Kopfzeile
  // ("N Werkzeuge") bleibt sichtbar, Details erscheinen erst per Tipp. Vorher
  // standen lange Tool-Listen dauerhaft aufgeklappt zwischen den Antworten.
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
export function PermissionCard({ p, onDecision }: { p: PermissionRequest; onDecision?: (p: PermissionRequest, decision: "allow" | "deny") => void }) {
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
export function StreamingCursor() {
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
    <Animated.Text style={{ opacity, color: colors.accent, fontSize: 15, lineHeight: 22, fontWeight: "600" }}>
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
export function AttachThumb({ uri, label }: { uri: string; label?: string }) {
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

export function MessageImage({ uri }: { uri: string }) {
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


/** 12345 -> "12.345" (Zeichenzahl im Kürzungs-Hinweis lesbar). */
function fmtChars(n: number): string {
  return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function MessageBubble({
  item,
  showActivity = true,
  chatId,
  isLast,
  isBusy,
  onReply,
  onRetry,
  onPermission,
  onDilAction,
  onTooBig,
  onRegenerate,
  onEdit,
  onFeedback,
  onBranch,
}: {
  item: Msg;
  /** Einstellung "Werkzeug-Schritte anzeigen" (Sprint S10); false = Karten aus. */
  showActivity?: boolean;
  /** Nur für die Persistenz des Aufklapp-Zustands (pro Chat + Message-ID). */
  chatId?: string;
  isLast: boolean;
  isBusy: boolean;
  onReply: (m: Msg) => void;
  onRetry?: (m: Msg) => void;
  /** Antwort neu erzeugen (letzte KI-Nachricht). */
  onRegenerate?: (m: Msg) => void;
  /** Eigene Nachricht bearbeiten und neu abschicken. */
  onEdit?: (m: Msg) => void;
  /** Bewertung der Antwort (Gut/Schlecht), wird beim Server abgelegt. */
  onFeedback?: (m: Msg, value: "up" | "down") => void;
  /** Verlauf in einen neuen Chat verzweigen. */
  onBranch?: (m: Msg) => void;
  onPermission?: (p: PermissionRequest, decision: "allow" | "deny") => void;
  /** Follow-up aus einem DIL-Widget (invokeDILCallbackWithResult) → als neuer Turn senden. */
  onDilAction?: (text: string) => void;
  /** Blase hat die Höhengrenze überschritten → an den Server melden (Selbst-Diagnose). */
  onTooBig?: (m: Msg, height: number) => void;
}) {
  const isUser = item.role === "user";
  // Schriftgroesse (Einstellung fontSize) und Quellen-Schalter kommen aus den
  // Einstellungen; der Faktor wird auf die Nutzer-Blase angewendet (KI-Text
  // skaliert Markdown.tsx selbst).
  const { settings: uiPrefs, fontScale } = useUiPrefs();
  const userTextStyle = fontScale === 1
    ? styles.userText
    : [styles.userText, { fontSize: Math.round(15 * fontScale), lineHeight: Math.round(22 * fontScale) }];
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
  const [speaking, setSpeaking] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { try { Speech.stop(); } catch { /* egal */ } }, []);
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
  // Vorlesen: systemeigene Stimme (deutsch), zweiter Tipp stoppt. Kein Netz, keine
  // Kosten — wie ChatGPT "Vorlesen".
  function speakMessage() {
    if (speaking) {
      try { Speech.stop(); } catch { /* egal */ }
      setSpeaking(false);
      return;
    }
    const text = cleanForSpeech(item.text || "").trim();
    if (!text) return;
    setSpeaking(true);
    try {
      Speech.speak(text, {
        language: SPEECH_LANG,
        rate: uiPrefs.ttsSpeed, // Einstellung ttsSpeed (0.5 .. 2.0)
        onDone: () => setSpeaking(false),
        onStopped: () => setSpeaking(false),
        onError: () => setSpeaking(false),
      });
    } catch {
      setSpeaking(false);
    }
  }
  function giveFeedback(v: "up" | "down") {
    const next = feedback === v ? null : v;
    setFeedback(next);
    if (next && onFeedback) onFeedback(item, next);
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
        <Text selectable style={userTextStyle}>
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
          {/* Turn-Dauer aus dem done-Event: „3,4 s nachgedacht“ (nur wenn > 0 und
              der Denk-Block laut Einstellung sichtbar ist). */}
          {(item.durationMs || 0) > 0 && !isBusy && uiPrefs.showThinking ? (
            <Text style={styles.turnMeta}>{`${formatTurnDuration(item.durationMs || 0)} nachgedacht`}</Text>
          ) : null}
          {/* Quellen-Chips (Einstellung showSources): antippbar, oeffnen die URL. */}
          {uiPrefs.showSources && (item.sources || []).length > 0 ? (
            <View style={styles.sourceRow}>
              {(item.sources || []).map((s) => (
                <Pressable
                  key={s.url}
                  onPress={() => Linking.openURL(s.url).catch(() => {})}
                  style={styles.sourceChip}
                  accessibilityRole="link"
                  accessibilityLabel={`Quelle \u00f6ffnen: ${s.title || sourceDomain(s.url)}`}
                >
                  <Ionicons name="link-outline" size={11} color={colors.muted} />
                  <Text style={styles.sourceChipText} numberOfLines={1}>{sourceDomain(s.url)}</Text>
                </Pressable>
              ))}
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
      {showActivity && activity.length > 0 ? (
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
        {!isUser ? (
          <Pressable onPress={speakMessage} hitSlop={10} accessibilityLabel={speaking ? "Vorlesen stoppen" : "Antwort vorlesen"} style={styles.msgActionBtn}>
            <Ionicons name={speaking ? "stop-circle-outline" : "volume-high-outline"} size={13} color={speaking ? colors.accent : colors.muted} />
            <Text style={[styles.msgActionText, speaking && { color: colors.accent }]}>{speaking ? "Stopp" : "Vorlesen"}</Text>
          </Pressable>
        ) : null}
        {isUser && onEdit ? (
          <Pressable onPress={() => onEdit(item)} hitSlop={10} accessibilityLabel="Nachricht bearbeiten" style={styles.msgActionBtn}>
            <Ionicons name="create-outline" size={13} color={colors.muted} />
            <Text style={styles.msgActionText}>Bearbeiten</Text>
          </Pressable>
        ) : null}
        {!isUser ? (
          <Pressable onPress={() => giveFeedback("up")} hitSlop={10} accessibilityLabel="Antwort hilfreich" accessibilityState={{ selected: feedback === "up" }} style={styles.msgActionBtn}>
            <Ionicons name={feedback === "up" ? "thumbs-up" : "thumbs-up-outline"} size={13} color={feedback === "up" ? colors.success : colors.muted} />
          </Pressable>
        ) : null}
        {!isUser ? (
          <Pressable onPress={() => giveFeedback("down")} hitSlop={10} accessibilityLabel="Antwort nicht hilfreich" accessibilityState={{ selected: feedback === "down" }} style={styles.msgActionBtn}>
            <Ionicons name={feedback === "down" ? "thumbs-down" : "thumbs-down-outline"} size={13} color={feedback === "down" ? colors.danger : colors.muted} />
          </Pressable>
        ) : null}
        {!isUser && isLast && onRegenerate ? (
          <Pressable onPress={() => onRegenerate(item)} hitSlop={10} accessibilityLabel="Antwort neu generieren" style={styles.msgActionBtn}>
            <Ionicons name="refresh" size={13} color={colors.muted} />
            <Text style={styles.msgActionText}>Neu generieren</Text>
          </Pressable>
        ) : null}
        {!isUser && onBranch ? (
          <Pressable onPress={() => onBranch(item)} hitSlop={10} accessibilityLabel="In neuen Chat verzweigen" style={styles.msgActionBtn}>
            <Ionicons name="git-branch-outline" size={13} color={colors.muted} />
            <Text style={styles.msgActionText}>Verzweigen</Text>
          </Pressable>
        ) : null}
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
