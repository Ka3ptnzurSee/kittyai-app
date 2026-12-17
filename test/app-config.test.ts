// Regressionstest fuer den CI-Bruch vom 17.12.2026: experiments.baseUrl landete
// im nativen iOS-Build und die Xcode-Bundle-Phase brach mit ENOTDIR ab
// (…/KittyAI.app/kittyai/web/app/assets/…). baseUrl darf nur beim Web-Export
// gesetzt sein (EXPO_WEB_BASE_URL).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const appJson = require_("../app.json");
const configFn = require_("../app.config.js") as (
  ctx?: { config?: Record<string, unknown> } | null,
) => Record<string, unknown>;

type ConfigMitExperiments = {
  name?: string;
  version?: string;
  experiments?: Record<string, unknown>;
  ios?: Record<string, unknown>;
  plugins?: unknown[];
};
const alsConfig = (cfg: Record<string, unknown>) => cfg as unknown as ConfigMitExperiments;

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
  const cfg = alsConfig(
    mitEnv(undefined, () => configFn({ config: { name: "KittyAI", experiments: { typedRoutes: true } } })),
  );
  assert.equal(cfg.experiments?.baseUrl, undefined);
  assert.equal(cfg.experiments?.typedRoutes, true, "andere experiments bleiben erhalten");
});

test("mit EXPO_WEB_BASE_URL wird baseUrl gesetzt", () => {
  const cfg = alsConfig(mitEnv("/kittyai/web/app", () => configFn({ config: { name: "KittyAI" } })));
  assert.equal(cfg.experiments?.baseUrl, "/kittyai/web/app");
});

test("Env-Wert wird getrimmt uebernommen", () => {
  const cfg = alsConfig(mitEnv("  /kittyai/web/app  ", () => configFn({ config: { name: "KittyAI" } })));
  assert.equal(cfg.experiments?.baseUrl, "/kittyai/web/app");
});

test("leeres experiments wird entfernt, nicht als {} hinterlassen", () => {
  const cfg = mitEnv(undefined, () => configFn({ config: { name: "KittyAI" } }));
  assert.equal("experiments" in cfg, false);
});

test("Whitespace-Env gilt nicht als baseUrl", () => {
  const cfg = alsConfig(mitEnv("   ", () => configFn({ config: { name: "KittyAI" } })));
  assert.equal(cfg.experiments?.baseUrl, undefined);
});

test("null-Kontext und leerer Kontext fallen auf app.json zurueck", () => {
  for (const ctx of [null, undefined, {}, { config: {} }]) {
    const cfg = alsConfig(mitEnv(undefined, () => configFn(ctx)));
    assert.equal(cfg.name, "KittyAI");
    assert.equal(cfg.version, appJson.expo.version);
    assert.equal(cfg.experiments?.baseUrl, undefined);
  }
});

test("Eingabe-Objekt wird nicht veraendert (auch verschachtelt)", () => {
  const input = {
    config: {
      name: "KittyAI",
      experiments: { typedRoutes: true, nested: { a: 1 } },
      ios: { buildNumber: "165" },
      plugins: ["expo-audio"],
    },
  };
  const vorher = JSON.stringify(input);
  const cfg = alsConfig(mitEnv("/kittyai/web/app", () => configFn(input)));
  (cfg.experiments as any).nested.a = 2;
  (cfg.ios as any).buildNumber = "999";
  cfg.plugins?.push("boese");
  assert.equal(JSON.stringify(input), vorher);
});

test("Nicht-Objekt als Config wirft einen klaren Fehler", () => {
  assert.throws(() => configFn({ config: "kaputt" as unknown as Record<string, unknown> }), /Config fehlt/);
});
