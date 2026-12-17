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

test("S7: leere Zustaende wie ChatGPT (Begruessung + Vorschlaege in der Liste)", () => {
  // Listen-Empty-State (nicht der Chat-Begruessungstext): Ueberschrift + Vorschlags-Chips.
  assert.match(appSrc, /archivAnzeigen \? "Archiv ist leer" : "Womit kann ich dir helfen\?"/);
  assert.match(appSrc, /accessibilityLabel=\{`Vorschlag: \$\{s\}`\}/);
  assert.match(styleSrc, /suggestionChip: \{/);
});

test("S7: Chatzeile haelt Quelle + relative Zeit und 2 Titelzeilen", () => {
  // USER.md: Titel 2 Zeilen (ellipsize tail), Metazeile Quelle + relative Zeit darunter.
  assert.match(appSrc, /numberOfLines=\{2\} ellipsizeMode="tail">\s*\{item\.title \|\| "Chat"\}/);
  // Zeit nur bei gueltigem updatedAt (sonst stuende "01.01.70" in der Zeile) und nur,
  // wenn die Einstellung showTimestamps sie erlaubt (Sprint v04-rest).
  assert.match(appSrc, /\$\{srcText \|\| "App"\}\$\{uiSettings\.showTimestamps && item\.updatedAt > 0 \? ` · \$\{relativeTime\(item\.updatedAt\)\}`/);
});

test("S9: entfaellte Styles sind wirklich weg", () => {
  for (const key of ["chatItem", "chatAvatar", "usageSub", "counterRow", "modelBar", "logoText"]) {
    assert.equal(new RegExp(`^  ${key}:`, "m").test(styleSrc), false, key);
  }
});

test("S7: Farbtokens bleiben die ChatGPT-Werte", () => {
  assert.equal(colors.accent, "#0285FF");
  assert.equal(colors.bg, "#F2F2F7");
  assert.equal(oaicolors.bgUserMessage, "#0000000D");
});
