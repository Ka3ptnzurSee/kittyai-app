// Kleine, eigenständige Anzeige-Bausteine der App-Shell (Sprint S8: unverändert
// aus App.tsx ausgelagert). Sie halten KEINEN App-Zustand und ticken selbst.
import { useEffect, useState } from "react";
import { ScrollView, Text, TextStyle, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { breakUnbreakable } from "../lib";
import { turnLabel } from "../lib/elapsed";
import { colors } from "../theme";
import { styles } from "../styles";

// Eigenständige Komponente: tickt jede Sekunde, OHNE den ganzen App-Baum neu zu rendern.
// Die Laufzeit kommt aus dem SERVER (turn-state.ageMs), nicht aus der Mount-Zeit:
// nach einem App-Neustart hing die Anzeige sonst wieder bei "0s" und ein seit 15 min
// laufender Turn sah wie ein frisch gestarteter, hängender aus (Befund 29.11.2026).
export function ElapsedLabel({ style, startedAt, waitMs, queued }: { style?: TextStyle; startedAt?: number; waitMs?: number; queued?: boolean }) {
  const base = startedAt && Number.isFinite(startedAt) && startedAt > 0 ? startedAt : 0;
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    setTick(0);
    const iv = setInterval(() => {
      setNow(Date.now());
      setTick((t) => t + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [base]);
  const sec = base ? Math.max(0, Math.floor((now - base) / 1000)) : tick;
  return (
    <Text style={style} numberOfLines={1}>
      {turnLabel(sec, Number(waitMs) || 0, !!queued)}
    </Text>
  );
}

// Fortschrittsbalken für die Kontext-Kompaktierung (Schätzung: ~120s Server-Timeout).
export function CompactionBar() {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(iv);
  }, []);
  // Schätzung basiert auf echter Messung: Kompaktierung dauert typisch 5–17s (Ausreißer ~37s).
  const EST = 20;
  const pct = Math.min(95, Math.round((sec / EST) * 100));
  const remaining = Math.max(0, EST - sec);
  return (
    <View style={styles.compactionWrap}>
      <View style={styles.compactionTrack}>
        <View style={[styles.compactionFill, { width: `${pct}%` }]} />
      </View>
      <Text style={styles.thinkingText} numberOfLines={1}>
        kompaktiere Kontext · {pct}% · noch ca. {remaining}s
      </Text>
    </View>
  );
}

// Denk-Text als aufklappbarer Block (Volllänge). Standardmäßig eingeklappt,
// damit die lange Reasoning-Ausgabe KEINE weiße Bubble/Layout-Loop erzeugt —
// der volle Text ist per Tap erreichbar.
export function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const trimmed = (text || "").trim();
  if (!trimmed) return null;
  return (
    <View style={styles.thinkingBlock}>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.thinkingHeader} hitSlop={6} accessibilityRole="button" accessibilityLabel={open ? "Denkprozess ausblenden" : "Denkprozess anzeigen"}>
        <Text style={styles.thinkingText} numberOfLines={1}>
          {open ? "Denkprozess ausblenden" : "Denkprozess anzeigen"}
        </Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
      </Pressable>
      {open ? (
        <ScrollView style={styles.thinkingScroll} nestedScrollEnabled>
          <Text style={styles.thinkingDetail}>{breakUnbreakable(trimmed, 120)}</Text>
        </ScrollView>
      ) : null}
    </View>
  );
}
