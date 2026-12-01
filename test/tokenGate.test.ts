// Befund 01.12.2026: Beim App-Start liefen /api/-Anfragen VOR dem Keychain-Token los und
// bekamen 401 (gemessen: turn-state 6, session 12, models/meta/connectors/diag je 2).
// tokenGate.ts hält genau diese Anfragen an, bis der Token gelesen ist.
import test from "node:test";
import assert from "node:assert/strict";
import { installTokenGate, openTokenGate, tokenGateClosed } from "../tokenGate.ts";

test("API-Anfragen warten, bis das Gate offen ist — andere URLs nicht", async () => {
  const gesehen: string[] = [];
  (globalThis as any).fetch = async (input: any) => {
    gesehen.push(typeof input === "string" ? input : String(input?.url ?? ""));
    return { ok: true } as any;
  };
  installTokenGate();
  assert.equal(tokenGateClosed(), true, "Gate muss nach installTokenGate() geschlossen sein");

  const api = (globalThis as any).fetch("https://x.test/api/chats");
  const fremd = (globalThis as any).fetch("https://cdn.test/bild.png");
  await fremd; // geht sofort durch
  assert.deepEqual(gesehen, ["https://cdn.test/bild.png"], "Nicht-API-URLs dürfen nicht warten");

  openTokenGate();
  await api;
  assert.deepEqual(gesehen, ["https://cdn.test/bild.png", "https://x.test/api/chats"]);
  assert.equal(tokenGateClosed(), false);
});

test("nach dem Öffnen geht jede API-Anfrage sofort durch", async () => {
  let aufrufe = 0;
  (globalThis as any).fetch = async () => { aufrufe += 1; return { ok: true } as any; };
  await (globalThis as any).fetch("https://x.test/api/health");
  assert.equal(aufrufe, 1);
  assert.equal(tokenGateClosed(), false);
});

test("openTokenGate() mehrfach ist harmlos", () => {
  openTokenGate();
  openTokenGate();
  assert.equal(tokenGateClosed(), false);
});
