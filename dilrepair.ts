/**
 * DIL-Reparatur (Gegenstück zu server/dil-validate.js — beide müssen gleich urteilen,
 * geprüft in app/test/dilrepair.test.ts und server/test/dil-validate.test.js gegen
 * denselben Korpus aus test/fixtures-dil-korpus.json).
 *
 * Warum: `JSON.parse` scheitert an zwei realen Klassen
 *   1. abgeschnittenes JSON (Antwort endet mitten im Block — Streaming oder Token-Limit),
 *      im gemessenen Korpus 68 von 72 kaputten Fences,
 *   2. Trailing Commas.
 * Beides lässt sich verlustarm schließen, statt den Block als Codeblock zu zeigen.
 * Alles andere (z. B. ein ```dil-Fence, der Prosa enthält) wird NICHT geraten — es bleibt
 * ein Textblock.
 *
 * Bewusst konservativ: es werden keine Werte erfunden. Hängt ein Schlüssel ohne Wert,
 * wird er entfernt, nicht mit `null` gefüllt.
 */

export type Reparatur = {
  ok: boolean;
  json: unknown;
  repariert: boolean;
  /** Kurzgrund, wenn `ok === false` (für Log/Textkarte). */
  grund?: string;
};

/** Ein Zeichen-Generator, der String-/Escape-Zustand mitführt. */
function zustand(roh: string): { tiefe: number; inString: boolean; esc: boolean; stack: string[] } {
  let inString = false;
  let esc = false;
  const stack: string[] = [];
  for (const ch of roh) {
    if (inString) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") stack.pop();
  }
  return { tiefe: stack.length, inString, esc, stack };
}

/** Trailing Commas entfernen — nur außerhalb von Strings. */
export function ohneTrailingCommas(roh: string): string {
  let out = "";
  let inString = false;
  let esc = false;
  for (let i = 0; i < roh.length; i++) {
    const ch = roh[i];
    if (inString) {
      out += ch;
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      // bis zum nächsten Nicht-Whitespace schauen
      let j = i + 1;
      while (j < roh.length && /\s/.test(roh[j])) j++;
      if (roh[j] === "}" || roh[j] === "]") continue; // Komma weglassen
    }
    out += ch;
  }
  return out;
}

/**
 * Hängenden Rest am Ende entfernen, damit geschlossen werden kann:
 * `{"a": 1, "b"` → `{"a": 1`, `{"a": 1, "b":` → `{"a": 1`, `["a","b` → `["a","b` (String wird
 * gleich geschlossen), `{"t":"x"` → bleibt. Arbeitet von hinten über den letzten
 * Container; im Objekt muss ein Fragment `"key": wert` sein, im Array genügt ein Wert.
 */
function haengendenRestWeg(roh: string): string {
  let inString = false;
  let esc = false;
  const offen: { pos: number; art: string }[] = [];
  const kommaAufEbene: number[] = [];
  let tiefe = 0;
  for (let i = 0; i < roh.length; i++) {
    const ch = roh[i];
    if (inString) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") {
      tiefe += 1;
      offen.push({ pos: i, art: ch });
    } else if (ch === "}" || ch === "]") {
      tiefe -= 1;
      offen.pop();
    } else if (ch === "," && tiefe === offen.length) {
      kommaAufEbene[offen.length] = i;
    }
  }
  if (!offen.length) return roh;
  const letzte = offen[offen.length - 1];
  const seit = roh.slice(letzte.pos + 1);
  if (!seit.trim() || seit.trim() === ",") return roh; // nichts hängt

  // Reicht ein Fragment als vollständiger Eintrag?
  const letztesKomma = kommaAufEbene[offen.length];
  const fragment = (letztesKomma !== undefined && letztesKomma > letzte.pos ? roh.slice(letztesKomma + 1) : seit).trim();
  const alsWert = (t: string): boolean => {
    try {
      JSON.parse(t);
      return true;
    } catch {
      try {
        JSON.parse(t + '"'); // abgeschnittener String wird gleich geschlossen
        return true;
      } catch {
        return false;
      }
    }
  };
  if (letzte.art === "[") {
    if (alsWert(fragment)) return roh;
  } else {
    const m = /^"((?:[^"\\]|\\.)*)"\s*:\s*([\s\S]*)$/.exec(fragment);
    if (m && alsWert(m[2])) return roh;
  }
  // Fragment ist unbrauchbar → bis zum letzten Komma dieser Ebene zurück.
  if (letztesKomma !== undefined && letztesKomma > letzte.pos) return roh.slice(0, letztesKomma);
  // Sonst: das ganze Element fällt weg (Komma der ELTERN-Ebene war der Trenner) —
  // verhindert, dass aus `[{"a":1},{"ty` ein leeres `{}` wird.
  const elternKomma = kommaAufEbene[offen.length - 1];
  const elternPos = offen.length >= 2 ? offen[offen.length - 2].pos : -1;
  if (elternKomma !== undefined && elternKomma > elternPos) return roh.slice(0, elternKomma);
  return roh.slice(0, letzte.pos + 1);
}

/** Abgeschnittenes JSON schließen. Gibt `null` zurück, wenn es nicht sicher geht. */
export function schliesseAbgeschnitten(roh: string): string | null {
  let r = roh.trim();
  if (!r) return null;
  if (r[0] !== "{" && r[0] !== "[") return null;

  let s = zustand(r);
  if (s.esc) {
    // halbes Escape am Ende (z. B. "\u00) → das Escape-Zeichen abschneiden
    r = r.slice(0, -1);
    s = zustand(r);
  }
  // Unfertiger String: erst schließen (das ist der häufigste Fall bei Text-Widgets).
  let kandidat = s.inString ? r + '"' : r;
  kandidat = haengendenRestWeg(kandidat);
  let z = zustand(kandidat);
  if (z.inString) kandidat += '"';
  // Offene Container von innen nach außen schließen.
  for (let i = z.stack.length - 1; i >= 0; i--) {
    kandidat += z.stack[i] === "{" ? "}" : "]";
  }
  kandidat = ohneTrailingCommas(kandidat);
  return kandidat;
}

/**
 * Reparatur über Schnittpunkte: von hinten die letzte Stelle suchen, an der ein
 * sauberes Präfix endet (Komma oder Container-Eröffnung außerhalb von Strings), dieses
 * Präfix schließen und parsen. Das findet auch verschachtelte Abbrüche
 * (`"children": [ { "ty`), wo ein einzelnes Klammern-Schließen nicht reicht.
 */
export function reparaturKandidaten(roh: string, max = 40): string[] {
  const text = roh.trim();
  const aus: string[] = [];
  if (!text) return aus;
  let inString = false;
  let esc = false;
  const schnitte: number[] = [text.length];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "," || ch === "{" || ch === "[") schnitte.push(i + 1);
  }
  for (let i = schnitte.length - 1; i >= 0 && aus.length < max; i--) {
    const prefix = text.slice(0, schnitte[i]);
    const k = schliesseAbgeschnitten(prefix);
    if (k && !aus.includes(k)) aus.push(k);
  }
  return aus;
}

/**
 * Schutz gegen „Müll wird zu leerem Widget": `{kaputt}` ließe sich formal zu `{}`
 * schließen — das wäre ein leeres Widget statt einer ehrlichen Fehlermeldung.
 * Regel: hat der Rohtext Anführungszeichen (also echte Schlüssel), muss das Ergebnis
 * mindestens einen Schlüssel haben.
 */
function istLeeresArtefakt(json: unknown, roh: string): boolean {
  const leer = Array.isArray(json)
    ? json.length === 0
    : json && typeof json === "object"
      ? Object.keys(json as object).length === 0
      : false;
  if (!leer) return false;
  // Nur wenn im Rohtext mehr als Klammern/Kommas stand, ist es ein Artefakt
  // (aus `{kaputt}` darf kein leeres `{}`-Widget werden).
  return roh.replace(/[\s{}\[\],:]/g, "").length > 0;
}

/** Hauptfunktion: parst, repariert wenn nötig, urteilt ehrlich. */
export function dilReparieren(roh: unknown): Reparatur {
  if (typeof roh !== "string") return { ok: false, json: null, repariert: false, grund: "kein_text" };
  const text = roh.trim();
  if (!text) return { ok: false, json: null, repariert: false, grund: "leer" };

  try {
    return { ok: true, json: JSON.parse(text), repariert: false };
  } catch {
    /* weiter mit Reparatur */
  }
  if (text[0] !== "{" && text[0] !== "[") {
    return { ok: false, json: null, repariert: false, grund: "kein_json" };
  }

  // Stufe 1: Trailing Commas.
  const stufe1 = ohneTrailingCommas(text);
  if (stufe1 !== text) {
    try {
      return { ok: true, json: JSON.parse(stufe1), repariert: true };
    } catch {
      /* weiter */
    }
  }
  // Stufe 2: erst der ganze Text (deckt 95 % der Fälle), dann Schnittpunkte von hinten —
  // lazy, damit grosse Blöcke nicht 40-mal durchlaufen werden.
  const stufe2 = schliesseAbgeschnitten(stufe1);
  if (stufe2 && stufe2 !== stufe1) {
    try {
      const j = JSON.parse(stufe2);
      if (!istLeeresArtefakt(j, stufe1)) return { ok: true, json: j, repariert: true };
    } catch {
      /* Schnittpunkte */
    }
  }
  for (const kandidat of reparaturKandidaten(stufe1)) {
    if (kandidat === stufe1 || kandidat === stufe2) continue;
    try {
      const j = JSON.parse(kandidat);
      if (!istLeeresArtefakt(j, stufe1)) return { ok: true, json: j, repariert: true };
    } catch {
      /* nächster Kandidat */
    }
  }
  return { ok: false, json: null, repariert: false, grund: "nicht_reparabel" };
}
