// Sprint S8 Runde 3: die Unterhaltung eines Chats als eigene Komponente.
//
// Genau die drei Teile, die zusammen den Chat-Bildschirm ausmachen:
// Nachrichtenliste (ui/ChatMessageList.tsx) · Baender (ui/ChatBanners.tsx) ·
// Composer (ui/Composer.tsx). Der Zustand bleibt vollstaendig in App.tsx und kommt
// als Props herein — hier gibt es keinen eigenen State, keine Effekte, keine Stile
// (alles aus styles.ts) und keinen Import aus App.tsx.
//
// Die Props sind aus den vorhandenen Typen der Teile zusammengesetzt, damit es keine
// zweite Liste derselben Felder gibt: `liste` = ChatMessageList ohne chatId und
// headerComponent (beides setzt diese Komponente), `eingabe` = Composer ohne chatId
// und readOnly (kommt aus `chat`).
import type { Chat } from "../lib/appTypes";
import { ChatMessageList, type ChatMessageListProps } from "./ChatMessageList";
import { Composer, type ComposerProps } from "./Composer";
import { ThinkingHeader, type ThinkingHeaderProps } from "./ThinkingHeader";
import { FolderSuggestionBanner, ReadOnlyBanner, type FolderSuggestionBannerProps } from "./ChatBanners";

export type ChatScreenProps = {
  /** Der offene Chat (Titel/Schreibrecht fuer den Nur-lesbar-Hinweis). */
  chat: Chat;
  /** Alles fuer die Nachrichtenliste ausser chatId + headerComponent. */
  liste: Omit<ChatMessageListProps, "chatId" | "headerComponent">;
  /** Denk-/Statusblock ueber der Liste. */
  denken: ThinkingHeaderProps;
  /** Ordner-Vorschlag (null = keiner) und der Chat, fuer den er gilt. */
  folderSuggestion: FolderSuggestionBannerProps["suggestion"];
  activeChatId: string | null;
  onAcceptFolderSuggestion: (chatId: string, folderId: string) => void;
  onDismissFolderSuggestion: () => void;
  /** Nur-lesbaren Verlauf forken (Kopie, die editierbar ist). */
  onFork: (chat: Chat) => void;
  /** Alles fuer den Composer ausser chatId und readOnly. */
  eingabe: Omit<ComposerProps, "chatId" | "readOnly">;
};

/** Chat-Bildschirm: Nachrichtenliste, Baender, Eingabe. */
export function ChatScreen({
  chat,
  liste,
  denken,
  folderSuggestion,
  activeChatId,
  onAcceptFolderSuggestion,
  onDismissFolderSuggestion,
  onFork,
  eingabe,
}: ChatScreenProps) {
  return (
    <>
      <ChatMessageList
        {...liste}
        chatId={chat.id}
        headerComponent={
          <ThinkingHeader
            busy={denken.busy}
            thinking={denken.thinking}
            showThinking={denken.showThinking}
            status={denken.status}
            listening={denken.listening}
            startedAt={denken.startedAt}
            waitMs={denken.waitMs}
            queued={denken.queued}
          />
        }
      />

      <FolderSuggestionBanner
        suggestion={folderSuggestion}
        activeChatId={activeChatId}
        onAccept={onAcceptFolderSuggestion}
        onDismiss={onDismissFolderSuggestion}
      />

      <ReadOnlyBanner chat={chat} onFork={onFork} />

      <Composer {...eingabe} chatId={activeChatId} readOnly={!!chat.readOnly} />
    </>
  );
}
