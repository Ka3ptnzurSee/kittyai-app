/**
 * app.config.js — dynamische Ergaenzung zur statischen app.json.
 *
 * Grund (gemessen 17.12.2026, CI-Lauf 50095456255): `experiments.baseUrl`
 * ("/kittyai/web/app") wird von Expo auch in den nativen iOS-Build
 * uebernommen. Die Xcode-Phase "Bundle React Native code and images" legt die
 * Assets dann unter `<App>.app/kittyai/web/app/assets/...` ab und bricht mit
 * `ENOTDIR: not a directory, mkdir .../react-native-vector-icons/Fonts` ab —
 * sechs CI-Laeufe (0e15c3a, 3689199, 5c9ab43, 1699da0, e738c13, aea5f79) sind
 * daran gescheitert, der letzte gruene Build 164 (2c1f132) hatte die Zeile
 * noch nicht.
 *
 * Deshalb: baseUrl nur beim Web-Export setzen (`EXPO_WEB_BASE_URL`, gesetzt in
 * `npm run build:web`). Im nativen Build bleibt `experiments` leer.
 *
 * Regressionstest: test/app-config.test.ts
 */
module.exports = (ctx) => {
  // app.json erst hier laden: ein Parsefehler darf nicht schon beim Modul-Import
  // zuschlagen, wenn Expo die fertige Config durchreicht.
  const merged = ctx?.config && Object.keys(ctx.config).length ? ctx.config : require("./app.json").expo;
  if (!merged || typeof merged !== "object") throw new Error("app.config.js: Config fehlt (app.json ohne 'expo'?)");
  // Vollstaendige Kopie: `{...merged}` teilt ios/android/plugins/extra mit dem
  // require-Cache von app.json — mutiert Expo sie, ist die Config im selben
  // Prozess (Web-Export + nativer Resolve) veraendert.
  const out = typeof structuredClone === "function" ? structuredClone(merged) : JSON.parse(JSON.stringify(merged));
  const experiments = out.experiments && typeof out.experiments === "object" ? out.experiments : {};
  const baseUrl = (process.env.EXPO_WEB_BASE_URL || "").trim();
  if (baseUrl) experiments.baseUrl = baseUrl;
  else delete experiments.baseUrl;
  if (Object.keys(experiments).length) out.experiments = experiments;
  else delete out.experiments;
  return out;
};
