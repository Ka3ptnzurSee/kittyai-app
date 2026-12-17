// Sprint v04-rest (17.12.2026): Chat-Suche, Bearbeiten mit Server-Abschnitt,
// Projekt-Picker, Turn-Dauer/Quellen, Tabellen-Kopieren und die verdrahteten
// Einstellungen. Zwei Ebenen:
//   1) echte Funktionen aus lib.ts (normalizeSources, overlayLocalSettings …)
//   2) Quelltext-Assertions wie in design.test.ts (react-native laesst sich im
//      node-Test nicht laden, die Verdrahtung ist aber pruefbar).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeSettings,
  defaultSettings,
  overlayLocalSettings,
  settingsServerKeys,
  fontScaleFor,
  formatTurnDuration,
  normalizeSources,
  sourceDomain,
  keepUserTurnsBefore,
} from "../lib.ts";

const appSrc = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const bubbleSrc = readFileSync(new URL("../ui/MessageBubble.tsx", import.meta.url), "utf8");
const mdSrc = readFileSync(new URL("../Markdown.tsx", import.meta.url), "utf8");
const sheetSrc = readFileSync(new URL("../ui/SettingsSheet.tsx", import.meta.url), "utf8");
const prefSrc = readFileSync(new URL("../ui/UiPrefs.tsx", import.meta.url), "utf8");
const resumeSrc = readFileSync(new URL("../resume.ts", import.meta.url), "utf8");
const compSrc = readFileSync(new URL("../components.tsx", import.meta.url), "utf8");
// Sprint S8 Runde 2: Chatliste, Composer und Chatzeile sind eigene Komponenten
// (ui/ChatList.tsx, ui/Composer.tsx, ui/ChatRow.tsx) — dieselben Aussagen,
// nur an der neuen Stelle gelesen.
const listSrc = readFileSync(new URL("../ui/ChatList.tsx", import.meta.url), "utf8");
const composerSrc = readFileSync(new URL("../ui/Composer.tsx", import.meta.url), "utf8");
const rowSrc = readFileSync(new URL("../ui/ChatRow.tsx", import.meta.url), "utf8");

// ───────────────────────── A) Suchfeld in der Chatliste ─────────────────────────

test("A: Suchfeld mit Lupe, Debounce und Server-Suche ab 2 Zeichen", () => {
  // 300-ms-Debounce im Feld (SearchField-Timer) + Server-Anfrage mit dem Vertrag.
  assert.match(listSrc, /debounceMs=\{300\}\s*\n\s*onDebouncedChange=\{onDebouncedSearch\}/);
  assert.match(appSrc, /\/api\/chats\?q=\$\{encodeURIComponent\(q\.slice\(0, 200\)\)\}&limit=50&archived=1/);
  assert.match(appSrc, /if \(q\.length < 2\) \{/);
  // Lupe + Leeren-Knopf + a11y kommen aus SearchField (components.tsx).
  assert.match(compSrc, /name="search"/);
  assert.match(compSrc, /accessibilityLabel="Suche leeren"/);
  assert.match(compSrc, /accessibilityLabel=\{placeholder\}/);
  assert.match(compSrc, /setTimeout\(\(\) => onDebouncedChange\?\.\(v\), debounceMs\)/);
});

test("A: lokale Treffer bleiben, Server-Treffer kommen dazu (ohne Dubletten)", () => {
  assert.match(appSrc, /const \[serverSuchTreffer, setServerSuchTreffer\] = useState<Chat\[\]>\(\[\]\)/);
  assert.match(appSrc, /serverSuchTreffer\.filter\(\(c\) => !vorhanden\.has\(c\.id\) && /);
  assert.match(appSrc, /const remote = remoteChats\.find\(\(c\) => c\.id === id\) \|\| serverSuchTreffer\.find\(\(c\) => c\.id === id\)/);
});

// ───────────────────────── B) Bearbeiten mit Server-Abschnitt ─────────────────────────

test("B: truncate vor dem lokalen Abschneiden, keepUserTurns korrekt gezaehlt", () => {
  assert.match(appSrc, /\/api\/chat\/truncate/);
  assert.match(appSrc, /JSON\.stringify\(\{ chatId: chat\.id, keepUserTurns \}\)/);
  assert.match(appSrc, /let keepUserTurns = chat\.messages\.slice\(0, idx\)\.filter\(\(m\) => m\.role === "user"\)\.length;/);
  assert.match(appSrc, /const vomServer = await serverKeepUserTurns\(chat\.id, userMsg\);/);
  // Die Zuordnung selbst liegt in lib.ts (unit-getestet), nicht mehr inline.
  assert.match(appSrc, /return keepUserTurnsBefore\(msgs, userMsg\.id, userMsg\.text \|\| ""\);/);
  assert.equal(appSrc.includes("msgs.findIndex("), false);
  // Mit Server-Identitaet (serverKey) zaehlt immer der Server — der lokale Verlauf
  // kann veraltet/gekuerzt sein (Review MEDIUM).
  assert.match(appSrc, /const lokalVollstaendig = !chat\.serverKey && !chat\.bodyCompacted/);
  // Nur EIN truncate je Chat gleichzeitig (await bis 10 s). Seit S12 heisst die
  // Sperre schnittBusyRef, weil sie auch "Neu generieren" mitschuetzt.
  assert.match(appSrc, /const schnittBusyRef = useRef<Set<string>>\(new Set\(\)\);/);
  assert.match(appSrc, /if \(schnittBusyRef\.current\.has\(chat\.id\)\) return;/);
  assert.match(appSrc, /\.finally\(\(\) => \{ schnittBusyRef\.current\.delete\(chat\.id\); \}\);/);
  // Zeitstempel nur endlich (kein Infinity aus "1e999"), Vorschau ueber lib-Helfer.
  assert.match(appSrc, /Number\.isFinite\(n\) && n > 0 \? n : 0/);
  assert.match(appSrc, /saubereVorschau\(c\.preview, 300\)/);
  // Aufruf ist ein POST mit Timeout (haengt sonst bei totem Server).
  assert.match(appSrc, /\/api\/chat\/truncate`[\s\S]{0,400}method: "POST"/);
  // 404 = keine Server-Session → lokal wie bisher; andere Fehler → Alert und NICHTS schneiden.
  assert.match(appSrc, /if \(r\.status === 404\) return \{ art: "ohne-session" as const \};/);
  assert.match(appSrc, /Alert\.alert\("Bearbeiten fehlgeschlagen"/);
  assert.match(appSrc, /if \(r\.art === "fehler"\) \{[\s\S]{0,800}?return;\s*\}\s*lokalSchneiden\(\);/);
  // Nur eigene (nicht readOnly/remote) Chats.
  assert.match(appSrc, /if \(chat\.readOnly \|\| chat\.remote\) return; \/\/ fremde Verlaeufe nicht anschneiden/);
});

// ───────────────────────── C) Projekt-Picker im Composer ─────────────────────────

test("C: Projekt-Auswahl patcht /api/chats/:id/project und setzt die Zuordnung lokal", () => {
  assert.match(appSrc, /\/api\/chats\/\$\{encodeURIComponent\(chatId\)\}\/project/);
  assert.match(appSrc, /JSON\.stringify\(\{ projectId, \.\.\.\(key \? \{ key \} : \{\}\) \}\)/);
  assert.match(appSrc, /setChatProjects\(\(prev\) => \{/);
  // „Kein Projekt“ + Projekte aus dem bereits geladenen /api/projects.
  assert.match(composerSrc, /accessibilityLabel="Kein Projekt"/);
  assert.match(composerSrc, /projectsList\.map\(\(p\) => \{/);
  // Aktiver Projekt-Chip ueber dem Eingabefeld, oeffnet dasselbe Sheet.
  assert.match(composerSrc, /styles\.composerProjectChip/);
  assert.match(composerSrc, /accessibilityLabel=\{`Projekt: \$\{projectsList\.find/);
});

// ───────────────────────── D) Denkstufe, Dauer, Quellen, Tabellen ─────────────────────────

test("D1: Denkstufe low/high/max im „…“-Menue -> PATCH /api/settings", () => {
  assert.match(appSrc, /\[\["low", "kurz"\], \["high", "normal"\], \["max", "ausführlich"\]\]/);
  assert.match(appSrc, /speichereEinstellung\(\{ thinkingEffort: stufe \}\)/);
  // Der Helfer schickt genau den Teil-Patch als PATCH /api/settings.
  assert.match(appSrc, /\/api\/settings`[\s\S]{0,300}method: "PATCH"/);
  assert.match(appSrc, /body: JSON\.stringify\(teil\),/);
  assert.match(sheetSrc, /chipRow\(EFFORTS, settings\.thinkingEffort/);
});

test("D2: Turn-Dauer aus dem done-Event -> „X,X s nachgedacht“", () => {
  assert.match(appSrc, /durationMs\?: number; sources\?: unknown\[\]/);
  assert.match(appSrc, /const dauer = Number\(d\.durationMs\);/);
  assert.match(appSrc, /durationMs: finalDurationMs \?\? m\.durationMs,/);
  assert.match(bubbleSrc, /formatTurnDuration\(item\.durationMs \|\| 0\)/);
  // Der Denk-Block-Schalter gilt auch fuer diese Zeile.
  assert.match(bubbleSrc, /\(item\.durationMs \|\| 0\) > 0 && !isBusy && uiPrefs\.showThinking/);
  assert.match(resumeSrc, /out\.durationMs = Number\.isFinite\(dauer\) && dauer > 0 \? dauer : undefined;/);
});

test("D3: Quellen-Chips nur mit showSources, antippbar per Linking", () => {
  assert.match(appSrc, /normalizeSources\(d\.sources\)/);
  assert.match(bubbleSrc, /uiPrefs\.showSources && \(item\.sources \|\| \[\]\)\.length > 0/);
  assert.match(bubbleSrc, /Linking\.openURL\(s\.url\)\.catch\(\(\) => \{\}\)/);
  assert.match(bubbleSrc, /sourceDomain\(s\.url\)/);
});

test("D4: Tabelle horizontal scrollbar + Kopieren-Knopf", () => {
  assert.match(mdSrc, /<ScrollView horizontal showsHorizontalScrollIndicator nestedScrollEnabled/);
  assert.match(mdSrc, /Clipboard\.setStringAsync\(alsText\)/);
  assert.match(mdSrc, /accessibilityLabel=\{kopiert \? "Tabelle kopiert" : "Tabelle kopieren"\}/);
  assert.match(mdSrc, /tableCell: \{ flex: 1, padding: 6, minWidth: 96/);
});

// ───────────────────────── E) Einstellungen wirklich verdrahtet ─────────────────────────

test("E: fontSize skaliert Markdown, Blase und Eingabefeld", () => {
  assert.match(prefSrc, /export function useFontScale\(\)/);
  // Faktor im Memo setzen UND in die Deps nehmen — sonst behalten bestehende
  // Antworten bei fontSize-Wechsel die alte Groesse (Review HIGH).
  assert.match(mdSrc, /const schrift = useFontScale\(\);/);
  assert.match(mdSrc, /\}, \[text, schrift\]\);/);
  assert.match(mdSrc, /style=\{skaliert\(styles\.paragraph, 15, 22\)\}/);
  assert.match(bubbleSrc, /const \{ settings: uiPrefs, fontScale \} = useUiPrefs\(\);/);
  assert.match(composerSrc, /Math\.round\(16 \* fontScale\)/);
});

test("E: haptics schaltet haptic() zentral ab", () => {
  assert.match(compSrc, /export function setHapticsEnabled\(an: boolean\)/);
  assert.match(compSrc, /if \(!haptikAn\) return;/);
  assert.match(appSrc, /setHapticsEnabled\(uiSettings\.haptics\)/);
  // Kein toter Export (Review LOW): nur setzen, nicht abfragen.
  assert.equal(compSrc.includes("hapticsEnabled"), false);
});

test("E: sendOnEnter steuert submitBehavior/returnKeyType", () => {
  // Prop heisst im Composer `sendOnEnter` (Wert weiterhin uiSettings.sendOnEnter).
  assert.match(composerSrc, /submitBehavior=\{sendOnEnter \? "submit" : "newline"\}/);
  assert.match(composerSrc, /returnKeyType=\{sendOnEnter \? "send" : "default"\}/);
});

test("E: ttsSpeed geht als rate an Speech.speak", () => {
  assert.match(appSrc, /Speech\.speak\(text, \{ language: "de-DE", rate: uiSettings\.ttsSpeed \}\)/);
  assert.match(bubbleSrc, /rate: uiPrefs\.ttsSpeed,/);
  assert.match(sheetSrc, /patch\(\{ ttsSpeed: v \}\)/);
});

test("E: showTimestamps steuert die Metazeile der Chatliste", () => {
  assert.match(rowSrc, /uiSettings\.showTimestamps && item\.updatedAt > 0/);
  assert.match(sheetSrc, /key: "showTimestamps"/);
});

test("E: theme ist NICHT eingebaut (statische Palette) und wird begruendet", () => {
  // Kein Regler ohne Wirkung: das Sheet darf keinen theme-Schalter anbieten.
  assert.equal(/theme:\s*"(system|light|dark)"/.test(sheetSrc), false);
  assert.match(sheetSrc, /theme \(system\|light\|dark\) ist ABSICHTLICH nicht drin/);
  assert.match(prefSrc, /Bewusst NICHT hier: das Theme/);
});

// ───────────────────────── Reine Funktionen ─────────────────────────

test("overlayLocalSettings: Server gewinnt, lokale Schluessel ergaenzen", () => {
  const base = defaultSettings();
  const lokal = { fontSize: "l", ttsSpeed: 1.5, showSources: false };
  // Server kennt fontSize und showSources bereits -> Serverwerte bleiben.
  const r = overlayLocalSettings(base, ["fontSize", "showSources"], lokal);
  assert.equal(r.settings.fontSize, base.fontSize);
  assert.equal(r.settings.showSources, base.showSources);
  // ttsSpeed kennt der Server nicht -> lokaler Wert gilt und wird gemeldet.
  assert.equal(r.settings.ttsSpeed, 1.5);
  assert.deepEqual(r.lokal, ["ttsSpeed"]);
});

test("overlayLocalSettings: Serverwerte (Sprache, Gedaechtnis) nie lokal ueberschreiben", () => {
  const base = normalizeSettings({ language: "en", memoryEnabled: false });
  const r = overlayLocalSettings(base!, [], { language: "de", memoryEnabled: true, fontSize: "s" });
  assert.equal(r.settings.language, "en");
  assert.equal(r.settings.memoryEnabled, false);
  assert.equal(r.settings.fontSize, "s");
  assert.deepEqual(r.lokal, ["fontSize"]);
});

test("overlayLocalSettings: Muell im lokalen Stand aendert nichts", () => {
  const base = defaultSettings();
  for (const muell of [null, undefined, 7, "x", []]) {
    const r = overlayLocalSettings(base, [], muell);
    assert.deepEqual(r.settings, base, String(muell));
    assert.deepEqual(r.lokal, []);
  }
});

test("settingsServerKeys: nur echte Objekte, sonst leer", () => {
  assert.deepEqual(settingsServerKeys({ a: 1, b: 2 }), ["a", "b"]);
  for (const x of [null, undefined, [], "x"]) assert.deepEqual(settingsServerKeys(x), []);
});

test("fontScaleFor: s/m/l -> 0.87/1/1.15", () => {
  assert.equal(fontScaleFor("s"), 0.87);
  assert.equal(fontScaleFor("m"), 1);
  assert.equal(fontScaleFor("l"), 1.15);
});

test("formatTurnDuration: deutsche Schreibweise, 0/Unsinn leer", () => {
  assert.equal(formatTurnDuration(3400), "3,4 s");
  assert.equal(formatTurnDuration(999), "1,0 s");
  assert.equal(formatTurnDuration(12345), "12 s");
  assert.equal(formatTurnDuration(0), "");
  assert.equal(formatTurnDuration(-5), "");
  assert.equal(formatTurnDuration(NaN), "");
  assert.equal(formatTurnDuration(Infinity), "");
  assert.equal(formatTurnDuration("3400" as unknown as number), "3,4 s");
});

test("normalizeSources: nur http(s), Dubletten raus, max 8", () => {
  const roh = [
    { url: "https://example.com/a", title: "A" },
    { url: "https://example.com/a", title: "A doppelt" },
    { url: "javascript:alert(1)", title: "boese" },
    { url: "data:text/html,<h1>x</h1>" },
    { url: "file:///etc/passwd" },
    { url: "http://example.org/b" },
    { url: 42 },
    null,
    "https://example.net/c",
    ...Array.from({ length: 10 }, (_, i) => ({ url: `https://seite${i}.test/p` })),
  ];
  const s = normalizeSources(roh);
  assert.equal(s.length, 8);
  assert.deepEqual(s[0], { url: "https://example.com/a", title: "A" });
  assert.equal(s[1].url, "http://example.org/b");
  // String-Eintraege und Fremdschemata werden verworfen, danach fuelen die seite*.test
  assert.equal(s[2].url, "https://seite0.test/p");
  assert.equal(new Set(s.map((x) => x.url)).size, s.length);
  for (const x of s) assert.match(x.url, /^https?:\/\//);
  // Nicht-Arrays und Muell liefern eine leere Liste statt zu werfen.
  for (const muell of [null, undefined, "x", 7, {}]) assert.deepEqual(normalizeSources(muell), []);
});

// ───────── keepUserTurnsBefore: Zaehlung fuer POST /api/chat/truncate ─────────

const session = [
  { id: "s1", role: "user", text: "erste" },
  { id: "s2", role: "assistant", text: "antwort 1" },
  { id: "s3", role: "user", text: "weiter" },
  { id: "s4", role: "assistant", text: "antwort 2" },
  { id: "s5", role: "user", text: "weiter" },
  { id: "s6", role: "assistant", text: "antwort 3" },
  { id: "s7", role: "user", text: "dritte" },
];

test("keepUserTurnsBefore: id-Treffer zaehlt nur user-Nachrichten davor", () => {
  assert.equal(keepUserTurnsBefore(session, "s7", "dritte"), 3);
  assert.equal(keepUserTurnsBefore(session, "s1", "erste"), 0);
  assert.equal(keepUserTurnsBefore(session, "s5", "egal"), 2);
});

test("keepUserTurnsBefore: doppelter Text trifft die LETZTE Fundstelle (kein Datenverlust)", () => {
  // Lokale ids ("u…") gibt es serverseitig nicht -> Text-Weg. Die erste Fundstelle
  // waere Index 2 (keepUserTurns=1) und der Server wuerde zu viel loeschen.
  const n = keepUserTurnsBefore(session, "u-lokal-123", "weiter");
  assert.equal(n, 2, "letzte Fundstelle: 2 user-Nachrichten davor (s1, s3)");
  assert.notEqual(n, 1);
});

test("keepUserTurnsBefore: serverseitig doppelte id trifft die letzte Fundstelle", () => {
  const doppelt = [
    { id: "x", role: "user", text: "a" },
    { id: "y", role: "assistant", text: "b" },
    { id: "x", role: "user", text: "c" },
  ];
  assert.equal(keepUserTurnsBefore(doppelt, "x", ""), 1, "letzte id-Fundstelle, 1 user-Nachricht davor");
});

test("keepUserTurnsBefore: Whitespace-tolerant, leerer Text und Muell -> null", () => {
  assert.equal(keepUserTurnsBefore([{ id: "a", role: "user", text: "  hallo   Welt " }], "x", "hallo Welt"), 0);
  assert.equal(keepUserTurnsBefore(session, "unbekannt", "   "), null);
  assert.equal(keepUserTurnsBefore(session, "unbekannt", "gibt es nicht"), null);
  assert.equal(keepUserTurnsBefore(null, "a", "b"), null);
  assert.equal(keepUserTurnsBefore([], "a", "b"), null);
  assert.equal(keepUserTurnsBefore([{ role: "assistant", text: "x" }], "x", "x"), null);
});

test("sourceDomain: Domain ohne www, Fallback ohne Crash", () => {
  assert.equal(sourceDomain("https://www.Example.COM/pfad?q=1"), "example.com");
  assert.equal(sourceDomain("http://sub.example.org"), "sub.example.org");
  assert.equal(sourceDomain(""), "");
  assert.equal(sourceDomain("keine-url"), "keine-url");
  assert.equal(sourceDomain(undefined as unknown as string), "");
});
