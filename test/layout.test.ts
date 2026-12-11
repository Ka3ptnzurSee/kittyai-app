import test from "node:test";
import assert from "node:assert/strict";

import { istBreitLayout, splitListenBreite, SPLIT_AB_PX } from "../lib.ts";

test("S2: Grenze fuer das Zwei-Spalten-Layout liegt bei 700 px", () => {
  assert.equal(SPLIT_AB_PX, 700);
  assert.equal(istBreitLayout(390), false); // iPhone
  assert.equal(istBreitLayout(699), false);
  assert.equal(istBreitLayout(700), true); // Untergrenze inklusive
  assert.equal(istBreitLayout(744), true); // iPad mini hochkant
  assert.equal(istBreitLayout(1024), true); // iPad quer
  assert.equal(istBreitLayout(1366), true); // iPad Pro quer
});

test("S2: kaputte Breiten sind nicht breit (kein Crash, kein Vollbild-Split)", () => {
  for (const boese of [NaN, Infinity, -Infinity, -100, 0]) {
    assert.equal(istBreitLayout(boese), false, String(boese));
  }
});

test("S2: Listenbreite 34 %, geklemmt auf 280..380 px", () => {
  assert.equal(splitListenBreite(700), 280); // 238 -> Klemmung unten
  assert.equal(splitListenBreite(824), 280); // 280.16 -> 280
  assert.equal(splitListenBreite(1024), 348);
  assert.equal(splitListenBreite(1366), 380); // 464 -> Klemmung oben
  assert.equal(splitListenBreite(NaN), 280);
  assert.equal(splitListenBreite(0), 280);
});

test("S2: Chat behaelt mindestens 320 px (700 - 380 = 320)", () => {
  for (const breite of [700, 744, 834, 1024, 1194, 1366]) {
    const liste = splitListenBreite(breite);
    assert.ok(breite - liste >= 320, `${breite}: Rest ${breite - liste}`);
  }
});
