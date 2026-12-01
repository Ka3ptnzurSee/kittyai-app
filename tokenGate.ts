// tokenGate.ts — API-Anfragen anhalten, bis der Geräte-Token aus dem Keychain da ist.
//
// Befund 01.12.2026 (Per: „mit server koppeln nach ios neustart jedes mal"):
// Der Token liegt im Keychain und wird ASYNCHRON gelesen. Die App feuerte ihre
// Start-Anfragen aber sofort los — mit leerem Token. Seit `AUTH_REQUIRED=1` antwortet
// der Server mit 401. Gemessen am Live-Log (Build 162, 00:30 lokal): 401 auf
// /api/turn-state (6), /api/session/* (12), /api/models, /api/meta, /api/connectors,
// /api/diag, /api/client-error — die App bekam leere Chat-/Session-Listen und zog
// zusätzlich den Kopplungs-Schirm auf (jedes Koppeln legte ein neues Gerät an).
//
// Einzelne Aufrufstellen zu gaten reicht nicht (41 fetch-Aufrufe in App.tsx) — deshalb
// zentral: `installTokenGate()` wickelt global `fetch` einmal ab. Anfragen an `/api/`
// warten auf `openTokenGate()`; alles andere (Assets, Fremd-APIs) geht sofort durch.
// Sicherheitsnetz: nach spätestens 4 s wird freigegeben, damit ein hängender Keychain
// die App nie blockiert.
const MAX_WAIT_MS = 4000;

let offen = false;
let freigeben: (() => void) | null = null;
let warteschlange = 0;

const gate = new Promise<void>((resolve) => {
  freigeben = () => {
    if (!offen) return;
    offen = false;
    resolve();
  };
});

/** Gibt die Warteschlange frei (nach dem Keychain-Lesen oder per Timeout). Mehrfachaufruf ist harmlos. */
export function openTokenGate(): void {
  freigeben?.();
}

/** true = Anfragen warten noch. Nur für Logs/Tests. */
export function tokenGateClosed(): boolean {
  return offen;
}

/** Anzahl der Anfragen, die am Gate warten (Diagnose). */
export function tokenGateWaiting(): number {
  return warteschlange;
}

const API_PFAD = /\/api\//;

/** Ersetzt global `fetch` durch eine Variante, die `/api/`-Anfragen am Gate parkt. */
export function installTokenGate(): void {
  if (offen) return; // schon installiert (doppelter Modul-Import via Metro/HMR)
  const original = globalThis.fetch;
  if (typeof original !== "function") return; // exotische Umgebung: dann eben ohne Gate
  offen = true;
  globalThis.fetch = ((input: any, init?: any) => {
    const url = typeof input === "string" ? input : String(input?.url ?? "");
    if (!offen || !API_PFAD.test(url)) return original(input, init);
    warteschlange += 1;
    return gate.then(() => {
      warteschlange -= 1;
      return original(input, init);
    });
  }) as typeof fetch;
  // Notaus: ein hängender Keychain darf die App nicht blockieren.
  setTimeout(openTokenGate, MAX_WAIT_MS);
}
