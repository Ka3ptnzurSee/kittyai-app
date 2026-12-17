/**
 * ui/SettingsSheet.tsx — persoenliche Einstellungen (Sprint S4/v04-rest, 17.12.2026).
 *
 * Laedt GET /api/settings, schaltet einzelne Werte per PATCH /api/settings um.
 * Bewusst nur die Schluessel, die KittyAI wirklich benutzt (siehe
 * server/routes/settings.js SETTINGS_DEFAULTS und lib.ts KittySettings).
 *
 * Sprint v04-rest: zusaetzlich fontSize, haptics, sendOnEnter, showSources,
 * showTimestamps, ttsSpeed und thinkingEffort. Kennt der Server einen Schluessel
 * (noch) nicht, verwirft PATCH ihn — der Wert wuerde beim naechsten Laden auf die
 * Vorgabe springen. Deshalb wird so ein Schluessel lokal gespeichert
 * (`pi-ui-settings-local-v1`) und ueber den Serverstand gelegt: der Regler wirkt
 * sofort und bleibt, ohne dass eine Attrappe entsteht.
 *
 * theme (system|light|dark) ist ABSICHTLICH nicht drin: die Palette steckt in
 * statischen StyleSheet-Objekten (theme.ts -> styles.ts/Markdown.tsx) — ein
 * echter Dunkelmodus braucht eine zweite Palette und dynamische Styles, sonst
 * waere der Regler wirkungslos.
 */
import React, { useEffect, useRef, useState } from "react";
import { Modal, Platform, ScrollView, Switch, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "../icons";
import { colors } from "../theme";
import { styles } from "../styles";
import { normalizeSettings, overlayLocalSettings, settingsServerKeys, type KittySettings } from "../lib";
import Constants from "expo-constants";
import { Pressable } from "../components";
import { ProjectsSection } from "./ProjectsSection";

const LOKAL_KEY = "pi-ui-settings-local-v1";

const BOOL_KEYS = ["showActivity", "showThinking", "memoryEnabled", "compactAuto", "haptics", "sendOnEnter", "showSources", "showTimestamps"] as const;
const TOGGLES: { key: (typeof BOOL_KEYS)[number]; label: string; hint: string }[] = [
  { key: "showActivity", label: "Werkzeug-Schritte anzeigen", hint: "Karten mit Tool-Aufrufen unter der Antwort" },
  { key: "showThinking", label: "Denk-Block anzeigen", hint: "„Ns nachgedacht“ — Laufzeit des Modells" },
  { key: "memoryEnabled", label: "Persönliches Gedächtnis", hint: "Gespeichertes Wissen in Antworten einbeziehen" },
  { key: "compactAuto", label: "Lange Verläufe automatisch verdichten", hint: "Fasst alte Nachrichten zusammen statt sie zu löschen" },
  { key: "showSources", label: "Quellen anzeigen", hint: "Chips mit der Domain unter Antworten, die Quellen mitliefern" },
  { key: "sendOnEnter", label: "Return sendet", hint: "Aus: Return fügt einen Zeilenumbruch ein, gesendet wird über den Pfeil" },
  { key: "haptics", label: "Haptik", hint: "Kurzes Feedback beim Tippen und bei Erfolgen" },
  { key: "showTimestamps", label: "Zeit in der Chatliste", hint: "Metazeile mit „vor 5 Min“ unter dem Titel" },
];

const FONT_SIZES: { key: KittySettings["fontSize"]; label: string }[] = [
  { key: "s", label: "Klein" },
  { key: "m", label: "Standard" },
  { key: "l", label: "Groß" },
];
const EFFORTS: { key: KittySettings["thinkingEffort"]; label: string }[] = [
  { key: "low", label: "low" },
  { key: "high", label: "high" },
  { key: "max", label: "max" },
];
const STYLES: { key: KittySettings["answerStyle"]; label: string }[] = [
  { key: "short", label: "Kurz" },
  { key: "normal", label: "Standard" },
  { key: "detailed", label: "Ausführlich" },
];
const SPEEDS = [0.75, 1, 1.25, 1.5];

export function SettingsSheet({
  visible,
  onClose,
  serverUrl,
  authHeaders,
  chatId,
  onSettings,
  onOpenPlugins,
}: {
  visible: boolean;
  onClose: () => void;
  serverUrl: string;
  authHeaders: () => Record<string, string>;
  chatId?: string | null;
  /** Meldet den neuen Stand an die App (Anzeige-Regler wirken sofort). */
  onSettings?: (settings: KittySettings) => void;
  /** Oeffnet das Blatt "Plugins & Connectoren" (frueher ein eigener Tab). */
  onOpenPlugins?: () => void;
}) {
  const [settings, setSettings] = useState<KittySettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // Vom Server nicht unterstuetzte Schluessel (nur Geraet) — fuer den Hinweis unten.
  const [lokalKeys, setLokalKeys] = useState<string[]>([]);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const onSettingsRef = useRef(onSettings);
  useEffect(() => { onSettingsRef.current = onSettings; }, [onSettings]);
  // Lokaler Zusatzstand, damit ein PATCH-Rundlauf ihn nicht verliert.
  const lokalRef = useRef<Record<string, unknown>>({});

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setError("");
    const base = serverUrl.replace(/\/+$/, "");
    const lokalLaden = AsyncStorage.getItem(LOKAL_KEY)
      .then((raw) => {
        try {
          const v = raw ? JSON.parse(raw) : {};
          return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
        } catch {
          return {};
        }
      })
      .catch(() => ({} as Record<string, unknown>));
    Promise.all([
      fetch(`${base}/api/settings`, { headers: authHeaders(), signal: AbortSignal.timeout(10000) })
        .then(async (r) => (r.ok ? { ok: true as const, body: await r.json() } : { ok: false as const, grund: `HTTP ${r.status}` }))
        .catch((e) => ({ ok: false as const, grund: e instanceof Error ? e.message : "Netz" })),
      lokalLaden,
    ]).then(([res, lokal]) => {
      if (!alive) return;
      if (!res.ok) {
        setError(`Einstellungen nicht ladbar (${res.grund})`);
        return;
      }
      const raw = (res.body as any)?.settings;
      const safe = normalizeSettings(raw);
      if (!safe) { setError("Einstellungen nicht ladbar (Antwort unbrauchbar)"); return; }
      lokalRef.current = lokal || {};
      const { settings: gemischt, lokal: lokalKeysListe } = overlayLocalSettings(safe, settingsServerKeys(raw), lokalRef.current);
      setSettings(gemischt);
      setLokalKeys(lokalKeysListe);
      onSettingsRef.current?.(gemischt);
    });
    return () => { alive = false; };
    // onSettings absichtlich nicht in den Deps (Ref statt Dep): sonst Neuladen bei jedem Render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, serverUrl, authHeaders]);

  async function patch(next: Partial<KittySettings>) {
    if (!settings || busyRef.current) return;
    busyRef.current = true;
    const before = settings;
    setSettings({ ...settings, ...next });
    setBusy(true);
    try {
      const base = serverUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/settings`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(next),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = (await res.json()) as { settings?: unknown } | null;
      const safe = normalizeSettings(d?.settings);
      if (!safe) throw new Error("Antwort unbrauchbar");
      // Schluessel, die der Server zurueckgibt, sind seine Sache. Alles andere
      // (z. B. fontSize) gehoert in den lokalen Zusatzstand und wird dort gemerkt.
      const serverKeys = settingsServerKeys(d?.settings);
      const lokal = { ...lokalRef.current };
      for (const [k, v] of Object.entries(next)) {
        if (!serverKeys.includes(k)) lokal[k] = v;
        else delete lokal[k];
      }
      lokalRef.current = lokal;
      AsyncStorage.setItem(LOKAL_KEY, JSON.stringify(lokal)).catch(() => {});
      const { settings: gemischt, lokal: lokalKeysListe } = overlayLocalSettings(safe, serverKeys, lokal);
      setError("");
      setSettings(gemischt);
      setLokalKeys(lokalKeysListe);
      onSettingsRef.current?.(gemischt);
    } catch (e) {
      setSettings(before); // nicht anzeigen, was der Server nicht kennt
      setError(`Speichern fehlgeschlagen (${e instanceof Error ? e.message : "Netz"}) — Wert zurückgenommen`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** Chip-Reihe fuer eine Auswahl (Schriftgroesse, Denkstufe, Sprechtempo). */
  function chipRow<T extends string | number>(
    werte: { key: T; label: string }[],
    aktiv: T,
    waehlen: (v: T) => void,
    a11yPrefix: string,
  ) {
    return (
      <View style={styles.projectPickRow}>
        {werte.map((w) => (
          <Pressable
            key={String(w.key)}
            onPress={() => waehlen(w.key)}
            disabled={busy}
            style={[styles.srcFilterChip, aktiv === w.key && styles.srcFilterChipActive]}
            accessibilityRole="button"
            accessibilityLabel={`${a11yPrefix} ${w.label}`}
            accessibilityState={{ selected: aktiv === w.key }}
          >
            <Text style={[styles.srcFilterText, aktiv === w.key && styles.srcFilterTextActive]}>{w.label}</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Einstellungen schließen">
        <Pressable style={styles.attachSheet} onPress={() => {}}>
          <View style={styles.attachSheetHandle} importantForAccessibility="no-hide-descendants" />
          <Text style={styles.attachSheetTitle}>Einstellungen</Text>
          {error ? <Text style={styles.pairError}>{error}</Text> : null}
          {busy ? <Text style={styles.settingHint}>Speichert …</Text> : null}
          <ScrollView showsVerticalScrollIndicator style={{ maxHeight: 420 }}>
            {onOpenPlugins ? (
              <Pressable
                style={styles.moreRow}
                onPress={() => { onClose(); onOpenPlugins(); }}
                accessibilityRole="button"
                accessibilityLabel="Plugins und Connectoren öffnen"
              >
                <Ionicons name="grid-outline" size={18} color={colors.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.moreRowText}>Plugins &amp; Connectoren</Text>
                  <Text style={styles.settingHint}>Plattform-Status, MCP-Connectoren, Skills, Agenten, Aufgaben</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.muted} />
              </Pressable>
            ) : null}
            {settings ? (
              <>
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Sprache</Text>
                    <Text style={styles.settingHint}>Antwortsprache des Modells (Deutsch/Englisch)</Text>
                  </View>
                  {(["de", "en"] as const).map((lang) => (
                    <Pressable
                      key={lang}
                      onPress={() => void patch({ language: lang })}
                      disabled={busy}
                      style={[styles.srcFilterChip, settings.language === lang && styles.srcFilterChipActive]}
                      accessibilityRole="button"
                      accessibilityLabel={`Sprache ${lang === "de" ? "Deutsch" : "Englisch"}`}
                    >
                      <Text style={[styles.srcFilterText, settings.language === lang && styles.srcFilterTextActive]}>
                        {lang === "de" ? "Deutsch" : "English"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {TOGGLES.map((t) => (
                  <View key={t.key} style={styles.settingRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.settingLabel}>{t.label}</Text>
                      <Text style={styles.settingHint}>{t.hint}</Text>
                    </View>
                    <Switch
                      value={!!settings[t.key]}
                      disabled={busy}
                      accessibilityLabel={t.label}
                      onValueChange={(v) => void patch({ [t.key]: v } as Partial<KittySettings>)}
                      trackColor={{ false: colors.border, true: colors.accent }}
                    />
                  </View>
                ))}
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Schriftgröße</Text>
                    <Text style={styles.settingHint}>Antworten, Eingabefeld und Tabellen</Text>
                  </View>
                </View>
                {chipRow(FONT_SIZES, settings.fontSize, (v) => void patch({ fontSize: v }), "Schriftgröße")}
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Denkstufe</Text>
                    <Text style={styles.settingHint}>Wie lange das Modell nachdenken darf (low · high · max)</Text>
                  </View>
                </View>
                {chipRow(EFFORTS, settings.thinkingEffort, (v) => void patch({ thinkingEffort: v }), "Denkstufe")}
                {chipRow(STYLES, settings.answerStyle, (v) => void patch({ answerStyle: v }), "Antwortlänge")}
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Sprechtempo</Text>
                    <Text style={styles.settingHint}>Vorlesen und Sprachmodus · {settings.ttsSpeed.toFixed(2)}×</Text>
                  </View>
                </View>
                {chipRow(
                  SPEEDS.map((s) => ({ key: s, label: `${s}×` })),
                  settings.ttsSpeed,
                  (v) => void patch({ ttsSpeed: v }),
                  "Sprechtempo",
                )}
                <Pressable
                  onPress={() => setProjectsOpen((v) => !v)}
                  style={styles.settingRow}
                  accessibilityRole="button"
                  accessibilityLabel="Projekte aufklappen"
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Projekte &amp; Anweisungen</Text>
                    <Text style={styles.settingHint}>
                      {projectsOpen ? "Tippen zum Zuklappen" : "Eigene Arbeitsbereiche mit festen Anweisungen"}
                    </Text>
                  </View>
                  <Ionicons name={projectsOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
                {projectsOpen ? (
                  <ProjectsSection serverUrl={serverUrl} authHeaders={authHeaders} chatId={chatId} />
                ) : null}
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Stimme</Text>
                    <Text style={styles.settingHint}>{settings.voice}</Text>
                  </View>
                </View>
                <View style={styles.settingRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingLabel}>Standardmodell</Text>
                    <Text style={styles.settingHint}>{settings.defaultModel || "letztes Modell des Chats"}</Text>
                  </View>
                  <Ionicons name="phone-portrait-outline" size={16} color={colors.muted} />
                </View>
                {lokalKeys.length > 0 ? (
                  <Text style={styles.settingHint}>
                    {`Nur auf diesem Gerät gespeichert (der Server kennt diese Schlüssel noch nicht): ${lokalKeys.join(", ")}`}
                  </Text>
                ) : null}
              </>
            ) : !error ? (
              <Text style={styles.settingHint}>Lädt …</Text>
            ) : null}
            <Text style={styles.settingHint}>
              {(() => {
                const v = Constants.expoConfig?.version || "?";
                const b = Platform.OS === "ios" ? Constants.expoConfig?.ios?.buildNumber : Constants.expoConfig?.android?.versionCode;
                return b ? `Version ${v}+${b}` : `Version ${v}`;
              })()}
            </Text>
          </ScrollView>
          <Pressable onPress={onClose} style={styles.pairButton} accessibilityRole="button" accessibilityLabel="Fertig">
            <Text style={styles.pairButtonText}>Fertig</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
