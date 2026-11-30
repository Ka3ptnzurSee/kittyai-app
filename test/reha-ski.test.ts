/**
 * Vertrag zwischen Reha-Backend und der App-Karte "Ski-Skills (CARV)".
 *
 * Die Karte (RehaTab.tsx: SkiSkillsCard) liest genau diese Felder aus
 * state.ski. Aendert das Backend (comeback.py: ski_skills) einen Namen, muss
 * dieser Test rot werden - sonst zeigt die App stillschweigend "–".
 *
 * Fixture: echte Antwort von GET /api/comeback (30.11.2026).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const ski = JSON.parse(readFileSync(join(here, "fixtures-reha-ski.json"), "utf8"));

const PFLICHT_ZAHLEN = [
  "ski_lsi", "ski_lsi_min", "ski_lsi_ziel",
  "turn_iq_median", "turn_iq_best",
  "sessions_gesamt", "sessions_vor_op", "sessions_nach_op",
  "carving_pct", "plough_pct", "powder_pct",
  "turns", "tage", "km", "hoch",
];
const PFLICHT_TEXT = ["quelle", "op_date", "op_side", "ziel_datum"];
const PFLICHT_LISTEN = ["defizite", "hinweise", "turn_types", "verlauf"];

test("state.ski liefert alle Zahlen, die die Karte anzeigt", () => {
  assert.equal(ski.verfuegbar, true);
  for (const key of PFLICHT_ZAHLEN) {
    assert.equal(typeof ski[key], "number", `${key} fehlt oder ist keine Zahl`);
    assert.ok(Number.isFinite(ski[key]), `${key} ist nicht endlich`);
  }
});

test("state.ski liefert Quelle, OP-Seite und Ziel-Datum", () => {
  for (const key of PFLICHT_TEXT) {
    assert.equal(typeof ski[key], "string", `${key} fehlt`);
    assert.ok(ski[key].length > 0, `${key} ist leer`);
  }
  assert.match(ski.op_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(ski.ziel_datum, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(["rechts", "links"].includes(ski.op_side));
});

test("Listen sind Listen und der Verlauf traegt date/iq/lsi", () => {
  for (const key of PFLICHT_LISTEN) assert.ok(Array.isArray(ski[key]), `${key} ist keine Liste`);
  for (const punkt of ski.verlauf) {
    assert.match(String(punkt.date), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(typeof punkt.iq, "number");
    assert.equal(typeof punkt.lsi, "number");
  }
});

test("Turn-Typen haben Namen und IQ (Karte zeigt die Top 3)", () => {
  assert.ok(ski.turn_types.length >= 1);
  for (const t of ski.turn_types) {
    assert.equal(typeof t.name, "string");
    assert.ok(t.name.length > 0 && !t.name.startsWith("TURN_TYPE"), `roher Typ: ${t.name}`);
    assert.equal(typeof t.iq, "number");
  }
});

test("Seitenverhaeltnis und Ziel passen zusammen", () => {
  assert.ok(ski.ski_lsi > 50 && ski.ski_lsi < 130, `ski_lsi unplausibel: ${ski.ski_lsi}`);
  assert.ok(ski.ski_lsi_min <= ski.ski_lsi);
  assert.equal(ski.ski_lsi_erreicht, ski.sessions_nach_op > 0 && ski.ski_lsi >= ski.ski_lsi_ziel);
  assert.equal(ski.sessions_vor_op + ski.sessions_nach_op, ski.sessions_gesamt);
});

test("Prozent-Anteile liegen zwischen 0 und 100", () => {
  for (const key of ["carving_pct", "plough_pct", "powder_pct"]) {
    assert.ok(ski[key] >= 0 && ski[key] <= 100, `${key} ausserhalb 0..100: ${ski[key]}`);
  }
});
