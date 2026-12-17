// Sprint S8 Runde 2: Chatliste inkl. Suchfeld, Filterleisten und leerem Zustand
// (unveraendert aus App.tsx verschoben — gleiche Stile, gleiche Texte, gleiche a11y-Angaben).
// Suchfeld: lokal filtert sofort, die Server-Suche laeuft 300 ms danach (SearchField).
import { FlatList, ScrollView, Text, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable, SearchField } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import { SichererBlock } from "../SichererBlock";
import { FolderBar } from "./FolderBar";
import { ChatRow } from "./ChatRow";
import type { Chat, Folder } from "../lib/appTypes";
import type { ChatSourceFilter } from "../lib";

export type ChatListProps = {
  /** Ein Update liegt bereit (expo-updates) — Balken oben. */
  updateReady: boolean;
  onReloadUpdate: () => void;
  chatSearch: string;
  onChangeChatSearch: (v: string) => void;
  /** Debouncter Wert (300 ms) fuer die Server-Suche. */
  onDebouncedSearch: (v: string) => void;
  serverSucheLaeuft: boolean;
  /** Treffer der lokalen Liste (fuer die Trefferzeile). */
  trefferAnzahl: number;
  serverTrefferAnzahl: number;
  folders: Folder[];
  folderFilter: string | null;
  onSelectFolder: (id: string | null) => void;
  onOpenFolderModal: (mode: "create" | "edit", folderId?: string) => void;
  chatFilter: ChatSourceFilter;
  /** Auswahl durch den Nutzer (setzt auch das "nicht automatisch zuruecksetzen"-Flag). */
  onPickFilter: (k: ChatSourceFilter) => void;
  sourceCounts: Record<string, number>;
  onSyncServerChats: () => void;
  archivAnzeigen: boolean;
  onToggleArchiv: () => void;
  archivAnzahl: number;
  showTurnToolLines: boolean;
  onToggleTurnToolLines: () => void;
  projects: { id: string; name: string }[];
  projectFilter: string;
  onSelectProject: (id: string) => void;
  projectCounts: Record<string, number>;
  onOpenSettings: () => void;
  /** Fertig sortierte Liste (angeheftet, Stern, Rest nach Zeit). */
  data: Chat[];
  firstPinnedId: string | null;
  firstStarredId: string | null;
  activeChatId: string | null;
  busyChatIds: Set<string>;
  uiSettings: { showTimestamps: boolean };
  onOpenChat: (id: string) => void;
  onOpenChatMenu: (id: string) => void;
  /** Vorschlag im leeren Zustand: neuer Chat mit diesem Text im Eingabefeld. */
  onSuggestion: (text: string) => void;
};

export function ChatList({
  updateReady,
  onReloadUpdate,
  chatSearch,
  onChangeChatSearch,
  onDebouncedSearch,
  serverSucheLaeuft,
  trefferAnzahl,
  serverTrefferAnzahl,
  folders,
  folderFilter,
  onSelectFolder,
  onOpenFolderModal,
  chatFilter,
  onPickFilter,
  sourceCounts,
  onSyncServerChats,
  archivAnzeigen,
  onToggleArchiv,
  archivAnzahl,
  showTurnToolLines,
  onToggleTurnToolLines,
  projects,
  projectFilter,
  onSelectProject,
  projectCounts,
  onOpenSettings,
  data,
  firstPinnedId,
  firstStarredId,
  activeChatId,
  busyChatIds,
  uiSettings,
  onOpenChat,
  onOpenChatMenu,
  onSuggestion,
}: ChatListProps) {
  return (
    <>
      {updateReady ? (
        <Pressable
          onPress={onReloadUpdate}
          style={styles.updateBar}
          accessibilityRole="button"
          accessibilityLabel="Update laden und App neu starten"
        >
          <Ionicons name="cloud-download-outline" size={15} color={colors.accent} />
          <Text style={styles.updateBarText}>Neue Version geladen — antippen zum Neustart</Text>
        </Pressable>
      ) : null}
      <View style={{ paddingHorizontal: 12, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <SearchField
            value={chatSearch}
            onChangeText={onChangeChatSearch}
            placeholder="Chats durchsuchen"
            // Liste filtert sofort lokal; die Server-Suche laeuft 300 ms nach dem
            // letzten Tastendruck und erst ab 2 Zeichen.
            debounceMs={300}
            onDebouncedChange={onDebouncedSearch}
          />
        </View>
        <Pressable onPress={onOpenSettings} hitSlop={10} accessibilityRole="button" accessibilityLabel="Einstellungen öffnen" style={styles.settingsGear}>
          <Ionicons name="settings-outline" size={20} color={colors.muted} />
        </Pressable>
      </View>
      {chatSearch.trim().length >= 2 ? (
        <Text style={styles.searchHitHint}>
          {serverSucheLaeuft
            ? "Suche auch auf dem Server …"
            : `${trefferAnzahl} Treffer${serverTrefferAnzahl ? " · inkl. Server-Verläufe" : ""}`}
        </Text>
      ) : null}
      <FolderBar
        folders={folders}
        folderFilter={folderFilter}
        onSelect={onSelectFolder}
        onOpenFolderModal={onOpenFolderModal}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.srcFilterScroll} contentContainerStyle={styles.srcFilterRow}>
        {([["all", "Alle"], ["app", "Gerät"], ["server", "Server"], ["whatsapp", "WhatsApp"], ["terminal", "Terminal"]] as const).map(([k, label]) => (
          <Pressable key={k} onPress={() => onPickFilter(k as ChatSourceFilter)} style={[styles.srcFilterChip, chatFilter === k && styles.srcFilterChipActive]} hitSlop={4} accessibilityRole="tab" accessibilityLabel={`${label} (${sourceCounts[k]} Chats)`} accessibilityState={{ selected: chatFilter === k }}>
            <Text style={[styles.srcFilterText, chatFilter === k && styles.srcFilterTextActive]}>{`${label} ${sourceCounts[k]}`}</Text>
          </Pressable>
        ))}
        <Pressable onPress={onSyncServerChats} style={styles.srcFilterChip} hitSlop={6} accessibilityRole="button" accessibilityLabel="Server-Chats neu laden">
          <Ionicons name="refresh" size={13} color={colors.muted} />
        </Pressable>
        {/* S7: Archiv-Ansicht (archivierte Chats sind sonst ausgeblendet) */}
        <Pressable
          onPress={onToggleArchiv}
          style={[styles.srcFilterChip, archivAnzeigen && styles.srcFilterChipActive]}
          hitSlop={4}
          accessibilityRole="switch"
          accessibilityState={{ checked: archivAnzeigen }}
          accessibilityLabel={archivAnzeigen ? "Archiv ausblenden" : "Archiv anzeigen"}
        >
          <Text style={[styles.srcFilterText, archivAnzeigen && styles.srcFilterTextActive]}>{`Archiv ${archivAnzahl}`}</Text>
        </Pressable>
        {/* Werkzeug-Zeilen im Turn-Volltext ("· Werkzeug: bash") an/aus */}
        <Pressable
          onPress={onToggleTurnToolLines}
          style={[styles.srcFilterChip, showTurnToolLines && styles.srcFilterChipActive]}
          hitSlop={4}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: showTurnToolLines }}
          accessibilityLabel={showTurnToolLines ? "Werkzeug-Zeilen im Antworttext ausblenden" : "Werkzeug-Zeilen im Antworttext einblenden"}
        >
          <Text style={[styles.srcFilterText, showTurnToolLines && styles.srcFilterTextActive]}>· Werkzeug</Text>
        </Pressable>
      </ScrollView>
      {projects.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.srcFilterScroll} contentContainerStyle={styles.srcFilterRow}>
          <Pressable onPress={() => onSelectProject("")} style={[styles.srcFilterChip, !projectFilter && styles.srcFilterChipActive]} hitSlop={4} accessibilityRole="tab" accessibilityLabel="Alle Projekte" accessibilityState={{ selected: !projectFilter }}>
            <Text style={[styles.srcFilterText, !projectFilter && styles.srcFilterTextActive]}>Alle Projekte</Text>
          </Pressable>
          {projects.map((p) => (
            <Pressable key={p.id} onPress={() => onSelectProject(p.id)} style={[styles.srcFilterChip, projectFilter === p.id && styles.srcFilterChipActive]} hitSlop={4} accessibilityRole="tab" accessibilityLabel={`Projekt ${p.name} (${projectCounts[p.id] || 0} Chats)`} accessibilityState={{ selected: projectFilter === p.id }}>
              <Text style={[styles.srcFilterText, projectFilter === p.id && styles.srcFilterTextActive]}>{`${p.name} ${projectCounts[p.id] || 0}`}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <FlatList
        data={data}
        keyExtractor={(c) => c.id}
        renderItem={(p) => (
          <SichererBlock bereich="chatzeile" kompakt resetKey={p.item.id}>
            {p.item.pinned && p.item.id === firstPinnedId ? (
              <Text style={styles.sectionLabel}>Angeheftet</Text>
            ) : null}
            {p.item.starred && !p.item.pinned && p.item.id === firstStarredId ? (
              <Text style={styles.sectionLabel}>Stern</Text>
            ) : null}
            <ChatRow
              item={p.item}
              isActive={p.item.id === activeChatId}
              isBusy={busyChatIds.has(p.item.id)}
              uiSettings={uiSettings}
              onOpen={onOpenChat}
              onOpenMenu={onOpenChatMenu}
            />
          </SichererBlock>
        )}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        updateCellsBatchingPeriod={50}
        windowSize={7}
        removeClippedSubviews
        style={styles.list}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{archivAnzeigen ? "Archiv ist leer" : "Womit kann ich dir helfen?"}</Text>
            {archivAnzeigen ? null : (
              <>
                <Text style={styles.emptyText}>Neue Unterhaltung oder einen Vorschlag antippen:</Text>
                <View style={styles.suggestionRow}>
                  {["Recherchiere etwas für mich", "Fasse den Tag zusammen", "Schreibe mir eine Nachricht", "Erkläre mir ein Thema"].map((s) => (
                    <Pressable
                      key={s}
                      accessibilityRole="button"
                      accessibilityLabel={`Vorschlag: ${s}`}
                      onPress={() => onSuggestion(s)}
                      style={styles.suggestionChip}
                    >
                      <Text style={styles.suggestionChipText}>{s}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </View>
        }
      />
    </>
  );
}
