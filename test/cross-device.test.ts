// Sprint S6 (02.12.2026): Turn eines anderen Geraets anhaengen.
// node --experimental-strip-types --test test/cross-device.test.ts
//
// Befund: iPad und iPhone teilen den Chat, aber turnId/lastSeq lebten nur im Geraet,
// das gesendet hat. Das andere Geraet polls die Session ("Antwort wird geladen …")
// oder zeigte gar nichts, weil ihm die Blase fuer den Turn fehlte.
import test from "node:test";
import assert from "node:assert/strict";

import { planCrossDeviceAttach } from "../lib.ts";

test("C1: Turn laeuft, Frage und Blase fehlen -> erst Session laden", () => {
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: false, hasAssistantBubble: false }),
    "load_first",
  );
});

test("C2: Frage da, Blase fehlt -> anhaengen (Blase wird angelegt)", () => {
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: true, hasAssistantBubble: false }),
    "attach",
  );
});

test("C3: beides da -> anhaengen (normale Fortsetzung)", () => {
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: true, hasAssistantBubble: true }),
    "attach",
  );
});

test("C4: kein Turn / kein Anker / Nur-Lese -> warten", () => {
  assert.equal(planCrossDeviceAttach({ running: false, turnId: "req-1", hasUserMessage: true, hasAssistantBubble: true }), "wait");
  assert.equal(planCrossDeviceAttach({ running: true, turnId: "", hasUserMessage: true, hasAssistantBubble: true }), "wait");
  assert.equal(planCrossDeviceAttach({ running: true, turnId: "   ", hasUserMessage: true, hasAssistantBubble: true }), "wait");
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: true, hasAssistantBubble: true, readOnly: true }),
    "wait",
  );
});

test("C5: null/undefined crasht nicht (Adversarial)", () => {
  assert.equal(planCrossDeviceAttach(undefined as any), "wait");
  assert.equal(planCrossDeviceAttach(null as any), "wait");
  assert.equal(planCrossDeviceAttach({} as any), "wait");
  assert.equal(planCrossDeviceAttach({ running: true } as any), "wait");
});
