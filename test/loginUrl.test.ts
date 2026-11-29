import { test } from "node:test";
import assert from "node:assert";
import { allowLoginUrl, loginAllowedDir, loginAllowedOrigin } from "../lib/loginUrl.ts";

const T = "3be244435938d5fb7d8cff5a8ef456b6f2bd3124915b84ad";
const ORIGIN = "https://hashtagweinboehla.de";
const DIR = `${ORIGIN}/login-browser/${T}/`;
const URL_ = `${DIR}vnc.html#autoconnect=1&resize=scale`;
const KITTY_DIR = `${ORIGIN}/kittyai/login-browser/${T}/`;
const KITTY_URL = `${KITTY_DIR}vnc.html#autoconnect=1`;

test("loginAllowedDir/loginAllowedOrigin liefern Origin + Session-Ordner", () => {
  assert.strictEqual(loginAllowedDir(URL_), DIR);
  assert.strictEqual(loginAllowedDir(KITTY_URL), KITTY_DIR);
  assert.strictEqual(loginAllowedDir(`${DIR}vnc.html?x=1#y=2`), DIR);
  assert.strictEqual(loginAllowedOrigin(URL_), ORIGIN);
  assert.strictEqual(loginAllowedOrigin(KITTY_URL), ORIGIN);
});

test("Login-Screen: Seite selbst und noVNC-Assets sind erlaubt", () => {
  for (const base of [
    { u: URL_, d: DIR },
    { u: KITTY_URL, d: KITTY_DIR },
  ]) {
    assert.strictEqual(allowLoginUrl(base.u, base.u), true);
    assert.strictEqual(allowLoginUrl(base.u, `${base.d}vnc.html`), true);
    assert.strictEqual(allowLoginUrl(base.u, base.d), true);
    for (const a of ["app/ui.js", "core/rfb.js", "app/styles/base.css", "app/images/novnc.png", "app/%C3%BCbung.js"]) {
      assert.strictEqual(allowLoginUrl(base.u, `${base.d}${a}`), true, a);
    }
  }
});

test("Login-Screen: Sitzungsparameter aus dem Server-Fragment bleiben erlaubt", () => {
  // Genau die Form, die login-screen.js baut (Fragment wird lokal in den Query gehoben).
  const full = `${DIR}vnc.html#autoconnect=1&resize=scale&reconnect=1&reconnect_delay=1500&view_only=0&path=websockify&password=abc123`;
  assert.strictEqual(allowLoginUrl(URL_, full), true);
  assert.strictEqual(allowLoginUrl(URL_, `${DIR}vnc.html?autoconnect=1&path=websockify&password=abc123`), true);
  assert.strictEqual(allowLoginUrl(URL_, `${DIR}vnc.html?path=websockify`), true);
});

test("Login-Screen: Routing-Parameter (host/port/encrypt/token/path) werden abgewiesen", () => {
  for (const bad of [
    `${DIR}vnc.html#host=evil.example`,
    `${DIR}vnc.html?host=evil.example&port=443`,
    `${DIR}vnc.html#port=5900`,
    `${DIR}vnc.html?encrypt=0`,
    `${DIR}vnc.html#token=abc`,
    `${DIR}vnc.html#path=https://evil.example/`,
    `${DIR}vnc.html?path=/websockify`,
    `${DIR}vnc.html#path=..%2F..%2Fapi`,
    `${DIR}vnc.html?path=..\\..\\api`,
    `${DIR}vnc.html#path=%252e%252e%252fapi`,
    `${DIR}vnc.html?path=%252e%252e%252f%252e%252e%252fapi`,
  ]) {
    assert.strictEqual(allowLoginUrl(URL_, bad), false, bad);
  }
});

test("Login-Screen: fremde Hosts, Tickets, Schemata und Pfad-Escapes bleiben gesperrt", () => {
  const other = "f".repeat(48);
  for (const n of [47, 49, 50]) {
    const t = "a".repeat(n);
    assert.strictEqual(allowLoginUrl(URL_, `${ORIGIN}/login-browser/${t}/vnc.html`), false, `Ticketlaenge ${n}`);
  }
  for (const bad of [
    `${ORIGIN}/kittyai/api/chats`,
    "https://evil.example/phish.html",
    `${DIR}vnc.html/../../kittyai/api/chats`,
    `${DIR}../../../../kittyai/api/chats`,
    `${DIR}%2e%2e/%2e%2e/api/chats`,
    `${DIR}..%2f..%2fapi%2fchats`,
    `${DIR}..\\..\\api\\chats`,
    `${DIR}%252e%252e%252f%252e%252e%252fapi`,
    `${DIR}%25252e%25252e/api`,
    `${DIR}%2525252e%2525252e/api/chats`,
    `${DIR}vnc.html%C`,
    `${DIR}vnc.html%2`,
    `${DIR}vnc.html#host=evil.example#again`,
    `${DIR}%c0%ae%c0%ae/api`,
    `${ORIGIN}/login-browser/${other}/vnc.html`,
    `${ORIGIN}/login-browser/${T.toUpperCase()}/vnc.html`,
    "https://hashtagweinboehla.de.evil.example/login-browser/" + T + "/app/ui.js",
    `https://user:pw@hashtagweinboehla.de/login-browser/${T}/vnc.html`,
    `http://hashtagweinboehla.de/login-browser/${T}/vnc.html`,
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    `${DIR}%ZZ`,
    "",
  ]) {
    assert.strictEqual(allowLoginUrl(URL_, bad), false, bad);
  }
});

test("Login-Screen: unbrauchbare Basis-URL sperrt alles (fail-closed)", () => {
  const bases: (string | null | undefined)[] = [
    null,
    undefined,
    "",
    "   ",
    "https://hashtagweinboehla.de",
    `${ORIGIN}/login-browser/`,
    `${ORIGIN}/login-browser/${T}`,
    `${ORIGIN}/login-browser/${T.slice(0, 16)}/vnc.html`,
    "javascript:alert(1)",
  ];
  for (const base of bases) {
    assert.strictEqual(loginAllowedDir(base), "", String(base));
    assert.strictEqual(loginAllowedOrigin(base), "", String(base));
    assert.strictEqual(allowLoginUrl(base, URL_), false, String(base));
  }
});

test("Login-Screen: Host-Schreibweise, Port und IDN", () => {
  // Host wird von URL normalisiert (case-insensitive, :443 ist der Standardport).
  assert.strictEqual(allowLoginUrl(URL_, URL_.replace(ORIGIN, "https://HASHTAGWEINBOEHLA.de")), true);
  assert.strictEqual(allowLoginUrl(URL_, URL_.replace(ORIGIN, `${ORIGIN}:443`)), true);
  assert.strictEqual(allowLoginUrl(URL_, URL_.replace(ORIGIN, `${ORIGIN}:8443`)), false);
  assert.strictEqual(allowLoginUrl(URL_, URL_.replace("hashtagweinboehla.de", "xn--hastagweinbehla-8vb.de")), false);
});

