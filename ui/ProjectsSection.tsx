/**
 * ui/ProjectsSection.tsx — Projekte mit eigenen Anweisungen (Sprint S5b, 17.12.2026).
 *
 * Gegenstueck zu server/routes/projects.js:
 *   GET/POST  /api/projects                 → Liste + anlegen
 *   PATCH/DELETE /api/projects/:id          → aendern / loeschen
 *   PATCH /api/chats/:chatId/project        → Chat einem Projekt zuordnen
 *
 * Bewusst schlicht: Liste, Formular (Name, Anweisungen, Ordner), Zuordnung fuer
 * den gerade offenen Chat. Kein eigenes Fenster, damit die Apple-Optik des
 * Einstellungsblatts bleibt.
 */
import React, { useEffect, useRef, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { Ionicons } from "../icons";
import { colors } from "../theme";
import { styles } from "../styles";
import { Pressable } from "../components";

export type KittyProject = {
  id: string;
  name: string;
  instructions: string;
  cwd: string;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export function ProjectsSection({
  serverUrl,
  authHeaders,
  chatId,
}: {
  serverUrl: string;
  authHeaders: () => Record<string, string>;
  chatId?: string | null;
}) {
  const base = serverUrl.replace(/\/+$/, "");
  const [projects, setProjects] = useState<KittyProject[]>([]);
  const [chatProjects, setChatProjects] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [instr, setInstr] = useState("");
  const [cwd, setCwd] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mutatedRef = useRef(false); // lokale Aenderung vor spaetem GET-Ergebnis

  // Einheitlicher Fetch mit 10-s-Zeitlimit und Serverfehlertext (statt roher URL).
  async function api(path: string, init?: RequestInit): Promise<any> {
    const res = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(10000) });
    let body: any = null;
    try { body = await res.json(); } catch { /* kein JSON */ }
    if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
    return body;
  }

  useEffect(() => {
    let alive = true;
    let ctrl: AbortController | null = typeof AbortController !== "undefined" ? new AbortController() : null;
    setError("");
    mutatedRef.current = false;
    fetch(`${base}/api/projects`, { headers: authHeaders(), signal: ctrl ? ctrl.signal : undefined })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: any) => {
        if (!alive || mutatedRef.current) return;
        setProjects(Array.isArray(d?.projects) ? d.projects : []);
        setChatProjects(d?.chatProjects && typeof d.chatProjects === "object" ? d.chatProjects : {});
        setLoaded(true);
      })
      .catch(() => { if (alive && !mutatedRef.current) { setError("Projekte nicht ladbar (Netz oder Server)"); setLoaded(true); } });
    return () => { alive = false; if (ctrl) ctrl.abort(); };
  }, [base, authHeaders]);

  function resetForm() {
    setEditId(null); setName(""); setInstr(""); setCwd("");
  }

  function startEdit(p: KittyProject) {
    setEditId(p.id); setName(p.name); setInstr(p.instructions || ""); setCwd(p.cwd || "");
  }

  async function save() {
    if (busyRef.current) return;
    const n = name.trim();
    if (!n) { setError("Name fehlt"); return; }
    const dir = cwd.trim();
    // Arbeitsordner nur als absoluter /opt-Pfad ohne ".." (sonst Server-Fehler oder falscher Ordner).
    if (dir && (!/^\/opt\/[A-Za-z0-9._\/-]+$/.test(dir) || dir.split("/").includes(".."))) {
      setError("Arbeitsordner muss unter /opt/ liegen (z. B. /opt/kitty)");
      return;
    }
    busyRef.current = true; setBusy(true); setError("");
    try {
      const body = { name: n, instructions: instr, cwd: dir };
      const d: any = await api(editId ? `/api/projects/${encodeURIComponent(editId)}` : "/api/projects", {
        method: editId ? "PATCH" : "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      mutatedRef.current = true;
      const p: KittyProject | undefined = d?.project;
      if (p) {
        setProjects((list) => (editId ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]));
      }
      resetForm();
    } catch (e: any) {
      setError(`Speichern fehlgeschlagen (${e?.message || "Netz"})`);
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }

  function confirmRemove(p: KittyProject) {
    if (busyRef.current) return;
    Alert.alert("Projekt löschen?", `${p.name} wird gelöscht, Zuordnungen der Chats entfallen.`, [
      { text: "Abbrechen", style: "cancel" },
      { text: "Löschen", style: "destructive", onPress: () => void remove(p) },
    ]);
  }

  async function remove(p: KittyProject) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      await api(`/api/projects/${encodeURIComponent(p.id)}`, { method: "DELETE", headers: authHeaders() });
      mutatedRef.current = true;
      setProjects((list) => list.filter((x) => x.id !== p.id));
      setChatProjects((m) => {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(m)) if (v !== p.id) next[k] = v;
        return next;
      });
      if (editId === p.id) resetForm();
    } catch (e: any) {
      setError(`Löschen fehlgeschlagen (${e?.message || "Netz"})`);
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }

  async function assign(projectId: string | null) {
    if (busyRef.current || !chatId) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      await api(`/api/chats/${encodeURIComponent(chatId)}/project`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: projectId || "" }),
      });
      mutatedRef.current = true;
      setChatProjects((m) => {
        const next = { ...m };
        if (projectId) next[chatId] = projectId; else delete next[chatId];
        return next;
      });
    } catch (e: any) {
      setError(`Zuordnung fehlgeschlagen (${e?.message || "Netz"})`);
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }

  const activeForChat = chatId ? chatProjects[chatId] || "" : "";

  return (
    <View>
      <View style={styles.settingRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.settingLabel}>Projekte</Text>
          <Text style={styles.settingHint}>Eigene Anweisungen je Arbeitsbereich — gehen in jeden Chat dieses Projekts</Text>
        </View>
      </View>
      {error ? <Text style={styles.pairError}>{error}</Text> : null}
      {!loaded ? <Text style={styles.settingHint}>Lädt …</Text> : null}
      {loaded && projects.length === 0 ? (
        <Text style={styles.settingHint}>Noch kein Projekt angelegt.</Text>
      ) : null}

      {projects.map((p) => {
        const active = activeForChat === p.id;
        return (
          <View key={p.id} style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.settingLabel}>{p.name}</Text>
              <Text style={styles.settingHint} numberOfLines={2}>
                {p.instructions ? p.instructions : "ohne Anweisungen"}
              </Text>
            </View>
            {chatId ? (
              <Pressable
                onPress={() => void assign(active ? null : p.id)}
                style={[styles.srcFilterChip, active && styles.srcFilterChipActive]}
                accessibilityRole="button"
                accessibilityLabel={`Chat mit Projekt ${p.name} verbinden`}
                accessibilityState={{ selected: active, disabled: busy }}
              >
                <Text style={[styles.srcFilterText, active && styles.srcFilterTextActive]}>
                  {active ? "zugeordnet" : "zuordnen"}
                </Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => startEdit(p)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Projekt ${p.name} bearbeiten`} accessibilityState={{ disabled: busy }}>
              <Ionicons name="create-outline" size={18} color={colors.muted} />
            </Pressable>
            <Pressable onPress={() => confirmRemove(p)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Projekt ${p.name} löschen`} accessibilityState={{ disabled: busy }}>
              <Ionicons name="trash-outline" size={18} color={colors.muted} />
            </Pressable>
          </View>
        );
      })}

      <View style={{ paddingVertical: 10, gap: 8 }}>
        <Text style={styles.settingLabel}>{editId ? "Projekt ändern" : "Neues Projekt"}</Text>
        <TextInput
          style={styles.pairInput}
          value={name}
          onChangeText={setName}
          accessibilityLabel="Projektname"
          placeholder="Name (z. B. Küche)"
          placeholderTextColor={colors.muted}
          maxLength={80}
        />
        <TextInput
          style={[styles.pairInput, { minHeight: 72, textAlignVertical: "top" }]}
          value={instr}
          onChangeText={setInstr}
          accessibilityLabel="Projekt-Anweisungen"
          placeholder="Anweisungen (z. B. Immer Preise mit Datum nennen)"
          placeholderTextColor={colors.muted}
          multiline
          maxLength={8000}
        />
        <TextInput
          style={styles.pairInput}
          value={cwd}
          onChangeText={setCwd}
          accessibilityLabel="Arbeitsordner"
          placeholder="Arbeitsordner (optional, /opt/…)"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={400}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable onPress={() => void save()} style={styles.pairButton} accessibilityRole="button" accessibilityLabel={editId ? "Projekt speichern" : "Projekt anlegen"} accessibilityState={{ disabled: busy, busy }}>
            <Text style={styles.pairButtonText}>{editId ? "Speichern" : "Anlegen"}</Text>
          </Pressable>
          {editId ? (
            <Pressable onPress={resetForm} style={styles.pairButton} accessibilityRole="button" accessibilityLabel="Bearbeiten abbrechen">
              <Text style={styles.pairButtonText}>Abbrechen</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}
