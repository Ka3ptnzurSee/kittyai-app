# Changelog — KittyAI App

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
