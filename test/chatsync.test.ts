import test from "node:test";
import assert from "node:assert/strict";

import { mergeServerChats, saubererChatTitel, serverZeit } from "../lib.ts";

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
