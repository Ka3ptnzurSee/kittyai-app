// Pfad-Freigabe fuer den Login-Screen (noVNC in der WebView).
//
// Regel: geladen werden darf genau die noVNC-Seite dieser Login-Sitzung und
// alles innerhalb ihres Ordners /login-browser/<ticket>/… — nichts ausserhalb.
// Hintergrund (Messung 29.11.2026): die fruehere Pruefung verglich gegen die
// Datei-URL (…/vnc.html) und blockierte damit alle Unterressourcen
// (app/ui.js, core/rfb.js, …). Ergebnis im Handy: weisse Seite, keine Anmeldung
// moeglich — obwohl der Browser auf dem Server lief.
export function loginAllowedDir(url: string | null | undefined): string {
  const raw = String(url || "");
  if (!raw) return "";
  const base = raw.split(/[?#]/)[0];
  const cut = base.lastIndexOf("/");
  if (cut < 0) return "";
  return base.slice(0, cut + 1);
}

export function allowLoginUrl(url: string | null | undefined, candidate: string | null | undefined): boolean {
  const dir = loginAllowedDir(url);
  if (!dir) return false;
  const c = String(candidate || "");
  if (!c) return false;
  const base = String(url || "").split(/[?#]/)[0];
  return c === base || c.startsWith(dir);
}
