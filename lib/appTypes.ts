// Typen der App-Shell (Sprint S8: unveraendert aus App.tsx ausgelagert).
// Nur Typen — kein Laufzeit-Code, damit App.tsx sie ohne Zusatzkosten importiert.
import type { PermissionRequest } from "../lib";

export type Activity = { id: string; tool: string; status: "running" | "ok" | "error"; args?: unknown; result?: string };

export type Msg = { id: string; role: "user" | "assistant"; text: string; activity?: Activity[]; permissions?: PermissionRequest[]; images?: { uri: string }[]; attachments?: { kind: string; name: string; sizeKB?: number; url?: string; mime?: string }[]; replyTo?: { text: string }; error?: { type: string; retryable: boolean }; dil?: unknown[]; turnId?: string; incomplete?: boolean; /** Turn-Laufzeit aus dem done-Event (Sprint v04-rest). */ durationMs?: number; /** Quellen des done-Events (nur http(s), max. 8). */ sources?: { url: string; title: string }[] };

export type ChatSource = "app" | "whatsapp" | "terminal";

export type Chat = {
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
  /** Marken (Server: data/chat-marks.json): angeheftet, Stern, Archiv. */
  pinned?: boolean;
  starred?: boolean;
  archived?: boolean;
};

export type Folder = { id: string; name: string; description: string; parentId: string | null; order: number };
export type Connector = { id: string; name: string; agent: string; description: string; createdAt?: string; enabled?: boolean; command?: string; status?: "ok" | "error" | "timeout" | "unknown" | "disabled"; detail?: string; tools?: number; /** Tool-Namen aus tools/list (S12) — der Server liefert sie, wenn er sie kennt. */ toolNames?: string[]; server?: string; checkedAt?: number };
export type ConnectedPlatform = { id: string; name: string; status: "ok" | "error" | "warning" | "unknown"; detail: string };
export type SkillMeta = { id: string; name: string; description: string };
export type AgentMeta = { id: string; name: string; description: string };
export type WorkflowMeta = { id: string; name: string; cron?: string };

// Antwort von GET /api/turn-state für einen Chat (queueMs/queued ab 29.11.2026).
export type TurnState = {
  running: boolean;
  idleMs?: number;
  ageMs?: number;
  queueMs?: number;
  queued?: boolean;
  turnId?: string;
};

export type Task = {
  id: string;
  message: string;
  status: "pending" | "running" | "done" | "error";
  result?: string;
  createdAt?: string;
  doneAt?: string;
};
export type Schedule = { id: string; message: string; cron: string };
