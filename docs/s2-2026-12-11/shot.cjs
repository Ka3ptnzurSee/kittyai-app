// S2-Abnahme: Web-Export der App gegen Mock-Backend, drei Viewports.
const { chromium } = require("/opt/kitty/preview-tool/node_modules/playwright-core");
const OUT = "/opt/tmp/s2mock";
const TOKEN = "mock-token-1234567890";

const mess = async (p) => p.evaluate(() => {
  const doc = document.documentElement;
  const ueber = [...document.querySelectorAll("*")].filter((el) => {
    if (el.clientWidth <= 0 || el.scrollWidth <= el.clientWidth + 1) return false;
    const st = getComputedStyle(el);
    // horizontale Scrollcontainer duerfen ueberlaufen (Filterzeile, Tabellen)
    return !["auto", "scroll"].includes(st.overflowX);
  });
  const abgeschnitten = ueber.filter((el) => getComputedStyle(el).textOverflow !== "ellipsis" && el.innerText && el.innerText.trim());
  const sichtbar = (t) => [...document.querySelectorAll("*")].some((el) => el.clientWidth > 0 && (el.innerText || "").includes(t));
  return {
    breite: window.innerWidth, hoehe: window.innerHeight,
    docUeberlauf: doc.scrollWidth > doc.clientWidth ? doc.scrollWidth - doc.clientWidth : 0,
    ueberlaufElemente: ueber.length,
    textAbgeschnitten: abgeschnitten.length,
    abgeschnittenBeispiele: abgeschnitten.slice(0, 3).map((e) => (e.innerText || "").trim().slice(0, 40)),
    ueberlaufBeispiele: ueber.slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${(e.className || "").toString().slice(0, 40)}`),
    listeSichtbar: sichtbar("Chat 1") || sichtbar("Chat 2"),
    chatLeerText: sichtbar("Chat links auswählen"),
    chatsZahl: [...document.querySelectorAll("*")].filter((el) => el.innerText && /^Chat \d+/.test(el.innerText.trim()) && el.children.length === 0).length,
  };
});

(async () => {
  const browser = await chromium.launch({
    executablePath: "/opt/pw-browsers/chromium-1208/chrome-linux64/chrome",
    args: ["--no-sandbox", "--force-device-scale-factor=1"],
  });
  const ergebnis = [];
  for (const [name, w, h] of [["iphone-390", 390, 844], ["ipad-hoch-1024", 1024, 1366], ["ipad-quer-1366", 1366, 1024]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
    await p.goto("http://127.0.0.1:8090/", { waitUntil: "domcontentloaded", timeout: 60000 });
    await p.evaluate((t) => localStorage.setItem("pi-api-token", t), TOKEN);
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(3000);
    const leer = await mess(p);
    await p.screenshot({ path: `${OUT}/s2-${name}-liste.png` });
    // ersten Chat oeffnen
    const zeile = p.getByText("Chat 2", { exact: true }).first();
    let geoeffnet = false;
    try { await zeile.click({ timeout: 5000 }); geoeffnet = true; } catch { }
    await p.waitForTimeout(1500);
    const offen = await mess(p);
    await p.screenshot({ path: `${OUT}/s2-${name}-chat.png` });
    ergebnis.push({ name, w, h, geoeffnet, leer, offen, errs: errs.slice(0, 3) });
    await ctx.close();
  }
  require("fs").writeFileSync(OUT + "/s2-messung.json", JSON.stringify(ergebnis, null, 1));
  for (const e of ergebnis) console.log(e.name, "liste+chat:", e.offen.listeSichtbar, "| docUeberlauf:", e.offen.docUeberlauf, "| ueberlaufElemente:", e.offen.ueberlaufElemente, "| textAbgeschnitten:", e.offen.textAbgeschnitten, "| errs:", e.errs.length);
  await browser.close();
})();
