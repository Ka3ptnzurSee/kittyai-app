// Sprint S8 Runde 3: die Chat-/Ordner-Sheets der Shell an einer Stelle.
//
// Die Sheets selbst liegen in ChatSheets.tsx / FolderSheets.tsx; diese Datei ist nur
// die Verdrahtung (wer ist sichtbar, welche Werte, welche Rueckrufe) — der Zustand
// bleibt in App.tsx, hier kommt er als Props herein. Kein Import aus App.tsx,
// keine eigenen Stile (alles aus styles.ts), Texte und a11y-Angaben unveraendert.
import { ChatMenuSheet } from "./ChatSheets";
import { RenameChatModal, FolderModal, AssignFolderSheet } from "./FolderSheets";
import type { Chat, Folder } from "../lib/appTypes";

export type ChatFolderModal = { mode: "create" | "rename" | "edit"; folderId?: string; parentId?: string | null } | null;

export type ChatModalsProps = {
  /** Chat des offenen Aktions-Menues (lokal oder Server-Huelle) — null = geschlossen. */
  chatMenuChat: Chat | null;
  onCloseChatMenu: () => void;
  onMarkChat: (chatId: string, mark: "pinned" | "starred" | "archived", value: boolean) => void;
  /** Startet das Umbenennen: setzt Ziel-Chat und den aktuellen Titel. */
  onStartRename: (chatId: string, title: string) => void;
  /** Oeffnet "In Ordner verschieben" fuer diesen Chat. */
  onOpenAssignFolder: (chatId: string) => void;
  /** Loescht den Chat (fremde/readOnly Verlaeufe gehen ueber den Server-Pfad). */
  onDeleteChat: (chat: Chat) => void;

  renameVisible: boolean;
  renameValue: string;
  onChangeRename: (value: string) => void;
  onCloseRename: () => void;
  onSaveRename: () => void;

  folderModal: ChatFolderModal;
  folderName: string;
  folderDescription: string;
  onChangeFolderName: (value: string) => void;
  onChangeFolderDescription: (value: string) => void;
  onCloseFolder: () => void;
  onSaveFolder: () => void;
  onCreateChildFolder: () => void;
  onDeleteFolder: () => void;

  assignChatId: string | null;
  folders: Folder[];
  onCloseAssignFolder: () => void;
  onAssignFolder: (chatId: string, folderId: string | null) => void;
};

/** Alle Sheets rund um einen Chat: Aktions-Menue, Umbenennen, Ordner, Ordner-Zuordnung. */
export function ChatModals({
  chatMenuChat,
  onCloseChatMenu,
  onMarkChat,
  onStartRename,
  onOpenAssignFolder,
  onDeleteChat,
  renameVisible,
  renameValue,
  onChangeRename,
  onCloseRename,
  onSaveRename,
  folderModal,
  folderName,
  folderDescription,
  onChangeFolderName,
  onChangeFolderDescription,
  onCloseFolder,
  onSaveFolder,
  onCreateChildFolder,
  onDeleteFolder,
  assignChatId,
  folders,
  onCloseAssignFolder,
  onAssignFolder,
}: ChatModalsProps) {
  return (
    <>
      {/* S7: Aktions-Menü einer Chat-Zeile (Anheften, Stern, Archiv, Umbenennen, Ordner, Löschen) */}
      <ChatMenuSheet
        chat={chatMenuChat}
        onClose={onCloseChatMenu}
        onMark={onMarkChat}
        onRename={onStartRename}
        onAssignFolder={onOpenAssignFolder}
        onDelete={onDeleteChat}
      />

      {/* Chat umbenennen */}
      <RenameChatModal
        visible={renameVisible}
        value={renameValue}
        onChange={onChangeRename}
        onClose={onCloseRename}
        onSave={onSaveRename}
      />

      {/* Ordner anlegen/bearbeiten */}
      <FolderModal
        modal={folderModal}
        name={folderName}
        description={folderDescription}
        onChangeName={onChangeFolderName}
        onChangeDescription={onChangeFolderDescription}
        onClose={onCloseFolder}
        onSave={onSaveFolder}
        onCreateChild={onCreateChildFolder}
        onDelete={onDeleteFolder}
      />

      {/* Chat einem Ordner zuordnen */}
      <AssignFolderSheet
        chatId={assignChatId}
        folders={folders}
        onClose={onCloseAssignFolder}
        onAssign={onAssignFolder}
      />
    </>
  );
}
