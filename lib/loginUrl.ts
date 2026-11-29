// Pfad-Freigabe fuer den Login-Screen (noVNC in der WebView).
//
// Regel: geladen werden darf genau die noVNC-Seite dieser Login-Sitzung und
// alles innerhalb ihres Ordners /login-browser/<ticket>/… — nichts ausserhalb.
// Hintergrund (Messung 29.11.2026): die fruehere Pruefung verglich gegen die
// Datei-URL (…/vnc.html) und blockierte damit alle Unterressourcen
// (app/ui.js, core/rfb.js, …). Ergebnis im Handy: weisse Seite, keine Anmeldung
// moeglich — obwohl der Browser auf dem Server lief.
//
// Sicherheit (Review-Runden 1+2): kein startsWith auf Roh-Strings, sondern
// echtes URL-Parsing. Der Vergleich laeuft auf Origin + Pfad; Dot-Segmente
// (`..`, `%2e%2e`, auch doppelt kodiert), Backslashes, Zugangsdaten in der URL
// und fremde Schemata (javascript:, data:, file:) werden abgelehnt. Zusätzlich
// werden Routing-Parameter abgewiesen, mit denen noVNC den Zielserver umbiegt
// (host/port/encrypt/token im Query ODER Fragment) — noVNC liest beides aus und
// der Server schreibt seine Parameter ins Fragment.
// Fehlt der Session-Ordner in der URL, ist alles gesperrt (fail-closed).
const TICKET_DIR = /^\/(?:kittyai\/)?login-browser\/[0-9a-f]{48}\//;

// Parameter, die den Zielserver der VNC-Verbindung bestimmen. Im Fragment der
// Sitzung stehen nur autoconnect/resize/reconnect/view_only/path/password.
const DENY_PARAMS = new Set(["host", "port", "encrypt", "token", "ws", "socket", "url"]);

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

function hashParams(u: URL): URLSearchParams {
  const raw = String(u.hash || "").replace(/^#/, "");
  return new URLSearchParams(raw);
}

/** false, wenn Query/Fragment den Zielserver umbiegen koennten. */
function safeParams(u: URL): boolean {
  for (const p of [u.searchParams, hashParams(u)]) {
    for (const [key, value] of p) {
      const k = key.toLowerCase();
      if (DENY_PARAMS.has(k)) return false;
      if (k === "path") {
        // websockify-Pfad ist relativ ("websockify"). Alles Absolute oder mit
        // Dot-Segmenten wuerde aus der Sitzung herausfuehren. Der Wert wird wie
        // der Pfad mehrfach dekodiert: #path=%252e%252e%252fapi ist derselbe
        // Ausbruch wie im Pfad selbst (Review-Runde 3).
        const decoded = deepDecode(String(value));
        if (decoded === null) return false;
        const v = decoded.toLowerCase();
        if (v.includes("://") || v.startsWith("/") || v.includes("..") || v.includes("\\")) return false;
      }
    }
  }
  return true;
}

/** Pfad bis zu 3× dekodieren (Ketten wie %252e%252e), "" bei kaputter Kodierung. */
function deepDecode(pathname: string): string | null {
  let path = pathname;
  for (let i = 0; i < 3; i += 1) {
    if (!/%[0-9a-f]{2}/i.test(path)) break;
    try {
      const next = decodeURIComponent(path);
      if (next === path) break;
      path = next;
    } catch {
      return null;
    }
  }
  return path;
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
  if (!safeParams(c)) return false;

  const path = deepDecode(c.pathname);
  if (path === null || path.includes("\\")) return false;
  // Alles, was nach der Dekodierung noch ein '%' enthaelt, ist entweder eine
  // Halb-Escape (%C, %2), eine kaputte Kodierung (%ZZ) oder eine >=4-fach
  // kodierte Kette. Der Server dekodiert dann anders als die WebView — genau
  // daraus entstehen Bypaesse. Deshalb fail-closed.
  if (path.includes("%")) return false;
  const segs = path.split("/");
  if (segs.includes("..") || segs.includes(".")) return false;
  // Vergleich doppelt: kodiert (wie gesendet) und dekodiert (wie der Server sieht).
  return c.pathname.startsWith(dirUrl.pathname) && path.startsWith(decodeURIComponent(dirUrl.pathname));
}
