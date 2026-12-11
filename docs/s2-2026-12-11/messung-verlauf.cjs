const { chromium } = require("/opt/kitty/preview-tool/node_modules/playwright-core");
const fs = require("fs");
(async () => {
  const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1208/chrome-linux64/chrome", args: ["--no-sandbox"] });
  const ergebnis = [];
  for (const [name, w, h] of [["iphone-390", 390, 844], ["ipad-hoch-1024", 1024, 1366], ["ipad-quer-1366", 1366, 1024]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: w < 700, hasTouch: w < 700 });
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
    await p.goto("http://127.0.0.1:8090/", { waitUntil: "domcontentloaded" });
    await p.evaluate(() => localStorage.setItem("pi-api-token", "mock-token-1234567890"));
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForTimeout(3000);
    await p.getByText("Chat 2", { exact: true }).first().click();
    await p.waitForTimeout(3000);
    const m = await p.evaluate(() => {
      const de = document.documentElement;
      const feld = [...document.querySelectorAll("textarea")].find((e) => (e.placeholder || "").includes("Nachricht"));
      const cont = feld && feld.closest("div[class*=r-13awgt0]");
      const scroller = [...document.querySelectorAll("div")].filter((d) => ["auto", "scroll"].includes(getComputedStyle(d).overflowY));
      const text = document.body.textContent || "";
      return {
        docUeberlauf: Math.max(0, de.scrollWidth - de.clientWidth),
        scroller: scroller.map((s) => ({ h: Math.round(s.getBoundingClientRect().height), w: Math.round(s.getBoundingClientRect().width), x: Math.round(s.getBoundingClientRect().x) })),
        chatKinder: cont ? [...cont.children].map((c) => Math.round(c.getBoundingClientRect().height)) : null,
        nachrichtDa: text.includes("Bau mir eine"),
        tabelleDa: text.includes("Widget"),
        errs: [],
      };
    });
    await p.screenshot({ path: `/opt/tmp/s2mock/${name}-v2.png`, fullPage: false });
    ergebnis.push({ name, ...m });
    await ctx.close();
  }
  fs.writeFileSync("/opt/tmp/s2mock/messung-v2.json", JSON.stringify(ergebnis, null, 1));
  console.log(JSON.stringify(ergebnis, null, 1));
  await b.close();
})();
