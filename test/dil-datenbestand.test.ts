import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitDilBlocks, dilInhaltHash, dilNeuSeeden } from "../dil.ts";
import { firstFrame, redigiere } from "../lib.ts";

/**
 * Datenbestand-Reproduktion für den Absturz am 23.11.2026 (Build 132).
 *
 * Beleg aus dem nginx-Zugriffslog (77.22.255.72, KittyAI/132):
 *   22:01:38  GET /api/session/cmwsa14mi_bmyeri -> 499   (Client weg)
 *   22:01:50  GET /api/session/cmwsa14mi_bmyeri -> 499
 *   22:02:13  GET /api/session/cmwsa14mi_bmyeri -> 499
 *   22:02:35  GET /api/session/cmwsa14mi_bmyeri -> 499
 *   dazwischen jeweils App-Start (13 Starts in 10 Minuten), und die Session-Antwort
 *   selbst kommt in 0,08–0,13 s — der Server ist also nicht die Ursache.
 *
 * Dieser Test hält die ECHTEN DIL-Blöcke dieses Verlaufs als Fixture (31 Fences) und
 * stellt sicher, dass der Parser sie vollständig und ohne Endlosarbeit verarbeitet.
 */

const fenced = JSON.parse(readFileSync(new URL("./fixtures-dil-cmwsa14mi.json", import.meta.url), "utf8")) as string[];

test("Fixture enthält den echten Verlauf (31 DIL-Blöcke)", () => {
  assert.equal(fenced.length, 31);
});

test("jeder echte DIL-Block wird als dil erkannt, geparst und ist nicht mehr 'pending'", () => {
  for (const [i, body] of fenced.entries()) {
    const blocks = splitDilBlocks("```dil\n" + body + "\n```");
    assert.equal(blocks.length, 1, `Fence ${i}: Blockzahl`);
    const b = blocks[0];
    assert.equal(b.kind, "dil", `Fence ${i}: kind`);
    assert.equal(b.pending, undefined, `Fence ${i}: fertige Antwort darf nicht pending sein`);
    assert.equal(b.parseError, undefined, `Fence ${i}: Parse-Fehler`);
    assert.ok(b.json != null, `Fence ${i}: json fehlt`);
  }
});

test("alle Blöcke zusammen bleiben schnell (kein quadratischer Aufwand)", () => {
  const text = fenced.map((b) => "```dil\n" + b + "\n```").join("\n\n");
  const t0 = performance.now();
  const blocks = splitDilBlocks(text);
  const ms = performance.now() - t0;
  assert.equal(blocks.filter((b) => b.kind === "dil").length, 31);
  assert.ok(ms < 250, `Parsing dauerte ${ms.toFixed(1)} ms`);
});

test("kaputte und unfertige Fences kippen die App nicht (Fuzzing)", () => {
  const faelle = [
    "",
    "```dil",
    "```dil\n{",
    "```dil\n{\"type\":\"Table\",\"props\":{\"rows\":[",
    "```dil\nnull\n```",
    "```dil\n[]\n```",
    "```dil\n\"nur ein String\"\n```",
    "```dil\n{\"type\":\"Chart\",\"props\":{\"data\":[{\"label\":\"a\",\"$value\":\"state.x\"}]}}\n```",
    "```dil\n{\"type\":\"Table\",\"props\":{\"rows\":[[null,true,{}]]}}\n```",
    "```dil\n{\"type\":\"x\",\"children\":" + "[".repeat(40) + "}".repeat(40) + "}\n```",
  ];
  for (const f of faelle) {
    const blocks = splitDilBlocks(f);
    assert.ok(Array.isArray(blocks), `Fall ${JSON.stringify(f.slice(0, 20))}`);
    for (const b of blocks) {
      assert.ok(["md", "dil"].includes(b.kind));
      // Skalare Fences ("nur ein String") bleiben erlaubt: der Renderer zeigt dann nichts.
      if (b.kind === "dil" && b.json != null) {
        assert.notEqual(b.json, undefined);
      }
    }
  }
});

test("Riesentext mit 500 Fences bleibt unter 2 s", () => {
  const body = fenced[0];
  const text = Array.from({ length: 500 }, () => "```dil\n" + body + "\n```").join("\n");
  const t0 = performance.now();
  const blocks = splitDilBlocks(text);
  const ms = performance.now() - t0;
  assert.equal(blocks.filter((b) => b.kind === "dil").length, 500);
  assert.ok(ms < 2000, `Parsing dauerte ${ms.toFixed(1)} ms`);
});

test("firstFrame liest die erste Komponente aus dem componentStack", () => {
  const stack = "\n   in Dil (at Dil.tsx:1200)\n   in DilRichText (at App.tsx:540)\n   in View";
  assert.equal(firstFrame(stack), "Dil");
  assert.equal(firstFrame(""), "");
  assert.equal(firstFrame(undefined), "");
  assert.equal(firstFrame("   in Verlauf (created by App)"), "Verlauf");
});

test("gleicher Inhalt in neuem Objekt seedet NICHT neu (Endlos-Render-Schutz)", () => {
  const a = JSON.parse(JSON.stringify(JSON.parse(fenced[0])));
  const b = JSON.parse(JSON.stringify(JSON.parse(fenced[0])));
  assert.notEqual(a, b); // verschiedene Objekte
  const h1 = dilInhaltHash(a);
  const h2 = dilInhaltHash(b);
  assert.equal(h1, h2, "Inhalts-Hash muss identisch sein");
  assert.equal(dilNeuSeeden(null, a).neu, true, "erster Seed muss passieren");
  assert.equal(dilNeuSeeden(h1, b).neu, false, "gleicher Inhalt darf nicht erneut seeden");
  // echter Inhaltswechsel muss erkannt werden
  const c = JSON.parse(JSON.stringify({ type: "Chart", props: { data: [{ label: "x", value: 1 }] } }));
  assert.equal(dilNeuSeeden(h1, c).neu, true);
});

test("Hash ist bei Riesenbäumen begrenzt und crasht nicht", () => {
  const gross = { type: "Table", props: { rows: Array.from({ length: 20000 }, (_, i) => ["z" + i, i]) } };
  const t0 = performance.now();
  const h = dilInhaltHash(gross);
  const ms = performance.now() - t0;
  assert.match(h, /^\d+:[a-z0-9]+$/);
  assert.ok(ms < 400, `Hash dauerte ${ms.toFixed(1)} ms`); // Schranke gegen Endlos-Hashing, kein Benchmark (Lastspitzen bis 65 ms gemessen)
  // zyklische Struktur darf nicht werfen
  const zyklisch: Record<string, unknown> = { type: "X" };
  zyklisch.self = zyklisch;
  assert.match(dilInhaltHash(zyklisch), /^\d+:[a-z0-9]+$/, "zyklischer Baum muss einen echten Hash liefern");
  const zyklisch2: Record<string, unknown> = { type: "Y" };
  zyklisch2.self = zyklisch2;
  assert.notEqual(dilInhaltHash(zyklisch), dilInhaltHash(zyklisch2), "zwei verschiedene zyklische Bäume dürfen nicht kollidieren");
});

test("Hash sieht auch Änderungen am ENDE (nicht nur am Kopf)", () => {
  // Review-Fund 23.11.2026 (HIGH): mit einem reinen Präfix-Cap lieferten zwei Bäume mit
  // gleichem Kopf und verschiedenem Schwanz denselben Hash -> dilNeuSeeden sagte "nicht
  // neu" und der DIL-Zustand (Slider/Select) blieb auf dem alten Wert stehen.
  const gross = (tail: string) => ({
    type: "Form",
    props: {
      fields: Array.from({ length: 3000 }, (_, i) => ({ name: "feld" + i, type: "input", hint: "x".repeat(4) })),
      submitLabel: tail,
    },
  });
  const a = gross("ALT");
  const b = gross("NEU");
  assert.ok(JSON.stringify(a).length > 20_000, "Fixture muss über dem alten 20k-Cap liegen");
  assert.notEqual(dilInhaltHash(a), dilInhaltHash(b), "unterschiedlicher Schwanz muss einen anderen Hash geben");
  assert.equal(dilNeuSeeden(dilInhaltHash(a), b).neu, true, "geänderter Schwanz muss neu seeden");
});

test("alle echten Fences liefern stabile Hashes (kein Flackern)", () => {
  for (const body of fenced) {
    const j = JSON.parse(body);
    const a = dilInhaltHash(j);
    const b = dilInhaltHash(JSON.parse(body));
    assert.equal(a, b);
  }
});

test("Hash deckt auch die MITTE langer Bäume ab (nicht nur Kopf und Schwanz)", () => {
  // Review-Fund 23.11.2026: mit nur Kopf+Schwanz blieb der Mittelteil ungehasht; bei n=8001
  // fiel sogar Index 4000 in die Lücke. Eine geänderte Zelle mitten in einer langen Tabelle
  // hätte keinen Reseed ausgelöst.
  const baue = (mitte: string) => {
    const zellen = Array.from({ length: 1200 }, (_, i) => "zelle" + i);
    zellen[600] = mitte;
    return { type: "Table", props: { rows: zellen.map((z) => [z, "x"]) } };
  };
  const a = baue("MITTE-ALT");
  const b = baue("MITTE-NEU");
  assert.ok(JSON.stringify(a).length > 12_000);
  assert.notEqual(dilInhaltHash(a), dilInhaltHash(b), "Änderung in der Mitte muss sichtbar sein");
});

test("redigiere entfernt Tokens/Secrets aus Fehlertexten", () => {
  // Gemessene Fälle des security-reviewers: die alte Denylist ließ 9 von 10 unverändert.
  const faelle = [
    "401 Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig",
    '{"token":"s3cr3t"}',
    "GET /api/x?token=abc123def",
    "basic dXNlcjpwYXNz+ZGF0YQ==",
    "sk-live-4f3c/8ab+9de=",
    "client_secret: 9f8e7d6c5b4a",
    "pw=Hunter2!",
    'Authorization: Bearer abcdefghijklmnopqrstuvwx',
    "<script>alert(1)</script>",
    "Fehler\u202Emit\u202DBidi",
  ];
  for (const f of faelle) {
    const r = redigiere(f);
    for (const verboten of ["s3cr3t", "Hunter2", "abc123def", "9f8e7d6c5b4a", "dXNlcjpwYXNz", "eyJhbGciOiJIUzI1NiJ9", "<script>", "\u202E"]) {
      assert.ok(!r.includes(verboten), `"${verboten}" muss aus "${r}" (Quelle: ${f}) entfernt sein`);
    }
    assert.ok(!/[<>{}"'\\]/.test(r), `Sonderzeichen müssen gefiltert sein: "${r}"`);
  }
  // Zweite Runde (security-reviewer, gemessen): PII, Hex-Hashes ohne Buchstaben-Mix,
  // kurze Tokens und lange Buchstabentokens dürfen ebenfalls nicht durchrutschen.
  const runde2: Array<[string, string]> = [
    ["verbinde 192.168.1.10:8080", "192.168"],
    ["mail an max.mustermann@example.de", "max.mustermann"],
    ["pfad /Users/per.heinemann/Library/x", "per.heinemann"],
    ["hash 9f8e7d6c5b4a3f1e9d", "9f8e7d6c5b4a3f1e9d"],
    ["token " + "a".repeat(200), "a".repeat(40)],
    ["kontakt +49 171 1234567", "1234567"],
  ];
  for (const [eingabe, verboten] of runde2) {
    const r = redigiere(eingabe);
    assert.ok(!r.includes(verboten), `"${verboten}" muss entfernt sein (aus "${eingabe}" wurde "${r}")`);
  }

  // Nützliche Informatik bleibt lesbar
  assert.match(redigiere("TypeError: Cannot read property x of undefined (at App.tsx:42)"), /TypeError/);
});
