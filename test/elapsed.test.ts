import { test } from "node:test";
import assert from "node:assert/strict";
import { formatElapsed, formatWait, turnLabel } from "../lib/elapsed.ts";

test("formatElapsed: s / m s / h m", () => {
  assert.equal(formatElapsed(0), "0s");
  assert.equal(formatElapsed(42), "42s");
  assert.equal(formatElapsed(59), "59s");
  assert.equal(formatElapsed(243), "4m 3s");
  assert.equal(formatElapsed(3599), "59m 59s");
  assert.equal(formatElapsed(3600), "1h 0m");
  assert.equal(formatElapsed(3725), "1h 2m");
});

test("formatElapsed: kaputte Werte werden nicht NaN/negativ", () => {
  for (const v of [NaN, -5, undefined as unknown as number, "x" as unknown as number, Infinity]) {
    assert.equal(formatElapsed(v), "0s", String(v));
  }
});

test("formatWait: unter 1 min leer, sonst m bzw. h m", () => {
  assert.equal(formatWait(0), "");
  assert.equal(formatWait(59_000), "");
  assert.equal(formatWait(60_000), "1m");
  assert.equal(formatWait(1_614_000), "26m");
  assert.equal(formatWait(3_900_000), "1h 5m");
  assert.equal(formatWait(NaN), "");
});

test("turnLabel: wartende Nachricht zeigt Wartezeit statt 0s (Fall 26,9 min)", () => {
  assert.equal(turnLabel(0, 1_614_000, true), "wartet auf freien Slot · 26m");
  // Kurz nach dem Start ist die Wartezeit noch die aussagekräftigere Zahl.
  assert.equal(turnLabel(3, 1_614_000, false), "wartet auf freien Slot · 26m");
});

test("turnLabel: normaler Turn zeigt Laufzeit", () => {
  assert.equal(turnLabel(243, 0, false), "denkt nach · 4m 3s");
  assert.equal(turnLabel(2, 4_000, false), "denkt nach · 2s"); // Wartezeit <1 min = irrelevant
  assert.equal(turnLabel(300, 1_614_000, false), "denkt nach · 5m 0s");
});
