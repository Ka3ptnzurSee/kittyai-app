// Sprint 02.12.2026 — einheitlicher Resume-Pfad (resume.ts).
// node --experimental-strip-types --test test/resume-turn.test.ts
//
// Pinnt die Invarianten fest, die den Fehler "Antwort kommt nicht an / doppelt"
// verursacht haben:
//   I1  derselbe Abruf dreimal = identisches Ergebnis (idempotent)
//   I2  Sequenzen monoton, kein doppeltes Anhaengen von Text
//   I3  Resume liefert nach Abbruch die vollstaendige Antwort
//   + 404/403 = kein Retry (Session laden statt neu streamen)
import { test } from "node:test";
import assert from "node:assert";
import {
  foldTurnEvents,
  fetchTurn,
  pollTurn,
  TurnGoneError,
  TurnForbiddenError,
} from "../resume.ts";

const ev = (seq: number, type: string, data: unknown) => ({ seq, type, data });

// --- T10: Faltung ------------------------------------------------------------

test("T10: Text-Deltas werden zu einem Text gefaltet", () => {
  const f = foldTurnEvents([ev(1, "text", "Hal"), ev(2, "text", "lo "), ev(3, "text", "Welt")], 0);
  assert.equal(f.text, "Hallo Welt");
  assert.equal(f.done, false);
});

test("T10b: since schneidet bekannte Sequenzen weg (I2, keine Doppel-Texte)", () => {
  const events = [ev(1, "text", "Hal"), ev(2, "text", "lo")];
  assert.equal(foldTurnEvents(events, 0).text, "Hallo");
  assert.equal(foldTurnEvents(events, 1).text, "lo", "nur das neue Delta");
  assert.equal(foldTurnEvents(events, 2).text, "", "alles bekannt -> nichts anhaengen");
});

test("T10c: Idempotenz — dreimal dieselbe Liste ergibt dreimal denselben Text", () => {
  const events = [ev(1, "text", "a"), ev(2, "text", "b"), ev(3, "text", "c")];
  const a = foldTurnEvents(events, 0).text;
  const b = foldTurnEvents(events, 0).text;
  const c = foldTurnEvents(events, 0).text;
  assert.equal(a, "abc");
  assert.equal(a, b);
  assert.equal(b, c);
});

test("T10d: reset verwirft den bisherigen Text (Neustart des Turns)", () => {
  const f = foldTurnEvents([ev(1, "text", "alt"), ev(2, "reset", null), ev(3, "text", "neu")], 0);
  assert.equal(f.text, "neu");
  assert.equal(f.activity.length, 0);
});

// --- T11: Activity/Tool-Lifecycle --------------------------------------------

test("T11: tool_start -> tool_end ergibt einen abgeschlossenen Eintrag", () => {
  const f = foldTurnEvents(
    [
      ev(1, "tool_start", { id: "t1", tool: "bash", args: { cmd: "ls" } }),
      ev(2, "tool_update", { id: "t1", partial: "a\nb" }),
      ev(3, "tool_end", { id: "t1", result: "fertig" }),
    ],
    0,
  );
  assert.equal(f.activity.length, 1);
  assert.equal(f.activity[0].tool, "bash");
  assert.equal(f.activity[0].status, "ok");
  assert.equal(f.activity[0].result, "fertig");
});

test("T11b: tool_end mit error markiert den Eintrag als error", () => {
  const f = foldTurnEvents(
    [ev(1, "tool_start", { id: "t1", tool: "bash" }), ev(2, "tool_end", { id: "t1", error: true, result: "kaputt" })],
    0,
  );
  assert.equal(f.activity[0].status, "error");
});

test("T11c: tool_end ohne id trifft den laufenden Eintrag gleichen Toolnamens", () => {
  const f = foldTurnEvents(
    [ev(1, "tool_start", { id: "a", tool: "bash" }), ev(2, "tool_end", { tool: "bash", result: "ok" })],
    0,
  );
  assert.equal(f.activity[0].status, "ok");
});

// --- T12: done / error -------------------------------------------------------

test("T12: done-Snapshot traegt die vollstaendige Antwort (I3)", () => {
  const f = foldTurnEvents(
    [
      ev(1, "text", "teil"),
      ev(2, "done", {
        reply: "Die vollstaendige Antwort",
        activity: [{ id: "x", tool: "bash", status: "ok" }],
        dil: [{ type: "Table" }],
        images: [{ uri: "/generated/a.png" }],
        thinking: "ueberlegt",
      }),
    ],
    0,
  );
  assert.equal(f.done, true);
  assert.equal(f.reply, "Die vollstaendige Antwort");
  assert.equal(f.activity.length, 1);
  assert.equal(f.dil?.length, 1);
  assert.equal(f.images?.length, 1);
  assert.equal(f.thinking, "ueberlegt");
});

test("T12b: incomplete-Flag aus der Restart-Rettung wird durchgereicht", () => {
  const f = foldTurnEvents([ev(1, "done", { reply: "halb", incomplete: true })], 0);
  assert.equal(f.incomplete, true);
});

test("T12c: error-Event liefert kind und Text", () => {
  const f = foldTurnEvents([ev(1, "error", { kind: "engine_down", message: "pi läuft nicht" })], 0);
  assert.equal(f.errorKind, "engine_down");
  assert.equal(f.done, false);
});

test("T12d: leer/kaputt crasht nicht", () => {
  assert.equal(foldTurnEvents(null, 0).text, "");
  assert.equal(foldTurnEvents([], 0).text, "");
  assert.equal(foldTurnEvents([null as unknown as ReturnType<typeof ev>], 0).text, "");
});

// --- T13: fetchTurn / pollTurn ----------------------------------------------

function fakeFetch(antworten: Array<{ status?: number; body?: unknown }>, aufrufe: string[] = []) {
  let i = 0;
  return (async (url: string) => {
    aufrufe.push(String(url));
    const a = antworten[Math.min(i, antworten.length - 1)];
    i++;
    const status = a.status ?? 200;
    return {
      status,
      ok: status >= 200 && status < 300,
      json: async () => a.body ?? {},
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

test("T13: fetchTurn baut URL mit since+chatId und Token-Header", async () => {
  const aufrufe: string[] = [];
  let header: Record<string, string> = {};
  const fetchImpl = (async (url: string, init: RequestInit) => {
    aufrufe.push(String(url));
    header = (init.headers || {}) as Record<string, string>;
    return { status: 200, ok: true, json: async () => ({ turnId: "t1", state: "running", seq: 5, events: [], done: false }) } as unknown as Response;
  }) as unknown as typeof fetch;

  const snap = await fetchTurn(
    { serverUrl: "https://x.test/kittyai/", token: "abc", fetchImpl },
    "req-1",
    4,
    "chat-9",
  );
  assert.equal(aufrufe[0], "https://x.test/kittyai/api/turn/req-1?since=4&chatId=chat-9");
  assert.equal(header["X-API-Token"], "abc");
  assert.equal(snap.seq, 5);
  assert.equal(snap.done, false);
});

test("T13b: 404 -> TurnGoneError, 403 -> TurnForbiddenError (kein Retry)", async () => {
  await assert.rejects(
    () => fetchTurn({ serverUrl: "https://x.test", fetchImpl: fakeFetch([{ status: 404 }]) }, "t", 0),
    (e: unknown) => e instanceof TurnGoneError,
  );
  await assert.rejects(
    () => fetchTurn({ serverUrl: "https://x.test", fetchImpl: fakeFetch([{ status: 403 }]) }, "t", 0),
    (e: unknown) => e instanceof TurnForbiddenError,
  );
});

test("T13c: pollTurn hoert bei done auf und meldet Zwischenstaende", async () => {
  const fetchImpl = fakeFetch([
    { body: { turnId: "t1", state: "running", seq: 2, events: [ev(1, "text", "Hal"), ev(2, "text", "lo")], done: false } },
    { body: { turnId: "t1", state: "settled", seq: 3, events: [ev(1, "text", "Hal"), ev(2, "text", "lo"), ev(3, "done", { reply: "Hallo Welt" })], done: true } },
  ]);
  const gesehen: string[] = [];
  const out = await pollTurn(
    { serverUrl: "https://x.test", fetchImpl },
    "t1",
    0,
    "chat",
    { sleepImpl: async () => {}, startMs: 1 },
    (folded) => gesehen.push(folded.text || folded.reply || ""),
  );
  assert.equal(out.kind, "done");
  if (out.kind === "done") {
    assert.equal(out.folded.reply, "Hallo Welt");
    assert.equal(out.snapshot.state, "settled");
  }
  assert.ok(gesehen.length >= 1, "mindestens ein Zwischenstand");
});

test("T13d: pollTurn gibt gone zurueck, wenn der Server den Turn nicht kennt", async () => {
  const out = await pollTurn(
    { serverUrl: "https://x.test", fetchImpl: fakeFetch([{ status: 404 }]) },
    "weg",
    0,
    "",
    { sleepImpl: async () => {}, startMs: 1 },
  );
  assert.equal(out.kind, "gone");
});

test("T13e: shouldContinue=false beendet sofort (Hintergrund/Stop)", async () => {
  let calls = 0;
  const out = await pollTurn(
    {
      serverUrl: "https://x.test",
      fetchImpl: fakeFetch([{ body: { turnId: "t1", state: "running", seq: 1, events: [ev(1, "text", "x")], done: false } }]),
    },
    "t1",
    0,
    "",
    { sleepImpl: async () => {}, startMs: 1, shouldContinue: () => (calls += 1) < 2 },
  );
  assert.equal(out.kind, "running");
});

test("T13f: Netzwerkfehler werden geschluckt und weiter versucht", async () => {
  let n = 0;
  const fetchImpl = (async () => {
    n++;
    if (n === 1) throw new Error("fetch failed");
    return {
      status: 200,
      ok: true,
      json: async () => ({ turnId: "t1", state: "settled", seq: 1, events: [ev(1, "done", { reply: "ok" })], done: true }),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  const out = await pollTurn({ serverUrl: "https://x.test", fetchImpl }, "t1", 0, "", {
    sleepImpl: async () => {},
    startMs: 1,
  });
  assert.equal(out.kind, "done");
});
