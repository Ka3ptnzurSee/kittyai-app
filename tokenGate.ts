// tokenGate.ts — API-Anfragen anhalten, bis der Geräte-Token aus dem Keychain da ist,
// und ihn dann in den Header setzen.
//
// Befund 01.12.2026 (Per: „mit server koppeln nach ios neustart jedes mal"):
// Der Token liegt im Keychain und wird ASYNCHRON gelesen. Die App feuerte ihre
// Start-Anfragen sofort los — mit leerem Token. Seit `AUTH_REQUIRED=1` antwortet der
// Server mit 401. Gemessen am Live-Log (Build 162, 00:30 lokal): 401 auf
// /api/turn-state (6), /api/session/* (16), /api/models, /api/meta, /api/connectors,
// /api/diag, /api/client-error — leere Chat-/Session-Listen, und der Kopplungs-Schirm
// ging auf (jedes Koppeln legte ein neues Gerät in devices.json an).
//
// Wichtig (Review-Runde 2, 01.12.2026): NUR zu warten reicht nicht. Der Aufrufer baut
// seine Header VOR dem fetch (`{ ...authHeaders() }`), damals mit leerem Token — der
// Request wäre nach dem Warten trotzdem tokenlos rausgegangen. Das Gate setzt den Token
// deshalb selbst in den Header (nur in den Speicher, nur an den eigenen Origin).
//
// Sicherheitsnetz: nach spätestens 4 s wird freigegeben, damit ein hängender Keychain
// die App nie blockiert.
const MAX_WAIT_MS = 4000;
/** Anfragen, die auch ohne Token gehen müssen (öffentlich) — nie am Gate parken. */
const AUSGENOMMEN = /\/api\/(health|pair\/|auth\/apple|attest)/;
const API_PFAD = /\/api\//;
/** Ziel für den Token-Header: derselbe Origin wie crashHandler.ts. */
const TOKEN_ORIGIN = "https://hashtagweinboehla.de";
const MAX_WARTEND = 200;

let installiert = false;
let offen = false;
let token = "";
let warteschlange = 0;
let freigeben: (() => void) | null = null;

const gate = new Promise<void>((resolve) => {
  freigeben = () => {
    if (!offen) return;
    offen = false;
    resolve();
  };
});

/** URL aus string | URL | Request — sonst "" (dann nicht geparkt). */
function urlOf(input: any): string {
  if (typeof input === "string") return input;
  if (input && typeof input.url === "string") return input.url;
  try {
    return String(input);
  } catch {
    return "";
  }
}

function istApi(url: string): boolean {
  return API_PFAD.test(url) && !AUSGENOMMEN.test(url);
}

/** Token für den Header merken (leer = kein Token). */
export function setGateToken(next: string): void {
  token = String(next || "");
}

/** Gibt die Warteschlange frei (nach dem Keychain-Lesen oder per Timeout). Mehrfachaufruf ist harmlos. */
export function openTokenGate(): void {
  freigeben?.();
}

/** true = Anfragen warten noch. Nur für Tests/Diagnose. */
export function tokenGateClosed(): boolean {
  return offen;
}

/** Ersetzt global `fetch` EINMAL durch eine Variante, die `/api/`-Anfragen am Gate parkt. */
export function installTokenGate(): void {
  if (installiert) return; // HMR/Metro-Reload: nicht doppelt wrappen
  const original = globalThis.fetch;
  if (typeof original !== "function") return; // exotische Umgebung: dann eben ohne Gate
  installiert = true;
  offen = true;
  globalThis.fetch = ((input: any, init?: any) => {
    const url = urlOf(input);
    if (!offen || !istApi(url)) return original(input, init);
    warteschlange += 1;
    if (warteschlange > MAX_WARTEND) {
      // Deckel: ein Programmierfehler soll nicht hunderte Anfragen im Speicher halten.
      warteschlange -= 1;
      return original(input, init);
    }
    return gate.then(() => {
      warteschlange -= 1;
      const [inp, ini] = mitToken(url, input, init);
      return original(inp, ini);
    });
  }) as typeof fetch;
  // Notaus: ein hängender Keychain darf die App nicht blockieren.
  setTimeout(openTokenGate, MAX_WAIT_MS);
}

/** Setzt den Token in den Header, wenn er fehlt und der Origin stimmt. */
function mitToken(url: string, input: any, init?: any): [any, any] {
  if (!token) return [input, init];
  let origin = "";
  try {
    origin = new URL(url).origin;
  } catch {
    return [input, init];
  }
  if (origin !== TOKEN_ORIGIN) return [input, init]; // kein Token an fremde Hosts
  try {
    const quelle = init?.headers ?? (input && typeof input === "object" ? input.headers : undefined);
    const headers = new Headers(quelle as any);
    if (headers.has("X-API-Token")) return [input, init];
    headers.set("X-API-Token", token);
    if (typeof input === "string") return [input, { ...(init || {}), headers }];
    // Request-Objekt: Header am Request ersetzen (Body/Modus bleiben erhalten).
    return [new Request(input, { headers }), undefined];
  } catch {
    return [input, init]; // Header nicht baubar → lieber ohne Token als ohne Anfrage
  }
}
