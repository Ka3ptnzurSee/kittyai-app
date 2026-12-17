// Sprint S8 Runde 2: Chatzeile als eigene Komponente (unveraendert aus App.tsx
// verschoben — gleiche Stile, gleiche Texte, gleiche a11y-Angaben).
// S7: Zeile wie in ChatGPTs Sidebar — nur Titel und eine gedaempfte Zeile,
// Herkunft als kurzes Kuerzel, Aktionen erst ueber das "…"-Menue (kein Knopf-Feld).
import { Text, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import { relativeTime } from "../lib";
import type { Chat } from "../lib/appTypes";

export type ChatRowProps = {
  /** Chat der Zeile (defensiv: ohne `messages` bleibt die Zeile lesbar). */
  item: Chat;
  isActive: boolean;
  isBusy: boolean;
  /** Nur showTimestamps wird gebraucht (Zeit in der Metazeile). */
  uiSettings: { showTimestamps: boolean };
  onOpen: (id: string) => void;
  onOpenMenu: (id: string) => void;
};

export function ChatRow({ item, isActive, isBusy, uiSettings, onOpen, onOpenMenu }: ChatRowProps) {
  // Defensiv: ein Chat ohne `messages` (z. B. halb geschriebener Speicherstand oder
  // ein Server-Chat, den eine ältere Version angelegt hat) darf die ganze Liste
  // nicht abschießen — genau das war der Verdacht für „alle Chats stürzen ab“.
  const msgs = Array.isArray(item.messages) ? item.messages : [];
  const last = msgs[msgs.length - 1];
  const preview = last
    ? String(last.text || "").replace(/\n/g, " ").slice(0, 80)
    : item.preview
      ? item.preview.replace(/\n/g, " ").slice(0, 80)
      : item.remote
        ? "Verlauf vom Server"
        : "Neue Unterhaltung";
  const srcText = item.source === "whatsapp" ? "WhatsApp" : item.source === "terminal" ? "Terminal" : item.remote ? "Server" : "";
  return (
    <Pressable
      onPress={() => onOpen(item.id)}
      onLongPress={() => onOpenMenu(item.id)}
      accessibilityLabel={`${item.title || "Chat"}${srcText ? `, ${srcText}` : ""}`}
      accessibilityHint={item.readOnly ? "Nur lesbar" : "Öffnet den Verlauf; lange drücken für Anheften, Stern, Archiv, Umbenennen und Löschen"}
      selected={isActive}
      style={[styles.chatRow, isActive && styles.chatRowActive]}
    >
      <View style={styles.chatRowMain}>
        <Text style={[styles.chatRowTitle, isBusy && { color: colors.accent }]} numberOfLines={2} ellipsizeMode="tail">
          {item.title || "Chat"}
        </Text>
        {/* Metazeile: Quelle + relative Zeit (auch ohne langen Titel unterscheidbar).
            Zeit nur, wenn die Einstellung showTimestamps sie erlaubt. */}
        <Text style={styles.chatRowMeta} numberOfLines={1} ellipsizeMode="tail">
          {`${srcText || "App"}${uiSettings.showTimestamps && item.updatedAt > 0 ? ` · ${relativeTime(item.updatedAt)}` : ""}`}
        </Text>
        <Text style={styles.chatRowPreview} numberOfLines={1} ellipsizeMode="tail">
          {preview}
        </Text>
      </View>
      <Pressable
        onPress={() => onOpenMenu(item.id)}
        hitSlop={10}
        style={styles.chatRowMore}
        accessibilityRole="button"
        accessibilityLabel={`Optionen für ${item.title || "Chat"}`}
      >
        <Ionicons name="ellipsis-vertical" size={15} color={colors.muted} />
      </Pressable>
    </Pressable>
  );
}
