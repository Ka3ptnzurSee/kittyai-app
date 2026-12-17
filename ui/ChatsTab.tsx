// Sprint S8 Runde 3: der Chats-Tab — Liste, offener Chat und das breite Zwei-Spalten-Layout.
//
// Vorher stand diese Entscheidung als verschachtelter Ternaer in App.tsx
// (`breit ? Split : activeChat ? Chat : Liste`). Sie haengt nur an der Breite und
// gehoert deshalb hierher: Breakpoint und Listenbreite kommen aus ./lib (dort
// getestet), die beiden Ansichten werden als fertige Elemente hereingereicht.
// Kein eigener State, keine Stile (alles aus styles.ts), kein Import aus App.tsx.
import type { ReactElement } from "react";
import { Text, View } from "react-native";
import { Ionicons } from "../icons";
import { colors } from "../theme";
import { styles } from "../styles";
import { istBreitLayout, splitListenBreite } from "../lib";
import type { Chat } from "../lib/appTypes";

export type ChatsTabProps = {
  /** Fensterbreite (aus useWindowDimensions in App.tsx). */
  width: number;
  /** Der offene Chat (null = Liste allein). */
  activeChat: Chat | null;
  /** Zeichnet die Unterhaltung eines Chats (ui/ChatScreen.tsx in App.tsx verdrahtet). */
  renderChat: (chat: Chat) => ReactElement;
  /** Die fertige Chatliste (ui/ChatList.tsx in App.tsx verdrahtet). */
  liste: ReactElement;
};

/** Chats-Tab: schmal entweder Liste oder Chat, ab dem Breakpoint beides nebeneinander. */
export function ChatsTab({ width, activeChat, renderChat, liste }: ChatsTabProps) {
  if (!istBreitLayout(width)) {
    return activeChat ? renderChat(activeChat) : liste;
  }
  // Zwei Spalten: links bleibt die Liste sichtbar, rechts der offene Chat.
  return (
    <View style={styles.splitRow}>
      <View style={[styles.splitListe, { width: splitListenBreite(width) }]}>{liste}</View>
      <View style={styles.splitChat}>
        {activeChat ? (
          renderChat(activeChat)
        ) : (
          <View style={styles.splitLeer}>
            <Ionicons name="chatbubbles-outline" size={30} color={colors.muted} />
            <Text style={styles.splitLeerText}>Chat links auswählen</Text>
          </View>
        )}
      </View>
    </View>
  );
}
