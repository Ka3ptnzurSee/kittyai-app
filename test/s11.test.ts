// S11 (18.12.2026): Werkzeugkarten zugeklappt, Plugins in den Einstellungen,
// Auto-Modus auch im "…"-Menue. Quelltext-Regressionen (react-native laedt nicht in node).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("S11: ActivityList startet zugeklappt", () => {
  const src = read("../ui/MessageBubble.tsx");
  assert.match(src, /const \[open, setOpen\] = useState\(false\)/);
  assert.ok(!/const \[open, setOpen\] = useState\(true\)/.test(src), "Karten duerfen nicht mehr offen starten");
  assert.match(src, /activity\.length\} Werkzeug/);
});

test("S11: Plugins sind kein eigener Tab mehr, sondern in den Einstellungen", () => {
  const app = read("../App.tsx");
  assert.ok(!/key: "plugins"/.test(app), "Plugins-Tab muss aus der Tab-Leiste raus");
  assert.match(app, /<PluginsModal visible=\{pluginsOpen\}/);
  assert.match(app, /onOpenPlugins=\{\(\) => setPluginsOpen\(true\)\}/);
  const sheet = read("../ui/SettingsSheet.tsx");
  assert.match(sheet, /Plugins &amp; Connectoren/);
  assert.match(sheet, /onOpenPlugins/);
  const modal = read("../ui/PluginsModal.tsx");
  assert.match(modal, /Plugins &amp; Connectoren/);
});

test("S11: Auto-Modus auch im '…'-Menue schaltbar", () => {
  const cs = read("../ui/ChatSheets.tsx");
  assert.match(cs, /Auto-Modus: \{autoMode \? "an" : "aus"\}/);
  assert.match(cs, /onToggleAutoMode/);
  const app = read("../App.tsx");
  assert.match(app, /onToggleAutoMode=\{\(\) => \{ void toggleAutoMode\(\); \}\}/);
});
