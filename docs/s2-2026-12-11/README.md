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
