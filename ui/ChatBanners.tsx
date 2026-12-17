// Sprint S8 Runde 2: zwei Baender ueber dem Composer — Ordner-Vorschlag und
// Nur-lesbar-Hinweis (unveraendert aus App.tsx verschoben).
import { Text, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import type { Chat } from "../lib/appTypes";

export type FolderSuggestionBannerProps = {
  suggestion: { chatId: string; folderId: string; name: string } | null;
  activeChatId: string | null;
  onAccept: (chatId: string, folderId: string) => void;
  onDismiss: () => void;
};

export function FolderSuggestionBanner({ suggestion, activeChatId, onAccept, onDismiss }: FolderSuggestionBannerProps) {
  if (!suggestion || suggestion.chatId !== activeChatId) return null;
  return (
    <View style={styles.folderSuggestion}>
      <Ionicons name="folder-open-outline" size={16} color={colors.accent} />
      <Text style={styles.folderSuggestionText} numberOfLines={1}>In Ordner „{suggestion.name}“ verschieben?</Text>
      <Pressable onPress={() => onAccept(suggestion.chatId, suggestion.folderId)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Vorschlag annehmen">
        <Text style={styles.folderSuggestionYes}>Ja</Text>
      </Pressable>
      <Pressable onPress={onDismiss} hitSlop={8} accessibilityRole="button" accessibilityLabel="Schließen">
        <Ionicons name="close" size={16} color={colors.muted} />
      </Pressable>
    </View>
  );
}

export type ReadOnlyBannerProps = {
  chat: Chat;
  onFork: (chat: Chat) => void;
};

export function ReadOnlyBanner({ chat, onFork }: ReadOnlyBannerProps) {
  if (!chat.readOnly) return null;
  return (
    <View style={styles.readOnlyBar}>
      <Ionicons name="lock-closed-outline" size={14} color={colors.muted} />
      <Text style={styles.readOnlyText} numberOfLines={2}>
        {chat.source === "terminal"
          ? "Terminal-Verlauf — hier nur lesbar. Weiterschreiben im Terminal (pi --resume)."
          : "WhatsApp-Verlauf — Antworten laufen über WhatsApp."}
      </Text>
      <Pressable onPress={() => onFork(chat)} hitSlop={8} style={styles.readOnlyBtn} accessibilityRole="button" accessibilityLabel="Als eigenen Chat fortsetzen">
        <Text style={styles.readOnlyBtnText}>Übernehmen</Text>
      </Pressable>
    </View>
  );
}
