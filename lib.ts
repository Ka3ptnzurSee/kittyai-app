// Reine, RN-unabhängige Helfer – extrahiert, damit sie ohne Expo getestet werden können.

// Kleiner inkrementeller UTF-8-Decoder (kein globaler TextDecoder nötig).
export class Utf8Decoder {
  private pending: number[] = [];
  private expected = 0;

  decode(bytes: Uint8Array): string {
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (this.expected === 0) {
        if (b < 0x80) out += String.fromCharCode(b);
        else if ((b >> 5) === 0b110) { this.pending = [b]; this.expected = 1; }
        else if ((b >> 4) === 0b1110) { this.pending = [b]; this.expected = 2; }
        else if ((b >> 3) === 0b11110) { this.pending = [b]; this.expected = 3; }
        else out += "\uFFFD";
      } else {
        this.pending.push(b);
        this.expected--;
        if (this.expected === 0) out += this.flush();
      }
    }
    return out;
  }

  private flush(): string {
    const p = this.pending;
    this.pending = [];
    let cp: number;
    if (p.length === 2) cp = ((p[0] & 0x1f) << 6) | (p[1] & 0x3f);
    else if (p.length === 3) cp = ((p[0] & 0x0f) << 12) | ((p[1] & 0x3f) << 6) | (p[2] & 0x3f);
    else cp = ((p[0] & 0x07) << 18) | ((p[1] & 0x3f) << 12) | ((p[2] & 0x3f) << 6) | (p[3] & 0x3f);
    if (cp > 0xffff) {
      cp -= 0x10000;
      return String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
    return String.fromCharCode(cp);
  }
}

export function argSummary(args: unknown): string {
  if (!args || typeof args !== "object") return "";
  const a = args as Record<string, unknown>;
  if (typeof a.command === "string") return breakLongLines(a.command.slice(0, 400)).split("\n")[0];
  if (typeof a.path === "string") return breakLongLines(a.path.slice(0, 400)).split("\n")[0];
  if (typeof a.url === "string") return a.url.slice(0, 200);
  const keys = Object.keys(a);
  if (keys.length) {
    const v = a[keys[0]];
    if (typeof v === "string") return v.slice(0, 60);
    return keys[0];
  }
  return "";
}

// Überlange Zeilen OHNE Umbruch (minifiziertes JS, Roh-Binärdumps, Base64,
// Zahlen-Arrays aus RE-Ausgaben) brechen iOS-Layout: Eine einzige Zeile mit
// 4000+ Zeichen erzeugt eine intrinsische Breite von ~25.000pt und lässt die
// FlatList-Zelle als „unendlich langen weißen Balken" aufplatzen. Deshalb:
// Steuerzeichen + ANSI-Sequenzen entfernen, lange Läufe in Blöcke zerlegen.

// Entfernt Steuerzeichen UND ANSI-Escape-Sequenzen (CSI-Farben/Cursor + OSC-Terminal-Reports/Hyperlinks).
function stripControl(s: string): string {
  return s
    // OSC: ESC ] … BEL bzw. ST (iTerm2-Reports wie ]9;4;…#16a34a, Hyperlinks, Terminal-Titel)
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "")
    // CSI: ESC [ params Abschlussbuchstabe (SGR-Farben, Cursor)
    .replace(/\u001b\[[0-9;:?]*[a-zA-Z]/g, "")
    // verbleibende Steuerzeichen
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

function breakRun(run: string, max: number): string {
  const parts: string[] = [];
  for (let i = 0; i < run.length; i += max) parts.push(run.slice(i, i + max));
  return parts.join("\n");
}

// Harte Variante (für vorformatierten Text: Tool-Ergebnisse, Code-Blöcke):
// bricht JEDE Zeile ab `max` Zeichen.
export function breakLongLines(s: string, max = 120): string {
  return stripControl(s)
    .split("\n")
    .map((line) => (line.length <= max ? line : breakRun(line, max)))
    .join("\n");
}

// Weiche Variante (für Fließtext): bricht NUR unbrechbare Läufe (ohne Whitespace)
// ab `max` Zeichen; normale Prosa mit Leerzeichen bleibt unangetastet.
export function breakUnbreakable(s: string, max = 120): string {
  const clean = stripControl(s);
  const re = new RegExp(`[^\\s]{${max + 1},}`, "g");
  return clean.replace(re, (run) => breakRun(run, max));
}

// ── Layout-Schutz gegen „unendlich lange weiße Balken" ─────────────────────
// Früher wurde eine Blase ab 12 000 Zeichen / 12 000 pt gemessen und auf 1200 pt
// eingeklappt („… gekürzt – tippen für volle Antwort"). Sprint S12 (18.12.2026) hat
// das Einklappen KOMPLETT entfernt: eine Antwort steht immer vollständig da — auch
// 16k, 30k oder 50k Zeichen mit samt Werkzeug- und DIL-Blöcken. Gegen die Riesenhöhe
// wirkt nur noch normalizeBlankRuns() (hunderte Leerzeilen aus kaputten Tool-Ausgaben).

/**
 * Langen Leerzeilen-Lauf zusammenfassen. Hunderte Leerzeilen (z. B. aus einer
 * kaputten Tool-Ausgabe) rendern als riesige leere Fläche, obwohl „nichts" da ist.
 * Normale Formatierung (bis `max` Zeilen) bleibt unverändert.
 */
export function normalizeBlankRuns(s: string, max = 6): string {
  const clean = stripControl(s);
  const n = Math.max(1, Math.min(20, Math.floor(Number(max)) || 6));
  return clean.replace(new RegExp(`\\n{${n + 1},}`, "g"), "\n".repeat(n));
}

/**
 * ```dil```-Fences (JSON-Widgets) aus einem Text entfernen — übrig bleibt nur die
 * Prosa. Damit lässt sich unterscheiden, ob eine Nachricht ÜBERHAUPT etwas
 * Sichtbares enthält (die Widgets werden separat gerendert).
 */
export function stripDilFences(text: string): string {
  return String(text ?? "").replace(/```dil\b[^\n]*\n?([\s\S]*?)```/g, "");
}

// ── Code-Fences für den Markdown-/Math-Parser ─────────────────────────────
/** Ein Code-Block im Text: [start, end) in Zeichen des Originaltexts. */
export type CodeFenceSpan = { start: number; end: number };

/**
 * Findet ALLE Code-Fences (```…``` und ~~~…~~~), auch den UNTERMINIERTEN am Ende.
 *
 * Ein unterminierter Fence (ungerade Anzahl Markierungen, typisch bei einer
 * abgebrochenen Antwort) reicht bis zum Textende — genau so rendert markdown-it
 * ihn (CommonMark: „fence unclosed → bis Dokumentende"). Ohne diesen Fall hat die
 * App den Resttext zerlegt: die Markierung blieb unmaskiert, `$…$` darin wurde
 * als Formel erkannt und der Code landete als Prosa / MathView auf dem Schirm
 * (gemessen 18.12.2026: `` ```bash / echo $PWD `` → Stueck1 = 1 Fence, Stueck2 =
 * 3 Absaetze).
 */
export function codeFenceSpans(text: string): CodeFenceSpan[] {
  const s = String(text ?? "");
  const spans: CodeFenceSpan[] = [];
  // Geschlossene Fences: gleiche Markierung oeffnen und schliessen (``` oder ~~~).
  const geschlossen = /(```|~~~)[\s\S]*?\1/g;
  let m: RegExpExecArray | null;
  let zuletzt = 0;
  while ((m = geschlossen.exec(s)) !== null) {
    spans.push({ start: m.index, end: m.index + m[0].length });
    zuletzt = geschlossen.lastIndex;
  }
  // Rest nach dem letzten geschlossenen Fence: gibt es dort noch eine Markierung,
  // ist sie offen und laeuft bis zum Textende.
  const rest = s.slice(zuletzt);
  const offen = rest.search(/```|~~~/);
  if (offen >= 0) spans.push({ start: zuletzt + offen, end: s.length });
  return spans;
}

/**
 * Code-Fences durch Platzhalter ersetzen, damit `$…$`/`$$…$$` INNERHALB eines
 * Code-Blocks nicht als Formel gilt; restore() setzt sie zurück.
 */
export function maskFencedBlocks(text: string): { masked: string; restore: (s: string) => string } {
  // NUL aus dem Fremdtext entfernen: der Platzhalter benutzt \u0000FENCE<n>\u0000, ein
  // Text mit genau dieser Zeichenfolge koennte sonst beim restore() Inhalt ersetzen
  // oder verschlucken (Spoofing in der eigenen Blase).
  const s = String(text ?? "").replace(/\u0000/g, "");
  const fences: string[] = [];
  let masked = "";
  let pos = 0;
  for (const sp of codeFenceSpans(s)) {
    masked += s.slice(pos, sp.start) + `\u0000FENCE${fences.length}\u0000`;
    fences.push(s.slice(sp.start, sp.end));
    pos = sp.end;
  }
  masked += s.slice(pos);
  const restore = (x: string) => x.replace(/\u0000FENCE(\d+)\u0000/g, (_m, idx) => fences[Number(idx)] ?? "");
  return { masked, restore };
}

/**
 * Tool-Namen eines Connectors (S12) aus der Server-Antwort ziehen.
 * Der Server liefert sie optional als `toolNames`; fremder/kaputter Inhalt darf die
 * Liste nicht sprengen → nur nicht-leere Strings, entdoppelt, hart auf `max` begrenzt.
 */
export function connectorToolNames(raw: unknown, max = 60): string[] {
  if (!Array.isArray(raw)) return [];
  const grenze = Math.max(1, Math.min(200, Math.floor(Number(max)) || 60));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const name = item.trim().slice(0, 80);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= grenze) break;
  }
  return out;
}

/**
 * Leere KI-Nachricht = „weißer Balken": kein sichtbarer Text (DIL-Fences zählen
 * NICHT — sie werden als Widget separat gerendert), keine Widgets, keine Bilder,
 * kein Fehler, keine Werkzeug-/Freigabe-Karten. Genau dieselbe Regel nutzen
 * Chat-Öffnen und Turn-Ende, damit sich nichts widerspricht.
 */
export function isBlankAiMessage(m: {
  role?: string;
  text?: string | null;
  dil?: unknown;
  images?: unknown;
  error?: unknown;
  activity?: unknown;
  permissions?: unknown;
}): boolean {
  if (!m || m.role !== "assistant") return false;
  if (m.error) return false;
  if (Array.isArray(m.dil) && m.dil.length > 0) return false;
  if (Array.isArray(m.images) && m.images.length > 0) return false;
  if (Array.isArray(m.activity) && m.activity.length > 0) return false;
  if (Array.isArray(m.permissions) && m.permissions.length > 0) return false;
  return !stripDilFences(m.text || "").trim();
}

/**
 * Nachrichten aus dem Speicher fuer die Anzeige aufbereiten.
 *
 * Gespeicherte Fehlerkarten werden verworfen: Sie sind die Momentaufnahme eines
 * Turns, der beim naechsten App-Start ohnehin nicht mehr laeuft. Ohne diesen
 * Schritt blieb JEDER einmal fehlgeschlagene Chat fuer immer rot (das `error`-Flag
 * wurde mitpersistiert) und der Auto-Resume uebersprang ihn — die Antwort wurde
 * nie nachgeladen. Danach werden leere KI-Bubbles entfernt; `anchorId` ist die
 * letzte leere Bubble, an der ein Resume haengen bleiben darf.
 */
export function sanitizeLoadedMessages<T extends { id?: string; role?: string; error?: unknown }>(
  messages: T[],
  anchorId: string | null = null,
): T[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .map((m) => (m && m.role === "assistant" && m.error ? ({ ...m, error: undefined } as T) : m))
    .filter((m) => !isFallbackReply((m as { text?: string })?.text))
    .filter((m) => !isBlankAiMessage(m) || m?.id === anchorId);
}

/**
 * Fehler-Flags aus einem Verlauf entfernen, ohne Text zu verlieren.
 *
 * Anders als sanitizeLoadedMessages (Start) wird hier nichts gefiltert: eine
 * Teil-Antwort mit Fehlerkarte bleibt als Text stehen, nur die rote Karte faellt weg.
 * Genutzt (a) beim Speichern — der Store enthaelt nie Fehlerkarten — und (b) wenn ein
 * neuer Turn startet, weil der alte Fehler dann ueberholt ist.
 */
export function stripErrorFlags<T extends { error?: unknown }>(messages: T[]): T[] {
  if (!Array.isArray(messages)) return [];
  return messages.map((m) => (m && m.error ? ({ ...m, error: undefined } as T) : m));
}

/**
 * Notausgang-Texte des Servers (lib.js: emptyReplyFallback) erkennen.
 *
 * Wenn das Modell einen Turn ohne Text-Block beendet, schickt der Server statt einer
 * leeren Bubble einen Hinweis wie "Fertig — das Modell hat eine leere Antwort
 * geliefert. Bitte erneut senden." Diese Nachricht ist KEIN Fehler-Flag und wurde
 * deshalb als normaler Chat-Text gespeichert — sie blieb fuer immer im Verlauf.
 */
export function isFallbackReply(text: string | undefined | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return (
    t.startsWith("Fertig — das Modell hat eine leere Antwort geliefert") ||
    t.startsWith("Fertig – das Modell hat eine leere Antwort geliefert") ||
    t.startsWith("Fertig — es kam keine Textantwort vom Modell") ||
    t.startsWith("Fertig – es kam keine Textantwort vom Modell")
  );
}

// ── Tool-Berechtigungskarten: menschliche Namen + Icons für pi-Werkzeuge ──
export type ToolCategory = "system" | "file" | "web" | "memory" | "search" | "agent" | "calendar" | "github" | "media" | "other";
export type ToolMeta = { label: string; icon: string; category: ToolCategory };

const TOOL_META: Record<string, ToolMeta> = {
  // System / Shell
  bash: { label: "Befehl", icon: "⌘", category: "system" },
  // Dateien
  read: { label: "Datei lesen", icon: "¶", category: "file" },
  write: { label: "Datei schreiben", icon: "✎", category: "file" },
  edit: { label: "Datei bearbeiten", icon: "✏", category: "file" },
  // Web
  web_fetch: { label: "Webseite abrufen", icon: "◎", category: "web" },
  websearch: { label: "Websuche", icon: "🌐", category: "web" },
  // GitHub
  github_read_repo: { label: "Repo ansehen", icon: "◈", category: "github" },
  github_create_issue: { label: "Issue anlegen", icon: "◈", category: "github" },
  // Gedächtnis
  memory_add: { label: "Merkzettel", icon: "◉", category: "memory" },
  memory_replace: { label: "Merkzettel ändern", icon: "◉", category: "memory" },
  memory_remove: { label: "Merkzettel löschen", icon: "◉", category: "memory" },
  memory_search: { label: "Gedächtnis durchsuchen", icon: "◉", category: "memory" },
  session_search: { label: "Verlauf durchsuchen", icon: "⌕", category: "search" },
  // Skills
  skill_search: { label: "Skill suchen", icon: "◆", category: "search" },
  skill_load: { label: "Skill laden", icon: "◆", category: "search" },
  skill_manage: { label: "Skill verwalten", icon: "◆", category: "search" },
  skill_fetch_online: { label: "Skill online suchen", icon: "◆", category: "search" },
  // Agenten
  subagent: { label: "Subagent", icon: "▣", category: "agent" },
  codemode: { label: "Codemode-Skript", icon: "▶", category: "agent" },
  // Kalender / Zeit
  time_now: { label: "Uhrzeit", icon: "◷", category: "calendar" },
  calendar_list_events: { label: "Kalender lesen", icon: "▤", category: "calendar" },
  calendar_create_event: { label: "Termin anlegen", icon: "▤", category: "calendar" },
  // Sonstiges
  git_status: { label: "Git-Status", icon: "⌘", category: "system" },
  email_send: { label: "E-Mail senden", icon: "◎", category: "web" },
};

/** Menschlich lesbare Beschreibung für ein pi-Werkzeug (mit Fallback). */
export function toolMeta(tool: string): ToolMeta {
  const exact = TOOL_META[tool];
  if (exact) return exact;
  if (tool.startsWith("memory_")) return { label: "Gedächtnis", icon: "◉", category: "memory" };
  if (tool.startsWith("calendar_")) return { label: "Kalender", icon: "▤", category: "calendar" };
  if (tool.startsWith("github_")) return { label: "GitHub", icon: "◈", category: "github" };
  if (tool.startsWith("skill_")) return { label: "Skill", icon: "◆", category: "search" };
  if (tool.startsWith("web_") || tool.startsWith("http")) return { label: "Web", icon: "◎", category: "web" };
  if (tool.startsWith("image") || tool.startsWith("tts") || tool.startsWith("stt")) return { label: tool, icon: "▢", category: "media" };
  return { label: tool, icon: "⌁", category: "other" };
}

/** Nur das Label (deutscher Name) für ein Tool – für kompakte Anzeige. */
export function toolLabel(tool: string): string {
  return toolMeta(tool).label;
}

// ── Permission-Engine: Freigabe-Karten für Tool-Aufrufe ──

export type PermissionStatus = "pending" | "allowed" | "denied";
export type PermissionRequest = {
  permissionId: string;
  turnId: string;
  tool: string;
  title: string;
  description: string;
  status: PermissionStatus;
};

type PermissionEventData = {
  permissionId?: string;
  turnId?: string;
  tool?: string;
  title?: string;
  description?: string;
  decision?: string;
};

/**
 * Wendet ein permission_required- bzw. permission_resolved-Event auf die
 * Freigabe-Liste einer Nachricht an. Rein & testbar (kein React, keine Seiteneffekte).
 *
 * - permission_required: fügt eine neue Karte hinzu (dedupliziert per permissionId).
 * - permission_resolved: setzt den Status auf "allowed"/"denied".
 * - alles andere: unverändert zurück.
 */
export function applyPermission(
  perms: PermissionRequest[] | undefined,
  type: string,
  data: unknown,
): PermissionRequest[] | undefined {
  const d = (data || {}) as PermissionEventData;
  if (type === "permission_required") {
    const permissionId = d.permissionId || "";
    if (!permissionId) return perms;
    const existing = perms || [];
    if (existing.some((p) => p.permissionId === permissionId)) return perms;
    return [
      ...existing,
      {
        permissionId,
        turnId: d.turnId || "",
        tool: d.tool || "?",
        title: d.title || "",
        description: d.description || "",
        status: "pending",
      },
    ];
  }
  if (type === "permission_resolved") {
    const permissionId = d.permissionId || "";
    const decision = d.decision === "allow" ? "allowed" : d.decision === "deny" || d.decision === "timeout" ? "denied" : null;
    if (!permissionId || !decision) return perms;
    const existing = perms || [];
    if (!existing.some((p) => p.permissionId === permissionId)) return perms;
    return existing.map((p) => (p.permissionId === permissionId ? { ...p, status: decision } : p));
  }
  return perms;
}

/** Ganze Zahl mit deutschem Tausenderpunkt: 19360 -> "19.360". */
export function zahlDe(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "–";
  const ganz = Math.round(Math.abs(v));
  const text = String(ganz).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return v < 0 ? "-" + text : text;
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
}

/**
 * Relative Zeit für die Chat-Liste („vor 2 Std", „gestern", „vor 3 Tagen").
 * Absolute Uhrzeiten in der zweiten Zeile reichen nicht: bei 444 Chats sehen
 * viele Zeilen identisch aus — die relative Zeit trennt sie sichtbar.
 * `nowTs` ist injizierbar (Tests, stabile Ausgaben).
 */
export function relativeTime(ts: number, nowTs: number = Date.now()): string {
  if (!Number.isFinite(ts)) return "";
  const diff = nowTs - ts;
  if (diff < 60_000) return "gerade eben";
  const min = Math.floor(diff / 60_000);
  if (min < 60) return `vor ${min} Min`;
  const std = Math.floor(min / 60);
  if (std < 24) return `vor ${std} Std`;
  const tage = Math.floor(std / 24);
  if (tage === 1) return "gestern";
  if (tage < 30) return `vor ${tage} Tagen`;
  const d = new Date(ts);
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

// Eindeutige ID mit Zeitstempel + Zufall – verhindert Kollisionen,
// wenn mehrere Elemente in derselben Millisekunde erzeugt werden.
export function uid(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// Routinen/Zeitpläne – Claude-iOS-Pendant („Routines“): 5-Feld-Cron
// (Minute Stunde TagImMonat Monat Wochentag; 0=Sonntag)
// ---------------------------------------------------------------------------

export type CronPreset = "hourly" | "daily" | "weekdays" | "weekend" | "weekly" | "monthly";

export const WEEKDAYS_DE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/** Cron-Ausdruck aus einem Preset bauen. `time` = "HH:MM", `day` = 0..6 (0=So). */
export function presetCron(
  preset: CronPreset,
  opts?: { time?: string; day?: number; dayOfMonth?: number },
): string {
  const [h, m] = (opts?.time || "09:00").split(":").map((x) => Number(x) || 0);
  const hour = Math.min(23, Math.max(0, h));
  const minute = Math.min(59, Math.max(0, m));
  const day = Math.min(6, Math.max(0, opts?.day ?? 1));
  const dayOfMonth = Math.min(31, Math.max(1, opts?.dayOfMonth ?? 1));
  switch (preset) {
    case "hourly":
      return "0 * * * *";
    case "daily":
      return `${minute} ${hour} * * *`;
    case "weekdays":
      return `${minute} ${hour} * * 1-5`;
    case "weekend":
      return `${minute} ${hour} * * 0,6`;
    case "weekly":
      return `${minute} ${hour} * * ${day}`;
    case "monthly":
      return `${minute} ${hour} ${dayOfMonth} * *`;
    default:
      return `${minute} ${hour} * * *`;
  }
}

/** Lesbare deutsche Beschriftung für einen 5-Feld-Cron-Ausdruck. */
export function cronLabel(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  const [min, hour, dom, month, dow] = parts;
  const hh = hour.padStart(2, "0");
  const mm = min.padStart(2, "0");
  const time = `${hh}:${mm}`;
  const simple = /^\d+$/.test(min) && /^\d+$/.test(hour);
  if (min === "0" && hour === "*" && dom === "*" && month === "*" && dow === "*") return "stündlich";
  if (!simple) return cron;
  if (dom === "*" && month === "*" && dow === "*") return `täglich um ${time}`;
  if (dom === "*" && month === "*" && dow === "1-5") return `wochentags um ${time}`;
  if (dom === "*" && month === "*" && (dow === "0,6" || dow === "6,0")) return `am Wochenende um ${time}`;
  if (dom === "*" && month === "*" && /^[0-6]$/.test(dow)) return `jeden ${WEEKDAYS_DE[Number(dow)]} um ${time}`;
  if (dom !== "*" && month === "*" && dow === "*" && /^\d+$/.test(dom)) return `monatlich am ${dom}. um ${time}`;
  return cron;
}

// ---------------------------------------------------------------------------
// SSE-Parser (robust) – für den Chat-Stream vom Backend.
//
// Der Server sendet `data: {json}\n\n` (ein Event pro Block). Ein naiver
// `buffer.indexOf("\n\n")`-Parser bricht bei drei Dingen:
//   1. Proxys/HTTP können `\r\n` liefern → Delimiter wird nie gefunden.
//   2. `data:` darf laut SSE-Standard mehrzeilig sein → nur die erste Zeile zählt.
//   3. Ein hängendes Event ohne finales `\n\n` (Stream-Ende) geht verloren.
// Diese Klasse behandelt alle drei plus Puffer-Deckelung (kein stilles
// Verwerfen von Chunks, kein unbegrenztes Puffer-Wachstum).
// ---------------------------------------------------------------------------

/** Obergrenze für ein einzelnes SSE-Event. Der Server schickt die komplette Antwort
 *  (Snapshot) + alle Tool-Karten + alle DIL-Widgets in EINEM `done`-Event — gemessen
 *  bis 135 KB (148 Tool-Calls). Bei 64 KB wurde so ein Event stillschweigend
 *  verworfen: Antwort/Bilder/Diagramme fehlten dann ohne jede Fehlermeldung.
 *  4 MB ist reichlich Luft, begrenzt aber weiterhin pathologische Events. */
const MAX_EVENT_CHARS = 4 * 1024 * 1024;

/** Parst einen einzelnen SSE-Event-Block (Zeilen bis zur Trennzeile `\n\n`). */
function parseSseEvent(raw: string): unknown {
  const data = raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim())
    .join("\n");
  if (!data) return undefined;
  if (data.length > MAX_EVENT_CHARS) return undefined; // nur pathologische Events (> 4 MB) verwerfen
  try {
    return JSON.parse(data);
  } catch {
    return undefined; // einzelnes kaputtes Event überspringen, Stream nicht abbrechen
  }
}

export class SseParser {
  private buffer = "";
  private maxBufferChars: number;

  constructor(maxBufferChars = 200000) {
    this.maxBufferChars = maxBufferChars;
  }

  /** Füttert einen dekodierten Text-Chunk und liefert alle darin vollständig
   *  enthaltenen Events als geparste Objekte zurück. */
  push(chunk: string): unknown[] {
    const out: unknown[] = [];
    // CRLF kann an einer Chunk-Grenze zerreißen (\r am Ende des einen Chunks,
    // \n am Anfang des nächsten). Überhängendes \r abschneiden, damit der
    // \n\n-Delimiter zuverlässig gefunden wird.
    if (this.buffer.endsWith("\r") && chunk.startsWith("\n")) {
      this.buffer = this.buffer.slice(0, -1);
    }
    this.buffer += chunk.replace(/\r\n/g, "\n");
    let idx: number;
    while ((idx = this.buffer.indexOf("\n\n")) !== -1) {
      const raw = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 2);
      const evt = parseSseEvent(raw);
      if (evt !== undefined) out.push(evt);
    }
    // Deckel gegen unbegrenztes Wachstum: ein unvollständiges Event, das den Puffer
    // sprengt, ist ein kaputter Stream → verwerfen. NICHT den Kopf abschneiden, das
    // würde ein gültiges JSON zerstören und das Event still verlieren (genau so sind
    // vorher große `done`-Events verschwunden).
    if (this.buffer.length > this.maxBufferChars) {
      this.buffer = "";
    }
    return out;
  }

  /** Stream zu Ende: letzten Rest (Event ohne finales `\n\n`) noch auswerten. */
  flush(): unknown[] {
    const out: unknown[] = [];
    const raw = this.buffer;
    this.buffer = "";
    if (raw.trim()) {
      const evt = parseSseEvent(raw);
      if (evt !== undefined) out.push(evt);
    }
    return out;
  }
}

// ── Fehlerklassifikation & Titelableitung (aus App.tsx extrahiert, damit testbar) ──

const AUTH_PATTERN = /401|403|unauthor|forbidden|invalid api key|invalid token|expired token|bad token/i;

/** Fehler in menschenlesbare Kategorie übersetzen (statt rohem ⚠️-Text). */
export function classifyError(raw: string): string {
  const s = raw.toLowerCase();
  if (/rate.?limit|429|too many|limit reached|fenster/i.test(s)) return "Limit erreicht";
  if (/quota|credits|billing|zahlung|payment|out of credits/i.test(s)) return "Konto/Guthaben";
  if (AUTH_PATTERN.test(s)) return "Zugriff verweigert";
  if (/timeout|timed out|zeitüberschreitung/i.test(s)) return "Zeitüberschreitung";
  if (/overload|busy|capacity|ausgelastet|überlast/i.test(s)) return "Server ausgelastet";
  if (/context length|maximum context|token limit/i.test(s)) return "Kontext zu lang";
  // WICHTIG: VOR der Netzwerk-Heuristik prüfen. Ein Server-Neustart mitten im Turn
  // sah früher wie "Verbindung unterbrochen" aus (irreführend, 19.11.2026).
  if (/server wurde neu gestartet|server-neustart|server restart/i.test(s)) return "Server neu gestartet";
  if (/network|fetch failed|connection|econnreset|socket|dns|netzwerk|verbindung/i.test(s)) return "Netzwerk unterbrochen";
  return "Fehler";
}

/** Ob ein Fehler einen erneuten Versuch (Retry) erlaubt. */
export function isRetryable(raw: string): boolean {
  return !AUTH_PATTERN.test(raw)
    && !/quota|credits|billing|zahlung|payment/i.test(raw)
    && !/context length|maximum context|token limit/i.test(raw);
}

/** Speicher-Deckel für den lokalen (verschlüsselten) Chat-Store in JSON-Zeichen.
 *  Gemessen (echter Code): 2,2 MB ≈ 331 ms, 4,3 MB ≈ 664 ms AES-GCM im JS-Thread
 *  (noble + hex verdoppelt die Schreibmenge). Der Deckel hält die Schreibkosten klein. */
export const MAX_STORAGE_CHARS = 900_000;
export const MAX_STORED_MESSAGES = 500;
/** Text-Deckel je gespeicherter Nachricht. Der Volltext steht in der Server-Session
 *  und wird beim Öffnen des Chats nachgeladen — eine Antwort darf nicht das ganze
 *  Speicher-Budget eines Geräts fressen (MAX_REPLY_CHARS = 500 000 Zeichen!). */
export const MAX_STORED_TEXT_CHARS = 12_000;
/** Marker, den `compactChatsForStorage` an gekappte Texte anhängt. Damit erkennt die App
 *  beim Öffnen eines Chats, dass der lokale Text unvollständig ist, und holt den Volltext
 *  aus `GET /api/session/:id` nachgeladen (siehe `healTruncatedMessages`). */
export const LOCAL_TRUNC_MARKER = "\n\n… (gekürzt gespeichert — Volltext lädt beim Öffnen nach)";
/** Ab hier wird ein Chat nicht weiter verkleinert (letzte Nachrichten bleiben). */
const MIN_COMPACT_MESSAGES = 8;

/**
 * Komprimiert den lokalen Chat-Store: **kein Chat wird gelöscht**.
 *
 * Vorher (bis 20.11.2026) hat `trimChatsForStorage` bei Überschreiten des Budgets
 * ganze Chats "geopfert" (älteste zuerst). Folge im Feld: eine einzige sehr lange
 * Antwort (bis 500 000 Zeichen) sprengte die 700-KB-Grenze allein — danach waren
 * nach dem nächsten App-Start alle anderen Chats aus der Liste verschwunden.
 *
 * Jetzt gilt Auto-Compact wie beim Server:
 *   1. je Chat die letzten `maxMessages` Nachrichten,
 *   2. je Nachricht den Text auf `maxText` Zeichen kappen (Volltext bleibt am Server),
 *   3. reicht das nicht: den GRÖSSTEN Chat-Körper zuerst halbieren (nie unter
 *      `minMessages`), danach dessen Körper ganz ablegen und `bodyCompacted` setzen.
 * Der Chat-Eintrag (Titel, Zeitstempel, letzte Vorschau) bleibt IMMER erhalten und
 * der Verlauf wird beim Öffnen per `/api/session/<id>` nachgeladen.
 */
export function compactChatsForStorage<
  T extends { messages: unknown[]; updatedAt?: number; preview?: string; bodyCompacted?: boolean },
>(
  chats: T[],
  maxMessages = MAX_STORED_MESSAGES,
  maxText = MAX_STORED_TEXT_CHARS,
  maxChars = MAX_STORAGE_CHARS,
  minMessages = MIN_COMPACT_MESSAGES,
): T[] {
  const capText = (m: unknown): unknown => {
    if (!m || typeof m !== "object") return m;
    const o = m as Record<string, unknown>;
    const t = typeof o.text === "string" ? o.text : "";
    if (t.length <= maxText) return m;
    // Kopf behalten (die Pointe steht bei Antworten meist am Ende → Ende behalten
    // wäre riskant; wir behalten den Anfang und markieren die Kürzung im UI-frei
    // sichtbaren Text, damit nichts stillschweigend verschwindet).
    return { ...o, text: t.slice(0, maxText) + LOCAL_TRUNC_MARKER };
  };
  const previewOf = (c: T): string | undefined => {
    if (c.preview) return c.preview;
    for (let i = c.messages.length - 1; i >= 0; i--) {
      const m = c.messages[i] as { text?: string } | null;
      const t = String(m?.text || "").replace(/\s+/g, " ").trim();
      if (t) return t.slice(0, 160);
    }
    return undefined;
  };
  // Leere KI-Blasen NICHT speichern (Befund 26.11.2026, Screenshot build 136): eine
  // Fehlerkarte steckt im `error`-Objekt der Nachricht, `stripErrorFlags` entfernt sie
  // beim Speichern — danach blieb eine Blase ohne jeden Inhalt übrig und stand nach
  // jedem App-Start als „(keine Antwort)" im Verlauf. Im Speicher hat sie keinen Wert
  // (der Resume-Anker liegt in STREAM_STATE_KEY, nicht im Chat-Store).
  const ohneLeereKi = (m: unknown): boolean => !isBlankAiMessage(m as { role?: string; text?: string });
  let list: T[] = chats.map((c) => ({
    ...c,
    messages: c.messages.slice(-maxMessages).map(capText).filter(ohneLeereKi),
  }));
  const size = (l: T[]) => JSON.stringify(l).length;
  const bodySize = (c: T) => JSON.stringify(c.messages).length;
  let guard = 0;
  while (size(list) > maxChars && guard++ < 500) {
    // Größten Körper zuerst komprimieren (fair: kleine Chats bleiben vollständig).
    let idx = -1;
    let biggest = 0;
    for (let i = 0; i < list.length; i++) {
      const s = bodySize(list[i]);
      if (s > biggest) { biggest = s; idx = i; }
    }
    if (idx < 0 || biggest < 200) break; // nichts mehr zu holen
    const victim = list[idx];
    const msgs = victim.messages as unknown[];
    if (msgs.length > minMessages) {
      const keep = Math.max(minMessages, Math.floor(msgs.length / 2));
      list = list.map((c, i) => (i === idx ? { ...c, messages: c.messages.slice(-keep), bodyCompacted: true } : c));
    } else if (msgs.length > 0) {
      list = list.map((c, i) =>
        i === idx ? { ...c, messages: [], preview: previewOf(c), bodyCompacted: true } : c,
      );
    } else {
      // Körper schon leer → als erledigt markieren, damit die Schleife nicht hängt.
      list = list.map((c, i) => (i === idx ? { ...c, messages: [] } : c));
      break;
    }
  }
  return list;
}

/** @deprecated Alter Name — opferte Chats. Ruft jetzt `compactChatsForStorage` auf. */
export function trimChatsForStorage<
  T extends { messages: unknown[]; updatedAt?: number; preview?: string; bodyCompacted?: boolean },
>(chats: T[], maxMessages = MAX_STORED_MESSAGES, maxChars = MAX_STORAGE_CHARS): T[] {
  return compactChatsForStorage(chats, maxMessages, MAX_STORED_TEXT_CHARS, maxChars);
}

// ── Turn-Volltext: EINE Blase pro Turn aus ALLEN Assistant-Segmenten ─────────
// Warum: der Server liefert pro Turn MEHRERE Assistant-Nachrichten (ein Segment pro
// Werkzeug-Runde: Text → Tool → Text …). Der Sync übernahm bisher immer nur das
// LETZTE Segment (`serverLast.text`) — bei „Ich prüfe das. [Tool] Ergebnis: 42"
// blieb so nur „Ergebnis: 42" übrig (gemessen 23.11.2026: 33 von 60 Turns hatten
// mehr als ein Segment, im Schnitt 1,8).
export const TURN_SEGMENT_SEP = "\n\n";
export const TURN_TOOL_PREFIX = "· Werkzeug: ";
/** Hinweis am Ende eines abgebrochenen Turns (Server-Shutdown mit gerettetem Teiltext). */
export const INCOMPLETE_TURN_HINT = "⏹ Abgebrochen — dies ist der bis dahin gestreamte Teiltext.";

/** Ein Assistant-Segment (Server-Nachricht oder lokale Blase) eines Turns. */
export type TurnSegment = {
  id?: string;
  role?: string;
  text?: string;
  /** Turn-Zugehörigkeit (ID der User-Nachricht, die den Turn gestartet hat). */
  turnId?: string;
  /** Server: `replyTo` der pi-Nachricht — als Turn-Anker nutzbar. */
  replyTo?: unknown;
  tools?: (string | { tool?: string; name?: string })[];
  activity?: { id?: string; tool?: string; name?: string }[];
  incomplete?: boolean;
  images?: unknown[];
  error?: unknown;
};

function toolNameOf(t: string | { tool?: string; name?: string } | undefined | null): string {
  if (typeof t === "string") return t.trim();
  if (!t || typeof t !== "object") return "";
  return String((t as { tool?: string }).tool || (t as { name?: string }).name || "").trim();
}

/**
 * Turn-Schlüssel einer Nachricht: User-Nachricht → eigene ID, Assistant → Anker
 * (`turnId` bzw. `replyTo`), sonst `fallback` (z. B. der Turn der Vorgängernachricht).
 * Damit lassen sich Segmente desselben Turns gruppieren, ohne sie zu raten.
 */
export function turnKeyOf(msg: TurnSegment | null | undefined, fallback = ""): string {
  if (!msg || typeof msg !== "object") return fallback;
  const own = String(msg.id || "").trim();
  const explicit = String((msg as { turnId?: string }).turnId || "").trim();
  if (explicit) return explicit;
  if (msg.role === "user") return own || fallback;
  const rt = (msg as { replyTo?: unknown }).replyTo;
  if (typeof rt === "string" && rt.trim()) return rt.trim();
  if (rt && typeof rt === "object") {
    const rid = String((rt as { id?: string }).id || "").trim();
    if (rid) return rid;
  }
  // Kein expliziter Anker: der übergebene Turn-Schlüssel gilt (Gruppierung), sonst
  // die eigene ID. Sonst ließen sich Segmente ohne Anker nie zu einem Turn bündeln.
  return fallback || own;
}

/**
 * Text EINES Turns: alle Segmente in Reihenfolge, getrennt durch eine Leerzeile,
 * dazwischen die Werkzeug-Zeilen (`· Werkzeug: bash`, nur einmal pro Segment).
 * `includeTools: false` schaltet diese Zeilen ab (Setting in der App).
 * Ein Segment mit `incomplete: true` bekommt den Abbruch-Hinweis am Ende.
 */
export function joinTurnSegments(
  segments: TurnSegment[],
  opts: { includeTools?: boolean; incompleteHint?: boolean } = {},
): string {
  const includeTools = opts.includeTools !== false;
  const incompleteHint = opts.incompleteHint !== false;
  const list = Array.isArray(segments) ? segments : [];
  const blocks: string[] = [];
  let incomplete = false;
  for (const seg of list) {
    if (!seg || typeof seg !== "object") continue;
    if ((seg as { incomplete?: boolean }).incomplete === true) incomplete = true;
    if (includeTools) {
      const tools: (string | { tool?: string; name?: string })[] = [
        ...(Array.isArray(seg.tools) ? seg.tools : []),
        ...(Array.isArray(seg.activity) ? seg.activity : []),
      ];
      const seen = new Set<string>();
      for (const raw of tools) {
        const name = toolNameOf(raw);
        if (!name || seen.has(name)) continue;
        seen.add(name);
        blocks.push(TURN_TOOL_PREFIX + name);
      }
    }
    const text = typeof seg.text === "string" ? seg.text.trim() : "";
    if (text) blocks.push(text);
  }
  if (incomplete && incompleteHint) blocks.push(INCOMPLETE_TURN_HINT);
  return blocks.join(TURN_SEGMENT_SEP);
}

/**
 * Der LÄNGERE von zwei Texten — Sync-Regel: ein Server-Text darf eine lokale Blase
 * nur ersetzen, wenn er LÄNGER ist (nie einen vollständigeren Text verkürzen).
 * Bei Gleichstand gewinnt `a`.
 */
export function longestTurnText(a?: string | null, b?: string | null): string {
  const first = typeof a === "string" ? a : "";
  const second = typeof b === "string" ? b : "";
  return second.trim().length > first.trim().length ? second : first;
}

/** Text des LETZTEN Turns (alles nach der letzten User-Nachricht), zusammengefügt. */
export function turnTextOfLastTurn(
  messages: TurnSegment[],
  opts: { includeTools?: boolean; incompleteHint?: boolean } = {},
): string {
  const list = Array.isArray(messages) ? messages : [];
  let start = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].role === "user") { start = i; break; }
  }
  const segs = list.slice(start + 1).filter((m) => m && m.role !== "user");
  return joinTurnSegments(segs as TurnSegment[], opts);
}

/**
 * Eine Blase pro Turn: aufeinanderfolgende Assistant-Nachrichten desselben Turns
 * zusammenfassen (Text = `joinTurnSegments`; Aktivität nach ID, Bilder aneinander).
 * Blasen mit Fehlerkarte bleiben einzeln — die Karte gehört zu genau diesem Schritt.
 * Rückgabe `null` = nichts zu tun (kein Re-Render, kein Endlos-Patch).
 */
export function collapseTurnBubbles<T extends TurnSegment>(
  messages: T[],
  opts: { includeTools?: boolean; incompleteHint?: boolean } = {},
): T[] | null {
  const list = Array.isArray(messages) ? messages : [];
  const out: T[] = [];
  let changed = false;
  let i = 0;
  while (i < list.length) {
    const head = list[i];
    if (!head || head.role !== "assistant") { out.push(head); i++; continue; }
    const key = turnKeyOf(head);
    const group: T[] = [];
    let j = i;
    while (j < list.length && list[j] && list[j].role === "assistant" && turnKeyOf(list[j], key) === key) {
      group.push(list[j]);
      j++;
    }
    if (group.length < 2 || group.some((g) => g.error)) { out.push(...group); i = j; continue; }
    const merged = { ...group[0], text: joinTurnSegments(group, opts) } as T;
    const activity: NonNullable<TurnSegment["activity"]> = [];
    for (const g of group) {
      for (const a of Array.isArray(g.activity) ? g.activity : []) {
        const id = String(a?.id || "");
        if (id && activity.some((x) => String(x?.id || "") === id)) continue;
        activity.push(a);
      }
    }
    if (activity.length) merged.activity = activity;
    const images: unknown[] = [];
    for (const g of group) for (const im of Array.isArray(g.images) ? g.images : []) images.push(im);
    if (images.length) merged.images = images;
    const withDil = [...group].reverse().find((g) => Array.isArray((g as { dil?: unknown[] }).dil) && ((g as { dil?: unknown[] }).dil as unknown[]).length > 0);
    if (withDil) (merged as { dil?: unknown }).dil = (withDil as { dil?: unknown }).dil;
    out.push(merged);
    changed = true;
    i = j;
  }
  return changed ? out : null;
}

/**
 * Fehlende Verlaufs-Teile vom Server an den lokalen Chat anhängen.
 *
 * Warum: Antworten gingen verloren, wenn die App während (oder direkt nach) einem
 * Turn beendet wurde — lokal war die KI-Bubble leer/weg, und die bisherige Logik
 * konnte eine Server-Antwort nur in eine VORHANDENE Bubble schreiben. Ergebnis:
 * "Antwort wird nicht angezeigt" bzw. nach dem Schließen ganz weg.
 *
 * Regeln:
 *  - lokal leer (Körper komprimiert) → letzten Server-Nachrichten übernehmen
 *  - sonst: letzte lokale Nutzernachricht im Server suchen (Text-Vergleich, tolerant)
 *    und alles danach anhängen — aber nur, wenn lokal noch keine Antwort vorliegt
 *    bzw. der Server NEUE Turns kennt. Sonst `null` (nichts zu tun).
 */
export function mergeServerTail<
  T extends { id?: string; role?: string; text?: string; images?: unknown[] },
>(
  local: T[],
  server: { id?: string; role?: string; text?: string; images?: unknown[]; attachments?: unknown[] }[],
  opts: {
    maxAppend?: number;
    maxPrepend?: number;
    resolveImages?: (imgs: unknown[]) => unknown[] | undefined;
    // Anhänge (Bilder/Dokumente) je Bubble: der Server liefert sie mit URL, damit die
    // Vorschau auch nach App-Neustart/Reload steht (26.11.2026).
    resolveAttachments?: (list: unknown[]) => unknown[] | undefined;
  } = {},
): T[] | null {
  const maxAppend = opts.maxAppend ?? 40;
  const maxPrepend = opts.maxPrepend ?? 320;
  const srv = Array.isArray(server) ? server : [];
  if (!srv.length) return null;
  const localMsgs = Array.isArray(local) ? local : [];
  const toLocal = (m: { id?: string; role?: string; text?: string; images?: unknown[]; attachments?: unknown[] }, i: number): T => {
    const images = Array.isArray(m.images) && m.images.length
      ? (opts.resolveImages ? opts.resolveImages(m.images) : m.images)
      : undefined;
    const attachments = Array.isArray(m.attachments) && m.attachments.length
      ? (opts.resolveAttachments ? opts.resolveAttachments(m.attachments) : m.attachments)
      : undefined;
    return {
      id: String(m.id || `srv${i}`),
      role: m.role === "user" ? "user" : "assistant",
      text: String(m.text || "").slice(0, 500_000),
      ...(images ? { images } : {}),
      ...(attachments ? { attachments } : {}),
    } as unknown as T;
  };
  const worthKeeping = (m: T) => {
    const text = String((m as { text?: string }).text || "").trim();
    const imgs = (m as { images?: unknown[] }).images;
    return (m as { role?: string }).role === "user" || !!text || (Array.isArray(imgs) && imgs.length > 0);
  };
  const norm = (s?: string) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 240);

  if (localMsgs.length === 0) {
    const tail = srv.slice(-maxAppend).map(toLocal).filter(worthKeeping);
    return tail.length ? tail : null;
  }
  // Server hat MEHR Verlauf als lokal (ältere Nachrichten wurden lokal durch den
  // Speicher-/Auto-Compact-Deckel abgeschnitten): die fehlenden ÄLTEREN Nachrichten vorne
  // nachziehen — Ausrichtung über die Message-IDs, keine Heuristik.
  const older = olderServerHead(localMsgs, srv, toLocal, worthKeeping, maxPrepend);

  const localUsers = localMsgs.filter((m) => m.role === "user").length;
  const srvUsers = srv.filter((m) => m.role === "user").length;
  if (srvUsers < localUsers) return older.length ? [...older, ...localMsgs] : null; // Server hinkt hinterher

  // Abgleich per Message-ID, sonst per Text: lokale Blasen tragen EIGENE IDs (uid),
  // die Server-Nachrichten kommen aus der pi-Session — ein reiner ID-Vergleich würde
  // deshalb alles doppeln. Jede lokale Nachricht bekommt ihren Server-Index; alle
  // Server-Nachrichten ohne lokales Gegenstück werden an GENAU DIESER Stelle eingefügt,
  // auch mitten im Turn. Vorher brach der Merge bei gleicher User-Zahl ab und der
  // Aufrufer übernahm nur das LETZTE Assistant-Segment (Segmente 1..n-1 gingen verloren).
  const srvIdxById = new Map<string, number>();
  srv.forEach((m, i) => {
    const id = String(m.id || "");
    if (id) srvIdxById.set(id, i);
  });
  const localIdSet = new Set(localMsgs.map((m) => String((m as { id?: string }).id || "")).filter(Boolean));
  const usedSrv = new Set<number>();
  const anchors: number[] = [];
  let textCursor = 0;
  for (const m of localMsgs) {
    const byId = srvIdxById.get(String((m as { id?: string }).id || ""));
    if (byId !== undefined && !usedSrv.has(byId)) {
      usedSrv.add(byId);
      anchors.push(byId);
      if (byId + 1 > textCursor) textCursor = byId + 1;
      continue;
    }
    // Text-Anker: die lokale Blase trägt den Server-Wortlaut (oder dessen gekappten Kopf).
    const want = norm((m as { text?: string }).text);
    let hit = -1;
    if (want) {
      for (let i = textCursor; i < srv.length; i++) {
        if (usedSrv.has(i)) continue;
        if (srv[i].role !== m.role) continue;
        const cand = norm(srv[i].text);
        if (!cand) continue;
        if (cand === want || (want.length >= 40 && (cand.startsWith(want) || want.startsWith(cand)))) { hit = i; break; }
      }
    }
    if (hit >= 0) { usedSrv.add(hit); textCursor = hit + 1; }
    anchors.push(hit);
  }
  // Server-Nachrichten bis `limit` einfügen, soweit sie lokal fehlen.
  const out: T[] = [];
  let inserted = 0;
  let cursor = 0;
  const flushUpTo = (limit: number) => {
    for (; cursor < limit && cursor < srv.length; cursor++) {
      if (usedSrv.has(cursor)) continue; // lokal vorhanden (ggf. mit anderer ID)
      const id = String(srv[cursor].id || "");
      if (id && localIdSet.has(id)) continue;
      const m = toLocal(srv[cursor], cursor);
      if (!worthKeeping(m)) continue;
      out.push(m);
      inserted++;
    }
  };
  for (let i = 0; i < localMsgs.length; i++) {
    const a = anchors[i];
    if (a >= 0) flushUpTo(a);
    out.push(localMsgs[i]);
  }
  flushUpTo(srv.length);

  const head = older.filter((m) => {
    const id = String((m as { id?: string }).id || "");
    if (id && localIdSet.has(id)) return false;
    return !out.some((o) => String((o as { id?: string }).id || "") === id);
  });
  if (!inserted && !head.length) return null;
  return [...head, ...out];
}

/**
 * Fehlende ÄLTERE Server-Nachrichten vor dem ersten lokal bekannten Treffer.
 * Ohne ID-Treffer wird nichts vorne angefügt (kein Raten → keine Dubletten).
 */
function olderServerHead<T>(
  localMsgs: T[],
  srv: { id?: string; role?: string; text?: string; images?: unknown[] }[],
  toLocal: (m: { id?: string; role?: string; text?: string; images?: unknown[] }, i: number) => T,
  worthKeeping: (m: T) => boolean,
  maxPrepend: number,
): T[] {
  if (!srv.length || !localMsgs.length) return [];
  const idxById = new Map<string, number>();
  srv.forEach((m, i) => {
    const id = String(m.id || "");
    if (id) idxById.set(id, i);
  });
  let firstIdx = -1;
  for (const m of localMsgs) {
    const id = String((m as { id?: string }).id || "");
    if (!id) continue;
    const i = idxById.get(id);
    if (i !== undefined) { firstIdx = i; break; }
  }
  if (firstIdx <= 0) return [];
  const localIds = new Set(localMsgs.map((m) => String((m as { id?: string }).id || "")).filter(Boolean));
  const head: T[] = [];
  const start = Math.max(0, firstIdx - Math.max(0, maxPrepend));
  for (let i = start; i < firstIdx; i++) {
    const id = String(srv[i].id || "");
    if (id && localIds.has(id)) continue;
    const m = toLocal(srv[i], i);
    if (worthKeeping(m)) head.push(m);
  }
  return head;
}

/** Endet der Text auf dem lokalen Speicher-Kürzungsmarker? */
export function hasLocalTruncation(text: string): boolean {
  return String(text ?? "").trimEnd().endsWith(LOCAL_TRUNC_MARKER.trim());
}

/** Lokal gekappten Text ohne Marker (nur der gespeicherte Kopf). */
function stripLocalTruncation(text: string): string {
  const t = String(text ?? "");
  const i = t.lastIndexOf(LOCAL_TRUNC_MARKER.trim());
  return i >= 0 ? t.slice(0, i) : t;
}

/**
 * Lokal gekürzte Texte durch den Server-Volltext ersetzen.
 *
 * Bis 23.11.2026 blieb der Kürzungsmarker `… (gekürzt gespeichert …)` dauerhaft in der
 * Blase: `compactChatsForStorage` kappte bei 12 000 Zeichen, `mergeServerTail` hat aber
 * nur NEUE Nachrichten nachgezogen bzw. die letzte Antwort — nie eine schon vorhandene,
 * gekappte Blase repariert. Ergebnis: langer Text blieb nach dem Öffnen für immer
 * abgeschnitten, obwohl der Volltext in `GET /api/session/:id` steht.
 *
 * Zuordnung: primär über die Message-ID, sonst über den Textanfang (Server speichert
 * denselben Wortlaut). Nur ersetzen, wenn der Server-Text wirklich länger ist.
 * Rückgabe `null` = nichts zu tun.
 */
export function healTruncatedMessages<
  T extends { id?: string; role?: string; text?: string; images?: unknown[] },
>(
  local: T[],
  server: { id?: string; role?: string; text?: string; images?: unknown[] }[],
): T[] | null {
  if (!Array.isArray(local) || !Array.isArray(server) || !local.length || !server.length) return null;
  const byId = new Map<string, { id?: string; role?: string; text?: string; images?: unknown[] }>();
  for (const m of server) {
    const id = String(m?.id || "");
    if (id) byId.set(id, m);
  }
  const norm = (v?: string) => String(v || "").replace(/\s+/g, " ").trim();
  let changed = 0;
  const out = local.map((m) => {
    const text = typeof m.text === "string" ? m.text : "";
    if (!hasLocalTruncation(text)) return m;
    const head = stripLocalTruncation(text);
    let hit = byId.get(String(m.id || ""));
    if (!hit) {
      const want = norm(head).slice(0, 200);
      if (want) hit = server.find((s) => s.role === m.role && norm(s.text).startsWith(want));
    }
    const full = String(hit?.text || "");
    if (full.length <= head.length) return m; // Server kennt keinen längeren Text
    changed++;
    return { ...m, text: full, images: (m.images as unknown) ?? (hit?.images as unknown) } as T;
  });
  return changed ? out : null;
}

// ── Aufgeklappte Blasen merken (pro Chat + Message-ID, überlebt App-Neustart) ──
/** AsyncStorage-kompatibler Minimal-Store (in Tests: In-Memory). */
export type OpenedStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
};
const OPENED_KEY_PREFIX = "pi.opened.v1";
function openedKey(chatId: string): string {
  return `${OPENED_KEY_PREFIX}.${chatId || "default"}`;
}
/** Kaputtes/leeres JSON → leere Liste (nie werfen). */
function parseOpenedIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Merkt sich, welche Blasen der Nutzer aufgeklappt hat.
 * Ohne Persistenz war `forceOpen` nach jedem App-Start weg → dieselbe Riesennachricht
 * stand wieder zugeklappt da, obwohl der Nutzer sie schon geöffnet hatte.
 */
export function createOpenedRegistry(store: OpenedStore, maxIds = 300) {
  return {
    async load(chatId: string): Promise<string[]> {
      try {
        return parseOpenedIds(await store.getItem(openedKey(chatId)));
      } catch {
        return [];
      }
    },
    async isOpen(chatId: string, msgId: string): Promise<boolean> {
      const ids = await this.load(chatId);
      return ids.includes(String(msgId || ""));
    },
    /** Merken (idempotent), älteste Einträge fallen weg. Rückgabe = neue Liste. */
    async remember(chatId: string, msgId: string): Promise<string[]> {
      const id = String(msgId || "");
      const ids = await this.load(chatId);
      if (!id) return ids;
      const next = [...ids.filter((x) => x !== id), id].slice(-Math.max(1, maxIds));
      try {
        await store.setItem(openedKey(chatId), JSON.stringify(next));
      } catch {
        // Speichern darf die UI nie blockieren.
      }
      return next;
    },
  };
}

/** Chat-Titel aus der ersten Nutzernachricht ableiten (gekürzt, an Wortgrenze).
 *  Zielmass wie ChatGPT (Messung 17.12.2026: 16–37 Zeichen, Median 25): 48 Zeichen,
 *  nie unter 3 Woerter, Satzzeichen am Schnittende weg. */
export function deriveTitle(raw: string, maxChars = 48): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;
  const cut = cleaned.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(" ");
  let truncated = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
  // Mindestens 3 Woerter: sonst bis zu 6 Woerter weiternehmen, auch wenn es laenger wird.
  if (truncated.split(" ").filter(Boolean).length < 3) {
    const m = cleaned.match(/^\S+(?:\s+\S+){0,5}/);
    if (m && m[0].includes(" ") && m[0].length > truncated.length && m[0].length <= maxChars + 6) truncated = m[0];
  }
  truncated = truncated.replace(/[\s,;:.\-–—/|(\[{]+$/u, "").trim();
  return truncated ? `${truncated}…` : cleaned.slice(0, maxChars) + "…";
}

// ───────────────────────────── Bilder in Chat-Antworten ─────────────────────────────
// Der Server hängt erzeugte Bilder sowohl als Markdown (`![](/generated/…)`) als auch
// als Anlage (`images: [{uri}]`) an. RN lädt nur absolute URIs — und nur harmlose Schemata:
// kein file://, kein http://, keine Steuerzeichen, kein javascript:. Beide Pfade hier
// bündeln die Prüfung, damit Markdown-Renderer und Bild-Anlagen identisch filtern.

const MD_IMAGE_MAX_B64 = 2_000_000;

/** data:image/*-Base64 (nur echte Bildtypen, begrenzte Länge). */
function isDataImage(uri: string): boolean {
  const s = String(uri || "").trim();
  if (!s || s.length > MD_IMAGE_MAX_B64) return false;
  return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s);
}

/** Nur https-URLs und data:image/*-Base64 sind als Bild erlaubt. */
export function safeImageUri(src: string): string | null {
  const s = String(src || "").trim();
  if (!s) return null;
  if (isDataImage(s)) return s;
  if (s.length > 2048) return null;
  if (/\s/.test(s)) return null;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return null;
}

/** Relative Server-Pfade (/generated/…) gegen die Server-URL absolut machen. */
export function absoluteImageUri(raw: string, base: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const direct = safeImageUri(s);
  if (direct) return direct;
  if (!s.startsWith("/") || s.startsWith("//")) return null;
  if (/\s/.test(s)) return null;
  const b = String(base || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(b)) return null;
  return `${b}${s}`;
}

// Server-Basis für relative Bild-URLs (/generated/…). Einmal beim Start gesetzt,
// damit der Markdown-Renderer sie ohne Prop-Durchreichung (App → DilRichText →
// Markdown) auflösen kann.
let imageBaseUrl = "";
export function setImageBaseUrl(base: string): void {
  imageBaseUrl = String(base || "").trim();
}
export function getImageBaseUrl(): string {
  return imageBaseUrl;
}

/** Link auf eine erzeugte Datei? Relativ (`/generated/bericht.docx`) oder absolut. */
export function isGeneratedFileHref(href: string): boolean {
  const h = String(href || "");
  if (!/\.(docx|pptx|xlsx|pdf|csv|zip|txt|md)(?:[?#].*)?$/i.test(h)) return false;
  return h.startsWith("/generated/") || /^https?:/i.test(h);
}

/** Dateiendung einer URL/Pfadangabe in Kleinbuchstaben ("" wenn keine). */
export function fileExtOf(uri: string): string {
  const m = String(uri || "").split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toLowerCase() : "";
}

/** Wochentagsnamen, Index 0 = Montag (wie der Reha-Server plan.strength_days). */
const REHA_DOW = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

/**
 * Wochentagsname des Reha-Tags aus dem Zustand.
 *
 * Der Server liefert `state.today` (YYYY-MM-DD) und `state.weekday` 0-basiert
 * (0 = Montag). Fruehere Server-Versionen schickten ISO (1 = Montag), deshalb
 * wird der Name primaer aus dem DATUM berechnet — der Index ist nur Fallback.
 * Vorher wurde `weekday` als ISO gelesen, dadurch hiess Mittwoch "Dienstag" und
 * das Lagebild zeigte den Plan vom Vortag (Kraft-Tag als "Physio Dresden").
 */
export function rehaTagName(state: { today?: string; weekday?: number } | null | undefined): string {
  const iso = String(state?.today || "");
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(d.getTime())) return REHA_DOW[(d.getDay() + 6) % 7];
  }
  const n = Number(state?.weekday);
  if (Number.isFinite(n)) return REHA_DOW[((Math.trunc(n) % 7) + 7) % 7];
  return "";
}

/**
 * Rueckdatum aus einem Eingabefeld lesen (Reha: Check-in/Sprungtest nachtragen).
 *
 * Akzeptiert "", "TT.MM.", "TT.MM.JJ", "TT.MM.JJJJ" und "JJJJ-MM-TT".
 * Rueckgabe: "" = kein Datum gewaehlt (heute), ISO-String = gueltig,
 * null = unlesbar, unmoegliches Datum oder in der Zukunft.
 * `todayIso` ist der Server-Tag (state.today), damit die App nicht gegen die
 * Geraetezeitzone prueft.
 */
export function parseDatum(text: string, todayIso?: string): string | null {
  const roh = (text || "").trim();
  if (!roh) return "";
  const heute =
    /^\d{4}-\d{2}-\d{2}$/.test(todayIso || "") ? new Date(todayIso + "T00:00:00") : new Date();
  let jahr: number, monat: number, tag: number;
  let m = roh.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    jahr = Number(m[1]);
    monat = Number(m[2]);
    tag = Number(m[3]);
  } else {
    m = roh.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?$/);
    if (!m) return null;
    tag = Number(m[1]);
    monat = Number(m[2]);
    jahr = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : heute.getFullYear();
  }
  const d = new Date(jahr, monat - 1, tag);
  if (d.getFullYear() !== jahr || d.getMonth() !== monat - 1 || d.getDate() !== tag) return null;
  const heuteMitternacht = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate());
  if (d.getTime() > heuteMitternacht.getTime()) return null;
  return `${jahr}-${String(monat).padStart(2, "0")}-${String(tag).padStart(2, "0")}`;
}

/**
 * Filter der Chat-Liste.
 *   "app"    = nur Chats, die auf DIESEM Gerät liegen
 *   "server" = Verläufe, die nur auf dem Server liegen (anderes Gerät/App-Instanz)
 *   "all"    = beides zusammen
 *
 * Das war die Ursache für "ich sehe nur 2 Chats": die Startansicht war "app", also
 * wurden die 542 Server-Verläufe (andere Geräte, WhatsApp, Terminal) ausgeblendet —
 * unsichtbar, aber vorhanden.
 */
export type ChatSourceFilter = "all" | "app" | "server" | "whatsapp" | "terminal";

export function filterChatsBySource<T extends { source?: string; remote?: boolean }>(
  chats: T[],
  filter: ChatSourceFilter,
): T[] {
  const src = (c: T) => c.source || "app";
  if (filter === "all") return chats;
  if (filter === "app") return chats.filter((c) => src(c) === "app" && !c.remote);
  if (filter === "server") return chats.filter((c) => src(c) === "app" && !!c.remote);
  return chats.filter((c) => src(c) === filter);
}

// ---------------------------------------------------------------------------
// Modell-Sheet (Bottom-Sheet in App.tsx)
// ---------------------------------------------------------------------------
// Befund 07.12.2026 (Per: „auswahl irgendwie verbuggt, zu viele modelle?"): Mit den
// 26 Ollama-Cloud-Modellen standen 31 Eintraege in EINER Liste. Das Sheet haengt an
// `justifyContent: flex-end` und hatte keinen Scroll — 31 × ~45 pt ≈ 1.395 pt passen
// nicht in 852 pt Fensterhoehe, die oberen Eintraege (PRO, FLASH) lagen ausserhalb des
// Bildes und waren nicht waehlbar. Deshalb: Hoehe begrenzen + nach Herkunft gruppieren.
export type ModelOption = { key: string; label: string; deactivated?: boolean; group?: string };

/** Ueberschrift je Server-Gruppe; unbekannte/fehlende group → keine Ueberschrift. */
export const MODEL_GROUP_TITLES: Record<string, string> = { kitty: "Kitty", ollama: "Ollama Cloud" };

/**
 * Modelle in Abschnitte teilen (Reihenfolge = erste Vorkunft je Gruppe, innerhalb der
 * Gruppe Server-Reihenfolge). Nicht zusammenhaengende Gruppen landen im selben Abschnitt,
 * damit nie zwei gleichnamige Ueberschriften untereinander stehen.
 */
export function modelSections(options: ModelOption[]): { title: string; items: ModelOption[] }[] {
  const order: string[] = [];
  const buckets = new Map<string, ModelOption[]>();
  for (const o of options) {
    // Eigenen Lookup statt direkter Index-Zugriff: group kommt vom Server und kann
    // "toString"/"constructor"/"__proto__" heißen — dann liefert MODEL_GROUP_TITLES[...]
    // eine Function bzw. ein Objekt, das als React-Child das Sheet crasht (Review R1).
    const g = o?.group || "";
    const title = Object.prototype.hasOwnProperty.call(MODEL_GROUP_TITLES, g) ? MODEL_GROUP_TITLES[g] : "";
    let bucket = buckets.get(title);
    if (!bucket) {
      bucket = [];
      buckets.set(title, bucket);
      order.push(title);
    }
    bucket.push(o);
  }
  return order.map((title) => ({ title, items: buckets.get(title) as ModelOption[] }));
}

/**
 * Modell-Gruppen nach Suchbegriff filtern (leer = alles).
 * Reine Funktion: 33 Modelle in einer Liste sind ohne Filter praktisch nicht
 * bedienbar — der Ollama-Block lag unter dem sichtbaren Rand (18.12.2026).
 * Sucht in Label UND Slug, case-insensitive.
 */
export function filterModelSections(
  sections: { title: string; items: ModelOption[] }[],
  query: string,
): { title: string; items: ModelOption[] }[] {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return sections;
  const trifft = (o: ModelOption) => `${o?.label || ""} ${o?.key || ""}`.toLowerCase().includes(q);
  return sections
    .map((s) => ({ title: s.title, items: (Array.isArray(s.items) ? s.items : []).filter(trifft) }))
    .filter((s) => s.items.length > 0);
}

/**
 * Scroll-Hoehe des Modell-Sheets: 62 % der Fensterhoehe, geklemmt auf 240–560 pt.
 * 240 = mindestens waehlbarer Ausschnitt, 560 = Sheet soll nie den ganzen Chat
 * verdecken. Ungueltige Hoehen (0/NaN) fallen auf 240 statt auf 0 (unsichtbar).
 */
export function modelSheetMaxHeight(windowHeight: number): number {
  const h = Number(windowHeight);
  if (!Number.isFinite(h) || h <= 0) return 240;
  return Math.max(240, Math.min(560, Math.round(h * 0.62)));
}

/** Anzahl je Filter für die Chips — damit nie unklar ist, WARUM ein Chat fehlt. */
export function chatSourceCounts<T extends { source?: string; remote?: boolean }>(
  chats: T[],
): Record<ChatSourceFilter, number> {
  return {
    all: chats.length,
    app: filterChatsBySource(chats, "app").length,
    server: filterChatsBySource(chats, "server").length,
    whatsapp: filterChatsBySource(chats, "whatsapp").length,
    terminal: filterChatsBySource(chats, "terminal").length,
  };
}

/** Ab dieser Breite (px) stehen Liste und Chat nebeneinander (iPad 1024, Split-View). */
export const SPLIT_AB_PX = 700;

/** Entscheidet das Zwei-Spalten-Layout. Eigene Funktion, damit die Grenze testbar ist. */
export function istBreitLayout(breite: number): boolean {
  return Number.isFinite(breite) && breite >= SPLIT_AB_PX;
}

/** Breite der linken Liste: 34 % der Flaeche, aber nie unter 280 und nie ueber 380 px. */
export function splitListenBreite(breite: number): number {
  if (!Number.isFinite(breite) || breite <= 0) return 280;
  return Math.min(380, Math.max(280, Math.round(breite * 0.34)));
}

// ---------------------------------------------------------------------------
// Chat-Sync: der Server ist die Wahrheit, das Gerät nur der Cache
// ---------------------------------------------------------------------------
// Vorher (gemessen 09.12.2026, /api/chats?limit=300 gegen 479 Chats):
//   * Der Server deckelt bei 300 Eintraegen; iPhone und iPad konnten deshalb
//     unterschiedliche Ausschnitte sehen.
//   * Server-Titel (data/chat-titles.json, Prioritaet manual > llm > derived)
//     wurden fuer lokale Chats verworfen (`known === true` -> `continue`), also
//     stand auf zwei Geraeten derselbe Chat mit verschiedenen Titeln.
//   * Die Server-Liste lag nur im State (`remoteChats`), nicht auf der Platte:
//     nach einem Neustart ohne Netz fehlten alle Chats des anderen Geraets.
// Diese Funktionen sind rein (kein React, kein fetch) und damit testbar.
export type ServerChat = {
  id?: string | null;
  key?: string | null;
  source?: string | null;
  title?: string | null;
  preview?: string | null;
  updatedAt?: number | string | null;
  known?: boolean | null;
  active?: boolean | null;
  pinned?: boolean | null;
  starred?: boolean | null;
  archived?: boolean | null;
};

export type SyncChatLike = {
  id: string;
  title?: string;
  updatedAt?: number;
  remote?: boolean;
  serverKey?: string;
  source?: string;
  readOnly?: boolean;
  /** Marken vom Server (data/chat-marks.json): angeheftet, Stern, Archiv. */
  pinned?: boolean;
  starred?: boolean;
  archived?: boolean;
  /** Vorschau der letzten Nachricht (Server-Liste) — die Huelle hat keinen Verlauf. */
  preview?: string;
  /** Lokal bewusst gesetzter Titel — wird vom Server nicht ueberschrieben. */
  titleManual?: boolean;
};

export type ChatSyncErgebnis<T> = {
  chats: T[];
  remote: SyncChatLike[];
  stats: { bekannt: number; titelUebernommen: number; neu: number; unbrauchbar: number; doppelt: number };
};

/** Titel aus Server-Daten: Steuerzeichen weg, begrenzt, Platzhalter = leer. */
/** Steuerzeichen/Bidi/ZWSP entfernen — gemeinsame Basis fuer Titel und Vorschau. */
const UNSICHTBAR = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** Schneidet, ohne ein Surrogat-Paar zu zerteilen (sonst lone surrogate im UI). */
function schneideText(s: string, maxLen: number): string {
  let t = s.slice(0, Math.max(0, maxLen));
  const letztes = t.charCodeAt(t.length - 1);
  if (letztes >= 0xd800 && letztes <= 0xdbff) t = t.slice(0, -1);
  return t;
}

export function saubererChatTitel(roh: unknown, maxLen = 200): string {
  const t = schneideText(String(roh ?? "").replace(UNSICHTBAR, " ").replace(/\s+/g, " ").trim(), maxLen);
  if (!t) return "";
  if (/^\(?(ohne titel|unbenannt|untitled|new chat|neuer chat)\)?$/i.test(t)) return "";
  return t;
}

/** Vorschau der letzten Nachricht: gleiche Bereinigung, aber Platzhalter bleiben Text. */
export function saubereVorschau(roh: unknown, maxLen = 300): string {
  return schneideText(String(roh ?? "").replace(UNSICHTBAR, " ").replace(/\s+/g, " ").trim(), maxLen);
}

/** Session-Dateiname als serverKey: nur unkritische Zeichen, max 512. */
export function saubererServerKey(roh: unknown): string | undefined {
  const s = String(roh ?? "").trim();
  // Fuehrender Punkt raus: "..", "..." und ".bashrc" sind keine Session-Dateinamen,
  // sondern Pfad-Fragmente. Erlaubt bleibt [A-Za-z0-9] am Anfang, dann . _ -
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,511}$/.test(s) ? s : undefined;
}

/**
 * Naechste Remote-Huellen-Liste.
 *
 * Regel: eine leere Server-Antwort loescht den Cache NICHT sofort (sonst ist der
 * Chats-Tab nach einem 200 + {chats:[]} offline leer). Erst wenn zwei Syncs
 * hintereinander leer waren (`leerBestaetigt`), gilt der Server als wirklich leer.
 */
export function naechsteRemoteListe<T>(next: readonly T[], alt: readonly T[], leerBestaetigt = false): T[] {
  const n = Array.isArray(next) ? next.slice() : [];
  const a = Array.isArray(alt) ? alt.slice() : [];
  if (n.length) return n;
  if (!a.length) return a;
  return leerBestaetigt ? [] : a;
}

/**
 * Nutzlast fuer den Remote-Cache: echte Bytes (UTF-8) zaehlen, nicht UTF-16-Zeichen
 * (Umlaute/Emoji kosten 2-4 Byte). Ueber dem Budget wird hinten gekuerzt, weil die
 * Liste nach Zeit sortiert ist. `anzahl` sagt dem Aufrufer, wie viele Eintraege
 * wirklich drin sind — kleiner als die Liste = Hinweis an den Nutzer.
 */
export function remoteCachePayload(
  liste: readonly unknown[],
  maxBytes = 512 * 1024,
): { payload: string | null; anzahl: number } {
  const enc = new TextEncoder();
  const arr = Array.isArray(liste) ? liste.slice() : [];
  if (!arr.length) return { payload: "[]", anzahl: 0 };
  for (let n = arr.length; n >= 1; n = n > 1 ? Math.floor(n * 0.8) : 0) {
    const s = JSON.stringify(arr.slice(0, n));
    if (enc.encode(s).length <= maxBytes) return { payload: s, anzahl: n };
  }
  return { payload: null, anzahl: 0 };
}

/** Server-Zeitstempel: ms oder Sekunden, alles andere = 0 (nie Date.now() erfinden). */
export function serverZeit(wert: unknown): number {
  const n = typeof wert === "number" ? wert : Number(wert);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Sekunden (10 Stellen, 1e9 s = 2001 bis 1e12 s = Jahr 33658) auf ms heben.
  // Alles andere bleibt wie geliefert — kleine Werte sind keine Sekunden, sondern
  // Millisekunden (Tests, Fixtures) und werden NICHT mit 1000 multipliziert.
  const ms = n >= 1e9 && n < 1e12 ? Math.round(n * 1000) : Math.round(n);
  // Obergrenze: ein manipulierter Zeitstempel darf einen Chat nicht dauerhaft
  // oben anpinnen (Reihenfolge-Angriff). Mehr als 1 Tag Zukunft = unbrauchbar.
  if (ms > Date.now() + 86400_000) return 0;
  return ms;
}

/**
 * Fuehrt lokale Chats und die Server-Liste zusammen.
 *
 * Regeln (bewusst einfach, damit beide Geraete dasselbe Ergebnis bekommen):
 *  1. Server-Eintrag mit `known === true` gehoert zu einem lokalen Chat:
 *     Titel und Zeit werden uebernommen (Server gewinnt), ausser der Titel ist
 *     lokal manuell gesetzt. Der Chat bleibt lokal, wird nicht als `remote` gefuehrt.
 *  2. Alle anderen Server-Eintraege werden `remote` (nur Huelle, Verlauf kommt
 *     beim Oeffnen ueber /api/session/<id>).
 *  3. Doppelte Server-Eintraege (gleiche id) zaehlen einmal; unbrauchbare
 *     Eintraege (keine id, id > 512 Zeichen) werden verworfen und gezaehlt.
 *  4. Die Reihenfolge richtet sich nach `updatedAt` (neueste zuerst) — auf jedem
 *     Geraet gleich, weil beide dieselbe Server-Zeit bekommen.
 */
export function mergeServerChats<T extends SyncChatLike>(
  lokal: readonly T[],
  serverListe: readonly ServerChat[],
  opts: { titelAufLokal?: boolean } = {},
): ChatSyncErgebnis<T> {
  const titelAufLokal = opts.titelAufLokal !== false;
  const stats = { bekannt: 0, titelUebernommen: 0, neu: 0, unbrauchbar: 0, doppelt: 0 };
  const lokaleListe = Array.isArray(lokal) ? lokal : [];
  const chats: T[] = lokaleListe.map((c) => ({ ...c }));

  const perId = new Map<string, T>();
  const perKey = new Map<string, T>();
  for (const c of chats) {
    if (c && c.id) perId.set(String(c.id), c);
    if (c && c.serverKey) perKey.set(String(c.serverKey), c);
  }

  const remote: SyncChatLike[] = [];
  const gesehen = new Set<string>();

  for (const roh of Array.isArray(serverListe) ? serverListe : []) {
    const id = roh && roh.id != null ? String(roh.id).trim() : "";
    if (!id || id.length > 512) {
      stats.unbrauchbar++;
      continue;
    }
    if (gesehen.has(id)) {
      stats.doppelt++;
      continue;
    }
    gesehen.add(id);

    const titel = saubererChatTitel(roh.title);
    const zeit = serverZeit(roh.updatedAt);
    const key = saubererServerKey(roh.key);
    const lokalTreffer = perId.get(id) || (key ? perKey.get(key) : undefined);

    if (roh.known === true && lokalTreffer) {
      stats.bekannt++;
      if (titelAufLokal && titel && !lokalTreffer.titleManual && lokalTreffer.title !== titel) {
        lokalTreffer.title = titel;
        stats.titelUebernommen++;
      }
      if (zeit > (lokalTreffer.updatedAt || 0)) lokalTreffer.updatedAt = zeit;
      if (key && lokalTreffer.serverKey !== key) lokalTreffer.serverKey = key;
      // Marken (angeheftet/Stern/Archiv) gelten geraeteuebergreifend: der Server ist
      // die Wahrheit, lokal wird nur gespiegelt.
      if (typeof roh.pinned === "boolean") lokalTreffer.pinned = roh.pinned;
      if (typeof roh.starred === "boolean") lokalTreffer.starred = roh.starred;
      if (typeof roh.archived === "boolean") lokalTreffer.archived = roh.archived;
      continue;
    }
    if (lokalTreffer) continue; // lokal schon vorhanden (kein zweiter Eintrag)

    stats.neu++;
    remote.push({
      id,
      title: titel || "(ohne Titel)",
      updatedAt: zeit || 0,
      remote: true,
      serverKey: key,
      preview: saubereVorschau(roh.preview),
      source: roh.source === "whatsapp" ? "whatsapp" : roh.source === "terminal" ? "terminal" : "app",
      readOnly: roh.source === "whatsapp" || roh.source === "terminal",
      ...(roh.pinned === true ? { pinned: true } : {}),
      ...(roh.starred === true ? { starred: true } : {}),
      ...(roh.archived === true ? { archived: true } : {}),
    });
  }

  remote.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  // Archivierte Chats verschwinden aus der Hauptliste (der Server filtert sie dort
  // schon heraus; lokal bekannte Chats tragen die Marke erst nach dem Sync).
  const sichtbar = chats.filter((c) => !c.archived);
  return { chats: sichtbar, remote, stats };
}

// ---------------------------------------------------------------------------
// Server-Neustart: wann muss die App die Teilantwort nachladen?
// ---------------------------------------------------------------------------
// Ein Turn, der wegen eines Server-Neustarts stirbt, ist kein Endzustand: der Server
// persistiert den Turn (turn-store) und schreibt die Teilantwort bzw. den Auto-Retry
// in die Session-Datei — oft erst 1-2 s nach dem Reconnect. Die App laedt deshalb
// nach diesen Fehlerarten 2x im Abstand von 3 s nach und ersetzt die Fehlerblase
// durch den Text, statt eine leere/abgebrochene Blase stehen zu lassen.
export const RESTART_RELOAD_DELAYS_MS: readonly number[] = [0, 3000];

/** Fehlerarten, nach denen ein Nachladen sinnvoll ist (Server lebt wieder). */
export function isRestartErrorKind(kind: string, text?: string): boolean {
  const k = String(kind || "").trim().toLowerCase();
  if (k === "server_restart" || k === "engine_down") return true;
  return isRestartErrorText(text);
}

/** Textvariante (aeltere Server ohne `kind`-Feld). */
export function isRestartErrorText(text?: string): boolean {
  return /server wurde neu gestartet|server neu gestartet|server nicht bereit/i.test(String(text || ""));
}

/**
 * Secrets/PII aus Fehlertexten entfernen, BEVOR sie das Gerät verlassen.
 *
 * Review-Fund 23.11.2026 (security-reviewer, gemessen): eine reine Denylist
 * (URLs + 24-Zeichen-Alnum) ließ 9 von 10 echten Fällen unverändert —
 * `Bearer eyJ…`, `{"token":"s3cr3t"}`, `?token=abc123def`, `basic dXNlcjpwYXNz+…`,
 * `sk-live-4f3c/8ab+9de=`, `client_secret: 9f8e…`, `pw=Hunter2!`.
 * Deshalb umgekehrt: erst gezielt Werte nach Schlüsselworten/JWT/Base64 ersetzen,
 * am Ende auf eine Zeichen-WHITELIST filtern (wirft Quotes, Backslashes, Klammern,
 * Bidi-/Unicode-Tag-Zeichen weg — damit ist auch Injection in ein künftiges
 * Dashboard unmöglich).
 */
export function redigiere(text: string): string {
  let s = String(text ?? "");
  // 1) Werte nach Schlüsselwort: token=…, "password": …, Authorization: Bearer …
  s = s.replace(/(token|secret|passwort|password|passwd|pw|apikey|api[-_]key|key|bearer|authorization)[\s"']*[=:][\s"']*\S+/gi, "$1=#");
  // 2) Wörter mit Token-Charakter: JWT-Segmente, Base64 (inkl. + / = .), Hashes.
  //    Kein Ziffern-Zwang mehr: sonst überlebte ein 200-Zeichen-Buchstabentoken die
  //    Redaktion und wurde vom 160-Zeichen-Cap nur halb abgeschnitten (Review 23.11.2026).
  s = s.replace(/[A-Za-z0-9+/=_.-]{20,}/g, "#tok");
  // 2b) Hex-Hashes ab 16 Zeichen (oft ohne Ziffer+Buchstaben-Mix erkannt)
  s = s.replace(/\b[0-9a-f]{16,}\b/gi, "#tok");
  // 2c) PII: IP, E-Mail, Telefon, Home-Pfade mit Benutzernamen
  s = s.replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "#ip");
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "#mail");
  s = s.replace(/\+?\d[\d /()-]{7,}\d/g, "#nr");
  s = s.replace(/\/(?:Users|home)\/[^\s"']+/g, "#pfad");
  // 3) JSON-/Quoted-Werte
  s = s.replace(/"[^"]{8,}"/g, '"#"');
  // 4) Whitelist: alles außer Buchstaben (inkl. Umlaute), Ziffern und dieser Satzzeichen raus
  s = s.replace(/[^A-Za-z0-9äöüÄÖÜß .,:;/()_+#@!?%\-]/g, " ");
  return s.replace(/\s{2,}/g, " ").trim();
}

/**
 * Erste Komponente aus einem React-`componentStack` ("   in Dil (at Dil.tsx:1200)").
 * Wird von der Fehler-Grenze (SichererBlock) für die Telemetrie genutzt — bewusst
 * hier in lib.ts, damit es ohne React-Native-Laufzeit testbar ist.
 */
export function firstFrame(componentStack?: string): string {
  // Längen-Cap VOR dem Split: ein riesiger componentStack würde sonst im Crash-Pfad
  // viele MB Zeilen-Array allokieren (Review-Fund 23.11.2026).
  const zeilen = String(componentStack || "")
    .slice(0, 4_000)
    .split("\n")
    .map((z) => z.trim())
    .filter((z) => z.startsWith("in "));
  const m = (zeilen[0] || "").match(/in ([A-Za-z0-9_$.]+)/);
  return m ? m[1].slice(0, 40) : "";
}


/**
 * Render-Fenster für lange Verläufe: die FlatList bekommt nur die letzten `window`
 * Nachrichten. Alles darüber wird erst auf Anforderung nachgeladen (Kopfzeile
 * „Ältere Nachrichten laden"), damit der erste Layout nicht den ganzen Verlauf
 * aufbauen muss. Schlüssel sind Nachrichten-IDs, deshalb ist der Ausschnitt
 * index-unabhängig (kein Springen/Verwechseln beim Nachladen).
 */
export const CHAT_WINDOW_INIT = 60;
export const CHAT_WINDOW_STEP = 60;
/**
 * Obergrenze für das AUTOMATISCHE Nachladen beim Hochscrollen (4 Stufen à 60).
 *
 * Bewusst gedeckelt: Build 132 starb nativ beim Öffnen eines Verlaufs mit 114
 * Nachrichten + 31 DIL-Blöcken. Ein einziger Wisch darf deshalb nicht den ganzen
 * Verlauf in die FlatList ziehen (Review HIGH, 27.11.). Alles darüber bleibt eine
 * bewusste Nutzeraktion über den Knopf „X ältere Nachrichten laden“.
 */
export const CHAT_WINDOW_MAX = 240;

export function chatWindowSlice<T>(messages: T[], window: number): T[] {
  if (!Array.isArray(messages)) return [];
  const n = Number.isFinite(window) ? Math.floor(window) : CHAT_WINDOW_INIT;
  if (n <= 0 || messages.length <= n) return messages;
  return messages.slice(messages.length - n);
}

/**
 * Spiegelung zwischen zwei Offset-Welten (Befund 27.11.2026, „letzte Nachricht nicht
 * direkt da"): Die Chatliste rendert `inverted` — dort ist `contentOffset.y = 0` das
 * ENDE (neueste Nachricht), und RN muss dafür gar nicht scrollen. Der ScrollPilot rechnet
 * dagegen in einer normalen Liste (`0` = oberer Rand, `maxScroll` = unten).
 * Die Abbildung ist selbstinvers: `mirrorOffset(max, 0) === max`, `mirrorOffset(max, max) === 0`.
 */
export function mirrorOffset(maxScroll: number, y: number): number {
  const m = Number.isFinite(maxScroll) ? Math.max(0, maxScroll) : 0;
  const v = Number.isFinite(y) ? y : 0;
  return m - Math.max(0, Math.min(m, v));
}

/** Wie viele Nachrichten liegen oberhalb des Render-Fensters? */
export function chatWindowHidden<T>(messages: T[], window: number): number {
  if (!Array.isArray(messages)) return 0;
  const n = Number.isFinite(window) ? Math.floor(window) : CHAT_WINDOW_INIT;
  if (n <= 0) return 0;
  return Math.max(0, messages.length - chatWindowSlice(messages, n).length);
}

/** Ab diesem Abstand (pt) zum Listenanfang gilt „der Nutzer ist oben angekommen“. */
const AUTO_OLDER_TRIGGER_PX = 150;
/** Mindestpause zwischen zwei automatischen Nachlade-Schritten (ms). */
const AUTO_OLDER_COOLDOWN_MS = 400;

/**
 * Soll beim Hochscrollen automatisch der nächste Verlaufsblock geladen werden?
 *
 * Bisher gab es nur einen Knopf „X ältere Nachrichten laden“ — beim Öffnen eines langen
 * Chats sah man also die letzten 60 Nachrichten und musste für den Rest tippen
 * (Rückmeldung 27.11.2026: „Nachrichten laden nach, die anderen egal“). Jetzt lädt die
 * Liste nach, sobald man oben ankommt; die Höhen-Korrektur macht `ScrollPilot.beginPrepend`.
 *
 * Bewusst pur und ohne Timer: der Cooldown verhindert, dass ein einziger Wisch alle
 * Stufen auf einmal zieht (die FlatList feuert `onScroll` mit 32 ms Drosselung).
 *
 * `window` ist Pflicht (Review HIGH, Runde 2): ohne die aktuelle Fenstergröße feuerte der
 * Pfad auch dann, wenn das Fenster schon am Deckel stand — alle 400 ms `beginPrepend`,
 * dessen TTL (1000 ms) länger ist als der Cooldown. Der nächste echte Höhenzuwachs
 * (Streaming/DIL) wurde dann als Prepend gedeutet und verschob den Offset falsch.
 */
export function shouldAutoLoadOlder(s: {
  offsetY: number;
  hidden: number;
  now: number;
  last: number;
  window: number;
}): boolean {
  if (!Number.isFinite(s.offsetY) || s.offsetY >= AUTO_OLDER_TRIGGER_PX) return false;
  if (!Number.isFinite(s.hidden) || s.hidden <= 0) return false;
  if (!Number.isFinite(s.window) || s.window >= CHAT_WINDOW_MAX) return false;
  const now = Number.isFinite(s.now) ? s.now : 0;
  const last = Number.isFinite(s.last) ? s.last : 0;
  return now - last >= AUTO_OLDER_COOLDOWN_MS;
}

/**
 * Nächstes Fenster nach einem automatischen Nachlade-Schritt.
 *
 * Deckelt nach oben, senkt aber NIE (Review HIGH, Runde 2): nach manuellem Laden
 * (z. B. 600 Nachrichten) hätte `Math.min(w+60, 240)` das Fenster auf 240 zurückgesetzt —
 * 360 Bubbles wären beim Hochscrollen verschwunden, ein harter Sprung im Verlauf.
 */
export function nextAutoWindow(window: number): number {
  const w = Number.isFinite(window) ? Math.floor(window) : CHAT_WINDOW_INIT;
  // `window <= 0` heißt in chatWindowSlice/chatWindowHidden „alles rendern“ — nicht anfassen,
  // sonst würde der Auto-Pfad dieses Fenster auf 60 „senken“ (Review Runde 3).
  if (w <= 0) return w;
  if (w >= CHAT_WINDOW_MAX) return w;
  return Math.min(w + CHAT_WINDOW_STEP, CHAT_WINDOW_MAX);
}

/**
 * Nächstes Fenster nach einem Tipp auf „ältere Nachrichten laden“.
 *
 * Wie nextAutoWindow ungedeckelt nach oben (der Nutzer entscheidet), aber nie über die
 * tatsächliche Verlaufslänge hinaus (Review Runde 2/3) und nie kleiner als vorher.
 */
export function nextManualWindow(window: number, total: number): number {
  const w = Number.isFinite(window) ? Math.floor(window) : CHAT_WINDOW_INIT;
  const len = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  if (len <= 0) return w;
  if (w >= len) return w;
  return Math.min(w + CHAT_WINDOW_STEP, len);
}

/**
 * Bild-Vorschau nach Reload (26.11.2026): lokal haengt an der Bubble die Datei-URI des
 * Pickers (file:///…/Caches/…), die nach Cache-Purge oder App-Neustart tot ist - der
 * Server hat dieselbe Datei aber unter /generated/chat/… . Hier werden die Server-
 * Anhaenge auf die passenden lokalen Nutzer-Blasen gezogen. Zuordnung: Reihenfolge der
 * Blasen mit Bild-Anhang (beide Listen sind chronologisch), nicht Textvergleich —
 * der Server-Text enthaelt zusaetzlich den Bild-Kontext.
 */
export function preferServerAttachments<
  T extends { role?: string; attachments?: unknown[] },
  S extends { role?: string; attachments?: unknown[] },
>(local: T[], server: S[], resolve: (list: unknown[]) => unknown[] | undefined): T[] {
  const localList = Array.isArray(local) ? local : [];
  const srvList = Array.isArray(server) ? server : [];
  const isImg = (m: { attachments?: unknown[] }) =>
    Array.isArray(m.attachments) && m.attachments.some((a) => String((a as { kind?: string } | null)?.kind || "") === "image");
  const srvImgs = srvList.filter((m) => m.role === "user" && isImg(m));
  if (!srvImgs.length) return localList;
  let k = 0;
  return localList.map((m) => {
    if (m.role !== "user" || !isImg(m) || k >= srvImgs.length) return m;
    const resolved = resolve(srvImgs[k].attachments as unknown[]);
    k += 1;
    if (!resolved || !resolved.length) return m;
    return { ...m, attachments: resolved };
  });
}

/**
 * Entscheidung „Turn live fortsetzen statt pollen" (26.11.2026).
 *
 * Per: „bei rausklicken aus App immer Chat wird geladen … anstatt wirklich live
 * verbunden". Live-Resume braucht einen Anker (turnId) und eine offene KI-Bubble;
 * ohne Anker (fremder App-Lauf) bleibt nur das Session-Polling.
 */
export function shouldResumeLive(input: {
  hasAnchorTurnId?: string;
  hasActiveStream?: boolean;
  hasAssistantBubble?: boolean;
  hasUserMessage?: boolean;
  alreadyResuming?: boolean;
  readOnly?: boolean;
}): boolean {
  if (!input) return false;
  if (input.alreadyResuming) return false;
  if (input.hasActiveStream) return false;
  if (input.readOnly) return false;
  if (!String(input.hasAnchorTurnId || "").trim()) return false;
  return !!input.hasAssistantBubble && !!input.hasUserMessage;
}

/**
 * Zweites Geraet: was tun, wenn der Server einen laufenden Turn meldet, die App
 * ihn aber noch nie gesehen hat? (Sprint S6, 02.12.2026)
 *
 * Befund: iPad und iPhone teilen den Chat, aber der Turn-Anker (turnId/lastSeq)
 * lebte nur im Geraet, das gesendet hat. Das andere Geraet pollte die Session und
 * zeigte "Antwort wird geladen …" statt live mitzulesen — oder gar nichts, weil es
 * noch keine Blase fuer den Turn hatte.
 *
 *   "load_first" — Frage fehlt lokal: erst Session laden (der Server hat den Prompt
 *                  schon geschrieben), dann anhaengen.
 *   "attach"     — Frage da, Blase fehlt oder steht: anhaengen (Bubble ggf. anlegen).
 *   "wait"       — nichts tun (kein Turn, kein Anker oder Nur-Lese-Chat).
 */
export function planCrossDeviceAttach(input: {
  running?: boolean;
  turnId?: string;
  hasUserMessage?: boolean;
  readOnly?: boolean;
}): "load_first" | "attach" | "wait" {
  if (!input) return "wait";
  if (!input.running || input.readOnly) return "wait";
  if (!String(input.turnId || "").trim()) return "wait";
  if (!input.hasUserMessage) return "load_first";
  return "attach";
}

/**
 * URL fuer das LESENDE Anhaengen an einen Turn (Sprint S6, 02.12.2026).
 *
 * Statt POST /api/chat/stream mit `resume` (Sendepfad) holt das zweite Geraet die
 * fehlenden Events ueber GET und bekommt danach live weiter — ohne die Moeglichkeit,
 * versehentlich einen neuen Turn zu starten.
 */
export function attachUrl(base: string, chatId: string, turnId: string, since = 0): string {
  const b = String(base || "").replace(/\/+$/, "");
  const c = encodeURIComponent(String(chatId || ""));
  const t = encodeURIComponent(String(turnId || ""));
  const s = Math.max(0, Math.floor(Number(since) || 0));
  return `${b}/api/chat/${c}/stream?turnId=${t}&since=${s}`;
}

/**
 * Persoenliche Einstellungen (Sprint S4): Typ + Absicherung der Server-Antwort.
 * Fehlende/fremde Felder duerfen die Anzeige nicht mit `undefined` fuellen.
 */
export type KittySettings = {
  language: "de" | "en";
  voice: string;
  defaultModel: string;
  showActivity: boolean;
  showThinking: boolean;
  memoryEnabled: boolean;
  compactAuto: boolean;
  // Sprint v04-rest (17.12.2026): Anzeige-Schluessel, die die App wirklich benutzt.
  fontSize: "s" | "m" | "l";
  haptics: boolean;
  sendOnEnter: boolean;
  showSources: boolean;
  thinkingEffort: "low" | "high" | "max";
  ttsSpeed: number; // 0.5 .. 2.0
  showTimestamps: boolean;
  answerStyle: "short" | "normal" | "detailed";
};

/** Alle Schluessel mit Vorgabe (Server-Defaults aus routes/settings.js). */
export function defaultSettings(): KittySettings {
  return normalizeSettings({}) as KittySettings;
}

/**
 * Server-Antwort absichern: fehlende/fremde Felder duerfen die Anzeige nicht
 * mit `undefined` fuellen (Review-Befund MEDIUM, 17.12.2026).
 */
export function normalizeSettings(raw: any): KittySettings | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const bool = (v: any, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  // Sprechtempo: nur 0.5 .. 2.0 zulassen, alles andere faellt auf 1 zurueck
  // (expo-speech wirft bei unsinnigen Raten bzw. spricht unverstaendlich schnell).
  const roh = Number(raw.ttsSpeed);
  const ttsSpeed = Number.isFinite(roh) && roh >= 0.5 && roh <= 2 ? Math.round(roh * 10) / 10 : 1;
  return {
    language: raw.language === "en" ? "en" : "de",
    voice: typeof raw.voice === "string" ? raw.voice : "de-DE",
    defaultModel: typeof raw.defaultModel === "string" ? raw.defaultModel : "",
    showActivity: bool(raw.showActivity, true),
    showThinking: bool(raw.showThinking, true),
    memoryEnabled: bool(raw.memoryEnabled, true),
    compactAuto: bool(raw.compactAuto, true),
    fontSize: raw.fontSize === "s" || raw.fontSize === "l" ? raw.fontSize : "m",
    haptics: bool(raw.haptics, true),
    sendOnEnter: bool(raw.sendOnEnter, true),
    showSources: bool(raw.showSources, true),
    thinkingEffort: raw.thinkingEffort === "low" || raw.thinkingEffort === "max" ? raw.thinkingEffort : "high",
    ttsSpeed,
    showTimestamps: bool(raw.showTimestamps, true),
    answerStyle: raw.answerStyle === "short" || raw.answerStyle === "detailed" ? raw.answerStyle : "normal",
  };
}

/** Welche Schluessel der Server wirklich geliefert hat (fuer den lokalen Zusatzstand). */
export function settingsServerKeys(raw: any): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.keys(raw);
}

/**
 * Schluessel, die der Server (noch) nicht kennt, kommen aus dem lokalen Speicher.
 * Ohne diesen Zusatz waeren die neuen Regler reine Attrappen: PATCH /api/settings
 * verwirft unbekannte Schluessel, die Antwort traegt sie nicht — der Wert wuerde
 * beim naechsten Laden wieder auf die Vorgabe springen.
 * Rueckgabe nennt die lokal gehaltenen Schluessel (fuer den Hinweis im Sheet).
 */
export function overlayLocalSettings(
  base: KittySettings,
  serverKeys: string[],
  local: any,
): { settings: KittySettings; lokal: string[] } {
  const lokal: string[] = [];
  if (!local || typeof local !== "object" || Array.isArray(local)) return { settings: base, lokal };
  const bekannt = new Set(serverKeys);
  // Nur die Anzeige-Schluessel duerfen lokal nachgefuehrt werden — Server-Werte
  // (Sprache, Stimme, Gedaechtnis) bleiben Sache des Servers.
  const erlaubt: (keyof KittySettings)[] = [
    "fontSize", "haptics", "sendOnEnter", "showSources", "thinkingEffort", "ttsSpeed", "showTimestamps", "answerStyle",
  ];
  const geprueft = normalizeSettings(local);
  if (!geprueft) return { settings: base, lokal };
  const out: KittySettings = { ...base };
  for (const key of erlaubt) {
    if (bekannt.has(key)) continue; // Server ist die Quelle
    if (local[key] === undefined) continue;
    (out as any)[key] = geprueft[key];
    lokal.push(String(key));
  }
  return { settings: out, lokal };
}

/** Schriftgroessen-Faktor fuer fontSize s/m/l (1 = Standard 15/22). */
export function fontScaleFor(fontSize: KittySettings["fontSize"]): number {
  if (fontSize === "s") return 0.87;
  if (fontSize === "l") return 1.15;
  return 1;
}

/** Dauer eines Turns als „3,4 s“ (deutsche Schreibweise, eine Nachkommastelle). */
export function formatTurnDuration(ms: number): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  const s = n / 1000;
  if (s < 10) return `${s.toFixed(1).replace(".", ",")} s`;
  return `${Math.round(s)} s`;
}

export type SourceRef = { url: string; title: string };

/**
 * Quellen aus dem done-Event absichern: nur http(s), Dubletten raus, max. 8.
 * Fremde Schemata (javascript:, data:, file:) wuerden beim Antippen in Linking
 * landen — deshalb hier hart filtern, nicht erst im Chip.
 */
export function normalizeSources(raw: any): SourceRef[] {
  if (!Array.isArray(raw)) return [];
  const out: SourceRef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const url = typeof (item as any).url === "string" ? (item as any).url.trim() : "";
    if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 2000) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const titel = typeof (item as any).title === "string" ? (item as any).title.trim().slice(0, 160) : "";
    out.push({ url, title: titel });
    if (out.length >= 8) break;
  }
  return out;
}

/** Anzeigename einer Quelle: Domain ohne „www.“ (Fallback: der ganze Titel). */
export function sourceDomain(url: string): string {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(url || ""));
  if (!m) return String(url || "").slice(0, 40);
  return m[1].replace(/^www\./i, "").toLowerCase().slice(0, 60);
}


/**
 * Wie viele user-Nachrichten stehen VOR der bearbeiteten Nachricht?
 * Grundlage fuer POST /api/chat/truncate { keepUserTurns } (Sprint v04-rest).
 *
 * Wird gebraucht, wenn der lokale Verlauf nicht vollstaendig ist (fremder Chat
 * auf 300 Nachrichten gekuerzt, verdichteter Verlauf): dann zaehlt die App in der
 * Server-Session. Zuordnung:
 *   1. ueber die Nachrichten-id (eindeutig),
 *   2. sonst ueber den Text — und zwar die LETZTE Fundstelle.
 * Warum die letzte: frisch gesendete Nachrichten haben lokal ids wie `u…`, die es
 * serverseitig nicht gibt, der Text-Weg ist also der Normalfall. Bei doppeltem
 * Text („weiter“) liefert die erste Fundstelle einen zu KLEINEN Wert — der Server
 * wuerde dann zu viel loeschen (irreversibel). Die letzte Fundstelle ergibt im
 * Zweifel einen zu GROSSEN Wert: es bleibt Verlauf stehen, nichts geht verloren.
 * Nicht zuordenbar (leerer Text, kein Treffer) → null, dann wird nicht geschnitten.
 */
export function keepUserTurnsBefore(
  messages: { id?: unknown; role?: unknown; text?: unknown }[] | null | undefined,
  msgId: string,
  text: string,
): number | null {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const id = String(msgId || "");
  // Auch der id-Weg sucht von hinten: serverseitig doppelte ids wuerden sonst —
  // wie beim Text — eine zu kleine Zahl und damit zu viel Loeschung ergeben.
  let pos = -1;
  if (id) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i] && String(messages[i].id ?? "") === id) { pos = i; break; }
    }
  }
  if (pos < 0) {
    const gesucht = String(text || "").replace(/\s+/g, " ").trim();
    if (!gesucht) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || m.role !== "user") continue;
      if (String(m.text ?? "").replace(/\s+/g, " ").trim() === gesucht) {
        pos = i; // letzte Fundstelle: lieber zu viel behalten als zu viel loeschen
        break;
      }
    }
  }
  if (pos < 0) return null;
  let n = 0;
  for (let i = 0; i < pos; i++) if (messages[i]?.role === "user") n++;
  return n;
}
