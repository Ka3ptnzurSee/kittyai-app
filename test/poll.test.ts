import { test } from "node:test";
import assert from "node:assert/strict";
import { sollBeiStilleLaden, darfAufgeben, LANGE_STILLE_MS, STILLE_ABGLEICH_MS } from "../lib/poll.ts";

const NOW = 1_800_000_000_000;

test("keine Stille (<5 min): kein zusätzlicher Session-Load", () => {
  assert.equal(sollBeiStilleLaden(0, 0, NOW), false);
  assert.equal(sollBeiStilleLaden(LANGE_STILLE_MS - 1, 0, NOW), false);
});

test("erste lange Stille: einmal laden (kein letzter Versuch)", () => {
  assert.equal(sollBeiStilleLaden(LANGE_STILLE_MS, 0, NOW), true);
});

test("danach frühestens nach 30 s wieder", () => {
  assert.equal(sollBeiStilleLaden(600_000, NOW - 5_000, NOW), false);
  assert.equal(sollBeiStilleLaden(600_000, NOW - STILLE_ABGLEICH_MS, NOW), true);
});

test("kaputte Werte: kein Laden, kein Wurf", () => {
  assert.equal(sollBeiStilleLaden(NaN, 0, NOW), false);
  assert.equal(sollBeiStilleLaden(600_000, NaN, NOW), true);
  assert.equal(sollBeiStilleLaden(600_000, 0, NaN), false);
});

test("aufgeben nur, wenn der Server den Turn nicht mehr als laufend meldet", () => {
  assert.equal(darfAufgeben(true), false);
  assert.equal(darfAufgeben(false), true);
});
