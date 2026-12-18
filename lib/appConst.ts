// Konstanten und Fehlertypen der App-Shell (Sprint S8: unveraendert aus App.tsx
// ausgelagert). Reine Werte/Klassen — kein Zustand, keine Expo-Aufrufe.
import type { CronPreset, ModelOption } from "../lib";

export const TOKEN_KEY = "pi-api-token";
export const CHATS_KEY = "pi-chats-v2"; // Legacy-Klartext (nur noch für Migration)
export const FOLDERS_KEY = "pi-folders-v1"; // Legacy-Klartext (nur noch für Migration)
export const CWD_KEY = "pi-cwd";
export const STREAM_STATE_KEY = "pi-stream-state-v1";
// Der Server meldet "kein laufender Turn", aber die Antwort kam nicht an: nach so vielen
// Poll-Runden (3 s) Busy aufgeben statt endlos weiterzupollen (Befund 23.11.2026).
export const ENDLOS_POLL_MAX = 3;
// Werkzeug-Zeilen ("· Werkzeug: bash") im zusammengefügten Turn-Text der Blase.
// Standard AN; abschaltbar, weil die Blase die Tool-Karten ohnehin separat zeigt.
export const TURN_TOOL_LINES_KEY = "pi-turn-tool-lines-v1";
export const CHAT_FILTER_KEY = "pi-chat-filter-v1"; // zuletzt gewaehlte Chat-Ansicht (Geraet/Server/…) merken
// Verschlüsselte Ablagen (AES-GCM, Master-Key im Keychain/Keystore via secureStore.ts).
export const CHATS_ENC_KEY = "pi-chats-v2.enc";
// Server-Chats (andere Geräte/WhatsApp/Terminal) als reine Hüllen — verschlüsselt
// gespeichert, damit ein Start ohne Netz nicht plötzlich weniger Chats zeigt.
export const REMOTE_CHATS_KEY = "pi-chats-remote-v1.enc";
export const FOLDERS_ENC_KEY = "pi-folders-v1.enc";
export const STREAM_TIMEOUT_MS = 65 * 60 * 1000; // 65 min – über PROMPT_TIMEOUT_MS (60 min), damit der Server-Timeout (fehlgeschlagener Turn) VOR dem Client-Abbruch als Fehler-Event ankommt
export const STREAM_STALL_MS = 45 * 1000; // Kein-Datenfluss-Watchdog: Server pingt alle 15 s → 45 s Stille = Verbindung still gestorben (iOS/Netz tötet Socket ohne EOF). Reconnect/Resume statt ewig hängen.
// Frist fuer den durabelen Turn-Abruf (resume.ts). Danach gilt der Turn als
// "laeuft noch" und der 3-s-Session-Sync uebernimmt — keine Fehlerkarte.
export const RESUME_POLL_MS = 4 * 60 * 1000;
export const MAX_REPLY_CHARS = 500000; // OOM-Schutz, hoch genug für echte Antworten (vorher 20 000 → lange Antworten wurden mitten im Wort abgeschnitten)
export const MAX_BUFFER_CHARS = 8 * 1024 * 1024; // SSE-Puffer (ein `done`-Event kann ~135 KB+ tragen)
export const MAX_THINKING_CHARS = 16000; // Denk-Text deckeln (vorher 800 → schnitt Reasoning sichtbar ab)
export const MAX_TITLE_CHARS = 22;
export const MAX_FOLDER_NAME_CHARS = 40;
export const MAX_FOLDER_DESC_CHARS = 200;

// Stream still beendet (EOF ohne terminales done/error, z. B. iOS tötet die
// SSE-Verbindung im Hintergrund): eigener Fehlertyp, damit send() gezielt mit
// Resume an der Abbruchstelle fortsetzt statt eine „Netzwerk unterbrochen"-Karte
// zu zeigen. lastSeq = zuletzt gesehene Sequenznummer (für den Resume-Anker).
export class StreamInterrupted extends Error {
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
export class BackgroundDetached extends Error {
  constructor() {
    super("App im Hintergrund — Verbindung bewusst getrennt");
    this.name = "BackgroundDetached";
  }
}

// Server meldet beim Resume reason=stale_failure: der Turn ist endgültig vorbei
// (alte Fehlermeldung, z. B. „Server wurde neu gestartet" von gestern). Kein Fehler
// anzeigen — die Session wird nachgeladen, damit die Teilantwort sichtbar ist.
export class StaleFailureDetached extends Error {
  constructor() {
    super("Turn ist beendet");
    this.name = "StaleFailureDetached";
  }
}

// Auswählbare Chat-Modelle (Key = Server-Slug, Label = kurze Anzeige).
// Reihenfolge = Zyklus beim Tippen auf den Chip.
export const CHAT_MODEL_OPTIONS: ModelOption[] = [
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
export const PLUGIN_TABS: { key: "connectors" | "skills" | "agents" | "workflows" | "tasks"; label: string }[] = [
  { key: "connectors", label: "Connectoren" },
  { key: "skills", label: "Skills" },
  { key: "agents", label: "Agenten" },
  { key: "workflows", label: "Workflows" },
  { key: "tasks", label: "Tasks" },
];

// Routinen-Presets (Claude-iOS-„Routines“-Pendant) → 5-Feld-Cron
export const SCHEDULE_PRESETS: { id: CronPreset | "custom"; label: string }[] = [
  { id: "hourly", label: "Stündlich" },
  { id: "daily", label: "Täglich" },
  { id: "weekdays", label: "Wochentags" },
  { id: "weekend", label: "Wochenende" },
  { id: "weekly", label: "Wöchentlich" },
  { id: "monthly", label: "Monatlich" },
  { id: "custom", label: "Eigene Cron" },
];

/** Letzte gute /api/models-Antwort (Liste + Standard-Slug) fuer den Offline-/401-Fall.
 *  Ohne Cache fiel die App auf die 5 statischen Modelle zurueck — die Ollama-Gruppe
 *  war dann komplett weg (Befund 18.12.2026). */
export const MODEL_CACHE_KEY = "pi-models-cache-v1";
