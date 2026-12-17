// S7 Design-Sprint: prueft die ChatGPT-Annaeherung als Text- und Token-Regression.
// Styles/App werden als Quelle gelesen (react-native laesst sich im node-Test nicht laden);
// Farbtokens kommen direkt aus theme.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { colors, oaicolors } from "../theme.ts";

const styleSrc = readFileSync(new URL("../styles.ts", import.meta.url), "utf8");
const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const mdSrc = readFileSync(new URL("../Markdown.tsx", import.meta.url), "utf8");

test("S7: Typografie 15/22 in beiden Rollen (OAITokens)", () => {
  // Nutzer-Blase (styles.userText) und KI-Fliesstext (Markdown.paragraph) je 15/22.
  assert.match(styleSrc, /userText: \{ color: colors\.text, fontSize: 15, lineHeight: 22/);
  assert.match(mdSrc, /paragraph: \{ color: colors\.text, fontSize: 15, lineHeight: 22/);
  assert.match(mdSrc, /listBullet: \{[^}]*fontSize: 15, lineHeight: 22/);
});

test("S7: Anhang-Vorschau mit Radius 12", () => {
  assert.match(styleSrc, /attThumb: \{[^}]*borderRadius: 12/);
});

test("S7: Composer-Stile (rundes Plus, Pill-Feld) vorhanden", () => {
  for (const key of ["composerPlus", "composerField", "composerInput"]) {
    assert.match(styleSrc, new RegExp(`${key}: \\{`), key);
  }
  assert.match(appSrc, /styles\.composerPlus/);
  assert.match(appSrc, /styles\.composerField/);
  // Der Zeichenzaehler ueber dem Eingabefeld ist wie bei ChatGPT raus.
  assert.equal(appSrc.includes("styles.counterRow"), false);
});

test("S7: Kopfzeile ohne K-Logo und ohne Guthaben-Zeile", () => {
  assert.equal(appSrc.includes("styles.logoText"), false);
  assert.equal(/<View style=\{styles\.header\}>[\s\S]*styles\.usageSub/.test(appSrc), false);
  assert.match(appSrc, /accessibilityLabel="Mehr Optionen"/);
});

test("S7: Listen-Gruppen Angeheftet/Stern und Archiv-Umschalter", () => {
  assert.match(appSrc, />Angeheftet</);
  assert.match(appSrc, />Stern</);
  assert.match(appSrc, /setArchivAnzeigen/);
  assert.match(appSrc, /archivAnzeigen \? !!c\.archived : !c\.archived/);
});

test("S7: leere Zustaende wie ChatGPT (Begruessung + Vorschlaege)", () => {
  assert.match(appSrc, /Wie kann ich dir heute helfen\?/);
  assert.match(appSrc, /Vorschlag: \$\{s\}/);
});

test("S7: Farbtokens bleiben die ChatGPT-Werte", () => {
  assert.equal(colors.accent, "#0285FF");
  assert.equal(colors.bg, "#F2F2F7");
  assert.equal(oaicolors.bgUserMessage, "#0000000D");
});
