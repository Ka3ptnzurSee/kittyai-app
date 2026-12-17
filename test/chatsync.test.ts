import test from "node:test";
import assert from "node:assert/strict";

import { mergeServerChats, naechsteRemoteListe, remoteCachePayload, saubererChatTitel, saubereVorschau, saubererServerKey, serverZeit } from "../lib.ts";

type Local = {
  id: string;
  title?: string;
  updatedAt?: number;
  remote?: boolean;
  serverKey?: string;
  titleManual?: boolean;
};

test("S1: bekannter Server-Chat uebernimmt Server-Titel und neuere Zeit", () => {
  const lokal: Local[] = [{ id: "abc", title: "alter Titel", updatedAt: 1000 }];
  const r = mergeServerChats(lokal, [{ id: "abc", known: true, title: "Neuer Titel", updatedAt: 5000 }]);
  assert.equal(r.chats[0].title, "Neuer Titel");
  assert.equal(r.chats[0].updatedAt, 5000);
  assert.equal(r.stats.titelUebernommen, 1);
  assert.equal(r.remote.length, 0);
});

test("S1: manueller lokaler Titel wird nicht ueberschrieben", () => {
  const lokal: Local[] = [{ id: "abc", title: "Mein Name", titleManual: true }];
  const r = mergeServerChats(lokal, [{ id: "abc", known: true, title: "Server-Name" }]);
  assert.equal(r.chats[0].title, "Mein Name");
  assert.equal(r.stats.titelUebernommen, 0);
});

test("S1: unbekannter Server-Chat wird remote-Huelle mit serverKey", () => {
  const r = mergeServerChats<Local>([], [{ id: "x1", key: "hash.jsonl", title: "Auf dem iPad", updatedAt: 9000, source: "app" }]);
  assert.equal(r.remote.length, 1);
  assert.equal(r.remote[0].id, "x1");
  assert.equal(r.remote[0].serverKey, "hash.jsonl");
  assert.equal(r.remote[0].remote, true);
  assert.equal(r.remote[0].updatedAt, 9000);
});

test("S1: Server-Zeit in Sekunden wird auf ms gehoben, Unsinn wird 0", () => {
  assert.equal(serverZeit(1765300000), 1765300000000);
  assert.equal(serverZeit("1765300000000"), 1765300000000);
  assert.equal(serverZeit(-5), 0);
  assert.equal(serverZeit("kaputt"), 0);
  assert.equal(serverZeit(null), 0);
});

test("S1: Titel werden gesaeubert, Platzhalter gilt als kein Titel", () => {
  assert.equal(saubererChatTitel("  Hallo\u0007 Welt  "), "Hallo Welt");
  assert.equal(saubererChatTitel("(ohne Titel)"), "");
  assert.equal(saubererChatTitel("   "), "");
  assert.equal(saubererChatTitel("x".repeat(500)).length, 200);
});

test("S1: doppelte Server-Eintraege zaehlen einmal, unbrauchbare werden verworfen", () => {
  const r = mergeServerChats<Local>([], [
    { id: "a", title: "A" },
    { id: "a", title: "A nochmal" },
    { id: "", title: "leer" },
    { id: null, title: "null" },
    { id: "z".repeat(600), title: "zu lang" },
  ]);
  assert.equal(r.remote.length, 1);
  assert.equal(r.stats.doppelt, 1);
  assert.equal(r.stats.unbrauchbar, 3);
});

test("S1: lokal vorhandener Chat erscheint nicht zusaetzlich als remote", () => {
  const lokal: Local[] = [{ id: "abc", title: "Lokal", serverKey: "h.jsonl" }];
  const r = mergeServerChats(lokal, [{ id: "abc", known: false, key: "h.jsonl" }]);
  assert.equal(r.remote.length, 0);
  assert.equal(r.chats.length, 1);
});

test("S1: remote-Liste ist nach Zeit sortiert (gleiche Reihenfolge auf jedem Geraet)", () => {
  const r = mergeServerChats<Local>([], [
    { id: "alt", updatedAt: 1000 },
    { id: "neu", updatedAt: 9000 },
    { id: "mitte", updatedAt: 5000 },
  ]);
  assert.deepEqual(r.remote.map((c) => c.id), ["neu", "mitte", "alt"]);
});

test("S1: null/undefined/kaputte Eingaben crashen nicht (Adversarial)", () => {
  const r1 = mergeServerChats<Local>([], null as never);
  assert.equal(r1.chats.length, 0);
  assert.equal(r1.remote.length, 0);
  const r2 = mergeServerChats<Local>(null as never, []);
  assert.equal(r2.chats.length, 0);
  const r3 = mergeServerChats<Local>([], [null as never, undefined as never]);
  assert.equal(r3.stats.unbrauchbar, 2); // null und undefined: zwei Elemente ohne brauchbare id
  const r4 = mergeServerChats<Local>([], [{ id: "ok", title: 42 as never }]);
  assert.equal(r4.remote[0].title, "42");
});

test("S1: lokale Liste bleibt unveraendert (keine Mutation der Eingabe)", () => {
  const lokal: Local[] = [{ id: "abc", title: "alt" }];
  const kopie = JSON.parse(JSON.stringify(lokal));
  mergeServerChats(lokal, [{ id: "abc", known: true, title: "neu" }]);
  assert.deepEqual(lokal, kopie);
});

test("S1: bekannter Chat mit GLEICHEM Titel bekommt trotzdem die neue Server-Zeit", () => {
  // Genau dieser Fall war der HIGH-Fund: der App-Guard hing an titelUebernommen,
  // also kam die Server-Zeit nie an und beide Geraete sortierten verschieden.
  const lokal: Local[] = [{ id: "abc", title: "Gleich", updatedAt: 1000 }];
  const r = mergeServerChats(lokal, [{ id: "abc", known: true, title: "Gleich", updatedAt: 9000 }]);
  assert.equal(r.chats[0].updatedAt, 9000);
  assert.equal(r.stats.bekannt, 1);
  assert.equal(r.stats.titelUebernommen, 0);
});

test("S1: titelAufLokal:false laesst lokale Titel in Ruhe, Zeit kommt weiter an", () => {
  const lokal: Local[] = [{ id: "abc", title: "Lokal", updatedAt: 1 }];
  const r = mergeServerChats(lokal, [{ id: "abc", known: true, title: "Server", updatedAt: 5000 }], { titelAufLokal: false });
  assert.equal(r.chats[0].title, "Lokal");
  assert.equal(r.chats[0].updatedAt, 5000);
});

test("S1: Treffer nur ueber serverKey (ohne gleiche id) wird erkannt", () => {
  const lokal: Local[] = [{ id: "lokale-id", title: "Lokal", serverKey: "hash.jsonl" }];
  const r = mergeServerChats(lokal, [{ id: "andere-id", key: "hash.jsonl", known: false }]);
  assert.equal(r.remote.length, 0);
  assert.equal(r.chats.length, 1);
});

test("S1: whatsapp/terminal werden readOnly und behalten ihre Quelle", () => {
  const r = mergeServerChats<Local>([], [
    { id: "w1", source: "whatsapp" },
    { id: "t1", source: "terminal" },
    { id: "a1", source: "app" },
  ]);
  const byId = new Map(r.remote.map((c) => [c.id, c]));
  assert.equal(byId.get("w1")!.source, "whatsapp");
  assert.equal(byId.get("w1")!.readOnly, true);
  assert.equal(byId.get("t1")!.readOnly, true);
  assert.equal(byId.get("a1")!.readOnly, false);
});

test("S1: Vorschau wird bereinigt (Bidi/Steuerzeichen weg, gekuerzt)", () => {
  assert.equal(saubereVorschau("Hallo\u202E Welt\u0007"), "Hallo Welt");
  assert.equal(saubereVorschau("x".repeat(500)).length, 300);
  const r = mergeServerChats<Local>([], [{ id: "p1", preview: "a\u200bb" }]);
  assert.equal(r.remote[0].preview, "a b");
});

test("S1: serverKey nur aus unkritischen Zeichen, sonst verworfen", () => {
  assert.equal(saubererServerKey("abc123.jsonl"), "abc123.jsonl");
  assert.equal(saubererServerKey("../../etc/passwd"), undefined);
  assert.equal(saubererServerKey("a b"), undefined);
  assert.equal(saubererServerKey(""), undefined);
  assert.equal(saubererServerKey("x".repeat(600)), undefined);
  const r = mergeServerChats<Local>([], [{ id: "k1", key: "/etc/passwd" }]);
  assert.equal(r.remote[0].serverKey, undefined);
});

test("S1: Zeitstempel aus der Zukunft wird verworfen (kein Anpinnen oben)", () => {
  assert.equal(serverZeit(Date.now() + 400 * 86400_000), 0);
  const r = mergeServerChats<Local>([], [{ id: "z1", updatedAt: Date.now() + 400 * 86400_000 }]);
  assert.equal(r.remote[0].updatedAt, 0);
});

test("R2: nur Punkte als serverKey werden verworfen", () => {
  for (const boese of ["..", "...", ".", ".bashrc", "-rf", "/abs/pfad"]) {
    assert.equal(saubererServerKey(boese), undefined, boese);
  }
  assert.equal(saubererServerKey("a..b.jsonl"), "a..b.jsonl"); // innen erlaubt
});

test("R2: leere Server-Antwort loescht den Cache erst nach zwei leeren Syncs", () => {
  const alt = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(naechsteRemoteListe([], alt, false).map((c) => c.id), ["a", "b"]);
  assert.deepEqual(naechsteRemoteListe([], alt, true), []);
  assert.deepEqual(naechsteRemoteListe([{ id: "c" }], alt, false).map((c) => c.id), ["c"]);
  assert.deepEqual(naechsteRemoteListe([], []), []);
  assert.deepEqual(naechsteRemoteListe(null as never, alt as never, false).map((c) => c.id), ["a", "b"]);
});

test("R2: Cache-Nutzlast zaehlt echte Bytes und kuerzt statt still zu verwerfen", () => {
  const leer = remoteCachePayload([]);
  assert.equal(leer.payload, "[]");
  assert.equal(leer.anzahl, 0);

  const klein = remoteCachePayload([{ id: "a", preview: "ü" }]);
  assert.equal(klein.anzahl, 1);

  // 40 Eintraege mit Emoji/Vorschau sprengen 2 KB -> anzahl < 40, aber gueltiges JSON.
  const viele = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, preview: "🎿ü".repeat(20) }));
  const r = remoteCachePayload(viele, 2000);
  assert.ok(r.payload);
  const bytes = new TextEncoder().encode(r.payload!).length;
  assert.ok(bytes <= 2000, `bytes ${bytes}`);
  assert.ok(r.anzahl < 40 && r.anzahl > 0, `anzahl ${r.anzahl}`);
  const wieder = JSON.parse(r.payload!);
  assert.equal(wieder.length, r.anzahl);

  // Ein einzelner Eintrag groesser als das Budget -> null (Aufrufer warnt).
  const riesig = remoteCachePayload([{ id: "x", preview: "a".repeat(5000) }], 100);
  assert.equal(riesig.payload, null);
  assert.equal(riesig.anzahl, 0);
});

test("Marken vom Server: pinned/starred/archived werden gespiegelt, Archiv aus der Liste genommen", () => {
  const lokal = [{ id: "c1", title: "Alt", updatedAt: 10 }];
  const res = mergeServerChats(lokal, [
    { id: "c1", title: "Neu", updatedAt: 20, known: true, pinned: true, starred: true },
    { id: "c2", title: "Weg", updatedAt: 30, archived: true },
    { id: "c3", title: "Sichtbar", updatedAt: 40, pinned: true },
  ]);
  const c1 = res.chats.find((c) => c.id === "c1")!;
  assert.equal(c1.pinned, true);
  assert.equal(c1.starred, true);
  assert.equal(res.chats.some((c) => c.id === "c2"), false, "archivierter Server-Chat darf nicht neu erscheinen");
  const c3 = res.remote.find((c) => c.id === "c3")!;
  assert.equal(c3.pinned, true);
});

test("Archivierte lokale Chats verschwinden aus chats (Server-Marke schlaegt lokal)", () => {
  const lokal = [{ id: "c1", title: "Alt", updatedAt: 10 }, { id: "c2", title: "Bleibt", updatedAt: 5 }];
  const res = mergeServerChats(lokal, [
    { id: "c1", title: "Alt", updatedAt: 10, known: true, archived: true },
    { id: "c2", title: "Bleibt", updatedAt: 5, known: true, archived: false },
  ]);
  assert.deepEqual(res.chats.map((c) => c.id), ["c2"]);
});

test("Ohne Marken bleibt die Liste unveraendert (Rueckwaertskompatibilitaet)", () => {
  const lokal = [{ id: "c1", title: "A", updatedAt: 1 }];
  const res = mergeServerChats(lokal, [{ id: "c1", title: "A", updatedAt: 1, known: true }]);
  assert.equal(res.chats.length, 1);
  assert.equal(res.chats[0].pinned, undefined);
});
