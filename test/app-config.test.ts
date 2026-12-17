// Regressionstest fuer den CI-Bruch vom 17.12.2026: experiments.baseUrl landete
// im nativen iOS-Build und die Xcode-Bundle-Phase brach mit ENOTDIR ab
// (…/KittyAI.app/kittyai/web/app/assets/…). baseUrl darf nur beim Web-Export
// gesetzt sein (EXPO_WEB_BASE_URL).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const configFn = require_("../app.config.js");

function mitEnv<T>(wert: string | undefined, fn: () => T): T {
  const alt = process.env.EXPO_WEB_BASE_URL;
  if (wert === undefined) delete process.env.EXPO_WEB_BASE_URL;
  else process.env.EXPO_WEB_BASE_URL = wert;
  try {
    return fn();
  } finally {
    if (alt === undefined) delete process.env.EXPO_WEB_BASE_URL;
    else process.env.EXPO_WEB_BASE_URL = alt;
  }
}

test("ohne EXPO_WEB_BASE_URL kein baseUrl im nativen Build", () => {
  const cfg = mitEnv(undefined, () => configFn({ config: { name: "KittyAI", experiments: { typedRoutes: true } } }));
  assert.equal(cfg.experiments?.baseUrl, undefined);
  assert.equal(cfg.experiments?.typedRoutes, true, "andere experiments bleiben erhalten");
});

test("mit EXPO_WEB_BASE_URL wird baseUrl gesetzt", () => {
  const cfg = mitEnv("/kittyai/web/app", () => configFn({ config: { name: "KittyAI" } }));
  assert.equal(cfg.experiments?.baseUrl, "/kittyai/web/app");
});

test("leeres experiments wird entfernt, nicht als {} hinterlassen", () => {
  const cfg = mitEnv(undefined, () => configFn({ config: { name: "KittyAI" } }));
  assert.equal("experiments" in cfg, false);
});

test("Whitespace-Env gilt nicht als baseUrl", () => {
  const cfg = mitEnv("   ", () => configFn({ config: { name: "KittyAI" } }));
  assert.equal(cfg.experiments?.baseUrl, undefined);
});

test("null-Kontext und leerer Kontext fallen auf app.json zurueck", () => {
  for (const ctx of [null, undefined, {}, { config: {} }]) {
    const cfg = mitEnv(undefined, () => configFn(ctx));
    assert.equal(cfg.version, "0.4.0");
    assert.equal(cfg.experiments?.baseUrl, undefined);
  }
});

test("Eingabe-Objekt wird nicht veraendert", () => {
  const input = { config: { name: "KittyAI", experiments: { typedRoutes: true } } };
  mitEnv("/kittyai/web/app", () => configFn(input));
  assert.deepEqual(input.config.experiments, { typedRoutes: true });
});
