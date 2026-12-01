// Befund 01.12.2026: Beim App-Start liefen /api/-Anfragen VOR dem Keychain-Token los und
// bekamen 401 (gemessen an Build 162: turn-state 6, session 16, models/meta/connectors/diag
// je 2). tokenGate.ts hält diese Anfragen an UND setzt den Token nachträglich in den Header
// (die Aufrufer bauen ihre Header vor dem fetch, damals mit leerem Token).
const ORIGIN = "https://hashtagweinboehla.de";

// Jeder Test startet mit frischem Modulzustand: der Patch hängt an globalThis.fetch,
// deshalb vor jedem Test das Original zurückholen und das Modul neu laden.
const originalFetch = globalThis.fetch;
type Gate = typeof import("../tokenGate.ts");
let gateModul: Gate;

async function frisch(): Promise<{ aufrufe: Array<{ url: string; headers?: any }> }> {
  const aufrufe: Array<{ url: string; headers?: any }> = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    aufrufe.push({ url: String(input), headers: init?.headers });
    return { ok: true } as any;
  }) as any;
  const url = `../tokenGate.ts?t=${Math.random()}`;
  gateModul = (await import(url)) as Gate;
  return { aufrufe };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

import test from "node:test";
import assert from "node:assert/strict";

test("API-Anfrage wartet am Gate, Fremd-URL nicht", async () => {
  const { aufrufe } = await frisch();
  gateModul.installTokenGate();
  assert.equal(gateModul.tokenGateClosed(), true);

  const api = globalThis.fetch(`${ORIGIN}/kittyai/api/chats`, { headers: { "Content-Type": "application/json" } });
  await globalThis.fetch("https://cdn.test/bild.png");
  assert.equal(aufrufe.length, 1, "nur die Fremd-URL darf sofort rausgehen");
  assert.equal(aufrufe[0].url, "https://cdn.test/bild.png");

  gateModul.setGateToken("tok-123");
  gateModul.openTokenGate();
  await api;
  assert.equal(aufrufe.length, 2);
  assert.equal(aufrufe[1].url, `${ORIGIN}/kittyai/api/chats`);
  assert.equal(gateModul.tokenGateClosed(), false);
});

test("Gate setzt den Token, den der Aufrufer noch nicht hatte (Kern des Fixes)", async () => {
  const { aufrufe } = await frisch();
  gateModul.installTokenGate();
  // Aufruf mit LEEREM Token — genau das passierte beim App-Start.
  const p = globalThis.fetch(`${ORIGIN}/kittyai/api/session/abc`, { headers: { "Content-Type": "application/json" } });
  gateModul.setGateToken("tok-abc");
  gateModul.openTokenGate();
  await p;
  const h = new Headers(aufrufe[0].headers);
  assert.equal(h.get("X-API-Token"), "tok-abc", "ohne nachträglichen Token wäre der Request wieder 401");
  assert.equal(h.get("Content-Type"), "application/json", "bestehende Header müssen erhalten bleiben");
});

test("kein Token an fremde Hosts", async () => {
  const { aufrufe } = await frisch();
  gateModul.installTokenGate();
  const p = globalThis.fetch("https://evil.tld/api/x");
  gateModul.setGateToken("geheim");
  gateModul.openTokenGate();
  await p;
  const h = new Headers(aufrufe[0].headers);
  assert.equal(h.get("X-API-Token"), null, "Token darf niemals an einen fremden Origin gehen");
});

test("öffentliche Pfade (health/pair/apple) warten nicht", async () => {
  const { aufrufe } = await frisch();
  gateModul.installTokenGate();
  await globalThis.fetch(`${ORIGIN}/kittyai/api/health`);
  await globalThis.fetch(`${ORIGIN}/kittyai/api/pair/claim`, { method: "POST" });
  await globalThis.fetch(`${ORIGIN}/kittyai/api/auth/apple`, { method: "POST" });
  assert.equal(aufrufe.length, 3, "Kopplung darf nicht am Gate hängen");
});

test("openTokenGate() mehrfach ist harmlos", async () => {
  await frisch();
  gateModul.installTokenGate();
  gateModul.openTokenGate();
  gateModul.openTokenGate();
  assert.equal(gateModul.tokenGateClosed(), false);
});

test("Gate trägt den Token auch NACH dem Öffnen nach (Header entstand vor dem State)", async () => {
  const { aufrufe } = await frisch();
  gateModul.installTokenGate();
  gateModul.setGateToken("tok-spaet");
  gateModul.openTokenGate();
  // Aufrufer baut die Header ohne Token (State war beim Rendern noch leer).
  await globalThis.fetch(`${ORIGIN}/kittyai/api/models`);
  const h = new Headers(aufrufe[0].headers);
  assert.equal(h.get("X-API-Token"), "tok-spaet");
});

test("Ausnahmeliste ist verankert: /api/healthcheck wird geparkt, /api/health nicht", async () => {
  const { aufrufe } = await frisch();
  gateModul.installTokenGate();
  await globalThis.fetch(`${ORIGIN}/kittyai/api/health`);
  assert.equal(aufrufe.length, 1, "/api/health darf nicht warten");
  // /api/healthcheck ist NICHT öffentlich → muss warten (also hier nicht ankommen)
  const p = globalThis.fetch(`${ORIGIN}/kittyai/api/healthcheck`);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(aufrufe.length, 1, "/api/healthcheck darf nicht am Gate vorbei");
  gateModul.openTokenGate();
  await p;
  assert.equal(aufrufe.length, 2);
});
