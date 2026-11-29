// Anzeige-Helfer für den "denkt nach"-Zustand.
//
// Befund 29.11.2026: Ein Turn, der noch in der Engine-Queue wartet, liefert ageMs=0
// (startedAt entsteht erst beim Dequeue). Die App zeigte deshalb "denkt nach · 0s",
// obwohl die Nachricht 26,9 min wartete. queueMs kommt jetzt vom Server
// (/api/turn-state) und wird hier zu "wartet auf freien Slot · 26m".

/** Sekunden kurz: 42s / 4m 3s / 1h 2m. */
export function formatElapsed(sec: number): string {
  const s = Number(sec);
  if (!Number.isFinite(s) || s <= 0) return "0s";
  const v = Math.floor(s);
  if (v < 60) return `${v}s`;
  if (v < 3600) return `${Math.floor(v / 60)}m ${v % 60}s`;
  return `${Math.floor(v / 3600)}h ${Math.floor((v % 3600) / 60)}m`;
}

/** Wartezeit in Minuten/Stunden, ohne Sekunden (grob genug für die Warteschlange). */
export function formatWait(ms: number): string {
  const m = Number(ms);
  if (!Number.isFinite(m) || m < 60_000) return "";
  const min = Math.floor(m / 60_000);
  if (min < 60) return `${min}m`;
  return `${Math.floor(min / 60)}h ${min % 60}m`;
}

/**
 * Text unter der Denk-Blase.
 * - Turn wartet noch auf einen Engine-Slot (`queued` oder Start erst vor <5 s, aber
 *   Wartezeit >60 s): "wartet auf freien Slot · 26m".
 * - sonst: "denkt nach · <Laufzeit>".
 */
export function turnLabel(sec: number, waitMs: number, queued: boolean): string {
  const wait = formatWait(waitMs);
  if (wait && (queued || sec < 5)) return `wartet auf freien Slot · ${wait}`;
  return `denkt nach · ${formatElapsed(sec)}`;
}
