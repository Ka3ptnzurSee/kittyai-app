import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dilReparieren, ohneTrailingCommas, reparaturKandidaten, schliesseAbgeschnitten } from "../dilrepair.ts";
import { splitDilBlocks } from "../dil.ts";

const korpus = JSON.parse(
  readFileSync(new URL("./fixtures-dil-korpus.json", import.meta.url), "utf8"),
) as { gut: string[]; kaputt: { roh: string; fehler: string }[] };

test("Korpus: alle 481 intakten Fences bleiben unveraendert (keine falsche Reparatur)", () => {
  let unveraendert = 0;
  for (const roh of korpus.gut) {
    const r = dilReparieren(roh);
    assert.equal(r.ok, true, `gut-Fence muss parsen: ${roh.slice(0, 60)}`);
    assert.equal(r.repariert, false, `gut-Fence darf nicht als repariert gelten: ${roh.slice(0, 60)}`);
    unveraendert += 1;
  }
  assert.equal(unveraendert, korpus.gut.length);
  assert.ok(unveraendert >= 400, `Korpus zu klein: ${unveraendert}`);
});

test("Korpus: alle abgeschnittenen Fences werden repariert, Prosa bleibt Text", () => {
  let repariert = 0;
  const gruende: Record<string, number> = {};
  for (const k of korpus.kaputt) {
    const r = dilReparieren(k.roh);
    if (r.ok) {
      repariert += 1;
      assert.equal(typeof r.json, "object");
    } else {
      gruende[r.grund || "?"] = (gruende[r.grund || "?"] || 0) + 1;
    }
  }
  // Gemessen 11.12.2026: 68 von 72 reparierbar, 4 sind Prosa im ```dil-Fence.
  assert.ok(repariert >= 68, `nur ${repariert} von ${korpus.kaputt.length} repariert`);
  assert.deepEqual(gruende, { kein_json: 4 });
});

test("abgeschnittener String wird geschlossen und bleibt lesbar", () => {
  const r = dilReparieren('{"type":"Table","props":{"columns":["Woche","Ums');
  assert.equal(r.ok, true);
  assert.equal(r.repariert, true);
  assert.equal((r.json as any).type, "Table");
  assert.deepEqual((r.json as any).props.columns, ["Woche", "Ums"]);
});

test("abgeschnittene Verschachtelung wird geschlossen, Fragment faellt weg", () => {
  const r = dilReparieren('{"type":"Col","props":{},"children":[{"type":"Text","props":{"text":"Hallo"}},{"ty');
  assert.equal(r.ok, true);
  const j = r.json as any;
  assert.equal(j.type, "Col");
  assert.equal(j.children.length, 1);
  assert.equal(j.children[0].props.text, "Hallo");
});

test("Trailing Commas werden entfernt (auch vor ] und })", () => {
  assert.equal(ohneTrailingCommas('{"a":1,}'), '{"a":1}');
  assert.equal(ohneTrailingCommas('{"a":[1,2,],}'), '{"a":[1,2]}');
  const r = dilReparieren('{"type":"List","props":{"items":[{"label":"a"},]}}');
  assert.equal(r.ok, true);
  assert.equal(r.repariert, true);
});

test("Komma im String wird NICHT als Trailing Comma entfernt", () => {
  const roh = '{"text":"a, } b,","x":[1,]}';
  assert.equal(ohneTrailingCommas(roh), '{"text":"a, } b,","x":[1]}');
});

test("Escape am Ende wird abgeschnitten statt zu raten", () => {
  const r = dilReparieren('{"text":"abc\\');
  assert.equal(r.ok, true);
  assert.equal((r.json as any).text, "abc");
});

test("Prosa im dil-Fence wird NICHT zu JSON gemacht", () => {
  const r = dilReparieren("3. `activity.result` riesig — **unwahrscheinlich**");
  assert.equal(r.ok, false);
  assert.equal(r.grund, "kein_json");
});

test("leere und nicht-Text-Eingaben liefern definierte Gruende statt Wurf", () => {
  assert.equal(dilReparieren("").grund, "leer");
  assert.equal(dilReparieren("   ").grund, "leer");
  assert.equal(dilReparieren(null).grund, "kein_text");
  assert.equal(dilReparieren(42).grund, "kein_text");
  assert.equal(dilReparieren({}).grund, "kein_text");
});

test("Kandidaten sind gedeckelt und verschieden (kein Endlos-Wachstum)", () => {
  const roh = '{"a":[' + Array.from({ length: 500 }, (_, i) => `{"i":${i}}`).join(",");
  const k = reparaturKandidaten(roh, 50);
  assert.ok(k.length <= 50, `zu viele Kandidaten: ${k.length}`);
  assert.equal(new Set(k).size, k.length);
});

test("sehr grosse Eingabe bleibt schnell (< 1 s)", () => {
  const roh = '{"rows":[' + Array.from({ length: 4000 }, (_, i) => `["a${i}","b${i}"]`).join(",");
  const t0 = Date.now();
  const r = dilReparieren(roh);
  const dt = Date.now() - t0;
  assert.equal(r.ok, true);
  assert.ok(dt < 1000, `zu langsam: ${dt} ms`);
});

test("schliesseAbgeschnitten gibt null fuer Nicht-JSON", () => {
  assert.equal(schliesseAbgeschnitten(""), null);
  assert.equal(schliesseAbgeschnitten("Hallo"), null);
});

// ───── Review-Runde 1 (11.12.2026): Grenzfaelle aus dem Code-/Security-Review ─────

test("abgeschnittene Zahl wird verworfen, nicht erfunden", () => {
  // Aus `{"n": 1234` kann `{"n": 12` geworden sein — ein geratener Wert waere schlimmer
  // als eine Fehlerkarte.
  const r = dilReparieren('{"n": 12');
  assert.equal(r.ok, false);
  assert.equal(r.grund, "nicht_reparabel");
});

test("einzelne Klammer wird keine leere Ansicht", () => {
  for (const roh of ["{", "[", "{ ", "[]"]) {
    const r = dilReparieren(roh);
    if (roh === "[]") {
      assert.equal(r.ok, true, "echtes leeres Array bleibt gueltig");
    } else {
      assert.equal(r.ok, false, `aus ${JSON.stringify(roh)} darf kein Widget werden`);
    }
  }
});

test("zu tiefe Werte werden abgelehnt (JSON.stringify wuerde werfen)", () => {
  const tief = "[".repeat(5000) + "]".repeat(5000);
  const r = dilReparieren(tief);
  assert.equal(r.ok, false);
  assert.equal(r.grund, "zu_tief");
  // Gegenprobe: ungebremst wirft stringify.
  assert.throws(() => JSON.stringify(JSON.parse(tief)));
});

test("zu grosse Bloecke werden abgelehnt statt den Event-Loop zu blockieren", () => {
  const gross = '{"type":"Col","children":' + "[".repeat(300000);
  const t0 = Date.now();
  const r = dilReparieren(gross);
  assert.equal(r.ok, false);
  assert.equal(r.grund, "zu_gross");
  assert.ok(Date.now() - t0 < 200, "zu_gross muss sofort kommen");
});

test("Klammern im String und Emoji ueberleben die Reparatur", () => {
  const r1 = dilReparieren('{"text":"Klammer ] und } im Text"');
  assert.equal(r1.ok, true);
  assert.deepEqual((r1 as { json: unknown }).json, { text: "Klammer ] und } im Text" });

  const r2 = dilReparieren('{"text":"🎿 Ski alpin \u00e4"');
  assert.equal(r2.ok, true);
  assert.deepEqual((r2 as { json: unknown }).json, { text: "🎿 Ski alpin ä" });
});

test("offener Fence: endgueltiger Grund zeigt sofort Fehler, sonst stiller Platzhalter", () => {
  // Streaming-Ende (Token-Limit) ist kein Fehler → pending, kein parseError.
  const b1 = splitDilBlocks('```dil\n{"type":"Chart","data":[1,2')[0];
  assert.equal(b1.kind, "dil");
  assert.equal((b1 as { pending?: boolean }).pending, true);
  assert.equal((b1 as { parseError?: string }).parseError, undefined);

  // Zu gross ist endgueltig → parseError, damit die App nicht ewig „…" zeigt
  // (der Server zaehlt denselben Block als kaputt).
  const b2 = splitDilBlocks('```dil\n{"type":"Col","children":' + "[".repeat(300000))[0];
  assert.equal(b2.kind, "dil");
  assert.equal((b2 as { parseError?: string }).parseError, "zu_gross");
});

test("Paritaet App <-> Server: gleiche Entscheidung auf Korpus und Grenzfaellen", () => {
  // In einem Agenten-Worktree (/opt/kitty/app/.worktrees/<name>) zeigt "../../server"
  // nicht auf /opt/kitty/server, sondern auf /.worktrees/server — der Paritaets-Test
  // brach dort mit MODULE_NOT_FOUND ab (gemessen 17.12.2026, unveraenderter Code).
  // Deshalb zuerst der normale Pfad, dann der Hauptbaum.
  const req = createRequire(import.meta.url);
  let pfad = "../../server/dil-validate.cjs";
  try {
    req.resolve(pfad);
  } catch {
    pfad = new URL("../../../../server/dil-validate.cjs", import.meta.url).pathname;
  }
  const srv = req(pfad) as {
    dilReparieren: (r: unknown) => { ok: boolean; repariert: boolean; grund?: string };
  };
  const faelle = [
    ...korpus.gut,
    ...korpus.kaputt.map((k: { roh: string }) => k.roh),
    '{"n": 12',
    "{",
    "[",
    '{"text":"a]b"',
    '{"text":"🎿"',
    "[".repeat(300) + "]".repeat(300),
    "[".repeat(5000) + "]".repeat(5000),
    '{"type":"Col","children":' + "[".repeat(300000),
    '{"type":"Text","props":{"text":"hi"},}',
  ];
  let diff = 0;
  for (const f of faelle) {
    const a = dilReparieren(f);
    const b = srv.dilReparieren(f);
    if (a.ok !== b.ok || a.repariert !== b.repariert || (a.grund || "") !== (b.grund || "")) {
      diff += 1;
      if (diff <= 3) console.error("DIFF", JSON.stringify(String(f).slice(0, 40)), a.ok, a.grund, b.ok, b.grund);
    }
  }
  assert.equal(diff, 0, `${diff} Abweichungen zwischen App und Server`);
});
