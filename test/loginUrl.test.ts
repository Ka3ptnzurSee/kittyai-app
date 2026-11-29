import { test } from "node:test";
import assert from "node:assert";
import { allowLoginUrl, loginAllowedDir, loginAllowedOrigin } from "../lib/loginUrl.ts";

const T = "3be244435938d5fb7d8cff5a8ef456b6f2bd3124915b84ad";
const ORIGIN = "https://hashtagweinboehla.de";
const DIR = `${ORIGIN}/login-browser/${T}/`;
const URL_ = `${DIR}vnc.html#autoconnect=1&resize=scale`;
const KITTY_DIR = `${ORIGIN}/kittyai/login-browser/${T}/`;
const KITTY_URL = `${KITTY_DIR}vnc.html#autoconnect=1`;

test("loginAllowedDir liefert Origin + Session-Ordner", () => {
  assert.strictEqual(loginAllowedDir(URL_), DIR);
  assert.strictEqual(loginAllowedDir(KITTY_URL), KITTY_DIR);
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
    assert.strictEqual(allowLoginUrl(base.u, `${base.d}`), true);
    for (const a of ["app/ui.js", "core/rfb.js", "app/styles/base.css", "app/images/novnc.png"]) {
      assert.strictEqual(allowLoginUrl(base.u, `${base.d}${a}`), true, a);
    }
  }
});

test("Login-Screen: fremde Hosts, Tickets und Pfade bleiben gesperrt", () => {
  const other = "f".repeat(48);
  for (const bad of [
    `${ORIGIN}/kittyai/api/chats`,
    "https://evil.example/phish.html",
    `${DIR}vnc.html/../../kittyai/api/chats`,
    `${DIR}../../../../kittyai/api/chats`,
    `${DIR}%2e%2e/%2e%2e/api/chats`,
    `${DIR}..%2f..%2fapi%2fchats`,
    `${DIR}..\\..\\api\\chats`,
    `${ORIGIN}/login-browser/${other}/vnc.html`,
    "https://hashtagweinboehla.de.evil.example/login-browser/" + T + "/app/ui.js",
    `https://user:pw@hashtagweinboehla.de/login-browser/${T}/vnc.html`,
    `http://hashtagweinboehla.de/login-browser/${T}/vnc.html`,
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "",
  ]) {
    assert.strictEqual(allowLoginUrl(URL_, bad), false, bad);
  }
});

test("Login-Screen: unbrauchbare Basis-URL sperrt alles (fail-closed)", () => {
  for (const base of [
    null,
    undefined,
    "",
    "   ",
    "https://hashtagweinboehla.de",
    `${ORIGIN}/login-browser/`,
    `${ORIGIN}/login-browser/${T}`,           // ohne Slash: kein Ordner ableitbar
    `${ORIGIN}/login-browser/short/vnc.html`, // Ticket zu kurz
    "javascript:alert(1)",
  ]) {
    assert.strictEqual(loginAllowedDir(base), "", String(base));
    assert.strictEqual(loginAllowedUrlSafe(base), false, String(base));
  }
  function loginAllowedUrlSafe(base: string | null | undefined) {
    return allowLoginUrl(base, URL_);
  }
});

test("Login-Screen: Gross-/Kleinschreibung des Hosts und Unicode-Pfade", () => {
  assert.strictEqual(allowLoginUrl(URL_, URL_.replace("https://hashtagweinboehla.de", "https://HASHTAGWEINBOEHLA.de")), true);
  assert.strictEqual(allowLoginUrl(URL_, `${DIR}app/%C3%BCbung.js`), true);
  assert.strictEqual(allowLoginUrl(URL_, `${DIR}%ZZ`), false);
});
