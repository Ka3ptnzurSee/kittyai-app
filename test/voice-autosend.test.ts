// Sprint 02.12.2026 — Sprachmodus sendet nur bei expliziter Aktion (T17–T19).
// node --experimental-strip-types --test test/voice-autosend.test.ts
//
// Befund: jede Sprechpause (Auto-Silence) und jedes iOS-Session-Ende schickte die
// halbe Aeusserung als Nachricht ab. Per: "Nachrichten senden sich selbst."
import { test } from "node:test";
import assert from "node:assert";
import { shouldAutoSend, meaningfulSpeech } from "../voice.ts";

test("T17: ohne Freihand und ohne Nutzeraktion wird NIE gesendet", () => {
  assert.equal(shouldAutoSend({ handsfree: false, userStop: false, text: "Schalte das Licht ein" }), false);
});

test("T17b: Freihand-Modus an -> Senden erlaubt (bewusst eingeschaltet)", () => {
  assert.equal(shouldAutoSend({ handsfree: true, userStop: false, text: "Schalte das Licht ein" }), true);
});

test("T17c: explizite Nutzeraktion (Orb) sendet auch ohne Freihand", () => {
  assert.equal(shouldAutoSend({ handsfree: false, userStop: true, text: "Wie spaet ist es" }), true);
});

test("T18: leerer/zeichenloser Text sendet nie — auch mit Freihand", () => {
  assert.equal(shouldAutoSend({ handsfree: true, userStop: true, text: "" }), false);
  assert.equal(shouldAutoSend({ handsfree: true, userStop: true, text: "   " }), false);
  assert.equal(shouldAutoSend({ handsfree: true, userStop: true, text: "..." }), false);
  assert.equal(shouldAutoSend({ handsfree: true, userStop: true, text: "?!," }), false);
  assert.equal(shouldAutoSend({ handsfree: true, userStop: true, text: "a" }), false, "1 Zeichen reicht nicht");
});

test("T18b: zwei Zeichen genuegen, Emoji/Sonderzeichen zaehlen nicht", () => {
  assert.equal(shouldAutoSend({ handsfree: true, userStop: false, text: "ja" }), true);
  assert.equal(shouldAutoSend({ handsfree: true, userStop: false, text: "😀😀" }), false);
  assert.equal(shouldAutoSend({ handsfree: true, userStop: false, text: "12" }), true);
});

test("T19: meaningfulSpeech entfernt Satzzeichen und Leerraum", () => {
  assert.equal(meaningfulSpeech("Hallo, Welt!"), "HalloWelt");
  assert.equal(meaningfulSpeech("  ...  "), "");
  assert.equal(meaningfulSpeech(null), "");
  assert.equal(meaningfulSpeech(undefined), "");
});

test("T19b: Umlaute und Akzente bleiben erhalten", () => {
  assert.equal(meaningfulSpeech("Grüße"), "Grüße");
  assert.equal(meaningfulSpeech("café"), "café");
});
