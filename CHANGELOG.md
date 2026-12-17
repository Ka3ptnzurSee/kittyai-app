# Changelog — KittyAI App

## 0.4.0 — 2026-12-17

Einstellungen wirken, Chats sind auf allen Geräten gleich, Version ist in der App sichtbar.

- **Einstellungen wirken wirklich.** Sprache (`de`/`en`), Gedächtnis, Werkzeug-Schritte,
  Denk-Block und Auto-Verdichten werden serverseitig gelesen (`PI_SETTINGS_FILE` pro Turn)
  statt nur lokal gespeichert. Sprache live belegt: `en` → englische Antwort, `de` → deutsch.
- **Toter Auto-Modus-Regler entfernt.** Auto-Modus wird im Chat-Chip geschaltet, nicht in
  den Einstellungen; der Regler hatte keine Wirkung.
- **Werkzeug-Karten und Denk-Block** hängen an `showActivity` / `showThinking` aus
  `GET /api/settings` und werden beim Umschalten sofort neu gezeichnet.
- **Chat-Sync iPhone ↔ iPad**: Server-Liste (`/api/chats`) ist die Wahrheit, 4-s-Abgleich,
  Löschungen als Tombstones, Hüllen verschlüsselt (`pi-chats-remote-v1.enc`).
- **Antwort überlebt App-Ende und Server-Neustart**: Turn-Events bleiben serverseitig,
  die App hängt sich beim Zurückkommen an dieselbe Sequenz.
- **UI-Split**: `App.tsx` 6.784 → 6.177 Zeilen, Styles/Blöcke ausgelagert nach `styles.ts`,
  `ui/MessageBubble.tsx`, `ui/SettingsSheet.tsx`, `ui/ProjectsSection.tsx` (+ `secureCompat.ts`).
- **Versionsanzeige** im Einstellungsblatt (Version + Build).

## 0.3.0 — 2026-12-02

Antworten überleben App-Ende, Server-Neustart und Gerätewechsel.

- **Antwort läuft weiter, wenn die App zu ist.** Der Turn lebt serverseitig weiter;
  beim Zurückkommen hängt sich die App an dieselbe Sequenz an (`GET /api/turn/<id>`)
  statt die Session neu zu laden. Kein „wird geladen …", keine Fehlerkarte.
- **Zweites Gerät liest live mit.** iPad und iPhone teilen den Chat: das Gerät, das
  nicht gesendet hat, holt die fehlende Frage, legt die Blase an und hängt sich
  lesend an den laufenden Turn (`GET /api/chat/<id>/stream?turnId=&since=`).
  Der Lese-Pfad kann keinen neuen Turn starten.
- **Genau ein Push je Chat und Turn.** Antwort-Push trägt `collapseId`/`threadId`
  (`chat:<hash>`) und `turnId`/`seq` — das neue Banner ersetzt das alte, statt zu stapeln,
  und die App findet den Turn direkt wieder.
- **Abschluss ist serverseitig dauerhaft.** Das `done`-Event liegt in `turn_events`,
  damit ein Gerät, das erst nach dem Ende kommt oder nach einem Neustart abholt,
  dieselbe Antwort sieht.
- **Turn-Schutz.** Modellwechsel und Idle-Sweeper töten keinen laufenden Turn mehr;
  ein verwaister Turn wird als `interrupted` erkannt und genau einmal neu erzeugt.
- **Kein stderr-Kleben.** Eine einzelne stderr-Zeile gilt 30 s als Fortschritt und
  wird von echten Turn-Events gelöscht — ein hängender Turn wird nicht mehr
  fälschlich abgebrochen.
