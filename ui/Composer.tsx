// Sprint S8 Runde 2: Eingabebereich (Antwort-Zitat, Anhang-Vorschau, "+"-Sheet,
// Pill-Eingabefeld mit Diktat/Senden, Hinweiszeile) — unveraendert aus App.tsx
// verschoben. Die Animationswerte (Mikro-Puls, Sende-Skala) bleiben in App.tsx,
// damit Takt/Startzeitpunkt exakt gleich bleiben; hier werden sie nur gezeichnet.
import { Animated, Image, KeyboardAvoidingView, Modal, Platform, Text, TextInput, View } from "react-native";
import { Ionicons } from "../icons";
import { Pressable, haptic } from "../components";
import { colors } from "../theme";
import { styles } from "../styles";
import type { Msg } from "../lib/appTypes";

/** Kleiner Typ fuer die Projekt-Auswahl im Sheet (kommt aus GET /api/projects). */
export type ComposerProjekt = { id: string; name: string };

export type ComposerProps = {
  /** Offener Chat (null = kein Chat, dann kein Projekt-Chip). */
  chatId: string | null;
  /** Nur-lesbarer Chat: kein Projekt-Chip. */
  readOnly: boolean;
  /** Laufender Turn in diesem Chat (Senden gesperrt, Stopp-Knopf). */
  busy: boolean;
  /** Antwort-Zitat (null = kein Zitat). */
  replyingTo: Msg | null;
  onCancelReply: () => void;
  pendingImages: { data: string; mediaType: string; uri: string }[];
  pendingFiles: { name: string; content: string }[];
  pendingDocuments: { name: string; data: string; mimeType: string }[];
  onClearAttachments: () => void;
  attachOpen: boolean;
  onToggleAttach: () => void;
  /** Sheet oeffnen (idempotent) — der Projekt-Chip darf es nie schliessen. */
  onOpenAttach: () => void;
  onCloseAttach: () => void;
  /** Fuehrt die gemerkte Picker-Aktion im onDismiss des Modals aus (iOS-Falle). */
  onDismissAttach: () => void;
  onPickImage: () => void;
  onPickCamera: () => void;
  onPickFile: () => void;
  onGenerateImage: () => void;
  onOpenVoice: () => void;
  projectsList: ComposerProjekt[];
  /** Projekt je Chat (Schluessel = Chat-Id). */
  chatProjects: Record<string, string | undefined>;
  onSetProject: (chatId: string, projectId: string | null) => void;
  input: string;
  onChangeInput: (v: string) => void;
  /** Schriftgroesse aus den Einstellungen (1 = Standard). */
  fontScale: number;
  /** Einstellung sendOnEnter: Return sendet (statt Zeilenumbruch). */
  sendOnEnter: boolean;
  onSend: () => void;
  onAbort: () => void;
  listening: boolean;
  onToggleMic: () => void;
  /** Mikro-Puls waehrend des Diktierens (Loop laeuft in App.tsx). */
  micPulse: Animated.Value;
  /** Kurzes Zusammendruecken des Sende-Knopfs beim Tippen. */
  sendScale: Animated.Value;
};

export function Composer({
  chatId,
  readOnly,
  busy,
  replyingTo,
  onCancelReply,
  pendingImages,
  pendingFiles,
  pendingDocuments,
  onClearAttachments,
  attachOpen,
  onToggleAttach,
  onOpenAttach,
  onCloseAttach,
  onDismissAttach,
  onPickImage,
  onPickCamera,
  onPickFile,
  onGenerateImage,
  onOpenVoice,
  projectsList,
  chatProjects,
  onSetProject,
  input,
  onChangeInput,
  fontScale,
  sendOnEnter,
  onSend,
  onAbort,
  listening,
  onToggleMic,
  micPulse,
  sendScale,
}: ComposerProps) {
  const anhaenge = pendingImages.length > 0 || pendingFiles.length > 0 || pendingDocuments.length > 0;
  const keinText = !input.trim() && pendingImages.length === 0 && pendingFiles.length === 0 && pendingDocuments.length === 0;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {replyingTo ? (
        <View style={styles.replyBar}>
          <View style={styles.replyBarQuote}>
            <Text style={styles.replyBarLabel}>Antwort auf:</Text>
            <Text style={styles.replyBarText} numberOfLines={1}>
              {replyingTo.text.replace(/\n+/g, " ").trim().slice(0, 120)}
            </Text>
          </View>
          <Pressable onPress={onCancelReply} hitSlop={8} accessibilityRole="button" accessibilityLabel="Antwort abbrechen">
            <Ionicons name="close" size={16} color={colors.danger} />
          </Pressable>
        </View>
      ) : null}
      {anhaenge && (
        <View style={styles.attachPreview}>
          {pendingImages.map((im, i) => (
            <View key={`img${i}`} style={styles.attachChipWrap}>
              <Image source={{ uri: im.uri }} style={styles.attachThumb} resizeMode="cover" />
            </View>
          ))}
          {pendingDocuments.map((d, i) => (
            <View key={`doc${i}`} style={styles.attachChipWrap}>
              <Ionicons name="document-text-outline" size={15} color={colors.accent} />
              <Text style={styles.attachChip} numberOfLines={1}>{d.name}</Text>
            </View>
          ))}
          {pendingFiles.map((f, i) => (
            <View key={`file${i}`} style={styles.attachChipWrap}>
              <Ionicons name="attach-outline" size={15} color={colors.accent} />
              <Text style={styles.attachChip} numberOfLines={1}>{f.name}</Text>
            </View>
          ))}
          <Pressable onPress={onClearAttachments} hitSlop={8} accessibilityRole="button" accessibilityLabel="Anhänge entfernen">
            <Ionicons name="close" size={16} color={colors.danger} />
          </Pressable>
        </View>
      )}
      <Modal
        visible={attachOpen}
        transparent
        animationType="fade"
        onDismiss={onDismissAttach}
        onRequestClose={onCloseAttach}
      >
        <Pressable style={styles.sheetBackdrop} onPress={onCloseAttach} accessibilityRole="button" accessibilityLabel="Anhang-Menü schließen">
          <Pressable style={styles.attachSheet} onPress={() => {}} >
            <View style={styles.attachSheetHandle} />
            <Text style={styles.attachSheetTitle}>Anhang hinzufügen</Text>
            <View style={styles.attachSheetRow}>
              <Pressable onPress={onPickImage} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Bilder">
                <View style={styles.attachSheetIcon}><Ionicons name="image-outline" size={22} color={colors.accent} /></View>
                <Text style={styles.attachSheetLabel}>Bilder</Text>
              </Pressable>
              <Pressable onPress={onPickCamera} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Kamera">
                <View style={styles.attachSheetIcon}><Ionicons name="camera-outline" size={22} color={colors.accent} /></View>
                <Text style={styles.attachSheetLabel}>Kamera</Text>
              </Pressable>
              <Pressable onPress={onPickFile} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Datei">
                <View style={styles.attachSheetIcon}><Ionicons name="attach-outline" size={22} color={colors.accent} /></View>
                <Text style={styles.attachSheetLabel}>Datei</Text>
              </Pressable>
              <Pressable onPress={onGenerateImage} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Bild erstellen">
                <View style={styles.attachSheetIcon}><Ionicons name="color-palette-outline" size={22} color={colors.accent} /></View>
                <Text style={styles.attachSheetLabel}>Bild erstellen</Text>
              </Pressable>
              {/* S7: Sprachmodus sass frueher als eigener Knopf neben dem Eingabefeld;
                  er gehoert wie bei ChatGPT ins "+"-Menue. */}
              <Pressable onPress={() => { onCloseAttach(); haptic("light"); onOpenVoice(); }} style={styles.attachSheetItem} accessibilityRole="button" accessibilityLabel="Sprachmodus: Sprache zu Sprache">
                <View style={styles.attachSheetIcon}><Ionicons name="radio-outline" size={22} color={colors.accent} /></View>
                <Text style={styles.attachSheetLabel}>Sprachmodus</Text>
              </Pressable>
            </View>
            <Pressable onPress={onCloseAttach} style={styles.attachSheetCancel} accessibilityRole="button" accessibilityLabel="Abbrechen">
              <Text style={styles.attachSheetCancelText}>Abbrechen</Text>
            </Pressable>
            {/* Projekt-Zuordnung (Sprint v04-rest): Projekte kommen aus dem bereits
                geladenen GET /api/projects, Auswahl patcht /api/chats/:id/project. */}
            {chatId ? (
              <View style={{ marginTop: 4 }}>
                <Text style={styles.attachSheetTitle}>Projekt</Text>
                <View style={styles.projectPickRow}>
                  <Pressable
                    onPress={() => { haptic("selection"); onSetProject(chatId, null); }}
                    style={[styles.srcFilterChip, !chatProjects[chatId] && styles.srcFilterChipActive]}
                    accessibilityRole="button"
                    accessibilityLabel="Kein Projekt"
                    accessibilityState={{ selected: !chatProjects[chatId] }}
                  >
                    <Text style={[styles.srcFilterText, !chatProjects[chatId] && styles.srcFilterTextActive]}>Kein Projekt</Text>
                  </Pressable>
                  {projectsList.map((p) => {
                    const aktiv = chatProjects[chatId] === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        onPress={() => { haptic("selection"); onSetProject(chatId, p.id); }}
                        style={[styles.srcFilterChip, aktiv && styles.srcFilterChipActive]}
                        accessibilityRole="button"
                        accessibilityLabel={`Projekt ${p.name}`}
                        accessibilityState={{ selected: aktiv }}
                      >
                        <Text style={[styles.srcFilterText, aktiv && styles.srcFilterTextActive]}>{p.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {projectsList.length === 0 ? (
                  <Text style={styles.settingHint}>Noch kein Projekt angelegt — in den Einstellungen unter „Projekte“.</Text>
                ) : null}
              </View>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
      <View style={styles.inputBar}>
        {/* Projekt-Chip (Sprint v04-rest): zeigt das aktive Projekt des Chats und
            oeffnet dasselbe „+“-Sheet zur Aenderung. */}
        {chatId && !readOnly && projectsList.length > 0 ? (
          <Pressable
            onPress={() => { haptic("selection"); onOpenAttach(); }}
            style={styles.composerProjectChip}
            accessibilityRole="button"
            accessibilityLabel={`Projekt: ${projectsList.find((p) => p.id === chatProjects[chatId])?.name || "keins"} — ändern`}
          >
            <Ionicons name="folder-outline" size={12} color={colors.muted} />
            <Text style={styles.composerProjectText} numberOfLines={1}>
              {projectsList.find((p) => p.id === chatProjects[chatId])?.name || "Kein Projekt"}
            </Text>
          </Pressable>
        ) : null}
        {/* S7: Composer wie ChatGPT — rundes "+" links oeffnet das Anhang-Menue,
            das Pill-Feld rechts traegt Eingabe, Diktat und Senden. */}
        <Pressable onPress={onToggleAttach} style={styles.composerPlus} accessibilityRole="button" accessibilityLabel={attachOpen ? "Anhang-Menü schließen" : "Dateien und mehr hinzufügen"}>
          <Ionicons name={attachOpen ? "close" : "add"} size={24} color={colors.text} />
        </Pressable>
        <View style={styles.composerField}>
          <TextInput
            style={[
              styles.composerInput,
              // Schriftgroesse (Einstellung fontSize): Eingabefeld mitziehen,
              // sonst wirkt der Regler nur in den Antworten.
              fontScale !== 1 && { fontSize: Math.round(16 * fontScale), lineHeight: Math.round(22 * fontScale) },
            ]}
            value={input}
            onChangeText={onChangeInput}
            placeholder="Nachricht an KittyAI …"
            placeholderTextColor={colors.muted}
            multiline
            textAlignVertical="top"
            autoCapitalize="sentences"
            autoCorrect
            spellCheck
            scrollEnabled
            // Einstellung sendOnEnter: an = Return SENDET (ChatGPT-Verhalten),
            // aus = Return fuegt einen Zeilenumbruch ein (gesendet wird dann
            // ueber den Pfeil). submitBehavior "newline" laesst die Tastatur offen.
            onSubmitEditing={sendOnEnter ? onSend : undefined}
            submitBehavior={sendOnEnter ? "submit" : "newline"}
            returnKeyType={sendOnEnter ? "send" : "default"}
            accessibilityLabel="Nachricht an KittyAI"
          />
          {busy ? (
            <Pressable onPress={onAbort} style={[styles.micBtn, styles.stopBtn]} accessibilityLabel="Antwort stoppen">
              <Ionicons name="stop" size={16} color="#ffffff" />
            </Pressable>
          ) : (
            <Animated.View style={{ transform: [{ scale: micPulse }] }}>
              <Pressable onPress={onToggleMic} style={[styles.micBtn, listening && styles.micBtnActive]} accessibilityLabel={listening ? "Diktat beenden" : "Diktieren"}>
                <Ionicons name="mic" size={18} color={listening ? "#ffffff" : colors.text} />
              </Pressable>
            </Animated.View>
          )}
          <Animated.View style={{ transform: [{ scale: sendScale }] }}>
            <Pressable
              onPress={onSend}
              accessibilityLabel="Nachricht senden"
              onPressIn={() => Animated.spring(sendScale, { toValue: 0.88, useNativeDriver: true, friction: 6 }).start()}
              onPressOut={() => Animated.spring(sendScale, { toValue: 1, useNativeDriver: true, friction: 6 }).start()}
              disabled={busy || keinText}
              style={[styles.sendBtn, (busy || keinText) && styles.sendBtnDisabled]}
            >
              <Ionicons name="arrow-up" size={20} color="#ffffff" />
            </Pressable>
          </Animated.View>
        </View>
      </View>

      <Text style={styles.disclaimer}>KittyAI kann Fehler machen — wichtige Informationen prüfen.</Text>
    </KeyboardAvoidingView>
  );
}
