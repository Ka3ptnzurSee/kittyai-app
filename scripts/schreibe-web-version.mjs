/**
 * Schreibt `version.json` in den Web-Export (S4).
 *
 * Zweck: `/api/health` liefert damit Version + Build-Zeit des ausgelieferten
 * Web-Bundles. Ohne diese Datei ist „Web zeigt alten Code" nicht messbar — genau der
 * Zustand vor diesem Sprint (Bundle vom 15.11., App-Code vom 11.12.).
 *
 * Aufruf: `npm run build:web` (nach `expo export`).
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const hier = dirname(fileURLToPath(import.meta.url));
const appWurzel = join(hier, "..");
const ziel = join(appWurzel, "..", "server", "web", "app", "version.json");

const appJson = JSON.parse(readFileSync(join(appWurzel, "app.json"), "utf8"));
let commit = "";
try {
  commit = execSync("git rev-parse --short HEAD", { cwd: appWurzel, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch {
  /* kein Git → leer */
}

const werte = {
  version: appJson?.expo?.version || "0.0.0",
  builtAt: new Date().toISOString(),
  commit,
  // Gegenprobe fuer „Bundle neuer als App-Code": beide Zeiten zum Vergleich.
  appMtime: statSync(join(appWurzel, "App.tsx")).mtime.toISOString(),
};

mkdirSync(dirname(ziel), { recursive: true });
writeFileSync(ziel, JSON.stringify(werte, null, 2) + "\n");
console.log("version.json:", JSON.stringify(werte));
