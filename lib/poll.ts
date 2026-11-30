// Poll-Entscheidung für die "denkt nach"-Schleife.
//
// Befund 30.11.2026 (nginx-Log): von 902 POST /api/chat/stream waren 798 Antworten
// ≤300 Bytes, also nur das ACK — der Turn lief noch in der Engine-Queue bzw. in einem
// langen Tool-Lauf. Die App fiel bei >5 min Stille in den "keine Antwort"-Zweig, gab
// nach 3 Runden (9 s) auf und lud nie wieder nach. Ergebnis: "ganz oft keine Antworten".
//
// Regel: Solange der Server `running:true` meldet, wird NICHT aufgegeben. Bei langer
// Stille (>5 min ohne Event) wird höchstens alle 30 s ein Session-Load versucht —
// damit eine gerade fertig gewordene Antwort sofort sichtbar wird, ohne alle 3 s zwei
// Session-Downloads (das war der Dauer-"Antwort wird geladen …"-Zustand vom 27.11.).

export const LANGE_STILLE_MS = 300_000;
export const STILLE_ABGLEICH_MS = 30_000;

/**
 * Soll während einer langen Stillen ein Session-Load versucht werden?
 * @param idleMs  Zeit seit dem letzten Server-Event
 * @param letzterVersuch  Zeitstempel des letzten Ladeversuchs (0 = noch keiner)
 * @param now  aktueller Zeitstempel
 */
export function sollBeiStilleLaden(idleMs: number, letzterVersuch: number, now: number): boolean {
  const idle = Number(idleMs);
  const last = Number(letzterVersuch);
  const t = Number(now);
  if (!Number.isFinite(idle) || idle < LANGE_STILLE_MS) return false;
  if (!Number.isFinite(t) || t <= 0) return false;
  if (!Number.isFinite(last) || last <= 0) return true;
  return t - last >= STILLE_ABGLEICH_MS;
}

/** Aufgeben ist nur erlaubt, wenn der Server den Turn NICHT mehr als laufend meldet. */
export function darfAufgeben(running: boolean): boolean {
  return !running;
}
