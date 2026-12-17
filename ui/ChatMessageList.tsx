// Sprint S8 Runde 2: Nachrichtenliste eines Chats (unveraendert aus App.tsx
// verschoben). Die Scroll-Logik selbst steckt weiterhin im ScrollPilot (eigenes,
// getestetes Modul); hier steht nur die Verdrahtung an die FlatList.
//
// Wichtig (Befunde 26./27.11.2026, unveraendert uebernommen):
// - kein maintainVisibleContentPosition (kaempfte gegen "ans Ende springen")
// - web: kein refreshControl (react-native-web rendert die Liste sonst leer)
// - kleine Render-Fenster (Build 132 starb an zu vielen DIL-WebViews)
// - inverted: contentOffset.y = 0 ist das Ende, der Pilot denkt in normalen Koordinaten
import { RefObject } from "react";
import type { ReactElement } from "react";
import { FlatList, Platform, Text, View } from "react-native";
import { Pressable, PullToRefresh } from "../components";
import { styles } from "../styles";
import { mirrorOffset, shouldAutoLoadOlder } from "../lib";
import type { ScrollPilot } from "../scrollPilot";
import type { Msg } from "../lib/appTypes";

export type ChatMessageListProps = {
  /** Offener Chat. */
  chatId: string;
  listRef: RefObject<FlatList<Msg> | null>;
  /** Umgekehrte Sicht (neueste zuerst, inverted). */
  data: Msg[];
  /** Eine Zeile rendern (SichererBlock + MessageBubble liegen beim Aufrufer). */
  renderItem: (info: { item: Msg }) => ReactElement;
  /** Wie viele aeltere Nachrichten noch nicht in der Liste stehen. */
  hiddenMessages: number;
  /** Aktuelles Render-Fenster (Deckel fuer das automatische Nachladen). */
  chatWindow: number;
  /** Ein Schritt mehr per Knopf. */
  onLoadOlder: () => void;
  /** Ein Schritt mehr beim Hochscrollen (Deckel CHAT_WINDOW_MAX im Aufrufer). */
  onAutoLoadOlder: () => void;
  refreshingChat: boolean;
  onRefresh: () => void;
  pilot: ScrollPilot;
  /** Maximaler Scroll-Offset der invertierten Liste (wird hier mitgefuehrt). */
  maxScrollRef: { current: number };
  /** Gemessene Hoehe des sichtbaren Ausschnitts. */
  viewportRef: { current: number };
  /** Cooldown des letzten automatischen Nachladens (ms). */
  autoOlderRef: { current: number };
  /** Startzeitpunkt der Öffnung — hier auf 0 gesetzt, sobald gemeldet. */
  paintStartRef: { current: number };
  /** Bereits gemeldete Öffnungen (Dedup). */
  paintReportedRef: { current: Set<string> };
  /** Meldet die echte Öffnungsdauer (ms) genau einmal je Chat. */
  onPaintReported: (ms: number) => void;
  /** Denk-/Statusblock unter der letzten Nachricht (ThinkingHeader). */
  headerComponent: ReactElement | null;
  /** Vorschlag im leeren Chat. */
  onSuggestion: (text: string) => void;
};

export function ChatMessageList({
  chatId,
  listRef,
  data,
  renderItem,
  hiddenMessages,
  chatWindow,
  onLoadOlder,
  onAutoLoadOlder,
  refreshingChat,
  onRefresh,
  pilot,
  maxScrollRef,
  viewportRef,
  autoOlderRef,
  paintStartRef,
  paintReportedRef,
  onPaintReported,
  headerComponent,
  onSuggestion,
}: ChatMessageListProps) {
  return (
    <>
      {/* Kein maintainVisibleContentPosition mehr: es hielt den Offset beim Nachrendern
          fest und arbeitete damit gegen das „ans Ende springen" (Befund 26.11.2026). */}
      <FlatList ref={listRef}
        onLayout={(e) => {
          const vp = e.nativeEvent.layout.height;
          viewportRef.current = vp;
          pilot.setViewport(chatId, vp);
        }}
        data={data}
        inverted
        // Web: refreshControl NICHT setzen — react-native-web rendert den RefreshControl
        // als Inhalt des ScrollView und die FlatList bleibt dann leer (gemessen 11.12.2026:
        // ohne Prop h=1144 mit Nachrichten, mit Prop h=0 ohne Kinder). Nativ unverändert.
        refreshControl={
          Platform.OS === "web" ? undefined : (
            <PullToRefresh refreshing={refreshingChat} onRefresh={onRefresh} />
          )
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"

        keyExtractor={(m) => m.id}
        ListFooterComponent={
          hiddenMessages > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${hiddenMessages} ältere Nachrichten laden`}
              onPress={() => {
                // Wie der Auto-Pfad: Höhe+Offset merken, sonst springt der gelesene
                // Text um die Höhe der einsetzenden 60 Bubbles (Review Runde 3).
                pilot.beginPrepend(chatId);
                onLoadOlder();
              }}
              style={styles.loadOlder}
            >
              <Text style={styles.loadOlderText}>
                {hiddenMessages} ältere Nachrichten laden
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={renderItem}
        // Speicherspitzen beim Öffnen langer Verläufe begrenzen (Befund 23.11.2026:
        // Build 132 beendete sich beim Öffnen eines Verlaufs mit 114 Nachrichten,
        // 31 DIL-Blöcken und einer KaTeX-WebView ohne JS-Fehler — also nativ.
        // RN-Defaults rendern 10 + 10 pro Batch; hier bewusst kleiner, damit die
        // Charts/Formulare nicht alle gleichzeitig im Speicher landen.
        // Invertiert: die ersten 24 Eintraege sind die NEUESTEN — sie stehen sofort
        // unten, ohne dass gescrollt werden muss. Aeltere ruecken oben nach (unsichtbar).
        initialNumToRender={24}
        maxToRenderPerBatch={10}
        updateCellsBatchingPeriod={60}
        windowSize={11}
        style={styles.list}
        contentContainerStyle={styles.listContentInverted}
        // Cleaner Look (wie ChatGPT/Claude): der Balken blitzte bei jedem Öffnen auf,
        // weil der Initial-Sprung ihn einblendet — in der Unterhaltung stört er nur.
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          // inverted: contentOffset.y = 0 ist das Ende. Der Pilot denkt in normalen
          // Listen-Koordinaten (0 = oben) — deshalb spiegeln, sonst meldet jede
          // Messung „unten" als „oben" und der Auto-Nachlade-Pfad feuert falsch.
          const max = Math.max(0, contentSize.height - layoutMeasurement.height);
          maxScrollRef.current = max;
          const logical = mirrorOffset(max, contentOffset.y);
          // Messwerte während eines Sprungs/Stick-Modus verwirft der Pilot selbst.
          pilot.onScroll(chatId, {
            offsetY: logical,
            height: contentSize.height,
            viewport: layoutMeasurement.height,
          });
          // Oben angekommen und NICHT im Stick-Modus? Dann den nächsten Verlaufsblock
          // nachladen, statt auf den Knopf zu warten. Der Stick-Guard ist Pflicht:
          // direkt nach pilot.open() steht die Liste bei offsetY≈0 (erster Sprung kommt
          // erst bei 0/120/500 ms) — ohne Guard lud das Öffnen selbst 1–2 Stufen nach,
          // genau die Speicherspitze aus Build 132 (Review HIGH, 27.11.).
          const nowMs = Date.now();
          if (
            !pilot.isSticking(chatId) &&
            pilot.hasUserScrolled(chatId) &&
            shouldAutoLoadOlder({
              offsetY: logical,
              hidden: hiddenMessages,
              now: nowMs,
              last: autoOlderRef.current,
              window: chatWindow,
            })
          ) {
            autoOlderRef.current = nowMs;
            // beginPrepend merkt Höhe+Offset, damit der gelesene Text beim Einsetzen
            // nicht springt (ScrollPilot.onContentSizeChange korrigiert).
            pilot.beginPrepend(chatId);
            // Deckel: automatisch höchstens bis CHAT_WINDOW_MAX laden, nie zurück
            // unter ein bereits größeres Fenster (Review HIGH, Runde 2). Alles
            // darüber nur per Knopf — sonst zieht ein einziger Wisch den ganzen
            // Verlauf in die FlatList (OOM-Risiko, Build-132-Klasse).
            onAutoLoadOlder();
          }
        }}
        onScrollBeginDrag={() => {
          // Echte Geste = der Nutzer übernimmt: Stick-Modus aus und alle geplanten
          // Sprünge abbrechen (sonst reißt ein offener Timer zurück).
          pilot.drag(chatId);
        }}
        onScrollEndDrag={() => {
          // Ohne Bewegung war es nur ein Antippen: der gemerkte Startwert darf danach
          // keine Layout-Änderung mehr als „gescrollt“ auslegen.
          pilot.endDrag(chatId);
        }}
        onContentSizeChange={(_w, h) => {
          // Höhe geändert (Batch nachgerendert, Server-Verlauf, Bild/DIL-Layout):
          // der Pilot entscheidet kleben / 40-ms-Sprung / Prepend-Offset / nichts.
          // maxScrollRef mitfuehren: sonst rechnet die Offset-Uebersetzung der
          // invertierten Liste (mirrorOffset) mit einem veralteten Maximum, sobald
          // die Hoehe waechst (Nachladen, Bilder, DIL) — der Sprung landete daneben.
          maxScrollRef.current = Math.max(0, h - viewportRef.current);
          pilot.onContentSizeChange(chatId, h);
          // Erstes Layout nach dem Öffnen = fertig gezeichnet: echte Millisekunden
          // melden (das alte scroll_settle-ms war ein fester 1,5-s-Timer und damit
          // als Latenz unbrauchbar).
          if (paintStartRef.current > 0 && !paintReportedRef.current.has(chatId)) {
            paintReportedRef.current.add(chatId);
            if (paintReportedRef.current.size > 500) paintReportedRef.current.clear();
            const ms = Date.now() - paintStartRef.current;
            paintStartRef.current = 0;
            onPaintReported(ms);
          }
        }}
        scrollEventThrottle={32}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Hallo</Text>
            <Text style={styles.emptyText}>Wie kann ich dir heute helfen?</Text>
            <View style={styles.suggestionRow}>
              {["Fasse den Tag zusammen", "Recherchiere etwas für mich", "Schreibe mir eine Nachricht", "Erkläre mir ein Thema"].map((s) => (
                <Pressable key={s} accessibilityRole="button" accessibilityLabel={`Vorschlag: ${s}`} onPress={() => onSuggestion(s)} style={styles.suggestionChip}>
                  <Text style={styles.suggestionChipText}>{s}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
        // inverted: der Header steht visuell UNTEN — genau richtig fuer den
        // Denk-/Statusblock unter der letzten Nachricht.
        ListHeaderComponent={headerComponent}
      />
    </>
  );
}
