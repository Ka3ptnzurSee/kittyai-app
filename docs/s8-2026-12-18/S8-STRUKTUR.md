# S8 — App-Struktur-Split (Stand 18.12.2026)

Ziel war, `App.tsx` ohne Verhaltensänderung deutlich zu verkleinern. Ergebnis:
**6686 → 5878 Zeilen** (−808, −12,1 %). Das Ziel „< 1800 Zeilen“ ist mit den
bestehenden Tests **nicht** sauber erreichbar (Begründung unten).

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

## Warum nicht < 1800 Zeilen

`test/design.test.ts` und `test/v04-rest.test.ts` lesen `App.tsx` **als Text** und
prüfen Muster, die mitten in Liste, Kopfzeile und Composer liegen. Diese Blöcke
müssen deshalb in `App.tsx` bleiben (Teständerungen sind laut Auftrag nur als
reine Pfadanpassung erlaubt, und die Muster verteilen sich über mehrere Dateien):

- Composer: `styles.composerPlus`, `styles.composerField`, `Math.round(16 * fontScale)`,
  `submitBehavior`, `returnKeyType` (v04-rest E)
- Kopfzeile: `accessibilityLabel="Mehr Optionen"` (design S7)
- Chatliste: `Angeheftet`, `Stern`, `setArchivAnzeigen`,
  `archivAnzeigen ? !!c.archived : !c.archived`, `archivAnzeigen ? "Archiv ist leer" …`,
  `Vorschlag: ${s}`, `SearchField debounceMs={300}`, Chatzeilen-Muster
  (`numberOfLines={2} ellipsizeMode="tail"`, `srcText || "App"` + `showTimestamps`)
- Verlaufs-Logik: `editUserMessage`/`/api/chat/truncate`, `keepUserTurnsBefore`,
  `editBusyRef`, Projekt-Picker (`Kein Projekt`, `projectsList.map`, `composerProjectChip`)
- Streaming: `durationMs?: number; sources?: unknown[]`, `normalizeSources(d.sources)`,
  `Speech.speak(text, { language: "de-DE", rate: uiSettings.ttsSpeed })`,
  `setHapticsEnabled(uiSettings.haptics)`

Der Rest von `App.tsx` (~4000 Zeilen) ist der Zustands- und Effekt-Kern
(`chats`, `busyChatIds`, Stream-/Resume-Pfad, `send()` mit 53 Abhängigkeiten).
Den in Hooks zu zerlegen ist kein mechanisches Verschieben mehr, sondern ein
Umbau der Kernlogik — das widerspricht „keine Verhaltensänderung“ in diesem Sprint.

## Verifikation

- `npx tsc --noEmit` → rc 0
- `npm test` → 493 Tests, 493 grün (1 bekannter Timing-Flake:
  `test/dilrepair.test.ts` „zu grosse Bloecke … < 200 ms“, tritt auf der Basis
  30f3ba6 genauso auf, isoliert 19/19 grün)
- Keine neuen unbenutzten Exporte; die durch das Verschieben freigewordenen
  Importe in `App.tsx` sind entfernt.
