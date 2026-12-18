// Sprint S8 Runde 3: die Shell-Sheets (Einstellungen, "…"-Menue, Modellwahl).
//
// Die Sheets selbst liegen in ui/SettingsSheet.tsx und ui/ChatSheets.tsx; hier ist
// nur die Verdrahtung. Der Zustand bleibt in App.tsx und kommt als Props herein —
// kein eigener State, keine Effekte, keine Stile (alles aus styles.ts), kein Import
// aus App.tsx.
import type { KittySettings, ModelOption } from "../lib";
import { MoreSheet, ModelSheet } from "./ChatSheets";
import { SettingsSheet } from "./SettingsSheet";

/** Denkstufen-Text kommt aus App.tsx, die Stufe selbst ist ein Einstellungswert. */
type Denkstufe = KittySettings["thinkingEffort"];
/** Antwortlaenge (kurz/Standard/ausfuehrlich) — ebenfalls ein Einstellungswert. */
type AntwortStil = KittySettings["answerStyle"];

export type ShellModalsProps = {
  // Einstellungen (Anzeige, Schrift, Haptik, TTS …)
  settingsVisible: boolean;
  onCloseSettings: () => void;
  serverUrl: string;
  authHeaders: () => Record<string, string>;
  activeChatId: string | null;
  /** Meldet den neuen Stand an die App (Anzeige-Regler wirken sofort). */
  onSettings: (settings: KittySettings) => void;

  // "…"-Menue (buendelt Vorlesen, Einstellungen, Denkstufe, Verbrauch, Handoff, Loeschen)
  moreVisible: boolean;
  onCloseMore: () => void;
  chatAktiv: boolean;
  speak: boolean;
  onToggleSpeak: () => void;
  onOpenSettings: () => void;
  autoMode: boolean;
  onToggleAutoMode: () => void;
  /** Einstellungen -> "Plugins & Connectoren" (eigenes Blatt, frueher ein Tab). */
  onOpenPlugins?: () => void;
  thinkingEffort: Denkstufe;
  efforts: readonly (readonly [Denkstufe, string])[];
  onSetThinkingEffort: (stufe: Denkstufe) => void;
  /** Antwortlaenge im "…"-Menue (S12): PATCH /api/settings { answerStyle }. */
  answerStyle: AntwortStil;
  answerStyles: readonly (readonly [AntwortStil, string])[];
  onSetAnswerStyle: (stil: AntwortStil) => void;
  /** Gedaechtnis-Schalter im "…"-Menue (S12): PATCH /api/settings { memoryEnabled }. */
  memoryEnabled: boolean;
  onToggleMemory: () => void;
  onRefreshUsage: () => void;
  /** Fertig formatierte Verbrauchszeile (Text entsteht in App.tsx). */
  verbrauchsZeile: string;
  onHandoff: () => void;
  onDeleteChat: () => void;

  // Modellwahl
  modelVisible: boolean;
  onCloseModel: () => void;
  modelSections: { title: string; items: ModelOption[] }[];
  activeModel: string;
  onPickModel: (key: string) => void;
  modelMaxHeight: number;
  /** Standardmodell des Servers (Slug) — wird im Sheet als STANDARD markiert. */
  modelDefault?: string;
};

/** Einstellungen, "…"-Menue und Modellwahl — die drei Sheets der Kopfzeile. */
export function ShellModals({
  settingsVisible,
  onCloseSettings,
  serverUrl,
  authHeaders,
  activeChatId,
  onSettings,
  moreVisible,
  onCloseMore,
  chatAktiv,
  speak,
  onToggleSpeak,
  onOpenSettings,
  autoMode,
  onToggleAutoMode,
  onOpenPlugins,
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
  modelVisible,
  onCloseModel,
  modelSections,
  activeModel,
  onPickModel,
  modelMaxHeight,
  modelDefault,
}: ShellModalsProps) {
  return (
    <>
      <SettingsSheet
        visible={settingsVisible}
        onClose={onCloseSettings}
        serverUrl={serverUrl}
        authHeaders={authHeaders}
        chatId={activeChatId}
        onSettings={onSettings}
        onOpenPlugins={onOpenPlugins}
      />

      {/* S7: "…"-Menue — buendelt die frueheren Kopfzeilen-Knoepfe wie bei ChatGPT. */}
      <MoreSheet
        visible={moreVisible}
        onClose={onCloseMore}
        chatAktiv={chatAktiv}
        speak={speak}
        onToggleSpeak={onToggleSpeak}
        onOpenSettings={onOpenSettings}
        autoMode={autoMode}
        onToggleAutoMode={onToggleAutoMode}
        thinkingEffort={thinkingEffort}
        efforts={efforts}
        onSetThinkingEffort={onSetThinkingEffort}
        answerStyle={answerStyle}
        answerStyles={answerStyles}
        onSetAnswerStyle={onSetAnswerStyle}
        memoryEnabled={memoryEnabled}
        onToggleMemory={onToggleMemory}
        onRefreshUsage={onRefreshUsage}
        verbrauchsZeile={verbrauchsZeile}
        onHandoff={onHandoff}
        onDeleteChat={onDeleteChat}
      />

      <ModelSheet
        visible={modelVisible}
        onClose={onCloseModel}
        sections={modelSections}
        activeModel={activeModel}
        onPick={onPickModel}
        maxHeight={modelMaxHeight}
        defaultModel={modelDefault}
      />
    </>
  );
}
