// Sprint S6 (02.12.2026): Turn eines anderen Geraets anhaengen.
// node --experimental-strip-types --test test/cross-device.test.ts
//
// Befund: iPad und iPhone teilen den Chat, aber turnId/lastSeq lebten nur im Geraet,
// das gesendet hat. Das andere Geraet polls die Session ("Antwort wird geladen …")
// oder zeigte gar nichts, weil ihm die Blase fuer den Turn fehlte.
import test from "node:test";
import assert from "node:assert/strict";

import { planCrossDeviceAttach, attachUrl } from "../lib.ts";

test("C1: Turn laeuft, Frage und Blase fehlen -> erst Session laden", () => {
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: false }),
    "load_first",
  );
});

test("C2: Frage da -> anhaengen (Blase wird bei Bedarf angelegt)", () => {
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: true }),
    "attach",
  );
});

test("C3: Frage da, Blase da -> anhaengen (normale Fortsetzung)", () => {
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: true }),
    "attach",
  );
});

test("C4: kein Turn / kein Anker / Nur-Lese -> warten", () => {
  assert.equal(planCrossDeviceAttach({ running: false, turnId: "req-1", hasUserMessage: true }), "wait");
  assert.equal(planCrossDeviceAttach({ running: true, turnId: "", hasUserMessage: true }), "wait");
  assert.equal(planCrossDeviceAttach({ running: true, turnId: "   ", hasUserMessage: true }), "wait");
  assert.equal(
    planCrossDeviceAttach({ running: true, turnId: "req-1", hasUserMessage: true, readOnly: true }),
    "wait",
  );
});

test("C5: null/undefined crasht nicht (Adversarial)", () => {
  assert.equal(planCrossDeviceAttach(undefined as any), "wait");
  assert.equal(planCrossDeviceAttach(null as any), "wait");
  assert.equal(planCrossDeviceAttach({} as any), "wait");
  assert.equal(planCrossDeviceAttach({ running: true } as any), "wait");
});

test("C6: attachUrl baut den Lese-Pfad (kodiert, since normalisiert)", () => {
  assert.equal(
    attachUrl("https://srv/kittyai/", "file:ab/12", "req-7", 42),
    "https://srv/kittyai/api/chat/file%3Aab%2F12/stream?turnId=req-7&since=42",
  );
  assert.equal(attachUrl("http://127.0.0.1:3000", "c1", "t1"), "http://127.0.0.1:3000/api/chat/c1/stream?turnId=t1&since=0");
  // Unsinnige Sequenz darf keinen kaputten Anker erzeugen.
  assert.match(attachUrl("http://x", "c", "t", -5 as any), /since=0$/);
  assert.match(attachUrl("http://x", "c", "t", NaN as any), /since=0$/);
  assert.match(attachUrl("http://x", "c", "t", 3.9), /since=3$/);
});
