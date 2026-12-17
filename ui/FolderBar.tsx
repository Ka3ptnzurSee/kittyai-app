// Ordner-Leiste über der Chatliste (Sprint S8: unverändert aus App.tsx ausgelagert).
import { ScrollView, Text, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import type { Folder } from "../lib/appTypes";

export function FolderBar({
  folders,
  folderFilter,
  onSelect,
  onOpenFolderModal,
}: {
  folders: Folder[];
  folderFilter: string | null;
  onSelect: (folderId: string | null) => void;
  onOpenFolderModal: (mode: "create" | "edit", folderId?: string) => void;
}) {
  if (folders.length === 0) {
    return (
      <View style={styles.foldersBar}>
        <Pressable onPress={() => onOpenFolderModal("create")} style={styles.folderChip} accessibilityRole="button" accessibilityLabel="Neuer Ordner">
          <Ionicons name="folder-open-outline" size={14} color={colors.accent} />
          <Text style={styles.folderChipText}>Ordner anlegen</Text>
        </Pressable>
      </View>
    );
  }
  const ordered = [...folders].sort((a, b) => a.order - b.order);
  return (
    <View style={styles.foldersBar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.foldersBarContent}>
        <Pressable onPress={() => onSelect(null)} style={[styles.folderChip, folderFilter === null && styles.folderChipActive]} accessibilityRole="button" accessibilityLabel="Ordner-Filter aufheben">
          <Text style={[styles.folderChipText, folderFilter === null && styles.folderChipTextActive]}>Alle</Text>
        </Pressable>
        {ordered.map((f) => (
          <Pressable key={f.id} onPress={() => onSelect(folderFilter === f.id ? null : f.id)} onLongPress={() => onOpenFolderModal("edit", f.id)} style={[styles.folderChip, folderFilter === f.id && styles.folderChipActive]} accessibilityRole="button" accessibilityLabel={`Ordner ${f.name}`} accessibilityState={{ selected: folderFilter === f.id }}>
            <Text style={[styles.folderChipText, folderFilter === f.id && styles.folderChipTextActive]}>{f.parentId ? "↳ " : ""}{f.name}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => onOpenFolderModal("create")} style={styles.folderChip} accessibilityRole="button" accessibilityLabel="Neu">
          <Ionicons name="add" size={14} color={colors.accent} />
          <Text style={styles.folderChipText}>Ordner</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
