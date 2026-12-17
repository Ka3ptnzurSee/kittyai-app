// Reine Helfer der App-Shell (Sprint S8: unveraendert aus App.tsx ausgelagert).
// Keine React-Hooks, kein Zustand — nur Berechnungen/Normalisierung.
import Constants from "expo-constants";
import { absoluteImageUri, isBlankAiMessage } from "../lib";
import { secureGet, SecureStoreError } from "../secureStore";
import type { Msg } from "./appTypes";

export function detectBase(): string {
  try {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const raw = String(hostUri).replace(/^https?:\/\//, "");
      const isTunnel = /exp\.direct|exp\.host|u\.expo\.dev|ngrok/i.test(raw);
      if (isTunnel) {
        return `https://${raw.replace(/:\d+$/, "")}`;
      }
      return `http://${raw}`;
    }
  } catch {
    // ignorieren
  }
  return "https://hashtagweinboehla.de/kittyai";
}

// Claude-Stil „Tool-Berechtigungskarte“: zeigt pro Werkzeug Icon + deutschen
// Namen + Status und klappt das Ergebnis bei Tipp auf.
export function resolveImageList(list: unknown, base: string): { uri: string }[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out = list
    .map((im) => absoluteImageUri(String((im as { uri?: string } | null)?.uri || ""), base))
    .filter((u): u is string => !!u)
    .map((u) => ({ uri: u }));
  return out.length ? out : undefined;
}

// Anhänge vom Server normalisieren: Bild-URLs absolut machen (Vorschau nach Reload),
// Dokumente unverändert. Unbekannte Formen fliegen raus statt zu crashen.
export function resolveAttachments(list: unknown, base: string): { kind: string; name: string; sizeKB?: number; url?: string; mime?: string }[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out = list
    .map((raw) => {
      const a = (raw || {}) as { kind?: unknown; name?: unknown; sizeKB?: unknown; url?: unknown; mime?: unknown };
      const kind = typeof a.kind === "string" ? a.kind : "document";
      const name = String(a.name || "").slice(0, 120) || (kind === "image" ? "Bild" : "Datei");
      const sizeKB = typeof a.sizeKB === "number" && a.sizeKB > 0 ? Math.round(a.sizeKB) : undefined;
      const mime = typeof a.mime === "string" ? a.mime : undefined;
      let url: string | undefined;
      if (kind === "image" && typeof a.url === "string" && a.url) url = absoluteImageUri(a.url, base) || undefined;
      return { kind, name, sizeKB, url, mime };
    })
    .filter((a) => a.name);
  return out.length ? out : undefined;
}

// Leere KI-Nachricht (kein sichtbarer Text, keine Widgets, keine Bilder, kein
// Fehler) = „weißer Balken". Implementierung liegt in ./lib (isBlankAiMessage /
// stripDilFences) — dort ohne Expo testbar.
export function isEmptyAi(m: Msg): boolean {
  return isBlankAiMessage(m);
}

// secureGet mit begrenztem Retry: transiente Keychain-/Storage-Fehler (z. B. Keychain
// beim Start kurz gesperrt) sollen nicht sofort zu einem permanenten Schreib-Block führen.
export async function secureGetWithRetry(key: string): Promise<string | null> {
  let lastErr: unknown = null;
  for (let i = 0; i < 3; i++) {
    try {
      return await secureGet(key);
    } catch (e) {
      // Permanenter Fehler (Chiffretext/Key korrupt) → kein Retry-Nutzen, sofort werfen.
      if (e instanceof SecureStoreError) throw e;
      lastErr = e;
      if (i < 2) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Tokens kompakt: 52800 -> "52,8k", 1234567 -> "1,23M". */
export function fmtTokens(n: number | undefined | null): string {
  const v = Number(n) || 0;
  if (v >= 1000000) return (v / 1000000).toFixed(2).replace(".", ",") + "M";
  if (v >= 1000) return (v / 1000).toFixed(1).replace(".", ",") + "k";
  return String(Math.round(v));
}
/** Dollar-Betrag klein/mittel: 0.014 -> "0,014 $", 22.29 -> "22,29 $". */
export function fmtUsd(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(Number(n))) return "–";
  const v = Number(n);
  const s = Math.abs(v) < 0.1 ? v.toFixed(3) : v.toFixed(2);
  return s.replace(".", ",") + " $";
}

// Plattformname aus dem Doctor -> Backend-Id des Login-Browsers. Muss zur
// Liste in login-browser.sh passen (serverseitig dieselbe Allowlist).
// Leerer Rueckgabewert = fuer diese Plattform gibt es keinen Login-Browser.
export function loginBackendFor(name: string): string {
  const n = name.toLowerCase().replace(/[^a-z]/g, "");
  const map: Record<string, string> = {
    instagram: "instagram",
    paypal: "paypal",
    reddit: "reddit",
    kleinanzeigen: "kleinanzeigen",
    linkedin: "linkedin",
    xiaohongshu: "xiaohongshu",
    rednote: "xiaohongshu",
    steam: "steam",
  };
  return map[n] || "";
}
