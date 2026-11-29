// Pfad-Freigabe fuer den Login-Screen (noVNC in der WebView).
//
// Regel: geladen werden darf genau die noVNC-Seite dieser Login-Sitzung und
// alles innerhalb ihres Ordners /login-browser/<ticket>/… — nichts ausserhalb.
// Hintergrund (Messung 29.11.2026): die fruehere Pruefung verglich gegen die
// Datei-URL (…/vnc.html) und blockierte damit alle Unterressourcen
// (app/ui.js, core/rfb.js, …). Ergebnis im Handy: weisse Seite, keine Anmeldung
// moeglich — obwohl der Browser auf dem Server lief.
//
// Sicherheit (Review-Runde 1): kein startsWith auf Roh-Strings, sondern echtes
// URL-Parsing. Der Vergleich laeuft auf Origin + Pfad; Dot-Segmente (`..`,
// `%2e%2e`), Backslashes, Zugangsdaten in der URL und fremde Schemata
// (javascript:, data:) werden abgelehnt. Fehlt der Session-Ordner in der URL,
// ist alles gesperrt (fail-closed).
const TICKET_DIR = /^\/(?:kittyai\/)?login-browser\/[0-9a-f]{16,}\//i;

function parseUrl(raw: string | null | undefined): URL | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password) return null;
    return u;
  } catch {
    return null;
  }
}

/** Ordner der Login-Sitzung als absolute URL mit Slash am Ende — "" wenn unbrauchbar. */
export function loginAllowedDir(url: string | null | undefined): string {
  const u = parseUrl(url);
  if (!u) return "";
  const m = u.pathname.match(TICKET_DIR);
  if (!m) return "";
  return `${u.origin}${m[0]}`;
}

/** Origin der Login-Sitzung (fuer originWhitelist der WebView) — "" wenn unbrauchbar. */
export function loginAllowedOrigin(url: string | null | undefined): string {
  const dir = loginAllowedDir(url);
  if (!dir) return "";
  try {
    return new URL(dir).origin;
  } catch {
    return "";
  }
}

/** true nur fuer die Seite selbst und Dateien im Ordner dieser Sitzung. */
export function allowLoginUrl(url: string | null | undefined, candidate: string | null | undefined): boolean {
  const dir = loginAllowedDir(url);
  if (!dir) return false;
  let dirUrl: URL;
  try {
    dirUrl = new URL(dir);
  } catch {
    return false;
  }
  const raw = String(candidate || "");
  // Backslash-Pfade normalisieren Browser zu "/" — nicht durchreichen, sonst
  // laesst sich ..\..\ an einer reinen "/"-Pruefung vorbeischmuggeln.
  if (!raw || raw.includes("\\")) return false;
  const c = parseUrl(raw);
  if (!c) return false;
  if (c.origin !== dirUrl.origin) return false;

  let path: string;
  try {
    path = decodeURIComponent(c.pathname);
  } catch {
    return false; // kaputte Prozent-Kodierung
  }
  if (path.split("/").includes("..") || path.split("/").includes(".")) return false;
  if (/%(2e|2f|5c)/i.test(c.pathname)) return false;
  return path.startsWith(decodeURIComponent(dirUrl.pathname));
}
