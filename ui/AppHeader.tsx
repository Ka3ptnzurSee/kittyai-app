// Sprint S8 Runde 2: Kopfzeile als eigene Komponente (unveraendert aus App.tsx
// verschoben — gleiche Stile, gleiche Texte, gleiche a11y-Angaben).
// S7: Kopfzeile wie ChatGPT — kein Logo, keine Guthaben-Zeile, Titel zentriert,
// rechts nur Neu (Stift) und "…" (Verbrauch, Vorlesen, Loeschen, Einstellungen).
import { Text, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";

export type AppHeaderProps = {
  /** Titel: Chat-Titel im Chat, sonst der App-Name. */
  titel: string;
  /** Ein Chat ist offen (und der Chats-Tab aktiv): Zurueck-Pfeil + zentrierter Titel. */
  imChat: boolean;
  /** Chats-Tab aktiv: Modellwahl + Auto-Modus als Unterzeile. */
  chatsTab: boolean;
  /** Beschriftung der Modellwahl (in App.tsx mit "?? FLASH" vorbelegt). */
  modellLabel: string;
  autoMode: boolean;
  onBack: () => void;
  onNewChat: () => void;
  onOpenModelMenu: () => void;
  onToggleAutoMode: () => void;
  onOpenMore: () => void;
};

export function AppHeader({
  titel,
  imChat,
  chatsTab,
  modellLabel,
  autoMode,
  onBack,
  onNewChat,
  onOpenModelMenu,
  onToggleAutoMode,
  onOpenMore,
}: AppHeaderProps) {
  return (
    <View style={styles.header}>
      {/* Gleiche Breite links wie rechts (2 Icons), damit der Titel wirklich mittig steht. */}
      <View style={styles.headerSide}>
        {imChat ? (
          <Pressable onPress={onBack} style={styles.headerIconBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück">
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.headerTitles}>
        <Text style={[styles.headerTitle, imChat ? styles.headerTitleCentered : null]} numberOfLines={1}>
          {titel}
        </Text>
        {/* S7: Modellwahl sitzt wie bei ChatGPT als kleine Unterzeile im Kopf,
            nicht in einer eigenen Leiste ueber dem Composer. */}
        {chatsTab ? (
          <View style={styles.headerSubRow}>
            <Pressable onPress={onOpenModelMenu} style={styles.modelBarChip} hitSlop={6} accessibilityRole="button" accessibilityLabel="Modell wählen">
              <Text style={styles.modelBarText} numberOfLines={1}>{modellLabel}</Text>
              <Ionicons name="chevron-down" size={11} color={colors.muted} />
            </Pressable>
            {/* Auto-Modus (wie Claude Codes auto mode): an = Werkzeuge laufen ohne
                Freigabe-Karten. Punkt + Farbe als Zustandsanzeige. */}
            <Pressable
              onPress={onToggleAutoMode}
              style={[styles.modelBarChip, autoMode && styles.autoModeChipOn]}
              hitSlop={6}
              accessibilityRole="switch"
              accessibilityState={{ checked: autoMode }}
              accessibilityLabel="Auto-Modus"
              accessibilityHint="Werkzeuge ohne Freigabe-Karten ausführen"
            >
              <View style={[styles.autoModeDot, autoMode && styles.autoModeDotOn]} />
              <Text style={[styles.modelBarText, autoMode && styles.autoModeTextOn]}>Auto</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <View style={styles.headerActions}>
        {imChat ? null : (
          <Pressable onPress={onNewChat} style={styles.headerIconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="Neuer Chat">
            <Ionicons name="create-outline" size={21} color={colors.text} />
          </Pressable>
        )}
        <Pressable onPress={onOpenMore} style={styles.headerIconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="Mehr Optionen">
          <Ionicons name="ellipsis-horizontal" size={21} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}
