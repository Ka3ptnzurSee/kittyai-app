# S8 — App-Struktur-Split (Stand 18.12.2026)

Ziel war, `App.tsx` ohne Verhaltensänderung deutlich zu verkleinern.
Runde 1: **6686 → 5878 Zeilen**. Runde 2 (dieser Stand): **5878 → 5376 Zeilen**,
zusammen **−1310 (−19,6 %)**. Das Ziel „< 1800 Zeilen“ ist ohne Umbau der
Zustandslogik nicht erreichbar (Begründung unten).

> Korrektur zur Runde 1: dort stand, die von `design.test.ts`/`v04-rest.test.ts`
> geprüften Blöcke (Kopfzeile, Chatliste, Chatzeile, Composer) müssten deshalb in
> `App.tsx` bleiben. Das war falsch — die Tests lesen zwar Quelltext, aber sie
> dürfen laut Auftrag auf den neuen **Ort** zeigen. In Runde 2 wurden nur die
> `readFileSync`-Pfade je Assertion ergänzt; **kein** Muster wurde abgeschwächt.
> Zwei Muster mussten den neuen Prop-Namen mitnehmen (`sendOnEnter` statt
> `uiSettings.sendOnEnter`, `onDebouncedSearch` statt `setSuchBegriffServer`),
> weil genau dieser Name jetzt der Übergabepunkt der Komponente ist.

## Neue Module (alle nur verschoben, kein neues Verhalten)

| Datei | Zeilen | Inhalt (vorher in App.tsx) |
|---|---|---|
| `lib/appTypes.ts` | 65 | `Activity`, `Msg`, `ChatSource`, `Chat`, `Folder`, `Connector`, `ConnectedPlatform`, `SkillMeta`, `AgentMeta`, `WorkflowMeta`, `TurnState`, `Task`, `Schedule` |
| `lib/appConst.ts` | 103 | Storage-Keys, Timeouts/Limits, `StreamInterrupted`/`BackgroundDetached`/`StaleFailureDetached`, `CHAT_MODEL_OPTIONS`, `PLUGIN_TABS`, `SCHEDULE_PRESETS` |
| `lib/appHelpers.ts` | 108 | `detectBase`, `resolveImageList`, `resolveAttachments`, `isEmptyAi`, `secureGetWithRetry`, `fmtTokens`, `fmtUsd`, `loginBackendFor` |
| `ui/InfoBlocks.tsx` | 82 | `ElapsedLabel`, `CompactionBar`, `ThinkingBlock` |
| `ui/ChatSheets.tsx` | 221 | `ChatMenuSheet` (Zeilen-Menü), `MoreSheet` („…“-Menü), `ModelSheet` |
| `ui/FolderSheets.tsx` | 142 | `RenameChatModal`, `FolderModal`, `AssignFolderSheet` |
| `ui/PairGate.tsx` | 80 | `PairGateModal` (Geräte-Kopplung, iOS-Apple-Login) |
| `ui/PluginsPanel.tsx` | 199 | `ConnectorsPanel` (Plattform-Status, MCP-/eigene Connectoren, Formular), `MetaList` (Skills/Agenten/Workflows), Status-Helfer |
| `ui/TasksPanel.tsx` | 200 | `TasksPanel` (Langzeit-Aufgaben + Routinen), `TaskCard` |
| `ui/FolderBar.tsx` | 49 | `FolderBar` (Ordner-Leiste über der Chatliste) |

Muster wie bei S7 (`ui/MessageBubble.tsx`, `ui/SettingsSheet.tsx`): Props explizit,
Stile weiter aus `styles.ts`, keine Duplikate.

## Runde 2: die großen JSX-/UI-Blöcke (5878 → 5376)

| Datei | Zeilen | Inhalt (vorher in App.tsx) |
|---|---|---|
| `ui/AppHeader.tsx` | 91 | Kopfzeile: Zurück, Titel, Modellwahl-Chip, Auto-Modus, Neu, „…“ |
| `ui/ChatRow.tsx` | 71 | Chatzeile (`renderChatItem`): Titel 2 Zeilen, Metazeile, Vorschau, „…“ |
| `ui/ChatList.tsx` | 236 | Chatliste: Update-Balken, Suchfeld + Zahnrad, Trefferzeile, `FolderBar`, Quellen-/Projekt-Chips (Archiv, Werkzeug-Zeilen), `FlatList` mit „Angeheftet“/„Stern“ und leerem Zustand |
| `ui/ChatMessageList.tsx` | 228 | Nachrichtenliste: invertierte `FlatList`, „ältere Nachrichten laden“, Pilot-Verdrahtung (`onScroll`/`onContentSizeChange`), Paint-Messung, leerer Chat |
| `ui/ThinkingHeader.tsx` | 51 | Denk-/Statusblock (Reasoning, Kompaktieren, „pi denkt …“, „höre zu …“) |
| `ui/ChatBanners.tsx` | 53 | Ordner-Vorschlag + Nur-lesbar-Hinweis über dem Composer |
| `ui/Composer.tsx` | 290 | Composer: Antwort-Zitat, Anhang-Vorschau, „+“-Sheet (Bilder/Kamera/Datei/Bild erstellen/Sprachmodus + Projekt-Picker), Pill-Feld, Diktat/Stopp/Senden, Hinweiszeile |

Bewusst **nicht** ausgelagert (zu stark mit dem Zustandskern verwoben):

- `renderMessage` (25 Zeilen): reine Weiterleitung an `MessageBubble` mit 12
  Callbacks aus `App`; eigenständig wäre sie nur eine Prop-Kopie.
- Plugins-Tab-Hülle (Untertabs + `TasksPanel`/`ConnectorsPanel`/`MetaList`): 18 +
  9 Props, die 1:1 durchgereicht würden — Verschieben ohne Strukturgewinn.
- Sheets-Verdrahtung am Ende (`ChatMenuSheet`, `MoreSheet`, `ModelSheet`,
  `RenameChatModal`, `FolderModal`, `AssignFolderSheet`, `LoginScreen`,
  `PairGateModal`): je 5–11 Props, ebenfalls reine Weiterleitung.
- `VoiceMode`, `TabsHeader`, Split-View-Zweig: 3–15 Zeilen.

Die Animationswerte `micPulse`/`sendScale` bleiben in `App.tsx` (Loop-Effekt
unverändert dort), der Composer zeichnet sie nur — damit ist der Takt identisch.

## Warum nicht < 1800 Zeilen (Stand Runde 2)

Nach Runde 2 sind alle JSX-Blöcke draußen. Was bleibt (~4900 Zeilen), ist der
Zustands- und Effekt-Kern; er lässt sich nicht „verschieben“, ohne die Logik
umzubauen:

- `send()` (~244 Zeilen) und `streamChat()` (~364 Zeilen): Stream-/Resume-Pfad
  mit `useRef`-Ankern (`abortedRef`, `streamStateRef`, `lastSessionFetchRef`),
  Server-Vertrag und Timeouts.
- `reloadFromServer`/`resumeByFetch`/`reconcileFromServer`/`reloadAfterRestart`
  (~430 Zeilen): Wiederaufnahme nach Abbruch/Neustart, hängt an denselben Refs.
- Laden/Speichern: `writeChatStore`, `loadChats`, `hydrateRemoteChats`,
  `syncServerChats`, `syncChatFromServer`, Verschlüsselung
  (`secureCompat`/`secureStore`) — ~500 Zeilen.
- Picker/Anhänge (`pickImage`, `pickCameraImage`, `pickFile`,
  `generateImageInChat`, `regenerateImage`) — ~300 Zeilen, iOS-Modal-Falle.
- Diktat/Sprache (~120), Login/Connectoren (`startLogin`, `finishLogin`,
  `loginSendText`, `loginSendKey`) (~150), Aufgaben/Routinen (~130),
  Ordner (~120), Settings-Sync (~50), ~40 `useState`-Paare.
- Dazu ~130 Zeilen übrige Verdrahtung im `return` (Tabs, Sheets, VoiceMode).

Ein Hook-Split (z. B. `useChatStore`, `useStreaming`, `useAttachments`) wäre der
nächste Schritt, ändert aber Effekt-Reihenfolgen, Ref-Lebensdauern und
Abhängigkeitslisten — also Verhalten. Das ist ein eigener Sprint mit eigenen
Tests (Stream-Abbruch, Resume, Reconcile), nicht Runde 2.

## Verifikation

- `npx tsc --noEmit` → rc 0
- `npm test` → 493 Tests, 493 grün, rc 0 (1 bekannter Timing-Flake:
  `test/dilrepair.test.ts` „zu grosse Bloecke … < 200 ms“, tritt auf der Basis
  30f3ba6 genauso auf, isoliert 19/19 grün)
- Keine neuen unbenutzten Exporte; die durch das Verschieben freigewordenen
  Importe in `App.tsx` sind entfernt.
