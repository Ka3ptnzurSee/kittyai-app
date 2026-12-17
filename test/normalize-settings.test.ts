// Einstellungs-Sheet: die Server-Antwort darf die Anzeige nicht mit `undefined`
// fuellen (Review-Befund MEDIUM, 17.12.2026). Geprueft wird normalizeSettings
// gegen echte, kaputte und feindliche Antworten.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings } from "../lib.ts";

test("vollstaendige Server-Antwort bleibt unveraendert", () => {
  const s = normalizeSettings({
    language: "en",
    voice: "de-DE",
    defaultModel: "flash",
    showActivity: false,
    showThinking: true,
    memoryEnabled: false,
    compactAuto: true,
  });
  assert.deepEqual(s, {
    language: "en",
    voice: "de-DE",
    defaultModel: "flash",
    showActivity: false,
    showThinking: true,
    memoryEnabled: false,
    compactAuto: true,
  });
});

test("fehlende Felder fallen auf die Standardwerte zurueck", () => {
  const s = normalizeSettings({});
  assert.deepEqual(s, {
    language: "de",
    voice: "de-DE",
    defaultModel: "",
    showActivity: true,
    showThinking: true,
    memoryEnabled: true,
    compactAuto: true,
  });
});

test("falsche Typen und fremde Sprache werden gebogen", () => {
  const s = normalizeSettings({
    language: "fr",
    voice: 42,
    defaultModel: null,
    showActivity: "ja",
    showThinking: 0,
    memoryEnabled: undefined,
    compactAuto: null,
  });
  assert.equal(s?.language, "de");
  assert.equal(s?.voice, "de-DE");
  assert.equal(s?.defaultModel, "");
  assert.equal(s?.showActivity, true);
  assert.equal(s?.showThinking, true);
  assert.equal(s?.memoryEnabled, true);
  assert.equal(s?.compactAuto, true);
});

test("Nicht-Objekte liefern null statt zu werfen", () => {
  for (const kaputt of [null, undefined, "x", 7, [], true]) {
    assert.equal(normalizeSettings(kaputt), null, `kaputt: ${String(kaputt)}`);
  }
});
