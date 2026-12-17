/**
 * ui/SettingsSheet.tsx — persoenliche Einstellungen (Sprint S4, 17.12.2026).
 *
 * Laedt GET /api/settings, schaltet einzelne Werte per PATCH /api/settings um.
 * Bewusst nur die Schluessel, die KittyAI wirklich benutzt (siehe
 * server/routes/settings.js SETTINGS_DEFAULTS) — keine toten Regler.
 */
import React, { useEffect, useRef, useState } from "react";
import { Modal, Platform, ScrollView, Switch, Text, View } from "react-native";
import { Ionicons } from "../icons";
import { colors } from "../theme";
import { styles } from "../styles";
import { normalizeSettings, type KittySettings } from "../lib";
import Constants from "expo-constants";
import { Pressable } from "../components";
import { ProjectsSection } from "./ProjectsSection";


const BOOL_KEYS = ["showActivity", "showThinking", "memoryEnabled", "compactAuto"] as const;
const TOGGLES: { key: (typeof BOOL_KEYS)[number]; label: string; hint: string }[] = [
  { key: "showActivity", label: "Werkzeug-Schritte anzeigen", hint: "Karten mit Tool-Aufrufen unter der Antwort" },
  { key: "showThinking", label: "Denk-Block anzeigen", hint: "„Ns nachgedacht“ — Laufzeit des Modells" },
  { key: "memoryEnabled", label: "Persönliches Gedächtnis", hint: "Gespeichertes Wissen in Antworten einbeziehen" },
  { key: "compactAuto", label: "Lange Verläufe automatisch verdichten", hint: "Fasst alte Nachrichten zusammen statt sie zu löschen" },
];

export function SettingsSheet({
  visible,
  onClose,
  serverUrl,
  authHeaders,
  chatId,
  onSettings,
}: {
  visible: boolean;
  onClose: () => void;
  serverUrl: string;
  authHeaders: () => Record<string, string>;
  chatId?: string | null;
  /** Meldet den neuen Stand an die App (Anzeige-Toggles wirken sofort). */
  onSettings?: (settings: KittySettings) => void;
}) {
  const [settings, setSettings] = useState<KittySettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const onSettingsRef = useRef(onSettings);
  useEffect(() => { onSettingsRef.current = onSettings; }, [onSettings]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setError("");
    const base = serverUrl.replace(/\/+$/, "");
    fetch(`${base}/api/settings`, { headers: authHeaders(), signal: AbortSignal.timeout(10000) })
      .then(async (r) => (r.ok ? { ok: true as const, body: await r.json() } : { ok: false as const, status: r.status }))
      .then((res) => {
        if (!alive) return;
        if (!res.ok) { setError(`Einstellungen nicht ladbar (HTTP ${res.status})`); return; }
        const safe = normalizeSettings((res.body as any)?.settings);
        if (!safe) { setError("Einstellungen nicht ladbar (Antwort unbrauchbar)"); return; }
        setSettings(safe);
        onSettingsRef.current?.(safe);
      })
      .catch((e) => { if (alive) setError(`Einstellungen nicht ladbar (${e instanceof Error ? e.message : "Netz"})`); });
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
      setError("");
      setSettings(safe);
      onSettingsRef.current?.(safe);
    } catch (e) {
      setSettings(before); // nicht anzeigen, was der Server nicht kennt
      setError(`Speichern fehlgeschlagen (${e instanceof Error ? e.message : "Netz"}) — Wert zurückgenommen`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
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
