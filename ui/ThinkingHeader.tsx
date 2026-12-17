// Sprint S8 Runde 2: Denk-/Statusblock unter der letzten Nachricht
// (unveraendert aus App.tsx verschoben). Kein eigener Zustand — alle Werte kommen
// als Props; getickt wird nur in ElapsedLabel/ShimmerText.
import { ActivityIndicator, View } from "react-native";
import { RotatingShimmerText, ShimmerText } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import { ElapsedLabel, CompactionBar, ThinkingBlock } from "./InfoBlocks";

export type ThinkingHeaderProps = {
  /** Ein Turn laeuft in DIESEM Chat. */
  busy: boolean;
  /** Denktext (Reasoning) des laufenden Turns. */
  thinking: string;
  /** Einstellung showThinking: Denktext statt Spinner zeigen. */
  showThinking: boolean;
  /** Statustext des Servers ("kompaktiere Kontext …", "pi denkt …", …). */
  status: string;
  /** Diktat laeuft (dann "höre zu …", wenn kein Status vorliegt). */
  listening: boolean;
  /** Echte Turn-Startzeit vom Server (0 = unbekannt). */
  startedAt: number;
  /** Wartezeit auf einen freien Engine-Slot (ms). */
  waitMs: number;
  /** Turn wartet noch auf einen Slot. */
  queued: boolean;
};

export function ThinkingHeader({ busy, thinking, showThinking, status, listening, startedAt, waitMs, queued }: ThinkingHeaderProps) {
  if (!busy) return null;
  if (thinking && showThinking) return <ThinkingBlock text={thinking} />;
  return (
    <View style={styles.thinking}>
      <ActivityIndicator color={colors.accent} size="small" />
      {status.startsWith("kompaktiere Kontext") ? (
        <CompactionBar />
      ) : status === "pi denkt …" ? (
        // Standard-Denkphase (lange Prefill-/Reasoning-Stille bei den
        // Goeran-Modellen): tickende Sekunden statt statischem Text, damit
        // klar ist, dass die App lebt und NICHT die Verbindung abgebrochen ist.
        <ElapsedLabel style={styles.thinkingText} startedAt={startedAt} waitMs={waitMs} queued={queued} />
      ) : status ? (
        <RotatingShimmerText messages={[status]} intervalMs={2000} style={styles.thinkingText} />
      ) : listening ? (
        <ShimmerText style={styles.thinkingText} durationMs={1400}>höre zu …</ShimmerText>
      ) : (
        <ElapsedLabel style={styles.thinkingText} startedAt={startedAt} waitMs={waitMs} queued={queued} />
      )}
    </View>
  );
}
