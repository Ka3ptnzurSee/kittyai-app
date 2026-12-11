# S2-Abnahme (iPad-Layout) — 11.12.2026

## Aufbau der Messung
- `npx expo export -p web --output-dir web-dist-s2` (Expo 57, react-native-web 0.21).
- Bundle-Patch im Messlauf: `https://hashtagweinboehla.de[/kittyai]` → `http://127.0.0.1:8090`,
  damit der Export **gegen das Mock-Backend** (`server.py`, gleiche Origin) läuft.
  Der Patch betrifft nur die Messkopie, nicht den App-Code.
- `shot.cjs` (Playwright-Chromium aus `/opt/pw-browsers`) lädt die App, setzt den
  Geräte-Token in `localStorage` (`pi-api-token`), misst und screenshottet.

## Ergebnis (gemessen, `s2-messung.json`)
| Größe | Liste + Chat gleichzeitig | Dokument-Überlauf | abgeschnittene Texte | JS-Fehler |
|---|---|---|---|---|
| 390×844 (iPhone) | nein (Stack, wie vorher) | 0 px | 0 | 0 |
| 1024×1366 (iPad hoch) | ja | 0 px | 0 | 0 |
| 1366×1024 (iPad quer) | ja | 0 px | 0 | 0 |

## Offener Fund (nicht S2, aber dabei gemessen)
Im Web-Export rendert die Nachrichtenliste **keine** Zellen: `listData` hat 6 Einträge,
`visibleMessages` 6, aber im DOM existiert kein Scrollcontainer mit Höhe.
Der Composer sitzt dadurch oben statt unten — identisch bei 390 px und 1024 px, also
unabhängig vom Split-Layout. Auf iOS nativ ist der Verlauf sichtbar (Per nutzt ihn täglich).
Der Mock liefert echte Nachrichten (`/api/session/<id>` → 6 Messages), daran lag es nicht.

## Nachtrag 11.12.2026 21:00 — offener Web-Fund GELÖST

Der zuvor dokumentierte Fund („invertierte FlatList rendert im Web-Export keine Zellen,
Composer sitzt oben") ist **behoben**. Ursache war nicht die Invertierung, sondern die
Prop `refreshControl`:

| Variante (iPad 1024, Chat geöffnet) | Chat-Container-Kinder | Nachricht im DOM |
|---|---|---|
| mit `refreshControl={<PullToRefresh/>}` | `[0, 125]` — Liste h=0, 0 Kinder | nein |
| ohne `refreshControl` | `[1144, 125]` | ja |

`react-native-web` rendert den `RefreshControl` als Inhalt des ScrollView und die
FlatList bleibt leer. Nativ (iOS/Android) ist `refreshControl` unverändert aktiv, nur
`Platform.OS === "web"` lässt die Prop weg (`App.tsx`, Kommentar an der Stelle).

Messung mit Verlauf (`s2-messung-verlauf.json`, Mock mit 24 Chats und echten Nachrichten):

| Layout | Scroller | Chat-Kinder | Nachricht im DOM | docUeberlauf |
|---|---|---|---|---|
| iPhone 390×844 | 1 (622 px) | `[57, 40, 622, 125]` | ja | 0 px |
| iPad hoch 1024×1366 | 2 (347 px Liste, 676 px Chat) | `[1144, 125]` | ja | 0 px |
| iPad quer 1366×1024 | 2 (379 px Liste, 986 px Chat) | `[802, 125]` | ja | 0 px |

Screenshots: `s2-iphone-390-verlauf.png`, `s2-ipad-hoch-1024-verlauf.png`,
`s2-ipad-quer-1366-verlauf.png` — die Tabelle im Verlauf ist ein gerendertes
DIL-Widget, der Chat liegt rechts neben der Liste.
