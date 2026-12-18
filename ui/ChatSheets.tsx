// Bottom-Sheets der App-Shell (Sprint S8: unverändert aus App.tsx ausgelagert).
// Reine Darstellung — der Zustand bleibt in App.tsx und kommt als Props herein.
import { useState } from "react";
import { Modal, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Ionicons } from "../icons";
import { Pressable } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import { filterModelSections, modelSheetMaxHeight, type ModelOption } from "../lib";
import type { Chat } from "../lib/appTypes";

/**
 * S7: Aktions-Menü einer Chat-Zeile (ersetzt die bisherige Knöpfchen-Reihe).
 * Anheften/Stern/Archiv/Umbenennen/Ordner/Löschen; fremde (readOnly) Verläufe
 * bieten nur Löschen an.
 */
export function ChatMenuSheet({
  chat,
  onClose,
  onMark,
  onRename,
  onAssignFolder,
  onDelete,
}: {
  chat: Chat | null;
  onClose: () => void;
  onMark: (chatId: string, mark: "pinned" | "starred" | "archived", value: boolean) => void;
  onRename: (chatId: string, title: string) => void;
  onAssignFolder: (chatId: string) => void;
  onDelete: (chat: Chat) => void;
}) {
  const zu = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <Modal visible={!!chat} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Chat-Menü schließen">
        <Pressable style={styles.moreSheet} onPress={() => {}}>
          <View style={styles.attachSheetHandle} />
          {chat ? (
            <>
              <Text style={styles.moreInfo} numberOfLines={1}>{chat.title || "Chat"}</Text>
              {chat.readOnly ? null : (
                <Pressable style={styles.moreRow} onPress={zu(() => onMark(chat.id, "pinned", !chat.pinned))} accessibilityRole="button" accessibilityLabel={chat.pinned ? "Anheftung lösen" : "Chat anheften"}>
                  <Ionicons name={chat.pinned ? "pin" : "pin-outline"} size={18} color={colors.text} />
                  <Text style={styles.moreRowText}>{chat.pinned ? "Anheftung lösen" : "Anheften"}</Text>
                </Pressable>
              )}
              {chat.readOnly ? null : (
                <Pressable style={styles.moreRow} onPress={zu(() => onMark(chat.id, "starred", !chat.starred))} accessibilityRole="button" accessibilityLabel={chat.starred ? "Stern entfernen" : "Chat mit Stern markieren"}>
                  <Ionicons name={chat.starred ? "star" : "star-outline"} size={18} color={colors.text} />
                  <Text style={styles.moreRowText}>{chat.starred ? "Stern entfernen" : "Mit Stern markieren"}</Text>
                </Pressable>
              )}
              {chat.readOnly ? null : (
                <Pressable style={styles.moreRow} onPress={zu(() => onMark(chat.id, "archived", !chat.archived))} accessibilityRole="button" accessibilityLabel={chat.archived ? "Aus dem Archiv holen" : "Chat archivieren"}>
                  <Ionicons name={chat.archived ? "arrow-undo-outline" : "archive-outline"} size={18} color={colors.text} />
                  <Text style={styles.moreRowText}>{chat.archived ? "Aus dem Archiv holen" : "Archivieren"}</Text>
                </Pressable>
              )}
              {chat.readOnly ? null : (
                <Pressable style={styles.moreRow} onPress={zu(() => onRename(chat.id, chat.title || ""))} accessibilityRole="button" accessibilityLabel="Bearbeiten">
                  <Ionicons name="pencil" size={18} color={colors.text} />
                  <Text style={styles.moreRowText}>Umbenennen</Text>
                </Pressable>
              )}
              {chat.readOnly ? null : (
                <Pressable style={styles.moreRow} onPress={zu(() => onAssignFolder(chat.id))} accessibilityRole="button" accessibilityLabel="In Ordner verschieben">
                  <Ionicons name="folder-outline" size={18} color={colors.text} />
                  <Text style={styles.moreRowText}>In Ordner verschieben</Text>
                </Pressable>
              )}
              <Pressable style={styles.moreRow} onPress={zu(() => onDelete(chat))} accessibilityRole="button" accessibilityLabel="Chat löschen">
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
                <Text style={[styles.moreRowText, styles.moreRowDanger]}>Löschen</Text>
              </Pressable>
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

type Denkstufe = "low" | "high" | "max";
/** Antwortlaenge aus den Einstellungen (S12): kurz / Standard / ausfuehrlich. */
type AntwortStil = "short" | "normal" | "detailed";

/**
 * S7: „…“-Menü der Kopfzeile — bündelt die früheren Kopfzeilen-Knöpfe wie bei ChatGPT
 * (Kontext-Chat, Löschen, Vorlesen, Einstellungen, Denkstufe, Verbrauch).
 */
export function MoreSheet({
  visible,
  onClose,
  chatAktiv,
  speak,
  onToggleSpeak,
  onOpenSettings,
  autoMode,
  onToggleAutoMode,
  thinkingEffort,
  efforts,
  onSetThinkingEffort,
  answerStyle,
  answerStyles,
  onSetAnswerStyle,
  memoryEnabled,
  onToggleMemory,
  onRefreshUsage,
  verbrauchsZeile,
  onHandoff,
  onDeleteChat,
}: {
  visible: boolean;
  onClose: () => void;
  chatAktiv: boolean;
  speak: boolean;
  onToggleSpeak: () => void;
  onOpenSettings: () => void;
  /** Auto-Modus des offenen Chats (Server-Schalter, siehe AppHeader). */
  autoMode: boolean;
  onToggleAutoMode: () => void;
  thinkingEffort: Denkstufe;
  /** Zeilen der Denkstufe (low/high/max) — Text kommt aus App.tsx, hier nur die Darstellung. */
  efforts: readonly (readonly [Denkstufe, string])[];
  onSetThinkingEffort: (stufe: Denkstufe) => void;
  /** Antwortlaenge (S12): kurz/Standard/ausfuehrlich; PATCH /api/settings { answerStyle }. */
  answerStyle: AntwortStil;
  /** Zeilen der Antwortlaenge (Text kommt aus App.tsx, hier nur die Darstellung). */
  answerStyles: readonly (readonly [AntwortStil, string])[];
  onSetAnswerStyle: (stil: AntwortStil) => void;
  /** Gedaechtnis-Schalter (S12): PATCH /api/settings { memoryEnabled }. */
  memoryEnabled: boolean;
  onToggleMemory: () => void;
  onRefreshUsage: () => void;
  verbrauchsZeile: string;
  onHandoff: () => void;
  onDeleteChat: () => void;
}) {
  // S12: mit Antwortlaenge (3 Zeilen) + Gedaechtnis sind es bis zu 13 Zeilen — auf
  // kleinen Geraeten passt das Blatt sonst nicht mehr auf den Schirm. Gleiche
  // Hoehenregel wie die Modellwahl (lib.ts modelSheetMaxHeight), also scrollbar.
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Mehr-Optionen schließen">
        <Pressable style={styles.moreSheet} onPress={() => {}}>
          <View style={styles.attachSheetHandle} />
          <ScrollView style={{ maxHeight: modelSheetMaxHeight(height) }} showsVerticalScrollIndicator>
            {chatAktiv ? (
              <Pressable style={styles.moreRow} onPress={() => { onClose(); onHandoff(); }} accessibilityRole="button" accessibilityLabel="Neuen Chat mit Kontext aus diesem Chat starten">
                <Ionicons name="git-branch-outline" size={18} color={colors.text} />
                <Text style={styles.moreRowText}>Neuer Chat mit diesem Kontext</Text>
              </Pressable>
            ) : null}
            {chatAktiv ? (
              <Pressable style={styles.moreRow} onPress={() => { onClose(); onDeleteChat(); }} accessibilityRole="button" accessibilityLabel="Chat löschen">
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
                <Text style={[styles.moreRowText, styles.moreRowDanger]}>Chat löschen</Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.moreRow} onPress={() => { onToggleSpeak(); onClose(); }} accessibilityRole="button" accessibilityLabel={speak ? "Antworten vorlesen: an" : "Antworten vorlesen: aus"}>
              <Ionicons name={speak ? "volume-high-outline" : "volume-low-outline"} size={18} color={colors.text} />
              <Text style={styles.moreRowText}>Antworten vorlesen: {speak ? "an" : "aus"}</Text>
            </Pressable>
            {chatAktiv ? (
              <Pressable style={styles.moreRow} onPress={() => { onClose(); onToggleAutoMode(); }} accessibilityRole="button" accessibilityLabel={autoMode ? "Auto-Modus ausschalten" : "Auto-Modus einschalten"} accessibilityState={{ checked: autoMode }}>
                <Ionicons name={autoMode ? "radio-button-on" : "radio-button-off"} size={18} color={autoMode ? colors.accent : colors.muted} />
                <Text style={styles.moreRowText}>Auto-Modus: {autoMode ? "an" : "aus"}</Text>
              </Pressable>
            ) : null}
            <Pressable style={styles.moreRow} onPress={() => { onClose(); onOpenSettings(); }} accessibilityRole="button" accessibilityLabel="Einstellungen öffnen">
              <Ionicons name="settings-outline" size={18} color={colors.text} />
              <Text style={styles.moreRowText}>Einstellungen</Text>
            </Pressable>
            {/* Denkstufe (Sprint v04-rest): low/high/max aus uiSettings.thinkingEffort.
                PATCH /api/settings { thinkingEffort }; wirkt sofort im Chip-Sheet. */}
            {efforts.map(([stufe, text]) => (
              <Pressable
                key={stufe}
                style={styles.moreRow}
                onPress={() => { onClose(); onSetThinkingEffort(stufe); }}
                accessibilityRole="button"
                accessibilityLabel={`Denkstufe ${stufe} (${text})`}
                accessibilityState={{ selected: thinkingEffort === stufe }}
              >
                <Ionicons name={thinkingEffort === stufe ? "radio-button-on" : "radio-button-off"} size={18} color={thinkingEffort === stufe ? colors.accent : colors.muted} />
                <Text style={styles.moreRowText}>{`Denkstufe: ${stufe} (${text})`}</Text>
              </Pressable>
            ))}
            {/* Antwortlaenge (S12): kurz/Standard/ausfuehrlich aus uiSettings.answerStyle.
                PATCH /api/settings { answerStyle }; wirkt ab dem naechsten Turn im Prompt. */}
            {answerStyles.map(([stil, text]) => (
              <Pressable
                key={stil}
                style={styles.moreRow}
                onPress={() => { onClose(); onSetAnswerStyle(stil); }}
                accessibilityRole="button"
                accessibilityLabel={`Antwortlänge ${text}`}
                accessibilityState={{ selected: answerStyle === stil }}
              >
                <Ionicons name={answerStyle === stil ? "radio-button-on" : "radio-button-off"} size={18} color={answerStyle === stil ? colors.accent : colors.muted} />
                <Text style={styles.moreRowText}>{`Antwortlänge: ${text}`}</Text>
              </Pressable>
            ))}
            {/* Gedaechtnis an/aus (S12): PATCH /api/settings { memoryEnabled }. */}
            <Pressable
              style={styles.moreRow}
              onPress={() => { onClose(); onToggleMemory(); }}
              accessibilityRole="button"
              accessibilityLabel={memoryEnabled ? "Gedächtnis ausschalten" : "Gedächtnis einschalten"}
              accessibilityState={{ checked: memoryEnabled }}
            >
              <Ionicons name={memoryEnabled ? "radio-button-on" : "radio-button-off"} size={18} color={memoryEnabled ? colors.accent : colors.muted} />
              <Text style={styles.moreRowText}>Gedächtnis: {memoryEnabled ? "an" : "aus"}</Text>
            </Pressable>
            <Pressable style={styles.moreRow} onPress={() => { onClose(); onRefreshUsage(); }} accessibilityRole="button" accessibilityLabel="Verbrauch aktualisieren">
              <Ionicons name="refresh-outline" size={18} color={colors.text} />
              <Text style={styles.moreRowText}>Verbrauch aktualisieren</Text>
            </Pressable>
            {/* Die frueheren Kopfzeilen-Zeilen (Guthaben/Verbrauch) stehen jetzt hier. */}
            <Text style={styles.moreInfo} numberOfLines={2}>
              {verbrauchsZeile}
            </Text>
            </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Modell-Auswahl als Bottom-Sheet (scrollbar, inaktive Modelle nicht wählbar). */
export function ModelSheet({
  visible,
  onClose,
  sections,
  activeModel,
  onPick,
  maxHeight,
  defaultModel,
}: {
  visible: boolean;
  onClose: () => void;
  sections: { title: string; items: ModelOption[] }[];
  activeModel: string;
  onPick: (key: string) => void;
  maxHeight: number;
  defaultModel?: string;
}) {
  // 18.12.2026: 33 Modelle in zwei Gruppen — ohne Suchfeld lag der Ollama-Block
  // komplett unter dem sichtbaren Rand ("Ollama-Modelle nicht sichtbar").
  const [suche, setSuche] = useState("");
  const gesamt = sections.reduce((n, s) => n + s.items.length, 0);
  const gezeigt = filterModelSections(sections, suche);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Modell-Menü schließen">
        {/* Innerer Pressable schluckt Taps auf die Blattflaeche, damit nur der Backdrop
            schliesst; Scrollen/Pans gehen trotzdem an den ScrollView (wie im '…'-Menue). */}
        <Pressable style={styles.attachSheet} onPress={() => {}} accessibilityElementsHidden>
          <View style={styles.attachSheetHandle} />
          <Text style={styles.attachSheetTitle}>Modell auswählen · {gesamt}</Text>
          <TextInput
            value={suche}
            onChangeText={setSuche}
            placeholder="Modell suchen (z. B. deepseek, glm)"
            placeholderTextColor={colors.muted}
            style={styles.modelSearch}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel="Modelle filtern"
          />
          {gezeigt.length === 0 ? (
            <Text style={styles.modelEmpty}>Kein Modell passt zu „{suche.trim()}“</Text>
          ) : (
            <ScrollView
              style={{ maxHeight }}
              showsVerticalScrollIndicator
              contentContainerStyle={styles.modelMenuContent}
              keyboardShouldPersistTaps="handled"
            >
              {gezeigt.map((sec) => (
                <View key={sec.title || "alle"}>
                  {sec.title ? <Text style={styles.modelGroupTitle}>{sec.title} · {sec.items.length}</Text> : null}
                  {sec.items.map((o) => (
                    <Pressable
                      key={o.key}
                      disabled={!!o.deactivated}
                      onPress={() => { onPick(o.key); onClose(); }}
                      style={[styles.modelMenuItem, activeModel === o.key && styles.modelMenuItemActive]}
                      accessibilityRole="button"
                      accessibilityLabel={`Modell ${o.label}${defaultModel === o.key ? " (Standard)" : ""}`}
                      accessibilityState={{ selected: activeModel === o.key }}>
                      <Text style={[styles.modelMenuItemText, activeModel === o.key && styles.modelMenuItemTextActive, o.deactivated && styles.modelMenuItemTextDeactivated]}>
                        {o.label}{o.deactivated ? "  ·  INAKTIV" : defaultModel === o.key ? "  ·  STANDARD" : ""}
                      </Text>
                      {activeModel === o.key ? <Ionicons name="checkmark" size={18} color={colors.accent} /> : o.deactivated ? <Ionicons name="close-circle-outline" size={16} color={colors.muted} /> : null}
                    </Pressable>
                  ))}
                </View>
              ))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
