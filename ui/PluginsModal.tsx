// S11 (18.12.2026): Plugins & Connectoren sind von der Tab-Leiste in die
// Einstellungen gewandert. Dieses Blatt haelt nur Rahmen (Modal, Titel,
// Schliessen) — der Inhalt (ui/PluginsTabView.tsx) kommt als children herein,
// damit App.tsx weiterhin der einzige Ort mit Zustand und Datenladung bleibt.
import type { ReactNode } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { Ionicons } from "../icons";
import { colors } from "../theme";
import { styles } from "../styles";

export function PluginsModal({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.headerIconBtn} accessibilityRole="button" accessibilityLabel="Plugins schließen">
            <Ionicons name="close" size={22} color={colors.text} />
          </Pressable>
          <Text style={styles.headerTitleCentered} numberOfLines={1}>Plugins &amp; Connectoren</Text>
          <View style={styles.headerSide} />
        </View>
        {children}
      </View>
    </Modal>
  );
}
