#!/usr/bin/env python3
"""Mock-Backend fuer den Web-Export: liefert web-dist-s2 statisch und die /api/*-Antworten,
die die App beim Start braucht. Alles wird geloggt (Pfad + Query), damit man sieht,
was die App wirklich anfragt."""
import json, os, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

ROOT = os.environ.get("MOCK_ROOT", "/opt/kitty/app/web-dist-s2")
PORT = int(os.environ.get("MOCK_PORT", "8090"))
LOG = "/opt/tmp/s2mock/api.log"

def huellen(n=24):
    return [{
        "id": f"chat-{i:03d}",
        "key": f"2026-12-{11-i%9:02d}T{8+i%12:02d}-00-00_{i:04x}",
        "title": ("Sehr langer Chat-Titel Nummer %d fuer die Spaltenbreite" % i) if i % 3 == 0 else f"Chat {i}",
        "updatedAt": 1_765_000_000_000 - i * 3_600_000,
        "messageCount": 3 + i,
        "preview": "Antwort mit Umlauten äöü und Emoji 🎿 " * 2,
        "source": "app" if i % 2 == 0 else "whatsapp",
        "readOnly": i % 2 == 1,
    } for i in range(n)]

def nachrichten(key):
    """Ein kurzer, realistischer Verlauf — inklusive Umlauten, Emoji und einer DIL-Tabelle,
    damit die Liste echten Inhalt rendert (leer kollabiert sie im Web-Export auf 0 px)."""
    return [
        {"id": "m1", "role": "user", "text": "Bau mir eine Übersicht meiner Trainingswochen mit äöü."},
        {"id": "m2", "role": "assistant", "text": "Hier ist die Übersicht:\n\n```dil\n" + json.dumps({"type": "Table", "props": {"columns": ["Woche", "Umfang"], "rows": [["KW 44", "12,4 km"], ["KW 45", "8,1 km"]]}}).replace("\\u", "\\u") + "\n```\n\nSoll ich die Intensität dazu nehmen?"},
        {"id": "m3", "role": "user", "text": "Ja, bitte mit Intensität."},
        {"id": "m4", "role": "assistant", "text": "Intensität lag im Schnitt bei 78 % HFmax — zwei Einheiten waren Intervalle."},
        {"id": "m5", "role": "user", "text": "Danke 🎿"},
        {"id": "m6", "role": "assistant", "text": "Gern. Nächste Woche plane ich 14 km mit einem längeren Lauf am Wochenende."},
    ]


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        with open(LOG, "a") as f:
            f.write("%s %s\n" % (self.command, self.path))

    def _json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type,Authorization,X-API-Token")
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        p = u.path
        if p == "/api/health":
            return self._json({"ok": True, "authRequired": False, "version": "mock"})
        if p == "/api/chats":
            q = parse_qs(u.query)
            return self._json({"ok": True, "total": 24, "chats": huellen()})
        if p == "/api/meta":
            return self._json({"ok": True, "models": [], "connectors": [], "skills": [], "agents": [],
                               "workflows": [], "platforms": []})
        if p.startswith("/api/usage") or p.startswith("/api/balance"):
            return self._json({"ok": True, "tokens": 0, "cost": 0, "total": 0, "byProvider": {}})
        if p.startswith("/api/session/"):
            return self._json({"ok": True, "messages": nachrichten(p.rsplit("/", 1)[-1])})
        if p.startswith("/api/"):
            return self._json({"ok": True})
        return super().do_GET()

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n) if n else b""
        with open(LOG, "a") as f:
            f.write("POST %s body=%s\n" % (self.path, body[:200].decode("utf-8", "replace")))
        return self._json({"ok": True})

if __name__ == "__main__":
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    print("mock auf 127.0.0.1:%d root=%s" % (PORT, ROOT), flush=True)
    srv.serve_forever()
