// Modell-Sheet: 31 Modelle in einer nicht scrollbaren Liste liefen oben aus dem Bild
// (Per: „auswahl irgendwie verbuggt, zu viele modelle?"). Geprueft werden Gruppierung,
// Reihenfolge und die Hoehenklammer — inklusive kaputter Server-Antworten.
import test from "node:test";
import assert from "node:assert/strict";
import { modelSections, modelSheetMaxHeight, filterModelSections, MODEL_GROUP_TITLES } from "../lib.ts";

const eintrag = (key: string, group?: string, deactivated?: boolean) => ({
  key,
  label: key.toUpperCase(),
  ...(group ? { group } : {}),
  ...(deactivated ? { deactivated: true } : {}),
});

// Echte Server-Form (07.12.2026): 5 Kitty-Slugs, 26 Ollama-Slugs, alle mit group.
const kitty = ["pro", "flash", "qwen4", "robotron", "robotron2"].map((k) => eintrag(k, "kitty"));
const ollama = [
  "mm3", "gemma4", "inkling2", "glm52", "mistral4", "muse", "kimi3", "gptoss120", "beam",
  "kimi27c", "dsv41f", "nemo3s", "glm53", "dsv4pro", "nemo3u", "kimi31", "mimo26f", "glm53f",
  "glm54", "kimi26", "hy4", "mimo26p", "dsv41f1017", "gptoss20", "mm31f", "ergo",
].map((k) => eintrag(k, "ollama"));

test("31 Modelle werden zwei Abschnitten zugeordnet (5 Kitty / 26 Ollama)", () => {
  const s = modelSections([...kitty, ...ollama]);
  assert.equal(s.length, 2);
  assert.deepEqual(s.map((x) => x.title), ["Kitty", "Ollama Cloud"]);
  assert.deepEqual(s.map((x) => x.items.length), [5, 26]);
  assert.equal(s[0].items[1].key, "flash");
  assert.equal(s[1].items[0].key, "mm3");
  assert.equal(s[1].items[25].key, "ergo");
});

test("kein Modell geht beim Gruppieren verloren", () => {
  const alle = [...kitty, ...ollama];
  const s = modelSections(alle);
  const flach = s.flatMap((x) => x.items.map((i) => i.key));
  assert.equal(flach.length, alle.length);
  assert.deepEqual(new Set(flach), new Set(alle.map((a) => a.key)));
});

test("fehlende/unbekannte group ergibt eine Liste ohne Ueberschrift", () => {
  const s = modelSections([eintrag("pro"), eintrag("flash"), eintrag("x", "zhipu")]);
  assert.equal(s.length, 1);
  assert.equal(s[0].title, "");
  assert.equal(s[0].items.length, 3);
});

test("nicht zusammenhaengende Gruppen bekommen keine doppelte Ueberschrift", () => {
  const s = modelSections([eintrag("a", "ollama"), eintrag("b", "kitty"), eintrag("c", "ollama")]);
  assert.deepEqual(s.map((x) => x.title), ["Ollama Cloud", "Kitty"]);
  assert.deepEqual(s[0].items.map((i) => i.key), ["a", "c"]);
  assert.deepEqual(s[1].items.map((i) => i.key), ["b"]);
});

test("leere Liste liefert keine Abschnitte", () => {
  assert.deepEqual(modelSections([]), []);
});

test("deactivated bleibt beim Gruppieren erhalten", () => {
  const s = modelSections([eintrag("robotron", "kitty", true), eintrag("flash", "kitty")]);
  assert.equal(s[0].items[0].deactivated, true);
  assert.equal(s[0].items[1].deactivated, undefined);
});

test("Hoehenklammer: 62 % der Fensterhoehe, 240–560 pt", () => {
  assert.equal(modelSheetMaxHeight(852), 528); // iPhone 14 Pro
  assert.equal(modelSheetMaxHeight(667), 414); // iPhone SE
  assert.equal(modelSheetMaxHeight(1366), 560); // iPad → Deckel
  assert.equal(modelSheetMaxHeight(300), 240); // klein → Untergrenze
  // Grenzfaelle direkt um Deckel und Untergrenze (Rundung Math.round)
  assert.equal(modelSheetMaxHeight(854), 529); // 854*0.62 = 529.48 -> Math.round 529
  assert.equal(modelSheetMaxHeight(903), 560);
  assert.equal(modelSheetMaxHeight(904), 560);
  assert.equal(modelSheetMaxHeight(1), 240);
});

test("kaputte Fensterhoehen ergeben 240 statt 0 (Sheet bleibt sichtbar)", () => {
  assert.equal(modelSheetMaxHeight(0), 240);
  assert.equal(modelSheetMaxHeight(-100), 240);
  assert.equal(modelSheetMaxHeight(NaN), 240);
  assert.equal(modelSheetMaxHeight(Infinity), 240);
});

test("Prototype-Keys als group crashen nicht (toString/constructor/__proto__)", () => {
  // group kommt vom Server: MODEL_GROUP_TITLES["toString"] waere eine Function und
  // als React-Child ein Crash. Hier landet alles in der Liste ohne Ueberschrift.
  const s = modelSections([
    eintrag("a", "toString"),
    eintrag("b", "constructor"),
    eintrag("c", "__proto__"),
    eintrag("d", "hasOwnProperty"),
  ]);
  assert.equal(s.length, 1);
  assert.equal(s[0].title, "");
  assert.equal(typeof s[0].title, "string");
  assert.deepEqual(s[0].items.map((i) => i.key), ["a", "b", "c", "d"]);
});

test("leere und fehlende group landen im selben Abschnitt ohne Ueberschrift", () => {
  const s = modelSections([eintrag("a", ""), eintrag("b"), eintrag("c", "kitty")]);
  assert.deepEqual(s.map((x) => x.title), ["", "Kitty"]);
  assert.deepEqual(s[0].items.map((i) => i.key), ["a", "b"]);
});

test("Ueberschriften sind ueber modelSections beobachtbar (keine Konstanten-Pruefung)", () => {
  const s = modelSections([eintrag("a", "kitty"), eintrag("b", "ollama")]);
  assert.deepEqual(s.map((x) => x.title), [MODEL_GROUP_TITLES.kitty, MODEL_GROUP_TITLES.ollama]);
});

// --- Suchfeld (18.12.2026): 33 Modelle, Ollama-Block lag unter dem sichtbaren Rand ---
test("filterModelSections: leerer Begriff laesst alles stehen", () => {
  const s = modelSections([...kitty, ...ollama]);
  assert.equal(filterModelSections(s, "").length, 2);
  assert.equal(filterModelSections(s, "   ")[0].items.length, kitty.length);
});

test("filterModelSections: sucht in Label UND Slug, case-insensitive", () => {
  const s = modelSections([...kitty, ...ollama]);
  // Slug-Treffer: "dsv41f1214" (Label in der App ist "DEEPSEEK 4.1 FLASH 1214")
  const treffer = filterModelSections(s, "DSV41F");
  assert.deepEqual(treffer.map((x) => x.title), [MODEL_GROUP_TITLES.ollama]);
  assert.ok(treffer.every((x) => x.items.length > 0));
  // Label-Treffer (Testlabels sind key.toUpperCase(), hier GLM54)
  assert.deepEqual(filterModelSections(s, "glm54")[0].items.map((i) => i.key), ["glm54"]);
  // Nur die Kitty-Gruppe, wenn der Slug dort liegt
  assert.deepEqual(filterModelSections(s, "qwen4").map((x) => x.title), [MODEL_GROUP_TITLES.kitty]);
});

test("filterModelSections: leeres Ergebnis und kaputte Eingaben crashen nicht", () => {
  const s = modelSections([...kitty, ...ollama]);
  assert.deepEqual(filterModelSections(s, "gibtesnicht"), []);
  assert.deepEqual(filterModelSections([], "x"), []);
  assert.deepEqual(filterModelSections(s, null as unknown as string), s);
  assert.deepEqual(filterModelSections(s, undefined as unknown as string), s);
  const kaputt = [{ title: "Kitty", items: undefined as unknown as { key: string; label: string }[] }];
  assert.deepEqual(filterModelSections(kaputt, "pro"), []);
});
