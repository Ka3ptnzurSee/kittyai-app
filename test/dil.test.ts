import { test } from "node:test";
import assert from "node:assert";
import {
  parseDil,
  resolveDilRoot,
  resolveDil,
  evalCel,
  resolveValueAtPath,
  isKnownWidget,
  isDilV2,
  WIDGET_PROPS,
  CONTROL_FLOW_WIDGETS,
  splitDilBlocks,
  DilCelError,
  isSafeImageSrc,
  umlFlaechen,
  sliderWert,
  cellWert,
} from "../dil.ts";
import { absoluteImageUri } from "../lib.ts";
import { applyAction, createRuntime } from "../dilstate.ts";

test("parseDil erkennt Text-Knoten", () => {
  assert.strictEqual(parseDil("hallo"), "hallo");
  assert.strictEqual(parseDil(42), "42");
  assert.strictEqual(parseDil(null), "");
});

test("parseDil erkennt v2 (code/compiledDil)", () => {
  const v2 = parseDil({ code: "function render(){ return 1 }", appData: { x: 1 } });
  assert.deepStrictEqual(v2, { kind: "v2", code: "function render(){ return 1 }", compiledDil: undefined, appData: { x: 1 }, constants: undefined, clientDefinedWidgets: undefined, requiredComponents: undefined });
});

test("parseDil liest props-Block und reservierte Keys", () => {
  const node = parseDil({ type: "Box", props: { gap: 8 }, children: ["a"], id: "n1", key: "k1" });
  assert.deepStrictEqual(node, { type: "Box", props: { gap: 8 }, children: ["a"], id: "n1", key: "k1" });
});

test("parseDil übernimmt flache Props neben props-Block", () => {
  const node = parseDil({ type: "Button", label: "OK", props: { variant: "primary" } }) as Record<string, unknown>;
  assert.strictEqual(node.label, "OK");
  assert.deepStrictEqual(node.props, { variant: "primary" });
});

test("resolveDil rendert Text und verschachtelte Widgets", () => {
  const tree = resolveDilRoot({ type: "Col", props: { gap: 8 }, children: ["Hallo", { type: "Text", value: "Welt" }] });
  assert.deepStrictEqual(tree, [
    { kind: "widget", type: "Col", props: { gap: 8 }, children: [
      { kind: "text", text: "Hallo" },
      { kind: "widget", type: "Text", props: { value: "Welt" }, children: [] },
    ] },
  ]);
});

test("resolveDil löst $prop via CEL gegen den Scope auf", () => {
  const tree = resolveDilRoot(
    { type: "Text", $value: "item.name" },
    { item: { name: "Per" } },
  );
  assert.deepStrictEqual(tree, [{ kind: "widget", type: "Text", props: { $value: "Per" }, children: [] }]);
});

test("resolveDil: Show rendert Kinder nur wenn when wahr", () => {
  const on = resolveDilRoot({ type: "Show", when: true, children: ["sichtbar"] });
  assert.deepStrictEqual(on, [{ kind: "text", text: "sichtbar" }]);
  const off = resolveDilRoot({ type: "Show", when: false, children: ["unsichtbar"] });
  assert.deepStrictEqual(off, []);
});

test("resolveDil: Show löst dynamisches $when via CEL auf", () => {
  const on = resolveDilRoot({ type: "Show", when: "$flag", children: ["sichtbar"] }, { flag: true });
  assert.deepStrictEqual(on, [{ kind: "text", text: "sichtbar" }]);
  const off = resolveDilRoot({ type: "Show", when: "$flag", children: ["unsichtbar"] }, { flag: false });
  assert.deepStrictEqual(off, []);
});

test("resolveDil: Show konsumiert ShowElse (if/else-Semantik)", () => {
  const on = resolveDilRoot({ type: "Show", when: true, children: ["A", { type: "ShowElse", children: ["B"] }] });
  assert.deepStrictEqual(on, [{ kind: "text", text: "A" }]);
  const off = resolveDilRoot({ type: "Show", when: false, children: ["A", { type: "ShowElse", children: ["B"] }] });
  assert.deepStrictEqual(off, [{ kind: "text", text: "B" }]);
});

test("resolveDil: tief verschachteltes Each crasht nicht (Knoten-Budget)", () => {
  const arr = Array.from({ length: 40 }, (_, i) => i);
  let tree: ReturnType<typeof resolveDilRoot> = [];
  assert.doesNotThrow(() => {
    tree = resolveDilRoot({
      type: "Each", of: arr, children: [
        { type: "Each", of: arr, children: [
          { type: "Each", of: arr, children: [{ type: "Text", value: "x" }] },
        ] },
      ],
    });
  });
  assert.ok(tree.length > 0);
  assert.ok(tree.length <= 10_000);
});

test("resolveDil: verschachteltes Each mit leeren children umgeht Budget nicht", () => {
  // Iterationen müssen gegen das Budget zählen — sonst exponentieller Hang bei no-op-Kindern.
  const arr = Array.from({ length: 500 }, (_, i) => i);
  let tree: ReturnType<typeof resolveDilRoot> = [];
  assert.doesNotThrow(() => {
    tree = resolveDilRoot({
      type: "Each", of: arr, children: [
        { type: "Each", of: arr, children: [] },
      ],
    });
  });
  assert.ok(tree.length <= 500); // äußeres Each wird vom Budget gestoppt
});

test("resolveDil: defekter CEL-Ausdruck killt nicht den ganzen Block", () => {
  const tree = resolveDilRoot({ type: "Col", children: [
    { type: "Text", $value: "foo ?? bar" },
    { type: "Text", value: "ok" },
  ] });
  assert.strictEqual(tree.length, 1);
  const col = tree[0] as { kind: "widget"; type: string; children: unknown[] };
  assert.strictEqual(col.type, "Col");
  assert.strictEqual(col.children.length, 2); // defekter Ausdruck wird als Literal gezeigt, "ok" bleibt
});

test("isSafeImageSrc erlaubt nur https und data:image/*", () => {
  assert.strictEqual(isSafeImageSrc("https://x.de/b.jpg"), true);
  assert.strictEqual(isSafeImageSrc("data:image/png;base64,AAAA"), true);
  assert.strictEqual(isSafeImageSrc("http://x.de/b.jpg"), false);
  assert.strictEqual(isSafeImageSrc("file:///etc/passwd"), false);
  assert.strictEqual(isSafeImageSrc("data:image/svg+xml;base64,AAAA"), false);
  assert.strictEqual(isSafeImageSrc("https://127.0.0.1/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://localhost/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://192.168.1.1/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://169.254.169.254/a.png"), false);
  // userinfo-Trick + DNS-Rebinding-artige Hosts (Regression aus Review Runde 1)
  assert.strictEqual(isSafeImageSrc("https://irgendwas@127.0.0.1/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://user:pass@10.0.0.1/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://localhost.evil.com/a.png"), true); // echter öffentlicher Host bleibt erlaubt
});

test("isSafeImageSrc blockt IPv6-/IP-Notations-Bypässe (Review Runde 2)", () => {
  // IPv4-mapped IPv6 → eingebettete IPv4 ist Loopback/private
  assert.strictEqual(isSafeImageSrc("https://[::ffff:127.0.0.1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[::ffff:10.0.0.1]/a.png"), false);
  // IPv6-Literal: loopback/unspec/link-local/ULA
  assert.strictEqual(isSafeImageSrc("https://[::1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[::]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[fe80::1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[fc00::1]/a.png"), false);
  // Integer/Hex/Oktal-Notation normalisiert zu Loopback (WHATWG)
  assert.strictEqual(isSafeImageSrc("https://2130706433/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://0x7f000001/a.png"), false);
  // trailing dot + „this host" + CGNAT
  assert.strictEqual(isSafeImageSrc("https://localhost.:8080/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://0.0.0.0/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://100.64.0.1/a.png"), false);
  // IPv4-eingebettete IPv6 (IPv4-compatible/translated/NAT64) + DNS-Rebinding (Review Runde 3)
  assert.strictEqual(isSafeImageSrc("https://[::127.0.0.1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[::10.0.0.1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[::ffff:0:127.0.0.1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[64:ff9b::127.0.0.1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://[64:ff9b::10.0.0.1]/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://lvh.me/a.png"), false);
  assert.strictEqual(isSafeImageSrc("https://localtest.me/a.png"), false);
  // globales IPv6 bleibt erlaubt (kein Embedding-Präfix, auch wenn low-32-Bits privat wären)
  assert.strictEqual(isSafeImageSrc("https://[2001:db8::1]/a.png"), true);
  assert.strictEqual(isSafeImageSrc("https://[2001:db8::7f00:1]/a.png"), true);
});

test("Each: itemName/indexName '__proto__' wird auf Default zurückgewiesen", () => {
  const nodes = resolveDilRoot(
    { type: "Each", items: ["a", "b"], itemName: "__proto__", children: [{ type: "Text", "$value": "item" }] },
    {}
  );
  // itemName fällt auf "item" zurück → $value="item" löst gegen die Items auf (kein Prototype-Set).
  const texts = nodes.filter((n) => n.kind === "widget" && (n as { type: string }).type === "Text").map((n) => (n as { props: Record<string, unknown> }).props.$value);
  assert.deepStrictEqual(texts, ["a", "b"]);
});

test("resolveDil: Each iteriert und setzt item/index", () => {
  const tree = resolveDilRoot(
    { type: "Each", of: "$products", itemName: "p", children: [{ type: "Text", $value: "$p.name" }] },
    { products: [{ name: "A" }, { name: "B" }] },
  );
  assert.deepStrictEqual(tree, [
    { kind: "widget", type: "Text", props: { $value: "A" }, children: [] },
    { kind: "widget", type: "Text", props: { $value: "B" }, children: [] },
  ]);
});

test("resolveDil: Scope erweitert den Scope für Kinder", () => {
  const tree = resolveDilRoot(
    { type: "Scope", values: { x: 5 }, children: [{ type: "Text", $value: "$x * 2" }] },
  );
  assert.deepStrictEqual(tree, [{ kind: "widget", type: "Text", props: { $value: 10 }, children: [] }]);
});

test("resolveDil: unbekanntes Widget wird trotzdem gerendert (kein Crash)", () => {
  const tree = resolveDilRoot({ type: "GibtEsNicht", foo: 1 });
  assert.deepStrictEqual(tree, [{ kind: "widget", type: "GibtEsNicht", props: { foo: 1 }, children: [] }]);
});

test("resolveDilRoot: v2 wird als ClientDefinedWidget-Platzhalter gerendert", () => {
  const tree = resolveDilRoot({ code: "render()" });
  assert.strictEqual(tree[0].kind, "widget");
  assert.strictEqual(tree[0].type, "ClientDefinedWidget");
});

test("evalCel: Pfade, Arithmetik, Klammern", () => {
  const scope = { a: 2, b: 3, item: { x: 10 } };
  assert.strictEqual(evalCel("a + b", scope), 5);
  assert.strictEqual(evalCel("a * (b + 1)", scope), 8);
  assert.strictEqual(evalCel("item.x / 2", scope), 5);
  assert.strictEqual(evalCel("a % 2", scope), 0);
});

test("evalCel: Vergleich, Logik, Ternary", () => {
  const scope = { x: 5, y: 10 };
  assert.strictEqual(evalCel("x < y", scope), true);
  assert.strictEqual(evalCel("x == 5 && y > 5", scope), true);
  assert.strictEqual(evalCel("x > y || x == 5", scope), true);
  assert.strictEqual(evalCel("x > 3 ? 'ja' : 'nein'", scope), "ja");
  assert.strictEqual(evalCel("!x", scope), false);
});

test("evalCel: String-Literale und Negation", () => {
  assert.strictEqual(evalCel("'hallo' + ' welt'"), "hallo welt");
  assert.strictEqual(evalCel("-3 + 5"), 2);
});

test("resolveValueAtPath löst verschachtelte Pfade und Arrays auf", () => {
  const scope = { user: { name: "Per", tags: ["a", "b"] }, items: [{ id: 1 }, { id: 2 }] };
  assert.strictEqual(resolveValueAtPath(scope, "user.name"), "Per");
  assert.strictEqual(resolveValueAtPath(scope, "user.tags[1]"), "b");
  assert.strictEqual(resolveValueAtPath(scope, "items[0].id"), 1);
  assert.strictEqual(resolveValueAtPath(scope, "fehlt.ganz.tief"), undefined);
});

test("splitDilBlocks trennt Markdown und DIL-Fences", () => {
  const blocks = splitDilBlocks('Vorher\n```dil\n{"type":"Text","value":"hi"}\n```\nNachher');
  assert.strictEqual(blocks.length, 3);
  assert.deepStrictEqual(blocks[0], { kind: "md", text: "Vorher\n" });
  assert.strictEqual(blocks[1].kind, "dil");
  assert.deepStrictEqual((blocks[1] as { json: unknown }).json, { type: "Text", value: "hi" });
  assert.deepStrictEqual(blocks[2], { kind: "md", text: "\nNachher" });
});

test("splitDilBlocks fängt kaputtes JSON ab (parseError)", () => {
  const blocks = splitDilBlocks('```dil\n{kaputt}\n```');
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(blocks[0].kind, "dil");
  assert.ok((blocks[0] as { parseError?: string }).parseError);
});

test("splitDilBlocks ohne DIL liefert nur einen Markdown-Block", () => {
  const blocks = splitDilBlocks("nur text");
  assert.deepStrictEqual(blocks, [{ kind: "md", text: "nur text" }]);
});

test("evalCel: zu lange/tiefe Ausdrücke werfen DilCelError statt Stack-Overflow", () => {
  assert.throws(() => evalCel("x".repeat(1001)), DilCelError);
  assert.throws(() => evalCel("(".repeat(200) + "1" + ")".repeat(200)), DilCelError);
});

test("parseDil/collectProps verwerfen Prototype-Pollution-Keys", () => {
  const n = resolveDilRoot({ type: "Text", __proto__: { polluted: true }, value: "ok" });
  assert.strictEqual(n.length, 1);
  assert.deepStrictEqual(n[0].props, { value: "ok" });
});

test("Widget-Katalog enthält die Kern-Widgets und Kontrollfluss", () => {
  assert.ok(isKnownWidget("Box"));
  assert.ok(isKnownWidget("Button"));
  assert.ok(isKnownWidget("Chart"));
  assert.ok(isKnownWidget("Show"));
  assert.ok(isKnownWidget("Each"));
  assert.ok(!isKnownWidget("AbsolutUnbekannt"));
  assert.ok(Array.isArray(WIDGET_PROPS.Chart) && WIDGET_PROPS.Chart.length > 5);
  assert.ok(CONTROL_FLOW_WIDGETS.has("Scope"));
  assert.ok(WIDGET_PROPS.Button.includes("variant"));
  // Statistik-Anzeiger (KPI-Kacheln): eigene Typen + gebundene Werte
  assert.ok(isKnownWidget("Stat"));
  assert.ok(isKnownWidget("StatGrid"));
  assert.ok(isKnownWidget("Stats"));
  assert.ok(WIDGET_PROPS.StatGrid.includes("items"));
});

test("StatGrid: $value-Kacheln folgen dem State", () => {
  const knoten = {
    type: "StatGrid",
    props: {
      columns: 2,
      items: [
        { label: "Basis", $value: "state.menge" },
        { label: "Pro Jahr", $value: "state.menge * 52" },
        { label: "Kosten", $value: "state.menge * 52 * 3.5" },
      ],
    },
  };
  const bei = (menge: number) => {
    const n = resolveDilRoot(knoten, { state: { menge } }) as any[];
    const kacheln = n[0].props.items as Array<Record<string, unknown>>;
    return kacheln.map((k) => k.value);
  };
  assert.deepStrictEqual(bei(2), [2, 104, 364]);
  assert.deepStrictEqual(bei(9), [9, 468, 1638]);
  // kaputter Ausdruck darf den Block nicht killen
  const defekt = resolveDilRoot({ type: "StatGrid", props: { items: [{ label: "x", $value: "state.a +" }] } }, { state: {} }) as any[];
  assert.ok(Array.isArray(defekt) && defekt.length === 1);
});

test("fireControl: Wert landet im State (id-Pfad)", () => {
  // Slider/StatGrid schreiben über `state.<id> = value` - hier der Vertrag, den die UI nutzt.
  const rt = createRuntime({}, {});
  const res = applyAction(rt, "state.menge = 9", evalCel, { value: 9 });
  assert.strictEqual((res.rt.state as Record<string, unknown>).menge, 9);
});

test("isDilV2 erkennt code/compiledDil, sonst false", () => {
  assert.strictEqual(isDilV2({ code: "return 1" }), true);
  assert.strictEqual(isDilV2({ compiledDil: "return 1" }), true);
  assert.strictEqual(isDilV2({ type: "Box" }), false);
  assert.strictEqual(isDilV2("text"), false);
});

test("resolveDilRoot rendert v2-appData deklarativ (kein eval)", () => {
  const nodes = resolveDilRoot({
    code: "function render(){ /* sandbox */ }",
    appData: { type: "Text", value: "aus appData" },
    constants: { n: 3 },
  });
  assert.strictEqual(nodes.length, 1);
  assert.strictEqual(nodes[0].kind, "widget");
  assert.strictEqual((nodes[0] as { type: string }).type, "Text");
});

test("resolveDilRoot v2 ohne appData liefert sicheren Fallback (kein Crash)", () => {
  const nodes = resolveDilRoot({ code: "return 1", constants: { x: 1 } });
  assert.strictEqual(nodes.length, 1);
  assert.strictEqual((nodes[0] as { type: string }).type, "ClientDefinedWidget");
});

// ── Slider-Rechnung (Befund 23.11.2026: Slider war reine Anzeige) ──
test("sliderWert: klemmt, rundet auf Schritt, vertraegt Unsinn", () => {
  assert.strictEqual(sliderWert(0, 100, 1, 0.5), 50);
  assert.strictEqual(sliderWert(0, 100, 10, 0.44), 40);
  assert.strictEqual(sliderWert(0, 100, 10, 1.7), 100); // ueber das Ende gezogen
  assert.strictEqual(sliderWert(0, 100, 10, -3), 0); // vor den Anfang gezogen
  assert.strictEqual(sliderWert(0, 100, 1, NaN), 0); // kaputte Position
  assert.strictEqual(sliderWert(5, 5, 1, 0.5), 5); // min === max
  assert.strictEqual(sliderWert(0, 100, 0, 0.5), 50); // Schritt 0 -> 1
});

test("sliderWert: Raster liegt auf min + n*schritt (Linksanschlag erreichbar)", () => {
  assert.strictEqual(sliderWert(1, 5, 2, 0), 1); // vorher 2 - min war unerreichbar
  assert.strictEqual(sliderWert(1, 5, 2, 1), 5);
  assert.strictEqual(sliderWert(1, 5, 2, 0.5), 3);
});

test("sliderWert: Float-Schritte ohne 0.30000000000000004", () => {
  assert.strictEqual(sliderWert(0, 1, 0.1, 0.3), 0.3);
  assert.strictEqual(sliderWert(0, 1, 0.1, 0.75), 0.8);
  assert.strictEqual(sliderWert(0, 1, 0.25, 0.5), 0.5);
});

test("absoluteImageUri: relative /generated/-Pfade werden zur Server-URL", () => {
  assert.strictEqual(absoluteImageUri("/generated/a.jpg", "https://api.example.de"), "https://api.example.de/generated/a.jpg");
  assert.strictEqual(absoluteImageUri("/generated/a.jpg", "https://api.example.de/"), "https://api.example.de/generated/a.jpg");
  assert.strictEqual(absoluteImageUri("/etc/passwd", "https://api.example.de"), "https://api.example.de/etc/passwd");
  assert.strictEqual(absoluteImageUri("/generated/a b.jpg", "https://api.example.de"), null); // Leerzeichen = kein Bildpfad
});

// ── $ -Bindungen in verschachtelten Props (Slider soll Diagramme steuern) ──
test("resolveDil loest $-Werte in data-Arrays auf (state-getrieben)", () => {
  const nodes = resolveDil(
    {
      type: "Chart",
      props: {
        type: "bar",
        data: [
          { label: "10 Jahre", $value: "state.bier * 520" },
          { label: "20 Jahre", $value: "state.bier * 1040" },
        ],
      },
    },
    { state: { bier: 4 } },
  );
  const p = (nodes[0] as { props: { data: { value: number }[] } }).props;
  assert.strictEqual(p.data[0].value, 2080);
  assert.strictEqual(p.data[1].value, 4160);
});

test("resolveDil: defekter $ -Ausdruck in data bleibt roh (kein Crash)", () => {
  const nodes = resolveDil(
    { type: "Chart", props: { data: [{ label: "x", $value: "state.+" }] } },
    { state: {} },
  );
  const p = (nodes[0] as { props: { data: { value: string }[] } }).props;
  assert.strictEqual(p.data[0].value, "state.+");
});

// ── cellWert: $-aufgelöste Zellen ({"value": 5}) dürfen nicht leer bleiben ──
test("cellWert liest Knoten ohne props direkt", () => {
  assert.strictEqual(cellWert({ value: 5 }), "5");
  assert.strictEqual(cellWert({ label: "x", value: 10400 }), "10400");
  assert.strictEqual(cellWert("roh"), "roh");
});

test("CEL: Funktionen + Potenz (Zinseszins-Bedarf)", () => {
  const scope = { state: { bier: 5, preis: 3.5, liste: [3, 7], name: "Per" } };
  assert.strictEqual(evalCel("max(state.bier, 9)", scope), 9);
  assert.strictEqual(evalCel("min(4, 2, 9)", scope), 2);
  assert.strictEqual(evalCel("abs(0 - 7)", scope), 7);
  assert.strictEqual(evalCel("round(2.3456, 2)", scope), 2.35);
  assert.strictEqual(evalCel("floor(2.9)", scope), 2);
  assert.strictEqual(evalCel("ceil(2.1)", scope), 3);
  assert.strictEqual(evalCel("sqrt(81)", scope), 9);
  assert.strictEqual(evalCel("clamp(15, 0, 10)", scope), 10);
  assert.strictEqual(evalCel("len(state.name)", scope), 3);
  assert.strictEqual(evalCel("len(state.liste)", scope), 2);
  assert.strictEqual(evalCel("state.bier ^ 2", scope), 25);
  assert.strictEqual(evalCel("2 ^ 3 ^ 2", scope), 512); // rechtsassoziativ
  assert.strictEqual(evalCel("pow(2, 10)", scope), 1024);
  assert.strictEqual(evalCel("1e6", scope), 1000000);
  assert.strictEqual(evalCel("2.5E-3 * 1000", scope), 2.5);
  // Zinseszins: 10.000 € zu 5 % über 10 Jahre
  assert.strictEqual(Math.round(Number(evalCel("round(10000 * (1 + 5/100) ^ 10, 0)", scope))), 16289);
});

test("CEL: Fehler bleiben Fehler, nichts crasht", () => {
  const scope = { state: { x: 1 } };
  assert.throws(() => evalCel("unbekanntFn(1)", scope), DilCelError);
  assert.throws(() => evalCel("max()", scope), DilCelError);
  assert.throws(() => evalCel("len()", scope), DilCelError);
  assert.throws(() => evalCel("round(", scope), DilCelError);
  assert.throws(() => evalCel("'offen", scope), DilCelError);
  assert.throws(() => evalCel("(((((((((((1", scope), DilCelError);
  assert.throws(() => evalCel("state.x; alert(1)", scope), DilCelError);
  assert.strictEqual(evalCel("1 / 0", scope), null);
});

// UML-Knotenflaechen: Server-JSON ist nicht vertrauenswuerdig (NaN/Infinity/negativ/riesig).
test("umlFlaechen filtert kaputte Knoten und klemmt auf 0..100", () => {
  const ok = umlFlaechen([
    { x: 10, y: 20, w: 30, h: 5, text: "A" },
    { x: "50", y: "60", w: "10", h: "5", text: "B" },
  ]);
  assert.strictEqual(ok.length, 2);
  assert.deepStrictEqual(ok[0], { x: 10, y: 20, w: 30, h: 5, text: "A" });

  // Unbrauchbare Koordinaten → Knoten verworfen; fehlende/kaputte Groesse → Default 4/3.
  const ohneXy = umlFlaechen([
    { x: NaN, y: 1, w: 1, h: 1 },
    { x: 1, y: Infinity, w: 1, h: 1 },
    { x: "", y: 1, w: 1, h: 1 },
    { y: 1, w: 1, h: 1 },
    null,
    "text",
    42,
  ]);
  assert.strictEqual(ohneXy.length, 0);

  const mitDefault = umlFlaechen([
    { x: 1, y: 1, w: "abc", h: 1 },
    { x: 1, y: 1, w: 1 },
  ]);
  // Mindestgroesse 4/3 gilt auch für gültige, aber zu kleine Werte (antippbar bleiben).
  assert.deepStrictEqual(mitDefault[0], { x: 1, y: 1, w: 4, h: 3, text: "" });
  assert.deepStrictEqual(mitDefault[1], { x: 1, y: 1, w: 4, h: 3, text: "" });
  assert.deepStrictEqual(umlFlaechen([{ x: 1, y: 1 }])[0], { x: 1, y: 1, w: 4, h: 3, text: "" });
  // max-Guard: NaN/0/negativ → 120 statt unbegrenzt.
  const vieleKnoten = Array.from({ length: 300 }, () => ({ x: 1, y: 1, w: 4, h: 3 }));
  assert.strictEqual(umlFlaechen(vieleKnoten, NaN).length, 120);
  assert.strictEqual(umlFlaechen(vieleKnoten, 0).length, 1);
  assert.strictEqual(umlFlaechen(vieleKnoten, 1000).length, 300);

  const geklemmt = umlFlaechen([{ x: -50, y: 500, w: 0.1, h: 999, text: "x" }]);
  // x=-50 → 0, y=500 → 100, w=0.1 → 4, h=999 → 100; danach bleibt die Flaeche im Bild
  // (x <= 100-w, y <= 100-h) → x=0, y=0.
  assert.deepStrictEqual(geklemmt[0], { x: 0, y: 0, w: 4, h: 100, text: "x" });

  assert.deepStrictEqual(umlFlaechen(null), []);
  assert.deepStrictEqual(umlFlaechen("[]"), []);
});

test("umlFlaechen begrenzt Anzahl und Textlaenge", () => {
  const viele = Array.from({ length: 500 }, () => ({ x: 1, y: 1, w: 2, h: 2, text: "x".repeat(900) }));
  const r = umlFlaechen(viele);
  assert.strictEqual(r.length, 120);
  assert.strictEqual(r[0].text.length, 400);
  assert.strictEqual(umlFlaechen(viele, 3).length, 3);
});

// Coercion-Fallen: Objekte aus Server-JSON dürfen keinen Render-Crash auslösen.
test("umlFlaechen crasht nicht an Objekt-Werten (toString/valueOf)", () => {
  const r = umlFlaechen([
    { x: { toString: 1 }, y: 1, w: 1, h: 1, text: "A" },
    { x: 1, y: { valueOf: null }, w: 1, h: 1, text: "A" },
    { x: 1, y: 1, w: 1, h: 1, text: { toString: 1 } },
    { x: 1, y: 1, w: 1, h: 1, text: { a: 1 } },
  ]);
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].text, "");
  assert.strictEqual(r[1].text, "");
});

test("umlFlaechen haelt Flaechen im Bild (x+w <= 100)", () => {
  const r = umlFlaechen([{ x: 95, y: 99, w: 40, h: 30, text: "Rand" }]);
  assert.deepStrictEqual(r[0], { x: 60, y: 70, w: 40, h: 30, text: "Rand" });
  const mitte = umlFlaechen([{ x: 10, y: 10, w: 20, h: 20 }]);
  assert.deepStrictEqual(mitte[0], { x: 10, y: 10, w: 20, h: 20, text: "" });
});
