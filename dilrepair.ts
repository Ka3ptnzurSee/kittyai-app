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
    // Bare Zahl am Blockende ist nicht entscheidbar: aus `{"n": 12` kann `1234`
    // geworden sein. Lieber den Eintrag verwerfen als einen falschen Wert erfinden.
    if (/^-?\d/.test(t)) return false;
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
  // Nur die letzten Schnitte pruefen: der Abbruch sitzt am Ende, und 40 Kandidaten
  // ueber 10.000 Schnittpunkte waeren O(n^2).
  const ende = Math.max(0, schnitte.length - 400);
  for (let i = schnitte.length - 1; i >= ende && aus.length < max; i--) {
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
function istLeeresArtefakt(json: unknown): boolean {
  const leer = Array.isArray(json)
    ? json.length === 0
    : json && typeof json === "object"
      ? Object.keys(json as object).length === 0
      : false;
  // Jedes leere Ergebnis aus einer Reparatur ist ein Artefakt: aus `{kaputt}` oder
  // einem einzelnen `{` darf kein leeres `{}`-Widget werden (dann Fehlerkarte).
  return leer;
}

/**
 * Tiefe eines JSON-Werts, iterativ (kein Stack-Overflow beim Messen).
 * `JSON.stringify` wirft ab ~3000 Ebenen ("Maximum call stack size exceeded") — ein
 * so tiefer Wert würde den Turn ohne Antwort abbrechen lassen, deshalb prüfen wir
 * VOR dem Weitergeben.
 */
function jsonTiefe(wert: unknown, grenze = 100): number {
  let max = 0;
  const stapel: Array<{ v: unknown; d: number }> = [{ v: wert, d: 1 }];
  while (stapel.length) {
    const { v, d } = stapel.pop() as { v: unknown; d: number };
    if (d > max) max = d;
    if (max > grenze) return max;
    if (Array.isArray(v)) {
      for (const k of v) if (k && typeof k === "object") stapel.push({ v: k, d: d + 1 });
    } else if (v && typeof v === "object") {
      for (const k of Object.values(v as Record<string, unknown>)) {
        if (k && typeof k === "object") stapel.push({ v: k, d: d + 1 });
      }
    }
  }
  return max;
}

/** Ab dieser Rohgröße gibt es keine Kandidatensuche mehr (Kosten O(n) je Kandidat). */
const KANDIDATEN_MAX_BYTES = 8192;
/**
 * Ab dieser Rohgröße wird gar nicht mehr repariert: die Scans sind O(n), bei 400 KB
 * gemessen 1.770 ms — das blockiert den Event-Loop. Solche Blöcke sind nie echte
 * Widgets; sie gehen als Fehlerkarte/Text raus statt den Turn zu blockieren.
 */
const REPARATUR_MAX_BYTES = 262144;

/** Hauptfunktion: parst, repariert wenn nötig, urteilt ehrlich. */
export function dilReparieren(roh: unknown): Reparatur {
  if (typeof roh !== "string") return { ok: false, json: null, repariert: false, grund: "kein_text" };
  const text = roh.trim();
  if (!text) return { ok: false, json: null, repariert: false, grund: "leer" };

  try {
    const j = JSON.parse(text);
    if (jsonTiefe(j) > 100) return { ok: false, json: null, repariert: false, grund: "zu_tief" };
    return { ok: true, json: j, repariert: false };
  } catch {
    /* weiter mit Reparatur */
  }
  if (text[0] !== "{" && text[0] !== "[") {
    return { ok: false, json: null, repariert: false, grund: "kein_json" };
  }
  if (text.length > REPARATUR_MAX_BYTES) {
    return { ok: false, json: null, repariert: false, grund: "zu_gross" };
  }

  // Stufe 1: Trailing Commas.
  const stufe1 = ohneTrailingCommas(text);
  if (stufe1 !== text) {
    try {
      const j = JSON.parse(stufe1);
      if (jsonTiefe(j) > 100) return { ok: false, json: null, repariert: false, grund: "zu_tief" };
      return { ok: true, json: j, repariert: true };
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
      if (!istLeeresArtefakt(j) && jsonTiefe(j) <= 100) return { ok: true, json: j, repariert: true };
    } catch {
      /* Schnittpunkte */
    }
  }
  // Weniger Kandidaten bei groesseren Bloecken: jeder Lauf ist O(n) (gemessen
  // 40 Kandidaten x 5 KB = 224 ms, 12 Kandidaten = 70 ms).
  const kandidaten = stufe1.length > KANDIDATEN_MAX_BYTES
    ? []
    : reparaturKandidaten(stufe1, stufe1.length > 2048 ? 12 : 40);
  for (const kandidat of kandidaten) {
    if (kandidat === stufe1 || kandidat === stufe2) continue;
    try {
      const j = JSON.parse(kandidat);
      if (!istLeeresArtefakt(j) && jsonTiefe(j) <= 100) return { ok: true, json: j, repariert: true };
    } catch {
      /* nächster Kandidat */
    }
  }
  return { ok: false, json: null, repariert: false, grund: "nicht_reparabel" };
}
