// Einstellungs-Sheet: die Server-Antwort darf die Anzeige nicht mit `undefined`
// fuellen (Review-Befund MEDIUM, 17.12.2026). Geprueft wird normalizeSettings
// gegen echte, kaputte und feindliche Antworten.
// Sprint v04-rest: um die Anzeige-Schluessel (fontSize, haptics, sendOnEnter,
// showSources, thinkingEffort, ttsSpeed, showTimestamps) erweitert.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings, defaultSettings } from "../lib.ts";

test("vollstaendige Server-Antwort bleibt unveraendert", () => {
  const s = normalizeSettings({
    language: "en",
    voice: "de-DE",
    defaultModel: "flash",
    showActivity: false,
    showThinking: true,
    memoryEnabled: false,
    compactAuto: true,
    fontSize: "l",
    haptics: false,
    sendOnEnter: false,
    showSources: false,
    thinkingEffort: "max",
    ttsSpeed: 1.5,
    showTimestamps: false,
    answerStyle: "detailed",
  });
  assert.deepEqual(s, {
    language: "en",
    voice: "de-DE",
    defaultModel: "flash",
    showActivity: false,
    showThinking: true,
    memoryEnabled: false,
    compactAuto: true,
    fontSize: "l",
    haptics: false,
    sendOnEnter: false,
    showSources: false,
    thinkingEffort: "max",
    ttsSpeed: 1.5,
    showTimestamps: false,
    answerStyle: "detailed",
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
    fontSize: "m",
    haptics: true,
    sendOnEnter: true,
    showSources: true,
    thinkingEffort: "high",
    ttsSpeed: 1,
    showTimestamps: true,
    answerStyle: "normal",
  });
  // defaultSettings() = dieselbe Vorgabe (Server-Defaults aus routes/settings.js).
  assert.deepEqual(defaultSettings(), s);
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
    fontSize: "xl",
    haptics: "an",
    sendOnEnter: 1,
    showSources: null,
    thinkingEffort: "ultra",
    ttsSpeed: "schnell",
    showTimestamps: undefined,
  });
  assert.equal(s?.language, "de");
  assert.equal(s?.voice, "de-DE");
  assert.equal(s?.defaultModel, "");
  assert.equal(s?.showActivity, true);
  assert.equal(s?.showThinking, true);
  assert.equal(s?.memoryEnabled, true);
  assert.equal(s?.compactAuto, true);
  assert.equal(s?.fontSize, "m");
  assert.equal(s?.haptics, true);
  assert.equal(s?.sendOnEnter, true);
  assert.equal(s?.showSources, true);
  assert.equal(s?.thinkingEffort, "high");
  assert.equal(s?.ttsSpeed, 1);
  assert.equal(s?.showTimestamps, true);
});

test("Sprechtempo ausserhalb 0.5 .. 2.0 wird auf 1 gebogen", () => {
  const faelle: [unknown, number][] = [
    [0.1, 1],
    [0.4, 1],
    [0.5, 0.5],
    [1.33, 1.3],
    [2, 2],
    [2.5, 1],
    [-3, 1],
    [NaN, 1],
    [Infinity, 1],
    [null, 1],
    ["1.25", 1.3], // String wird als Zahl gelesen und gerundet
  ];
  for (const [eingabe, erwartet] of faelle) {
    assert.equal(normalizeSettings({ ttsSpeed: eingabe })?.ttsSpeed, erwartet, `ttsSpeed ${String(eingabe)}`);
  }
});

test("Nicht-Objekte liefern null statt zu werfen", () => {
  for (const kaputt of [null, undefined, "x", 7, [], true]) {
    assert.equal(normalizeSettings(kaputt), null, `kaputt: ${String(kaputt)}`);
  }
});

// S10 (18.12.2026): Antwortlaenge kurz/standard/ausfuehrlich
test("answerStyle: normal Default, short/detailed erlaubt, Unbekanntes faellt auf normal (S10)", () => {
  assert.equal(defaultSettings().answerStyle, "normal");
  assert.equal(normalizeSettings({ answerStyle: "short" })?.answerStyle, "short");
  assert.equal(normalizeSettings({ answerStyle: "detailed" })?.answerStyle, "detailed");
  assert.equal(normalizeSettings({ answerStyle: "riesig" })?.answerStyle, "normal");
  assert.equal(normalizeSettings({ answerStyle: 5 })?.answerStyle, "normal");
});
