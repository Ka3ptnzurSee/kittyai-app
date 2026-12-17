// Ordner-/Umbenennen-Dialoge der App-Shell (Sprint S8: unverändert aus App.tsx
// ausgelagert). Darstellung + lokale Eingabefelder kommen als Props.
import { Modal, Text, TextInput, View } from "react-native";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import { MAX_TITLE_CHARS, MAX_FOLDER_NAME_CHARS, MAX_FOLDER_DESC_CHARS } from "../lib/appConst";
import type { Folder } from "../lib/appTypes";

/** „Chat umbenennen“ — Titel manuell setzen (max. 22 Zeichen). */
export function RenameChatModal({
  visible,
  value,
  onChange,
  onClose,
  onSave,
}: {
  visible: boolean;
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Chat umbenennen</Text>
          <TextInput
            style={styles.urlInput}
            value={value}
            onChangeText={onChange}
            placeholder="Name (max. 22 Zeichen)"
            placeholderTextColor={colors.muted}
            autoFocus
            maxLength={MAX_TITLE_CHARS}
          />
          <View style={styles.modalButtons}>
            <Pressable onPress={onClose} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Abbrechen"><Text style={styles.modalCancelText}>Abbrechen</Text></Pressable>
            <Pressable onPress={onSave} style={styles.modalSave} accessibilityRole="button" accessibilityLabel="Speichern"><Text style={styles.modalSaveText}>Speichern</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Zustand der Ordner-Dialoge (null = geschlossen) — App.tsx haelt ihn, hier ist die Form definiert. */
export type FolderModalState = { mode: "create" | "rename" | "edit"; folderId?: string; parentId?: string | null } | null;

/** Ordner anlegen/bearbeiten (Name + Beschreibung für die KI-Zuordnung). */
export function FolderModal({
  modal,
  name,
  description,
  onChangeName,
  onChangeDescription,
  onClose,
  onSave,
  onCreateChild,
  onDelete,
}: {
  modal: FolderModalState;
  name: string;
  description: string;
  onChangeName: (value: string) => void;
  onChangeDescription: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
  onCreateChild: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal visible={!!modal} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{modal?.mode === "create" ? (modal.parentId ? "Unterordner anlegen" : "Ordner anlegen") : "Ordner bearbeiten"}</Text>
          <TextInput
            style={styles.urlInput}
            value={name}
            onChangeText={onChangeName}
            placeholder="Name (max. 40 Zeichen)"
            placeholderTextColor={colors.muted}
            maxLength={MAX_FOLDER_NAME_CHARS}
          />
          <TextInput
            style={styles.urlInput}
            value={description}
            onChangeText={onChangeDescription}
            placeholder="Beschreibung (für die KI-Zuordnung)"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={MAX_FOLDER_DESC_CHARS}
          />
          <View style={styles.modalButtons}>
            {modal?.mode === "edit" ? (
              <>
                <Pressable onPress={onCreateChild} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Unterordner anlegen">
                  <Text style={styles.folderSubBtn}>↳ Unterordner</Text>
                </Pressable>
                <Pressable onPress={onDelete} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Löschen">
                  <Text style={styles.modalCancelText}>Löschen</Text>
                </Pressable>
              </>
            ) : null}
            <Pressable onPress={onClose} style={styles.modalCancel} accessibilityRole="button" accessibilityLabel="Abbrechen"><Text style={styles.modalCancelText}>Abbrechen</Text></Pressable>
            <Pressable onPress={onSave} style={styles.modalSave} accessibilityRole="button" accessibilityLabel="Speichern"><Text style={styles.modalSaveText}>Speichern</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Chat einem Ordner zuordnen (oder „Kein Ordner“). */
export function AssignFolderSheet({
  chatId,
  folders,
  onClose,
  onAssign,
}: {
  chatId: string | null;
  folders: Folder[];
  onClose: () => void;
  onAssign: (chatId: string, folderId: string | null) => void;
}) {
  return (
    <Modal visible={!!chatId} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Ordner-Menü schließen">
        <Pressable style={styles.attachSheet} onPress={() => {}} accessibilityElementsHidden>
          <View style={styles.attachSheetHandle} />
          <Text style={styles.attachSheetTitle}>In Ordner verschieben</Text>
          <Pressable onPress={() => { if (chatId) onAssign(chatId, null); }} style={styles.modelMenuItem} accessibilityRole="button" accessibilityLabel="Aus Ordner entfernen">
            <Text style={styles.modelMenuItemText}>Kein Ordner</Text>
          </Pressable>
          {folders.map((f) => (
            <Pressable key={f.id} onPress={() => { if (chatId) onAssign(chatId, f.id); }} style={styles.modelMenuItem} accessibilityRole="button" accessibilityLabel={`In Ordner ${f.name} verschieben`}>
              <Text style={styles.modelMenuItemText}>{f.name}</Text>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
