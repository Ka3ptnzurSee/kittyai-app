import { test } from "node:test";
import assert from "node:assert";
import { allowLoginUrl, loginAllowedDir } from "../lib/loginUrl.ts";

const T = "3be244435938d5fb7d8cff5a8ef456b6f2bd3124915b84ad";
const URL_ = `https://hashtagweinboehla.de/kittyai/login-browser/${T}/vnc.html#autoconnect=1&resize=scale`;

test("loginAllowedDir leitet den Session-Ordner aus der Datei-URL ab", () => {
  assert.strictEqual(loginAllowedDir(URL_), `https://hashtagweinboehla.de/kittyai/login-browser/${T}/`);
  assert.strictEqual(loginAllowedDir(null), "");
  assert.strictEqual(loginAllowedDir(""), "");
});

test("Login-Screen: Seite selbst und noVNC-Assets sind erlaubt", () => {
  assert.strictEqual(allowLoginUrl(URL_, URL_), true);
  assert.strictEqual(allowLoginUrl(URL_, `https://hashtagweinboehla.de/kittyai/login-browser/${T}/vnc.html`), true);
  for (const a of [
    `https://hashtagweinboehla.de/kittyai/login-browser/${T}/app/ui.js`,
    `https://hashtagweinboehla.de/kittyai/login-browser/${T}/core/rfb.js`,
    `https://hashtagweinboehla.de/kittyai/login-browser/${T}/app/styles/base.css`,
  ]) {
    assert.strictEqual(allowLoginUrl(URL_, a), true, a);
  }
});

test("Login-Screen: fremde Seiten und fremde Tickets bleiben gesperrt", () => {
  const other = "f".repeat(48);
  assert.strictEqual(allowLoginUrl(URL_, "https://hashtagweinboehla.de/kittyai/api/chats"), false);
  assert.strictEqual(allowLoginUrl(URL_, "https://evil.example/phish.html"), false);
  assert.strictEqual(allowLoginUrl(URL_, `https://hashtagweinboehla.de/kittyai/login-browser/${other}/vnc.html`), false);
  assert.strictEqual(allowLoginUrl(URL_, `https://hashtagweinboehla.de.evil.example/kittyai/login-browser/${T}/app/ui.js`), false);
  assert.strictEqual(allowLoginUrl(URL_, ""), false);
  assert.strictEqual(allowLoginUrl(null, URL_), false);
});
