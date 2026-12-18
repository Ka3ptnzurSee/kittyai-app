// Markdown-Parser (Sprint S12, 18.12.2026): ein UNTERMINIERTER Code-Fence muss bis
// zum Textende als Codeblock gelten.
//
// Befund vorher (gemessen, .tmp-s12/fence-repro.mjs): die Fence-Maske kannte nur
// GESCHLOSSENE Fences. Bei einer ungeraden Anzahl ``` blieb der Rest unmaskiert, das
// `$` darin galt als Formel-Start und Markdown.tsx zerlegte den Text in Stuecke —
// Stueck 1 = 1 Fence, Stueck 2 = 3 Absaetze. Der Code landete als Prosa auf dem Schirm.
import test from "node:test";
import assert from "node:assert/strict";
import MarkdownIt from "markdown-it";
import { codeFenceSpans, maskFencedBlocks } from "../lib.ts";

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

/** So rendert Markdown.tsx: Fences maskieren, dann (falls keine Math) parsen. */
function parseWieApp(text: string) {
  const { masked, restore } = maskFencedBlocks(text);
  // "Math vorhanden"? Genau die Bedingung aus Markdown.tsx (nach dem Maskieren).
  const hatMathVorher = /\$[^$\n]+\$/.test(masked);
  return { masked, restore, tokens: md.parse(restore(masked), {}), hatMath: hatMathVorher };
}

const OFFEN = [
  "Hier die Befehle:",
  "",
  "```bash",
  "echo $PWD",
  "preis=$((3*4))",
  'echo "$preis"',
  "",
  "Und noch ein Satz, der zur Codezeile wird.",
].join("\n");

test("unterminierter Fence: markdown-it rendert ihn bis zum Textende (Referenz)", () => {
  const tokens = md.parse(OFFEN, {});
  const fence = tokens.find((t) => t.type === "fence");
  assert.ok(fence, "Fence-Token fehlt");
  assert.equal(fence!.info.trim(), "bash");
  // Alles ab der Markierung steckt im Codeblock — auch der letzte Satz.
  assert.ok(fence!.content.includes("echo $PWD"));
  assert.ok(fence!.content.includes("Und noch ein Satz"), "Resttext muss im Codeblock liegen");
});

test("maskFencedBlocks: unterminierter Fence wird komplett maskiert (kein $ mehr)", () => {
  const { masked, restore } = maskFencedBlocks(OFFEN);
  assert.equal(masked.includes("```"), false, "Fence-Markierung darf nicht unmaskiert bleiben");
  assert.equal(masked.includes("$"), false, "kein $ ausserhalb des Codes → keine Math-Erkennung");
  // Restore bringt den vollstaendigen Originaltext zurueck (kein Zeichenverlust).
  assert.equal(restore(masked), OFFEN);
});

test("unterminierter Fence: keine Formel-Erkennung, ein einziger Codeblock", () => {
  const { tokens, hatMath } = parseWieApp(OFFEN);
  assert.equal(hatMath, false, "im Codeblock darf keine Formel erkannt werden");
  const fences = tokens.filter((t) => t.type === "fence");
  assert.equal(fences.length, 1, `genau ein Codeblock erwartet, waren ${fences.length}`);
  assert.ok(fences[0].content.includes("Und noch ein Satz"));
  // Der Prosateil davor bleibt Prosa.
  assert.equal(tokens[0].type, "paragraph_open");
});

test("geschlossene Fences: Maskierung und restore() bleiben unveraendert", () => {
  const text = "Formel $x^2$ hier.\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\nUnd $y$ danach.";
  const { masked, restore } = maskFencedBlocks(text);
  assert.equal(masked.includes("const a"), false, "Code darf nicht im Text bleiben");
  assert.equal(restore(masked), text);
  // Nur die echten Formeln bleiben sichtbar → Math-Pfad greift weiter.
  assert.equal(/\$[^$\n]+\$/.test(masked), true);
  assert.equal((masked.match(/\$/g) || []).length, 4, "nur $x^2$ (2) und $y$ (2) bleiben");
});

test("codeFenceSpans: Bereiche decken den Fence inklusive Markierungen ab", () => {
  const a = codeFenceSpans("a\n```js\nx\n```\nb");
  assert.equal(a.length, 1);
  assert.equal("a\n```js\nx\n```\nb".slice(a[0].start, a[0].end), "```js\nx\n```");
  // Nur offener Fence: bis zum Textende.
  const b = codeFenceSpans("a\n```js\nx\ny");
  assert.equal(b.length, 1);
  assert.equal(b[0].start, 2);
  assert.equal(b[0].end, "a\n```js\nx\ny".length);
  // Tilde-Fences genauso.
  const t = "k\n~~~python\nprint(1)\n~~~\nz";
  const spans = codeFenceSpans(t);
  assert.equal(spans.length, 1);
  assert.equal(t.slice(spans[0].start, spans[0].end), "~~~python\nprint(1)\n~~~");
});

test("Fence-Randfaelle: leer, nur Markierung, zwei Bloecke + offener Rest", () => {
  for (const leer of ["", "   ", "kein code"]) {
    assert.deepEqual(codeFenceSpans(leer), []);
    const m = maskFencedBlocks(leer);
    assert.equal(m.masked, leer);
    assert.equal(m.restore(m.masked), leer);
  }
  // Reine Markierung ohne Inhalt: ist ein (leerer) offener Fence bis zum Ende.
  assert.equal(codeFenceSpans("```").length, 1);
  assert.equal(maskFencedBlocks("```").masked.includes("```"), false);
  // Zwei geschlossene Bloecke + offener Rest → drei Bereiche, letzter bis zum Ende.
  const text = "```a\n1\n```\nmitte\n```b\n2\n```\nrest\n```c\n3";
  const spans = codeFenceSpans(text);
  assert.equal(spans.length, 3);
  assert.equal(spans[2].end, text.length);
  assert.equal(maskFencedBlocks(text).masked.includes("```"), false);
  // Feindliche Eingaben: kein Werfen.
  for (const boese of ["```".repeat(50), "$".repeat(100), "```\u0000FENCE0\u0000```"]) {
    assert.doesNotThrow(() => maskFencedBlocks(boese));
  }
  // NUL im Fremdtext darf den Platzhalter nicht nachbauen (sonst ersetzt/löscht
  // restore() Inhalt der Blase): wird vorher entfernt.
  const spoof = "Text \u0000FENCE0\u0000 Ende";
  const m = maskFencedBlocks(spoof);
  assert.equal(m.masked.includes("\u0000FENCE0\u0000"), false);
  assert.equal(m.restore(m.masked), "Text FENCE0 Ende");
  // String(null/undefined) wie im Aufrufer: keine Ausnahme.
  assert.equal(maskFencedBlocks(undefined as unknown as string).masked, "");
});
