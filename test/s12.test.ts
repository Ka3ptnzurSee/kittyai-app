// Sprint S12 (18.12.2026): Antworten nie einklappen, "Neu generieren" an jeder
// Antwort mit Server-Schnitt, Antwortlaenge/Gedaechtnis im "…"-Menue, Werkzeug-
// namen je Connector.
//
// Wie test/s11.test.ts: Quelltext-Regressionen fuer die RN-Komponenten (react-native
// laedt in node nicht) + echte Unit-Tests fuer die reinen Helfer aus lib.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { connectorToolNames, keepUserTurnsBefore } from "../lib.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const bubble = read("../ui/MessageBubble.tsx");
const app = read("../App.tsx");
const lib = read("../lib.ts");
const sheets = read("../ui/ChatSheets.tsx");
const shell = read("../ui/ShellModals.tsx");
const plugins = read("../ui/PluginsPanel.tsx");
const styles = read("../styles.ts");

// ── 1) Kein Einklappen mehr ────────────────────────────────────────────────

test("S12: Blase kappt nichts mehr (kein tooBig, kein Volle-Antwort-Knopf)", () => {
  assert.equal(/tooBig/.test(bubble), false, "tooBig-Pfad muss weg sein");
  assert.equal(/Volle Antwort anzeigen/.test(bubble), false, "Aufklapp-Knopf muss weg sein");
  assert.equal(/maxHeight: BUBBLE_PREVIEW_PT/.test(bubble), false, "kein Höhendeckel mehr");
  assert.equal(/onTooBig/.test(bubble), false, "onTooBig gibt es nicht mehr");
  // Die Blase rendert weiter Volltext + Werkzeug-/DIL-Karten.
  assert.match(bubble, /<DilBereich jsons=\{item\.dil\}/);
  assert.match(bubble, /style=\{\[styles\.bubble, bubbleStyle\]\}/);
});

test("S12: App meldet keine Riesen-Blasen mehr an /api/diag", () => {
  assert.equal(/reportTooBig/.test(app), false);
  assert.equal(/onTooBig=/.test(app), false);
  // /api/diag bleibt fuer die Perf-Messwerte (perf.ts) in Benutzung.
  assert.match(app, /"\/api\/diag"/);
});

test("S12: kein Einklapp-Helfer mehr in lib.ts oder styles.ts", () => {
  for (const name of ["MAX_BUBBLE_PT", "BUBBLE_PREVIEW_PT", "MAX_INLINE_TEXT_CHARS", "COLLAPSED_HINT", "tooTall", "shouldCollapseBubble"]) {
    assert.equal(new RegExp(`export (const|function) ${name}\\b`).test(lib), false, `${name} muss entfernt sein`);
  }
  assert.equal(/tooBigRow|tooBigText/.test(styles), false, "zugehoerige Styles entfernen");
});

// ── 2) "Neu generieren" an jeder Antwort ──────────────────────────────────

test("S12: Neu-generieren-Knopf haengt nicht mehr an isLast", () => {
  assert.match(bubble, /\{!isUser && onRegenerate \? \(/);
  assert.equal(/\{!isUser && isLast && onRegenerate/.test(bubble), false);
});

test("S12: retryMessage kuerzt den Server-Verlauf vor dem Neustreamen", () => {
  assert.match(app, /async function retryMessage\(aiMsg: Msg\)/);
  // Nur wenn die Antwort NICHT die letzte Nachricht ist.
  assert.match(app, /const istLetzte = idx === chat\.messages\.length - 1;/);
  assert.match(app, /if \(!istLetzte\) \{/);
  // keepUserTurns = user-Nachrichten VOR der zugehoerigen Frage (die Frage schickt der
  // Stream neu). Gezaehlt wird bis VOR die Frage — nicht bis zur KI-Antwort, sonst
  // liegt die Zahl um eins zu hoch und die Frage bleibt zusaetzlich in der Session.
  assert.match(app, /const posFrage = chat\.messages\.findIndex\(\(m\) => m\.id === userMsg\.id\);/);
  assert.match(app, /chat\.messages\.slice\(0, posFrage\)\.filter\(\(m\) => m\.role === "user"\)\.length/);
  // Nur im retryMessage-Block pruefen: editUserMessage zaehlt bewusst bis zur
  // bearbeiteten USER-Nachricht (dort ist idx der Index der Frage, nicht der Antwort).
  const retryBlock = app.slice(app.indexOf("async function retryMessage"), app.indexOf("// Selbst-Diagnose (bis S11)"));
  assert.ok(retryBlock.length > 500, "retryMessage-Block nicht gefunden");
  assert.equal(/slice\(0, idx\)\.filter\(\(m\) => m\.role === "user"\)/.test(retryBlock), false, "Zaehlung darf nicht bis zur KI-Antwort laufen (off-by-one)");
  // In der Server-Session gezaehlt, wenn der lokale Verlauf unvollstaendig sein kann.
  assert.match(app, /const vomServer = await serverKeepUserTurns\(chat\.id, userMsg\);/);
  // POST mit Timeout, 404 = keine Session, 409/andere = Alert und NICHTS schneiden.
  assert.match(app, /\/api\/chat\/truncate`[\s\S]{0,400}method: "POST"/);
  assert.match(app, /if \(r\.status === 404\) \{\s*\n\s*antwort = \{ art: "ohne-session" \};/);
  // Timeout/Abbruch darf NICHT als "Server hat nicht gekuerzt" behauptet werden
  // (der Schnitt kann serverseitig schon passiert sein) — neutral melden.
  assert.match(app, /Alert\.alert\("Neu generieren nicht möglich", `Der Schnitt wurde nicht bestätigt/);
  // Lokal erst NACH dem Server-Schnitt: Blase (gleiche id) leeren, alles danach faellt weg.
  assert.match(app, /messages: \[\.\.\.c\.messages\.slice\(0, pos\), leer\]/);
  // Fremde/gesperrte Verlaeufe werden nicht neu geschrieben.
  assert.match(app, /if \(chat\.readOnly \|\| chat\.remote\) \{\s*\n\s*Alert\.alert\("Neu generieren nicht möglich"/);
});

test("S12: Doppelklick-Sperre fuer den Schnitt (busyChatIds deckt den await nicht ab)", () => {
  // busyChatIds wird erst nach dem Schnitt gesetzt → eigene Sperre fuer beide Wege.
  assert.match(app, /const schnittBusyRef = useRef<Set<string>>\(new Set\(\)\);/);
  const treffer = app.match(/schnittBusyRef\.current\.(has|add|delete)\(chat\.id\)/g) ?? [];
  assert.ok(treffer.length >= 6, `Sperre muss in Bearbeiten UND Neu generieren greifen (${treffer.length})`);
  // Nach dem await: laeuft inzwischen ein Turn, nicht streamen.
  assert.match(app, /if \(busyRef\.current\.has\(chat\.id\)\) return;/);
});

// ── 3) Antwortlaenge + Gedaechtnis im "…"-Menue ────────────────────────────

test("S12: MoreSheet bietet Antwortlaenge und Gedaechtnis an", () => {
  assert.match(sheets, /Antwortlänge: \$\{text\}/);
  assert.match(sheets, /answerStyles\.map\(\(\[stil, text\]\)/);
  assert.match(sheets, /onSetAnswerStyle/);
  assert.match(sheets, /Gedächtnis: \{memoryEnabled \? "an" : "aus"\}/);
  assert.match(sheets, /onToggleMemory/);
  // Auswahl wie die Denkstufe: Radio-Icon + accessibilityState.
  assert.match(sheets, /accessibilityState=\{\{ selected: answerStyle === stil \}\}/);
  // Durchgereicht ueber die Shell-Verdrahtung (Shell reicht die Props weiter,
  // App setzt sie aus uiSettings + speichereEinstellung).
  for (const prop of ["answerStyle={answerStyle}", "answerStyles={answerStyles}", "onSetAnswerStyle={onSetAnswerStyle}", "memoryEnabled={memoryEnabled}", "onToggleMemory={onToggleMemory}"]) {
    assert.ok(shell.includes(prop), `${prop} fehlt in ShellModals`);
  }
  assert.match(app, /answerStyle=\{uiSettings\.answerStyle\}/);
  assert.match(app, /memoryEnabled=\{uiSettings\.memoryEnabled\}/);
});

test("S12: Antwortlaenge/Gedaechtnis gehen als PATCH /api/settings raus", () => {
  assert.match(app, /answerStyles=\{\[\["short", "Kurz"\], \["normal", "Standard"\], \["detailed", "Ausführlich"\]\] as const\}/);
  assert.match(app, /onSetAnswerStyle=\{\(stil\) => speichereEinstellung\(\{ answerStyle: stil \}\)\}/);
  assert.match(app, /onToggleMemory=\{\(\) => speichereEinstellung\(\{ memoryEnabled: !uiSettings\.memoryEnabled \}\)\}/);
  // speichereEinstellung ist der PATCH-Weg (kein zweiter Endpunkt).
  assert.match(app, /function speichereEinstellung\(teil: Partial<KittySettings>\)[\s\S]{0,300}PATCH/);
});

// ── 4) Werkzeugnamen je Connector ─────────────────────────────────────────

test("S12: connectorToolNames filtert Muell, entdoppelt und deckelt", () => {
  assert.deepEqual(connectorToolNames(["a", "b"]), ["a", "b"]);
  assert.deepEqual(connectorToolNames(undefined), []);
  assert.deepEqual(connectorToolNames(null), []);
  assert.deepEqual(connectorToolNames("a,b"), [], "kein Array → nichts anzeigen");
  assert.deepEqual(connectorToolNames([1, null, {}, "x", ""]), ["x"]);
  assert.deepEqual(connectorToolNames(["a", "a", " a "]), ["a"], "Dubletten (auch mit Leerzeichen) raus");
  const viele = Array.from({ length: 100 }, (_v, i) => `tool_${i}`);
  assert.equal(connectorToolNames(viele).length, 60, "harter Deckel 60");
  assert.equal(connectorToolNames(viele, 3).length, 3);
  assert.equal(connectorToolNames(viele, 0).length, 60, "0/ungueltig faellt auf 60 zurueck");
  assert.equal(connectorToolNames(["x".repeat(500)])[0].length, 80, "lange Namen gekappt");
});

test("S12: Plugins-Blatt zeigt die Namen, sonst weiter nur die Anzahl", () => {
  assert.match(plugins, /const toolNames = connectorToolNames\(c\.toolNames\);/);
  assert.match(plugins, /toolNames\.length > 0 \?/);
  assert.match(plugins, /\{toolNames\.map\(\(n\) => \(/);
  // Anzahl bleibt als Statuszeile (connectorStatusLabel) erhalten.
  assert.match(plugins, /` · \$\{c\.tools\} Tools`/);
  // Kein neues Style-Duplikat: eigene, gedrungene Chip-Styles in styles.ts.
  for (const s of ["toolChips", "toolChip", "toolChipText"]) {
    assert.match(styles, new RegExp(`${s}: \\{`), `${s} fehlt in styles.ts`);
  }
});

// ── 2b) Zaehlregel: App und Server muessen dieselbe Zahl sehen ─────────────
test("S12: keepUserTurns zaehlt bis VOR die Frage (kein Off-by-one)", () => {
  // Verlauf: u1, a1, u2, a2 — "Neu generieren" auf a1, zugehoerige Frage ist u1.
  const messages = [
    { id: "u1", role: "user", text: "Frage 1" },
    { id: "a1", role: "assistant", text: "Antwort 1" },
    { id: "u2", role: "user", text: "Frage 2" },
    { id: "a2", role: "assistant", text: "Antwort 2" },
  ];
  // Server-Regel (lib.ts, wird im Server-Zweig benutzt):
  assert.equal(keepUserTurnsBefore(messages, "u1", "Frage 1"), 0);
  // App-Regel (lokaler Zweig): user-Nachrichten strikt vor der Frage → identisch.
  const posFrage = messages.findIndex((m) => m.id === "u1");
  assert.equal(messages.slice(0, posFrage).filter((m) => m.role === "user").length, 0);
  // Die frueher benutzte (falsche) Variante bis zur KI-Antwort ergaebe 1 — die Frage
  // bliebe dann serverseitig stehen und der Stream haengte sie ein zweites Mal an.
  const falsch = messages.slice(0, messages.findIndex((m) => m.id === "a1")).filter((m) => m.role === "user").length;
  assert.equal(falsch, 1);
  assert.notEqual(falsch, keepUserTurnsBefore(messages, "u1", "Frage 1"));
});
