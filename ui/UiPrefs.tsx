/**
 * ui/UiPrefs.tsx — Anzeige-Einstellungen fuer tief liegende Komponenten
 * (Sprint v04-rest, 17.12.2026).
 *
 * Warum ein Context und keine Props: `Markdown` wird ueber `MessageBubble`,
 * `DilRichText` und `Dil` an vielen Stellen gerendert. Die Schriftgroesse
 * (fontSize s/m/l) muesste sonst durch JEDE dieser Ebenen gereicht werden —
 * ein durchgereichter Prop wird irgendwann vergessen und der Regler wirkt nur
 * halb. Deshalb EIN Provider an der Wurzel, den Rest lesen per Hook.
 *
 * Bewusst NICHT hier: das Theme (hell/dunkel). Die Palette in theme.ts wird beim
 * Import in styles.ts/Markdown.tsx in statische StyleSheet-Objekte gebacken —
 * ein echter Dunkelmodus braucht eine zweite Palette plus dynamische Styles und
 * ist in diesem Sprint nicht sauber machbar (siehe Bericht). Ein Regler ohne
 * Wirkung waere eine Attrappe und ist deshalb nicht eingebaut.
 */
import React, { createContext, useContext, useMemo } from "react";
import { defaultSettings, fontScaleFor, type KittySettings } from "../lib";

export type UiPrefsWert = {
  /** Vollstaendiger Einstellungsstand (Server + lokale Zusatzwerte). */
  settings: KittySettings;
  /** 1 = Standard (15/22), 0.87 = klein, 1.15 = gross. */
  fontScale: number;
};

const FALLBACK: UiPrefsWert = { settings: defaultSettings(), fontScale: 1 };

const UiPrefsContext = createContext<UiPrefsWert>(FALLBACK);

export function UiPrefsProvider({
  settings,
  children,
}: {
  settings: KittySettings;
  children: React.ReactNode;
}) {
  const wert = useMemo<UiPrefsWert>(
    () => ({ settings, fontScale: fontScaleFor(settings.fontSize) }),
    [settings],
  );
  return <UiPrefsContext.Provider value={wert}>{children}</UiPrefsContext.Provider>;
}

/** Gesamter Anzeige-Stand (fuer Chips, Sprechtempo, Zeitstempel …). */
export function useUiPrefs(): UiPrefsWert {
  return useContext(UiPrefsContext);
}

/** Nur die Schriftgroesse — Markdown braucht nichts anderes. */
export function useFontScale(): number {
  return useContext(UiPrefsContext).fontScale;
}
