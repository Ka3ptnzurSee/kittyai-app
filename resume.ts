// Einheitlicher Resume-Pfad fuer einen laufenden/abgeschlossenen Turn
// (Sprint 02.12.2026).
//
// Warum: send() hatte FUENF verschachtelte Retry-/Resume-Wege (StreamInterrupted
// 5x, retriable 3x, Fallback-Stream, reloadFromServer, serverTurnStillRunning).
// Jeder baute eine neue SSE-Verbindung auf. Gemessen in client-errors.sqlite:
// 56 von 168 echten Fehlern waren aborted/not_sent/engine_down — die Schleifen
// haben sich gegenseitig ueberholt und Antworten doppelt oder gar nicht angezeigt.
//
// Neuer Weg (wie OpenAI background:true + response-ID / Claude index+ping):
//   1. Server haelt den Turn-Zustand durable (turn_events in turns.sqlite).
//   2. Client merkt sich turnId + lastSeq (streamStateRef) und holt bei Abbruch
//      GENAU die fehlenden Events: GET /api/turn/<id>?since=<lastSeq>.
//   3. Der Snapshot wird GESETZT, nicht angehaengt -> idempotent, keine Doppel-Texte.
//
// Die Funktionen hier sind rein (kein React, kein globaler State) und deshalb
// mit node --test pruefbar.

export type TurnEvent = { seq?: number; type?: string; data?: unknown };

export type TurnSnapshot = {
  turnId: string;
  state: string;
  seq: number;
  events: TurnEvent[];
  result: TurnResult | null;
  error: string | null;
  ageMs: number;
  done: boolean;
};

export type TurnResult = {
  reply?: string;
  activity?: unknown[];
  dil?: unknown[];
  images?: { uri?: string }[];
  thinking?: string;
  incomplete?: boolean;
  /** Turn-Laufzeit (Sprint v04-rest) — fehlt, wenn der Server sie nicht mitschickt. */
  durationMs?: number;
  /** Quellen des Turns (nur http(s), wird in der App nochmals gefiltert). */
  sources?: { url?: string; title?: string }[];
};

export type FoldedTurn = {
  /** Text aus den Deltas, nach dem letzten `reset` neu aufgebaut. */
  text: string;
  thinking: string;
  activity: Record<string, unknown>[];
  dil: unknown[] | undefined;
  status: string;
  /** Vollstaendige Antwort aus dem done-Snapshot (falls vorhanden). */
  reply: string | undefined;
  images: { uri?: string }[] | undefined;
  incomplete: boolean;
  done: boolean;
  errorKind: string | null;
  errorText: string | null;
  /** Turn-Laufzeit aus dem done-Snapshot (undefined = Server liefert sie nicht). */
  durationMs: number | undefined;
  /** Quellen aus dem done-Snapshot. */
  sources: { url?: string; title?: string }[] | undefined;
};

const EMPTY: FoldedTurn = {
  text: "",
  thinking: "",
  activity: [],
  dil: undefined,
  status: "",
  reply: undefined,
  images: undefined,
  incomplete: false,
  done: false,
  errorKind: null,
  errorText: null,
  durationMs: undefined,
  sources: undefined,
};

/**
 * Faltet eine Event-Liste zu einem Snapshot.
 *
 * `since` schneidet bereits bekannte Sequenzen weg — dadurch ist ein doppelter
 * Abruf derselben Seite harmlos (I1/I2). Bei `reset` wird der bis dahin
 * gesammelte Text verworfen (der Server hat den Turn neu gestartet).
 */
export function foldTurnEvents(events: TurnEvent[] | null | undefined, since = 0): FoldedTurn {
  const out: FoldedTurn = { ...EMPTY, activity: [] };
  if (!Array.isArray(events)) return out;

  const sortiert = events
    .filter((e) => e && Number(e.seq) > since)
    .sort((a, b) => Number(a.seq) - Number(b.seq));

  for (const e of sortiert) {
    const t = String(e.type || "");
    const d = e.data as Record<string, unknown> | string | undefined;
    if (t === "text") {
      out.text += typeof d === "string" ? d : "";
    } else if (t === "thinking") {
      out.thinking += typeof d === "string" ? d : "";
    } else if (t === "reset") {
      out.text = "";
      out.thinking = "";
      out.activity = [];
      out.dil = undefined;
      out.status = "";
    } else if (t === "dil") {
      out.dil = Array.isArray(d) ? d : [];
    } else if (t === "status") {
      out.status = typeof d === "string" ? d : "";
    } else if (t === "tool_start") {
      const o = (d || {}) as { id?: string; tool?: string; args?: unknown };
      out.activity.push({
        id: o.id || `t${out.activity.length + 1}`,
        tool: o.tool || "?",
        status: "running",
        args: o.args,
      });
    } else if (t === "tool_update") {
      const o = (d || {}) as { id?: string; tool?: string; partial?: string };
      out.activity = out.activity.map((x) =>
        x.id === o.id || (x.status === "running" && x.tool === o.tool)
          ? { ...x, result: String(o.partial || "").slice(0, 2000) }
          : x,
      );
    } else if (t === "tool_end") {
      const o = (d || {}) as { id?: string; tool?: string; error?: boolean; result?: string };
      out.activity = out.activity.map((x) =>
        x.id === o.id || (x.status === "running" && x.tool === o.tool)
          ? { ...x, status: o.error ? "error" : "ok", result: String(o.result || "").slice(0, 4000) }
          : x,
      );
    } else if (t === "done") {
      const r = (d || {}) as TurnResult;
      out.done = true;
      out.reply = typeof r.reply === "string" ? r.reply : "";
      out.incomplete = r.incomplete === true;
      if (Array.isArray(r.activity)) out.activity = r.activity as Record<string, unknown>[];
      if (Array.isArray(r.dil)) out.dil = r.dil;
      if (Array.isArray(r.images)) out.images = r.images;
      if (typeof r.thinking === "string" && r.thinking.trim()) out.thinking = r.thinking;
      const dauer = Number(r.durationMs);
      out.durationMs = Number.isFinite(dauer) && dauer > 0 ? dauer : undefined;
      if (Array.isArray(r.sources)) out.sources = r.sources;
      out.status = "";
    } else if (t === "error") {
      const o = d as { kind?: string } | string | undefined;
      out.errorKind = typeof o === "object" && o ? String(o.kind || "") || null : null;
      out.errorText = typeof o === "string" ? o : String((o as { message?: string })?.message || "Fehler");
    }
  }
  return out;
}

/** Fehler: der Server kennt den Turn nicht mehr (404) — kein Retry, Session laden. */
export class TurnGoneError extends Error {
  constructor() {
    super("unknown_turn");
    this.name = "TurnGoneError";
  }
}

/** Fehler: Turn gehoert zu einem anderen Chat (403) — harter Programmierfehler. */
export class TurnForbiddenError extends Error {
  constructor() {
    super("turn_forbidden");
    this.name = "TurnForbiddenError";
  }
}

export type FetchTurnConfig = {
  serverUrl: string;
  token?: string;
  /** Injizierbar fuer Tests. */
  fetchImpl?: typeof fetch;
};

/**
 * Einen Turn-Snapshot holen. Wirft TurnGoneError bei 404 und TurnForbiddenError
 * bei 403; alles andere ist ein normaler Netzwerkfehler (retryable).
 */
export async function fetchTurn(
  cfg: FetchTurnConfig,
  turnId: string,
  since = 0,
  chatId = "",
  signal?: AbortSignal,
): Promise<TurnSnapshot> {
  const doFetch = cfg.fetchImpl || fetch;
  const qs = new URLSearchParams({ since: String(Math.max(0, Math.floor(since))) });
  if (chatId) qs.set("chatId", chatId);
  const url = `${cfg.serverUrl.replace(/\/+$/, "")}/api/turn/${encodeURIComponent(turnId)}?${qs.toString()}`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (cfg.token) headers["X-API-Token"] = cfg.token;
  const res = await doFetch(url, { headers, signal });
  if (res.status === 404) throw new TurnGoneError();
  if (res.status === 403) throw new TurnForbiddenError();
  if (!res.ok) throw new Error(`turn fetch fehlgeschlagen (${res.status})`);
  const body = (await res.json()) as TurnSnapshot;
  return {
    turnId: String(body.turnId || turnId),
    state: String(body.state || "unknown"),
    seq: Number(body.seq) || 0,
    events: Array.isArray(body.events) ? body.events : [],
    result: body.result || null,
    error: body.error || null,
    ageMs: Number(body.ageMs) || 0,
    done: body.done === true,
  };
}

export type PollOptions = {
  /** Gesamte Wartezeit bis Abbruch (Default 4 min). */
  maxMs?: number;
  /** Startintervall und Verdopplung (Default 700 ms, Deckel 4000 ms). */
  startMs?: number;
  maxStepMs?: number;
  /** Wird vor jedem Warten gefragt: false = sofort aufhoeren (Hintergrund/Stop). */
  shouldContinue?: () => boolean;
  signal?: AbortSignal;
  /** Testbar: Zeitgeber injizierbar. */
  sleepImpl?: (ms: number) => Promise<void>;
};

export type PollOutcome =
  | { kind: "done"; snapshot: TurnSnapshot; folded: FoldedTurn }
  | { kind: "running"; snapshot: TurnSnapshot; folded: FoldedTurn }
  | { kind: "gone" };

/**
 * Pollt den Turn bis `done`, bis `gone`, bis die Frist abgelaufen ist oder
 * `shouldContinue()` false liefert. Jeder Zwischenstand geht an `onSnapshot`,
 * damit der Nutzer den wachsenden Text sieht, ohne eine neue SSE-Verbindung.
 */
export async function pollTurn(
  cfg: FetchTurnConfig,
  turnId: string,
  since: number,
  chatId: string,
  opts: PollOptions = {},
  onSnapshot?: (folded: FoldedTurn, snap: TurnSnapshot) => void,
): Promise<PollOutcome> {
  const maxMs = opts.maxMs ?? 4 * 60 * 1000;
  const maxStep = opts.maxStepMs ?? 4000;
  const sleep = opts.sleepImpl || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = Date.now();
  let step = opts.startMs ?? 700;
  let last: TurnSnapshot | null = null;
  // Wahrheit liegt in der Map, nicht im Cursor: der Server liefert pro Abruf nur
  // Events > since. Fuer den sichtbaren Text brauchen wir den GESAMTEN Turn —
  // deshalb sammeln und jedes Mal ab 0 falten (idempotent, kein Doppeltext).
  const gesehen = new Map<number, TurnEvent>();
  let cursor = Math.max(0, since);

  while (Date.now() - start < maxMs) {
    if (opts.shouldContinue && !opts.shouldContinue()) {
      const f = foldTurnEvents([...gesehen.values()], 0);
      return last ? { kind: "running", snapshot: last, folded: f } : { kind: "gone" };
    }
    try {
      const snap = await fetchTurn(cfg, turnId, cursor, chatId, opts.signal);
      last = snap;
      for (const e of snap.events) {
        const s = Number(e && e.seq);
        if (Number.isFinite(s) && s > 0) gesehen.set(s, e);
      }
      const folded = foldTurnEvents([...gesehen.values()], 0);
      if (typeof onSnapshot === "function") onSnapshot(folded, snap);
      // Cursor nachziehen: der naechste Abruf holt nur das Neue.
      cursor = Math.max(cursor, snap.seq);
      if (snap.done) return { kind: "done", snapshot: snap, folded };
      if (folded.errorKind || folded.errorText) {
        return { kind: "running", snapshot: snap, folded };
      }
    } catch (e) {
      if (e instanceof TurnGoneError) return { kind: "gone" };
      if (e instanceof TurnForbiddenError) return { kind: "gone" };
      // Netzwerkfehler: weiter versuchen, das Intervall waechst bis maxStep.
    }
    await sleep(step);
    step = Math.min(maxStep, Math.round(step * 1.6));
  }
  const f = foldTurnEvents([...gesehen.values()], 0);
  if (!last) return { kind: "gone" };
  return { kind: "running", snapshot: last, folded: f };
}
