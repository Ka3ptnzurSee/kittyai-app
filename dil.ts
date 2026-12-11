// DIL — Dynamic Interactive Language (ChatGPT „interaktive Fenster" / GenUI).
// Nachbau des v1-Contracts aus /opt/chatgpt-re/docs/20-dil-contract.md.
// Rein und RN-unabhängig → ohne Expo in `node --experimental-strip-types --test` testbar.
//
// Zwei Formate (DILCompiler.compileJsonValue):
//   v1 = deklarativer Widget-Baum   { type, props, children } + Text-Strings
//   v2 = vom Modell generierter JS-Code { code | compiledDil } → läuft in QuickJS-Sandbox
//
// Dieses Modul implementiert v1 vollständig (Parser, CEL-Bindung, Kontrollfluss,
// Widget-Schema-Katalog) und *erkennt* v2 (Sandbox-Ausführung folgt separat).

import { dilReparieren } from "./dilrepair.ts";

// ───────────────────────────── Typen ─────────────────────────────

export type DilText = string;

export type DilProps = Record<string, unknown>;

export interface DilObject {
  type: string;
  props?: DilProps;
  children?: DilNode[];
  id?: string;
  key?: string;
  [k: string]: unknown; // flache Props sind ebenfalls erlaubt (function j(e,r))
}

export type DilNode = DilText | DilObject;

/** DIL v2 — Wurzel mit vom Modell generierter Render-Funktion. */
export interface DilV2Root {
  kind: "v2";
  code?: string;
  compiledDil?: string;
  appData?: unknown;
  constants?: Record<string, unknown>;
  clientDefinedWidgets?: unknown[];
  requiredComponents?: unknown[];
}

export type ParsedDil = DilNode | DilV2Root;

/** Normalisierter, renderbarer Baum (Kontrollfluss aufgelöst, Props gebunden). */
export type ResolvedNode =
  | { kind: "text"; text: string }
  | { kind: "widget"; type: string; props: DilProps; children: ResolvedNode[] };

// ───────────────────────────── Widget-Schema-Katalog ─────────────────────────────
// Quelle: dil_widgets.dec → dilV2Properties (docs/20-dil-contract.md §5).
// Dient als (a) Referenz, (b) Validierung unbekannter Widgets, (c) Auto-Doku.

const STACK_PROPS = [
  "gap", "padding", "align", "justify", "direction", "wrap",
  "flex", "grow", "shrink", "width", "height", "maxWidth", "maxHeight",
  "minWidth", "minHeight", "size", "background", "border", "radius", "clip",
  "position", "margin", "flush", "scrollable", "ariaHidden", "ariaLabel", "role",
];

const BOX_PROPS = [
  "align", "ariaHidden", "ariaLabel", "aspectMode", "aspectRatio", "background",
  "border", "clip", "direction", "disableAutoSpacing", "flex", "flush", "gap",
  "height", "justify", "maxHeight", "maxWidth", "minHeight", "minWidth",
  "padding", "radius", "role", "rowSpan", "scrollable", "span", "theme", "width", "wrap",
];

/** Widget → erlaubte Properties (dilV2Properties). `...STACK`/`...BOX` sind aufgelöst. */
export const WIDGET_PROPS: Record<string, string[]> = {
  YouTubeEmbed: ["aspectRatio", "maxWidth", "onPlayerError", "showThumbnail", "title", "videoId", "width"],
  Textarea: ["autoResize", "autoSelect", "defaultValue", "disabled", "invalid", "maxRows", "name", "onChange", "placeholder", "required", "rows", "size", "value", "variant"],
  Table: ["columnSizing", "columns", "dividers", "emptyLabel", "rows", "stickyHeader"],
  // Statistik-Anzeiger (KPI-Kacheln). `value`/`delta` duerfen als `$value`-CEL gebunden sein.
  Stat: ["label", "value", "delta", "unit", "hint", "format", "align", "columns", "items", "stats", "data", "onSelectAction"],
  StatGrid: ["label", "value", "delta", "unit", "hint", "format", "align", "columns", "items", "stats", "data", "onSelectAction"],
  // PlantUML/UML: der Server rendert den Code beim Settle zu einem PNG
  // (/generated/puml/<hash>.png) und schickt stattdessen ein Image-Widget.
  // Bleibt der Block ungerendert (alte Nachricht, Server ohne java), zeigt der
  // Client den Code — nie eine weiße Fläche.
  PlantUml: ["code", "source", "puml", "caption", "title", "theme"],
  Puml: ["code", "source", "puml", "caption", "title", "theme"],
  Uml: ["code", "source", "puml", "caption", "title", "theme"],
  Stats: ["label", "value", "delta", "unit", "hint", "format", "align", "columns", "items", "stats", "data", "onSelectAction"],
  TableHeader: ["header", "label", "labelColSpan"],
  TableCell: ["align", "colSpan", "header", "padding", "rowSpan", "vAlign", "width"],
  Spacer: ["minSize"],
  Slider: ["defaultValue", "disabled", "label", "marks", "max", "min", "name", "onChange", "required", "sliderStyle", "step", "value"],
  Select: ["align", "ariaLabel", "block", "clearable", "defaultValue", "disabled", "dropdownIconType", "name", "onChange", "options", "pill", "placeholder", "required", "side", "size", "value", "variant"],
  SegmentedControl: ["block", "defaultValue", "disabled", "label", "onChange", "options", "pill", "size", "value", "variant"],
  Image: ["alt", "aspectRatio", "containOutsideAspectRatio", "fallback", "fit", "frame", "height", "hideOnFailure", "maxHeight", "maxWidth", "minHeight", "minWidth", "position", "radius", "size", "src", "width"],
  SearchImage: ["alt", "aspectRatio", "background", "bitmapBlendMode", "containOutsideAspectRatio", "contentCropFit", "fallback", "fit", "frame", "height", "hideOnFailure", "maxHeight", "maxWidth", "minHeight", "minWidth", "onError", "onLoad", "position", "preload", "radius", "searchImage", "upgradeToFullRes", "width"],
  Row: [...STACK_PROPS, "rowGap"],
  Col: [...STACK_PROPS, "rowGap"],
  RadioGroup: ["defaultValue", "direction", "disabled", "label", "name", "onChange", "options", "required", "value"],
  Radio: ["disabled", "id", "required", "value"],
  PulseIndicator: ["color", "duration", "endScale", "pulseColor", "size", "startOpacity"],
  Pressable: ["block", "onClick", ...STACK_PROPS, "capture", "ariaPressed", "disabled", "dimWhenDisabled", "inline", "selectable", "tooltip", "variant", "hoverBackground", "variantFeedback"],
  Svg: ["aria-hidden", "aria-label", "color", "fill", "height", "preserveAspectRatio", "role", "size", "stroke", "strokeLinecap", "strokeLinejoin", "strokeWidth", "viewBox", "width", "xmlns"],
  AnimatedSvg: ["advanceRate", "alt", "animationEndTime", "animationStartTime", "aspectRatio", "currentTime", "fit", "height", "loop", "maxHeight", "maxWidth", "minHeight", "minWidth", "radius", "src", "width"],
  Lottie: ["advanceRate", "alt", "animationEndTime", "animationStartTime", "aspectRatio", "currentTime", "fit", "height", "loop", "maxHeight", "maxWidth", "minHeight", "minWidth", "radius", "src", "width"],
  Icon: ["color", "size", "name", "weight"],
  LoadingDot: ["label", "size"],
  LoadingBlock: ["background", "duration", "height", "label", "maxHeight", "maxSize", "maxWidth", "minHeight", "minSize", "minWidth", "radius", "size", "width"],
  List: ["connector", "gap", "items", "marker", "maxMarkerSize", "ordered", "start"],
  ListItem: ["checked", "description", "disabled", "label", "marker", "markerSize"],
  Input: ["autoSelect", "defaultValue", "disabled", "fontSize", "inputType", "invalid", "mask", "name", "onChange", "pill", "placeholder", "required", "size", "value", "variant"],
  HorizontalSwipeSurface: ["captureAllDrags", "disabled", "dismissDirection", "onDrag", "onSwipeLeft", "onSwipeRight", "reducedMotion", "rotateWhileDragging"],
  GridItem: [...BOX_PROPS, "span", "rowSpan"],
  Grid: ["columnGap", "columns", "gap", "minChildWidth", "rowGap", "rows"],
  Form: [...STACK_PROPS, "onSubmit"],
  Box: [...BOX_PROPS],
  Flow: ["columns", "gap", "layout", "rows"],
  Favicon: ["alt", "frame", "inline", "size", "url"],
  Divider: ["color", "flush", "size", "spacing"],
  DatePicker: ["align", "block", "clearable", "defaultValue", "disabled", "max", "min", "onChange", "pill", "placeholder", "required", "side", "size", "value", "variant"],
  FlowItem: [...STACK_PROPS, "columnGap"],
  WebWidget: [...BOX_PROPS, "bind", "fallback", "invocationId"],
  ClientDefinedWidget: [...BOX_PROPS, "bind", "fallback", "invocationId"],
  Checkbox: ["checked", "defaultChecked", "disabled", "label", "lineThrough", "name", "onChange", "required", "shape", "value"],
  Tooltip: ["trigger", "reducedMotion"],
  Card: ["background", "disableAutoSpacing", "gap", "height", "justify", "onVisible", "onVisibleWhen", "padding", "radius", "selectable", "shadow", "size", "theme", "variant", "width"],
  Button: ["block", "color", "disabled", "label", "loading", "onClick", "pill", "size", "submit", "truncate", "uniform", "variant"],
  OverflowRow: [...STACK_PROPS, "columnGap", "onVisible", "onVisibleKey", "onVisibleWhen", "rowGap"],
  VideoCarouselItem: ["media", "size"],
  Carousel: ["activeIndex", "ariaLabel", "flush", "gap", "onChange", "showArrows", "snap", "snapAlign", "visibleItems"],
  VideoCarousel: ["activeIndex", "ariaLabel", "flush", "gap", "onChange", "showArrows", "snap", "snapAlign", "visibleItems"],
  Badge: ["color", "label", "maxWidth", "onHover", "padding", "pill", "size", "variant", "weight"],
  Popover: ["hoverOpenDelay", "open", "showOnHover", "align", "side", "sideOffset", "showCloseButton"],
  FlashcardFlip: ["activeKey", "disabled", "dismissDirection", "flipped", "isMobile", "onInteractionChange", "onSwipeLeft", "onSwipeProgress", "onSwipeRight", "reducedMotion", "restoreDirection", "shuffleKey"],
  FlashcardFlipStack: ["activeKey", "flipped", "reducedMotion", "onInteractionChange"],
  // Charts (dil_charts.dec)
  PieChart: ["aspectRatio", "flex", "height", "maxHeight", "maxSize", "maxWidth", "minHeight", "minSize", "minWidth", "size", "width", "cornerRadius", "data", "disableAnimation", "endAngle", "innerRadius", "minAngle", "legendMaxRows", "outerRadius", "paddingAngle", "series", "showLabelLines", "showLegend", "showTooltip", "showValueLabels", "startAngle", "tooltipAllowEscapeViewBox", "tooltipAnimationDuration", "tooltipOffset", "tooltipValueFormatter", "tooltipValueMode", "xAxis"],
  ValdiPieChart: ["aspectRatio", "flex", "height", "maxHeight", "maxSize", "maxWidth", "minHeight", "minSize", "minWidth", "size", "width", "cornerRadius", "data", "disableAnimation", "endAngle", "innerRadius", "minAngle", "legendMaxRows", "outerRadius", "paddingAngle", "series", "showLabelLines", "showLegend", "showTooltip", "showValueLabels", "startAngle", "tooltipAllowEscapeViewBox", "tooltipAnimationDuration", "tooltipOffset", "tooltipValueFormatter", "tooltipValueMode", "xAxis"],
  Chart: ["aspectRatio", "flex", "height", "maxHeight", "maxSize", "maxWidth", "minHeight", "minSize", "minWidth", "size", "width", "barCategoryGap", "barGap", "barRadius", "data", "disableAnimation", "disableUserScroll", "enableLegendSeriesToggle", "hoverIndicatorDataKey", "layout", "legendMaxRows", "maxBarSize", "maxTooltipEntries", "minPointWidth", "onHover", "scrollable", "scrollToValue", "series", "showDots", "showGrid", "showHoverCursor", "showHoverDots", "showIdleHoverIndicator", "showLegend", "showTooltip", "showTooltipCursor", "showTooltipLabel", "showTooltipMarkers", "showValueLabels", "showYAxis", "tooltipAllowEscapeViewBox", "tooltipAnimationDuration", "tooltipOffset", "tooltipValueFormatter", "tooltipValueMode", "xAxis"],
  ValdiChart: ["aspectRatio", "flex", "height", "maxHeight", "maxSize", "maxWidth", "minHeight", "minSize", "minWidth", "size", "width", "barCategoryGap", "barGap", "barRadius", "data", "disableAnimation", "disableUserScroll", "enableLegendSeriesToggle", "hoverIndicatorDataKey", "layout", "legendMaxRows", "maxBarSize", "maxTooltipEntries", "minPointWidth", "onHover", "scrollable", "scrollToValue", "series", "showDots", "showGrid", "showHoverCursor", "showHoverDots", "showIdleHoverIndicator", "showLegend", "showTooltip", "showTooltipCursor", "showTooltipLabel", "showTooltipMarkers", "showValueLabels", "showYAxis", "tooltipAllowEscapeViewBox", "tooltipAnimationDuration", "tooltipOffset", "tooltipValueFormatter", "tooltipValueMode", "xAxis"],
  // Text/Math (dil_text.dec)
  Text: ["block", "value"],
  Markdown: ["streaming", "value", "fontSize", "lineHeight", "textAlign"],
  Math: ["streaming", "value"],
  // Diff (markdown_diff.dec)
  Diff: ["old", "new", "before", "after"],
};

/** Gemeinsame Layout-Properties, die jedes Widget (implizit) akzeptieren darf. */
export const COMMON_PROPS = ["id", "key", "gap", "$gap", "flex", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "padding", "margin", "background", "border", "radius", "clip", "align", "justify", "direction", "scrollable", "ariaLabel", "ariaHidden", "role"];

/** Kontrollfluss-Widgets (intrinsisch, nicht über WIDGET_PROPS registriert). */
export const CONTROL_FLOW_WIDGETS = new Set(["Show", "ShowElse", "Scope", "Each"]);

/** True, wenn das Widget im Katalog (oder intrinsisch) bekannt ist. */
export function isKnownWidget(type: string): boolean {
  return CONTROL_FLOW_WIDGETS.has(type) || Object.prototype.hasOwnProperty.call(WIDGET_PROPS, type);
}

// ───────────────────────────── Parser ─────────────────────────────

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Parse einen beliebigen JSON-Wert in einen DIL-Knoten (v1) bzw. v2-Root. */
export function parseDil(json: unknown): ParsedDil {
  if (typeof json === "string") return json as DilText;
  if (!isPlainObject(json)) {
    // Zahlen/Bools/null → als Text darstellen (Defensive, kein Crash)
    return json == null ? "" : String(json);
  }
  const root = json as Record<string, unknown>;
  if (typeof root.code === "string" || typeof root.compiledDil === "string") {
    return {
      kind: "v2",
      code: typeof root.code === "string" ? root.code : undefined,
      compiledDil: typeof root.compiledDil === "string" ? root.compiledDil : undefined,
      appData: root.appData,
      constants: isPlainObject(root.constants) ? root.constants : undefined,
      clientDefinedWidgets: Array.isArray(root.clientDefinedWidgets) ? root.clientDefinedWidgets : undefined,
      requiredComponents: Array.isArray(root.requiredComponents) ? root.requiredComponents : undefined,
    };
  }
  const type = typeof root.type === "string" ? root.type : "Unknown";
  const children = Array.isArray(root.children) ? root.children : undefined;
  const node: DilObject = { type };
  if (children) node.children = children;
  // props-Block
  if (isPlainObject(root.props)) node.props = root.props as DilProps;
  if (typeof root.id === "string") node.id = root.id;
  if (typeof root.key === "string") node.key = root.key;
  // flache Props (alles außer reservierten Keys) übernehmen
  for (const k of Object.keys(root)) {
    if (k === "type" || k === "props" || k === "children" || k === "id" || k === "key") continue;
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue; // Pollution-Schutz
    (node as Record<string, unknown>)[k] = root[k];
  }
  return node;
}

// ───────────────────────────── Mini-CEL (Datenbindung) ─────────────────────────────
// DILPropertiesSchema: `$gap` = dynamischer CEL-Ausdruck, `gap` = statisch,
// `gapAction` = Sandbox-Callback. Wir evaluieren CEL selbst (kein eval()).

export class DilCelError extends Error {
  expression: string;
  constructor(expression: string, message: string) {
    super(`CEL "${expression}": ${message}`);
    this.expression = expression;
  }
}

type Tok =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "ident"; v: string }
  | { t: "op"; v: string }
  | { t: "eof"; v: "" };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") { i++; continue; }
    if (c >= "0" && c <= "9") {
      let j = i;
      while (j < n && ((src[j] >= "0" && src[j] <= "9") || src[j] === ".")) j++;
      // Wissenschaftliche Schreibweise (1e6, 2.5E-3) — Modelle nutzen sie für Millionenwerte.
      if (j < n && (src[j] === "e" || src[j] === "E")) {
        let k = j + 1;
        if (k < n && (src[k] === "+" || src[k] === "-")) k++;
        if (k < n && src[k] >= "0" && src[k] <= "9") {
          while (k < n && src[k] >= "0" && src[k] <= "9") k++;
          j = k;
        }
      }
      const raw = src.slice(i, j);
      const v = Number(raw);
      if (!Number.isFinite(v)) throw new DilCelError(src, `ungültige Zahl "${raw}"`);
      toks.push({ t: "num", v });
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      let j = i + 1;
      let out = "";
      while (j < n && src[j] !== q) {
        if (src[j] === "\\" && j + 1 < n) { out += src[j + 1]; j += 2; }
        else { out += src[j]; j++; }
      }
      if (j >= n) throw new DilCelError(src, "unterminiertes String-Literal");
      toks.push({ t: "str", v: out });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
      const word = src.slice(i, j);
      if (word === "true") toks.push({ t: "num", v: 1 });
      else if (word === "false") toks.push({ t: "num", v: 0 });
      else if (word === "null") toks.push({ t: "ident", v: "null" });
      else toks.push({ t: "ident", v: word });
      i = j;
      continue;
    }
    // Operatoren (längste zuerst)
    // JS-Gewohnheiten: `===`/`!==` → CEL `==`/`!=`. Nur als OPERATOR — ein globaler
    // String-Replace würde String-Literale korrumpieren ('a===b' → 'a==b').
    const three = src.slice(i, i + 3);
    if (three === "===") {
      toks.push({ t: "op", v: "==" });
      i += 3;
      continue;
    }
    if (three === "!==") {
      toks.push({ t: "op", v: "!=" });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
      toks.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("+-*/%<>!?:.()[],^".includes(c)) {
      toks.push({ t: "op", v: c });
      i++;
      continue;
    }
    throw new DilCelError(src, `unerwartetes Zeichen "${c}"`);
  }
  toks.push({ t: "eof", v: "" });
  return toks;
}

// ── Funktionen in Ausdruecken (bewusste Whitelist, kein eval) ──
// Modelle schreiben `max(a,b)`, `round(x,2)`, `abs(x)`; ohne diese Liste war jeder
// solche Ausdruck ein Parserfehler und die Kachel blieb leer (Befund 23.11.2026).
type ZahlFn = (args: number[]) => number;
const ZAHL_FUNKTIONEN: Record<string, { min: number; max: number; fn: ZahlFn }> = {
  abs: { min: 1, max: 1, fn: ([x]) => Math.abs(x) },
  round: { min: 1, max: 2, fn: ([x, d]) => { const f = Math.pow(10, Math.trunc(d ?? 0)); return Math.round(x * f) / f; } },
  floor: { min: 1, max: 1, fn: ([x]) => Math.floor(x) },
  ceil: { min: 1, max: 1, fn: ([x]) => Math.ceil(x) },
  sqrt: { min: 1, max: 1, fn: ([x]) => Math.sqrt(x) },
  sign: { min: 1, max: 1, fn: ([x]) => Math.sign(x) },
  min: { min: 1, max: 8, fn: (a) => Math.min(...a) },
  max: { min: 1, max: 8, fn: (a) => Math.max(...a) },
  pow: { min: 2, max: 2, fn: ([a, b]) => Math.pow(a, b) },
  clamp: { min: 3, max: 3, fn: ([x, lo, hi]) => Math.min(Math.max(x, lo), hi) },
};

function rufeFunktion(src: string, name: string, args: unknown[]): unknown {
  const klein = name.toLowerCase();
  if (klein === "len" || klein === "length") {
    if (!args.length) throw new DilCelError(src, `"${name}" braucht ein Argument`);
    const a = args[0];
    if (typeof a === "string") return a.length;
    if (Array.isArray(a)) return a.length;
    if (a == null) return 0;
    return Object.keys(a as object).length;
  }
  if (klein === "contains") {
    const [a, b] = args;
    if (typeof a === "string") return a.includes(String(b));
    if (Array.isArray(a)) return a.includes(b);
    return false;
  }
  const def = ZAHL_FUNKTIONEN[klein];
  if (!def) throw new DilCelError(src, `unbekannte Funktion "${name}"`);
  if (args.length < def.min || args.length > def.max) {
    throw new DilCelError(src, `"${name}" erwartet ${def.min}${def.max > def.min ? `-${def.max}` : ""} Argument(e), bekam ${args.length}`);
  }
  const zahlen = args.map((a) => {
    const n = typeof a === "number" ? a : Number(a);
    if (!Number.isFinite(n)) throw new DilCelError(src, `"${name}" braucht Zahlen`);
    return n;
  });
  return def.fn(zahlen);
}

class CelParser {
  toks: Tok[];
  pos = 0;
  src: string;
  scope: Record<string, unknown> = {};
  depth = 0;
  constructor(src: string) {
    this.src = src;
    this.toks = tokenize(src);
  }
  peek(): Tok { return this.toks[this.pos]; }
  next(): Tok { return this.toks[this.pos++]; }
  expectOp(v: string): void {
    const t = this.peek();
    if (t.t !== "op" || t.v !== v) throw new DilCelError(this.src, `erwartet "${v}"`);
    this.pos++;
  }

  parse(): unknown {
    const v = this.parseTernary();
    if (this.peek().t !== "eof") throw new DilCelError(this.src, "unerwartetes Token am Ende");
    return v;
  }

  parseTernary(): unknown {
    const cond = this.parseOr();
    if (this.peek().t === "op" && this.peek().v === "?") {
      this.pos++;
      const a = this.parseTernary();
      this.expectOp(":");
      const b = this.parseTernary();
      return cond ? a : b;
    }
    return cond;
  }

  parseOr(): unknown {
    let left = this.parseAnd();
    while (this.peek().t === "op" && this.peek().v === "||") {
      this.pos++;
      const right = this.parseAnd();
      left = left || right;
    }
    return left;
  }

  parseAnd(): unknown {
    let left = this.parseCmp();
    while (this.peek().t === "op" && this.peek().v === "&&") {
      this.pos++;
      const right = this.parseCmp();
      left = left && right;
    }
    return left;
  }

  parseCmp(): unknown {
    let left = this.parseAdd();
    while (this.peek().t === "op" && ["==", "!=", "<", "<=", ">", ">="].includes(this.peek().v as string)) {
      const op = this.next().v;
      const right = this.parseAdd();
      switch (op) {
        case "==": left = left === right; break;
        case "!=": left = left !== right; break;
        case "<": left = (left as number) < (right as number); break;
        case "<=": left = (left as number) <= (right as number); break;
        case ">": left = (left as number) > (right as number); break;
        case ">=": left = (left as number) >= (right as number); break;
      }
    }
    return left;
  }

  parseAdd(): unknown {
    let left = this.parseMul();
    while (this.peek().t === "op" && (this.peek().v === "+" || this.peek().v === "-")) {
      const op = this.next().v;
      const right = this.parseMul();
      if (op === "+") left = (left as number) + (right as number);
      else left = (left as number) - (right as number);
    }
    return left;
  }

  parsePow(): unknown {
    const left = this.parseUnary();
    if (this.peek().t === "op" && this.peek().v === "^") {
      this.pos++;
      return Math.pow(Number(left), Number(this.parsePow())); // rechtsassoziativ: 2^3^2 = 512
    }
    return left;
  }

  parseMul(): unknown {
    let left = this.parsePow();
    while (this.peek().t === "op" && ["*", "/", "%"].includes(this.peek().v as string)) {
      const op = this.next().v;
      const right = this.parsePow();
      if (op === "*") left = (left as number) * (right as number);
      else if (op === "/") left = (left as number) / (right as number);
      else left = (left as number) % (right as number);
    }
    return left;
  }

  parseUnary(): unknown {
    if (this.peek().t === "op" && (this.peek().v === "!" || this.peek().v === "-" || this.peek().v === "+")) {
      const op = this.next().v;
      const v = this.parseUnary();
      if (op === "!") return !v;
      if (op === "-") return -(v as number);
      return v;
    }
    return this.parsePrimary();
  }

  parsePrimary(): unknown {
    const t = this.peek();
    if (t.t === "num") { this.pos++; return t.v; }
    if (t.t === "str") { this.pos++; return t.v; }
    if (t.t === "op" && t.v === "(") {
      this.depth++;
      if (this.depth > 64) throw new DilCelError(this.src, "zu tief verschachtelt (max 64)");
      this.pos++;
      const v = this.parseTernary();
      this.expectOp(")");
      this.depth--;
      return v;
    }
    if (t.t === "ident") {
      // Funktionsaufruf: ident gefolgt von "(" — Whitelist statt eval.
      const naechster = this.toks[this.pos + 1];
      if (naechster && naechster.t === "op" && naechster.v === "(") {
        const name = String(t.v);
        this.pos += 2;
        const args: unknown[] = [];
        this.depth++;
        if (this.depth > 64) throw new DilCelError(this.src, "zu tief verschachtelt (max 64)");
        if (!(this.peek().t === "op" && this.peek().v === ")")) {
          for (;;) {
            args.push(this.parseTernary());
            if (this.peek().t === "op" && this.peek().v === ",") { this.pos++; continue; }
            break;
          }
        }
        this.expectOp(")");
        this.depth--;
        return rufeFunktion(this.src, name, args);
      }
      return this.parsePath();
    }
    throw new DilCelError(this.src, "unerwartetes Token");
  }

  parsePath(): unknown {
    const first = this.next(); // ident
    let path = String(first.v);
    // Führendes `$` = Scope-Zugriff (CEL-Konvention): `$products` → scope["products"].
    if (path.startsWith("$")) path = path.slice(1);
    const scope = this.scope;
    while (this.peek().t === "op" && (this.peek().v === "." || this.peek().v === "[")) {
      if (this.peek().v === ".") {
        this.pos++;
        const seg = this.next();
        if (seg.t !== "ident") throw new DilCelError(this.src, "erwartet Property nach '.'");
        path += "." + seg.v;
      } else {
        this.pos++; // [
        this.depth++;
        if (this.depth > 64) throw new DilCelError(this.src, "zu tief verschachtelt (max 64)");
        const idx = this.parseTernary();
        this.expectOp("]");
        this.depth--;
        path += "[" + String(idx) + "]";
      }
    }
    return resolveValueAtPath(scope, path);
  }
}

/** Wert an einem Pfad auflösen: `item.name`, `state.count`, `list[0]`. */
export function resolveValueAtPath(scope: unknown, path: string): unknown {
  const segs: string[] = [];
  let cur = "";
  let inBracket = false;
  for (const ch of path) {
    if (ch === ".") { if (!inBracket) { if (cur) segs.push(cur); cur = ""; continue; } }
    if (ch === "[") { if (cur) { segs.push(cur); cur = ""; } inBracket = true; continue; }
    if (ch === "]") { if (cur) { segs.push(cur); cur = ""; } inBracket = false; continue; }
    cur += ch;
  }
  if (cur) segs.push(cur);

  let val: unknown = scope;
  for (const seg of segs) {
    if (seg === "") continue;
    if (val == null) return undefined;
    if (typeof val === "object" || typeof val === "function") {
      const rec = val as Record<string, unknown>;
      const num = /^\d+$/.test(seg) ? Number(seg) : undefined;
      if (Array.isArray(val)) {
        val = num !== undefined ? val[num] : undefined;
      } else {
        val = Object.prototype.hasOwnProperty.call(rec, seg) ? rec[seg] : undefined;
      }
    } else {
      return undefined;
    }
  }
  return val;
}

/** CEL-Ausdruck gegen einen Scope evaluieren (sicherer Mini-Evaluator). */
export function evalCel(expression: string, scope: Record<string, unknown> = {}): unknown {
  if (expression.length > 1000) throw new DilCelError(expression, "Ausdruck zu lang (max 1000 Zeichen)");
  // Lenient bleibt: `===`/`!==` werden im Tokenizer zu `==`/`!=` (nicht per String-Replace,
  // sonst würden String-Literale wie 'a===b' verfälscht).
  const parser = new CelParser(expression);
  parser.scope = scope;
  const wert = parser.parse();
  // Nicht-endliche Zahlen (1/0, sqrt(-1)) dürfen nie bis in den Renderer laufen:
  // "Infinity"/"NaN" in einer Kachel ist schlimmer als ein leerer Wert (Befund 23.11.2026).
  if (typeof wert === "number" && !Number.isFinite(wert)) return null;
  return wert;
}

const DEEP_MAX_DEPTH = 8;

/**
 * `$`-Bindungen auch INNERHALB von Props auflösen (Arrays/Objekte), z. B.
 * `data: [{label: "10 Jahre", $value: "state.bier * 520"}]`.
 * Vorher wurde nur die oberste Prop-Ebene aufgelöst — dadurch blieben Diagrammdaten
 * statisch und ein Slider konnte sie nicht verändern (Befund 23.11.2026).
 */
function resolveDeep(v: unknown, scope: Record<string, unknown>, depth = 0): unknown {
  if (depth > DEEP_MAX_DEPTH) return v;
  if (Array.isArray(v)) return v.map((x) => resolveDeep(x, scope, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (k.startsWith("$") && typeof val === "string") {
        // `$value` ist eine Bindung FÜR `value` - nach dem Auflösen ohne `$` ablegen,
        // sonst findet ein Normalisierer (z. B. Chart-Daten) den Wert nicht.
        const ziel = k.slice(1);
        try {
          out[ziel] = evalCel(val, scope);
        } catch (e) {
          if (!(e instanceof DilCelError)) throw e;
          out[ziel] = val; // defekter Ausdruck → roh durchreichen, Block bleibt nutzbar
        }
      } else {
        out[k] = resolveDeep(val, scope, depth + 1);
      }
    }
    return out;
  }
  return v;
}

/** Property auflösen: `$name` → CEL, `name` → statisch, `nameAction` → Callback-Referenz. */
export function resolveProp(name: string, raw: unknown, scope: Record<string, unknown>): unknown {
  if (name.startsWith("$")) {
    if (typeof raw !== "string") return raw;
    try {
      return evalCel(raw, scope);
    } catch (e) {
      // Defekter CEL-Ausdruck (LLM-generiert möglich) → rohen Text zeigen statt den ganzen Block zu killen.
      if (e instanceof DilCelError) return raw;
      throw e;
    }
  }
  if (Array.isArray(raw) || (raw && typeof raw === "object")) return resolveDeep(raw, scope);
  if (name.endsWith("Action")) {
    // Callback läuft in der Sandbox; hier nur die Referenz durchreichen.
    return raw;
  }
  return raw;
}

// ───────────────────────────── Kontrollfluss + Auflösung ─────────────────────────────

function truthy(v: unknown): boolean {
  return !!v;
}

function isDilObject(n: DilNode): n is DilObject {
  return typeof n === "object" && n !== null;
}

/**
 * v1-Baum in einen renderbaren Baum überführen:
 * - `Show`/`ShowElse` konditional
 * - `Scope` erweitert den CEL-Scope
 * - `Each` iteriert
 * - `$prop`-Bindungen werden gegen den Scope evaluiert
 */
export function resolveDil(node: DilNode, scope: Record<string, unknown> = {}, depth = 0, ctx: ResolveCtx = { count: 0 }): ResolvedNode[] {
  const out: ResolvedNode[] = [];
  if (depth > 64 || ctx.count >= MAX_RESOLVED_NODES) return out; // DoS-Schutz (Tiefe + Knoten-Budget)
  const root = parseDil(node) as DilNode; // normalisieren (falls rohes JSON reinkam)

  if (typeof root === "string") {
    ctx.count++;
    out.push({ kind: "text", text: root });
    return out;
  }
  if (!isDilObject(root)) return out;

  const type = root.type;

  // Show konsumiert seine ShowElse-Kinder (if/else-Semantik aus dem Contract).
  if (type === "Show") {
    // BUGFIX: "kein when-Prop" (immer zeigen) und "when ergibt undefined" (nichts zeigen)
    // wurden vorher gleich behandelt — dadurch war JEDES `when: state.x` ohne Wert wahr.
    const rawWhen = root.when ?? root.visible ?? root.$when ?? root.$visible;
    let when: unknown = rawWhen;
    if (typeof rawWhen === "string") {
      try { when = evalCel(rawWhen, scope); } catch { when = true; } // defekter Ausdruck → Inhalt zeigen (fail-open)
    }
    const show = rawWhen === undefined ? true : truthy(when);
    const children = root.children ?? [];
    if (show) {
      const branch = children.filter((c) => !(isDilObject(c) && c.type === "ShowElse"));
      return resolveDilList(branch, scope, depth + 1, ctx);
    }
    // else-Zweig: Kinder der ShowElse-Knoten entpacken und rendern (nicht das ShowElse-Widget selbst).
    const elseChildren: DilNode[] = [];
    for (const c of children) {
      if (isDilObject(c) && c.type === "ShowElse") elseChildren.push(...(c.children ?? []));
    }
    return resolveDilList(elseChildren, scope, depth + 1, ctx);
  }

  // ShowElse ist nur als Kind von Show gültig; alleinstehend → leer (defensiv).
  if (type === "ShowElse") return out;

  if (type === "Scope") {
    const values = isPlainObject(root.values) ? (root.values as Record<string, unknown>) : {};
    const nextScope: Record<string, unknown> = { ...scope, ...values };
    return resolveDilList(root.children ?? [], nextScope, depth + 1, ctx);
  }

  if (type === "Each") {
    const itemsRaw = root.of ?? root.items;
    let items: unknown = typeof itemsRaw === "string" ? undefined : itemsRaw;
    if (items === undefined) {
      try { items = evalCel(itemsRaw as string, scope); } catch { items = []; }
    }
    if (!Array.isArray(items)) return out;
    const rawItemName = (root.itemName ?? root.item ?? "item") as string;
    const rawIndexName = (root.indexName ?? root.index ?? "index") as string;
    // itemName/indexName validieren: nur Identifier, keine Proto-Setter (__proto__/constructor/prototype).
    const SAFE_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
    const BLOCKED_IDENT = new Set(["__proto__", "constructor", "prototype"]);
    const itemName = SAFE_IDENT.test(rawItemName) && !BLOCKED_IDENT.has(rawItemName) ? rawItemName : "item";
    const indexName = SAFE_IDENT.test(rawIndexName) && !BLOCKED_IDENT.has(rawIndexName) ? rawIndexName : "index";
    const cap = Math.min(items.length, 500); // Cap gegen DoS (Riesen-Array)
    for (let index = 0; index < cap; index++) {
      if (++ctx.count > MAX_RESOLVED_NODES) break; // JEDE Iteration zählt gegen das Budget (auch bei leeren children)
      const nextScope: Record<string, unknown> = { ...scope, [itemName]: items[index], [indexName]: index };
      out.push(...resolveDilList(root.children ?? [], nextScope, depth + 1, ctx));
    }
    return out;
  }

  // Normales Widget
  const rawProps = collectProps(root);
  const props: DilProps = {};
  for (const [k, v] of Object.entries(rawProps)) {
    props[k] = resolveProp(k, v, scope);
  }
  const children = resolveDilList(root.children ?? [], scope, depth + 1, ctx);
  ctx.count++;
  out.push({ kind: "widget", type, props, children });
  return out;
}

function resolveDilList(nodes: DilNode[], scope: Record<string, unknown>, depth: number, ctx: ResolveCtx): ResolvedNode[] {
  const out: ResolvedNode[] = [];
  for (const n of nodes) {
    if (ctx.count >= MAX_RESOLVED_NODES) break;
    out.push(...resolveDil(n, scope, depth, ctx));
  }
  return out;
}

/** Props eines Knotens einsammeln: props-Block + flache Props (außer reservierte Keys). */
function collectProps(node: DilObject): DilProps {
  const out: DilProps = {};
  const add = (k: string, v: unknown) => {
    // Prototype-Pollution-Härtung: gefährliche Keys verwerfen.
    if (k === "__proto__" || k === "constructor" || k === "prototype") return;
    out[k] = v;
  };
  if (isPlainObject(node.props)) for (const [k, v] of Object.entries(node.props)) add(k, v);
  for (const k of Object.keys(node)) {
    if (k === "type" || k === "props" || k === "children" || k === "id" || k === "key") continue;
    add(k, node[k]);
  }
  return out;
}

// ───────────────────────────── DIL-Erkennung im Text ─────────────────────────────
// pi liefert interaktive Antworten als Markdown-Fence ```dil …``` (JSON).
// Diese Funktion zerlegt einen Antworttext in Markdown- und DIL-Blöcke, damit die
// App Widgets statt Text rendern kann. Pure Funktion, ohne RN.

export type DilBlock =
  | { kind: "md"; text: string }
  | { kind: "dil"; json: unknown; raw: string; parseError?: string; pending?: boolean; repariert?: boolean };

/**
 * Antworttext in Markdown- und DIL-Blöcke zerlegen.
 * ```dil …``` (und ```dil\n…```) wird als DIL-Block erkannt. Abgeschnittenes JSON
 * (Token-Limit/Streaming) und Trailing Commas werden vorher repariert (dilrepair.ts,
 * Korpus: 68 von 72 kaputten Fences). Was nicht reparierbar ist, bleibt als Block mit
 * parseError erhalten, damit der Renderer einen sauberen Fallback zeigt.
 */
export function splitDilBlocks(text: string): DilBlock[] {
  const out: DilBlock[] = [];
  if (!text) return out;
  const re = /```dil\b[^\n]*\n?([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const before = text.slice(last, m.index);
    if (before) out.push({ kind: "md", text: before });
    const raw = m[1].trim();
    // Reparatur statt roher Fehlermeldung: abgeschnittene Blöcke (Token-Limit/Streaming)
    // und Trailing Commas werden geschlossen — gemessen am Korpus 68/72 reparierbar.
    const rep = dilReparieren(raw);
    const json: unknown = rep.ok ? rep.json : null;
    const parseError = rep.ok ? undefined : rep.grund;
    out.push({ kind: "dil", json, raw, parseError, repariert: rep.ok && rep.repariert });
    last = m.index + m[0].length;
  }
  const rest = text.slice(last);
  if (rest) {
    // Noch nicht geschlossener ```dil-Fence (Antwort streamt gerade): kein roher JSON-Text
    // ins Markdown leaken, sondern als pending-Block melden — der Renderer zeigt den
    // geparsten Teil schon an und sonst einen stillen Platzhalter.
    const open = rest.indexOf("```dil");
    if (open >= 0) {
      const before = rest.slice(0, open);
      if (before) out.push({ kind: "md", text: before });
      const tail = rest.slice(open).replace(/^```dil\b[^\n]*\n?/, "");
      // Beim Streamen ist der Block fast immer abgeschnitten — Reparatur zeigt den
      // vollständigen Teil schon an, statt bis zum Ende zu warten.
      const repTail = dilReparieren(tail);
      // Endgültige Gründe (zu groß / zu tief) sind kein Streaming-Zustand: dort muss
      // sofort die Fehlerkarte kommen, statt bis zum Turn-Ende „…" zu zeigen — der
      // Server zählt denselben Block ebenfalls als kaputt (Parität).
      const endgueltig = repTail.ok ? undefined : repTail.grund === "zu_gross" || repTail.grund === "zu_tief" ? repTail.grund : undefined;
      out.push({
        kind: "dil",
        json: repTail.ok ? repTail.json : null,
        raw: tail,
        pending: true,
        parseError: endgueltig,
      });
    } else {
      out.push({ kind: "md", text: rest });
    }
  }
  return out;
}

/** Budget-Zähler gegen exponentielle Knoten-Explosion (verschachteltes `Each`). */
type ResolveCtx = { count: number };
const MAX_RESOLVED_NODES = 10_000;

/** Schema-Allowlist für Bild-URLs (verhindert Client-SSRF/Tracking via file://, http://, Loopback/private Hosts). */
const PRIVATE_V4 = [
  /^0\./, /^10\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^127\./,
  /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./,
  /^192\.0\.0\./, /^198\.18\./, /^198\.51\.100\./, /^203\.0\.113\./,
];

export function isSafeImageSrc(src: string): boolean {
  if (typeof src !== "string" || src.length > 50_000) return false;
  // data:-Bilder sind die einzige erlaubte Nicht-https-Quelle.
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(src.slice(0, 64))) return true;
  if (!/^https:\/\//i.test(src)) return false;

  let u: URL;
  try { u = new URL(src); } catch { return false; }
  if (u.username || u.password) return false; // userinfo-Trick (https://x@127.0.0.1/)

  let host = u.hostname.replace(/\.$/, "").toLowerCase(); // trailing dot (localhost.)
  if (host === "localhost") return false;
  // Bekannte DNS-Rebinding-Hostnamen (lösen statisch auf Loopback/LAN auf; vollständige
  // Auflösung ist im synchronen Render-Pfad nicht möglich → Blacklist der bekannten Domains).
  if (/(^|\.)(lvh\.me|localtest\.me|nip\.io|sslip\.io|vcap\.me|traefik\.me)$/i.test(host)) return false;

  // IPv4-mapped IPv6 ([::ffff:127.0.0.1] bzw. [::ffff:7f00:1]) → eingebettete IPv4 prüfen.
  const mappedDotted = host.match(/^\[?::ffff:(\d+\.\d+\.\d+\.\d+)\]?$/i);
  if (mappedDotted) {
    host = mappedDotted[1];
  } else {
    const mappedHex = host.match(/^\[?::ffff:([0-9a-f]+):([0-9a-f]+)\]?$/i);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        host = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      }
    }
  }

  if (host.startsWith("[")) {
    // IPv6-Literal: unspec/loopback/link-local/ULA blocken.
    const bare = host.replace(/^\[|\]$/g, "").toLowerCase();
    if (bare === "::" || bare === "::1") return false;
    if (/^f[eab][0-9a-f]/i.test(bare)) return false; // fe80..febf link-local
    if (/^f[cd]/i.test(bare)) return false; // fc00::/7 ULA
    // IPv4-eingebettete IPv6: ::/96 (IPv4-compatible), ::ffff:0:0/96 (translated), 64:ff9b::/96 (NAT64).
    // Die unteren 32 Bit kodieren eine IPv4 → gegen PRIVATE_V4 prüfen.
    const emb = bare.match(/^(?:64:ff9b::|::ffff:0:|::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (emb) {
      const hi = parseInt(emb[1], 16);
      const lo = parseInt(emb[2], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ip4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        if (PRIVATE_V4.some((r) => r.test(ip4))) return false;
      }
    }
    return true;
  }
  // new URL() normalisiert Integer/Hex/Oktal-Notation zu Dotted-Quad (WHATWG).
  if (PRIVATE_V4.some((r) => r.test(host))) return false;
  return true;
}

/**
 * Knotenflaechen eines UML-Bildes (server/puml.js: svgHotspots) pruefen und begrenzen.
 * Server-JSON ist nicht vertrauenswuerdig: fehlende/kaputte x/y/w/h wuerden sonst als
 * "NaN%" im Style landen. Rueckgabe in Prozent, geklemmt auf 0..100, max 120 Flaechen.
 */
export type UmlFlaeche = { x: number; y: number; w: number; h: number; text: string };

export function umlFlaechen(knots: unknown, max = 120): UmlFlaeche[] {
  if (!Array.isArray(knots)) return [];
  // Nur number/string zulassen: `Number({toString:1})` bzw. `String({toString:1})` wirft
  // (TypeError) — fremdes Server-JSON darf den Render nicht zum Absturz bringen.
  const zahl = (v: unknown): number | null => {
    if (typeof v !== "number" && typeof v !== "string") return null;
    if (typeof v === "string" && v.trim() === "") return null; // Number("") waere 0
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const klemme = (v: unknown, min: number, spanne: number) => {
    const n = zahl(v);
    if (n == null) return null;
    const klein = Math.max(min, Math.min(100, n));
    return Math.max(0, Math.min(klein, 100 - spanne));
  };
  const out: UmlFlaeche[] = [];
  const maxZahl = Number(max);
  const grenze = Number.isFinite(maxZahl) ? Math.min(Math.max(1, maxZahl), 500) : 120;
  for (const k of knots) {
    if (out.length >= grenze) break;
    if (!k || typeof k !== "object") continue;
    const o = k as Record<string, unknown>;
    // Groesse fehlt/kaputt → Default 4/3 statt Knoten lautlos zu verlieren; nur
    // unbrauchbare Koordinaten (x/y) fuehren zum Verwerfen.
    const w = klemme(o.w, 4, 0) ?? 4;
    const h = klemme(o.h, 3, 0) ?? 3;
    // x/y zusaetzlich so klemmen, dass die Flaeche im Bild bleibt (x+w <= 100).
    const x = klemme(o.x, 0, w);
    const y = klemme(o.y, 0, h);
    if (x == null || y == null) continue;
    const roh = o.text;
    const text = typeof roh === "string" ? roh.slice(0, 400) : typeof roh === "number" || typeof roh === "boolean" ? String(roh).slice(0, 400) : "";
    out.push({ x, y, w, h, text });
  }
  return out;
}

/** Eine DIL-Antwort (JSON-Wert) vollständig auflösen. */
export function resolveDilRoot(json: unknown, scope: Record<string, unknown> = {}): ResolvedNode[] {
  const parsed = parseDil(json);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "kind" in parsed && (parsed as DilV2Root).kind === "v2") {
    const v2 = parsed as DilV2Root;
    // v2: `code`/`compiledDil` sind vom Modell generierte JS-Render-Funktionen, die in der
    // QuickJS-Sandbox laufen. Wir führen KEINEN Fremdcode aus (kein eval/Function-Konstruktor
    // — Sicherheitshärtung). Stattdessen:
    //   (1) appData als deklarativen Baum rendern, falls es Widget-Struktur trägt,
    //   (2) constants als CEL-Scope für appData-Referenzen ($x) bereitstellen,
    //   (3) sonst ein sauberer Fallback.
    const data = v2.appData;
    if (data != null && (Array.isArray(data) || (typeof data === "object"))) {
      const mergedScope: Record<string, unknown> = { ...scope, ...(v2.constants ?? {}) };
      const dataNodes = resolveDil(data as DilNode, mergedScope);
      if (dataNodes.length) return dataNodes;
    }
    return [{ kind: "widget", type: "ClientDefinedWidget", props: { fallback: "Interaktive Ansicht (Sandbox nicht verfügbar)", constants: v2.constants }, children: [] }];
  }
  return resolveDil(parsed as DilNode, scope);
}

/** True, wenn die Antwort eine v2-Root (code/compiledDil) ist. */
export function isDilV2(json: unknown): boolean {
  const parsed = parseDil(json);
  return !!parsed && typeof parsed === "object" && !Array.isArray(parsed) && "kind" in parsed && (parsed as DilV2Root).kind === "v2";
}

// ── Slider-Rechnung (rein, testbar) ──
// anteil = Position 0..1 auf der Spur; Ergebnis auf `schritt` gerundet und auf [min,max] geklemmt.
// Befund 23.11.2026: der DIL-Slider war reine Anzeige — die Rechnung liegt hier, damit sie
// ohne React-Native-Renderer geprueft werden kann.
export function sliderWert(min: number, max: number, schritt: number, anteil: number): number {
  const spanne = max > min ? max - min : 1;
  const s = schritt > 0 ? schritt : 1;
  const a = Math.max(0, Math.min(1, Number.isFinite(anteil) ? anteil : 0));
  const roh = min + a * spanne;
  // Raster liegt auf min + n*schritt (sonst ist der Linksanschlag unerreichbar, z. B. min=1/schritt=2)
  const wert = min + Math.round((roh - min) / s) * s;
  // 0.1 + 0.2 nicht als 0.30000000000000004 weiterreichen
  const dez = Math.min(3, (String(s).split(".")[1] || "").length);
  const rund = Math.round(wert * 10 ** dez) / 10 ** dez;
  return Math.max(min, Math.min(max, rund));
}

/**
 * TableRow/TableCell-Bauform in Textzellen uebersetzen (reine Funktion, RN-frei testbar).
 * Deckel: Tiefe 20, max. 50 Kinder je Ebene.
 * Befund 23.11.2026: Knoten OHNE `props` (z. B. $-aufgeloest `{"value": 5}`)
 * wurden nicht gelesen - die Zelle blieb leer.
 */
export function cellWert(knoten: unknown, tiefe = 0): string {
  if (knoten == null || typeof knoten !== "object") return String(knoten ?? "");
  if (tiefe > 20) return ""; // Schutz vor programmatisch gebauten Endlos-Ketten
  if (Array.isArray(knoten)) {
    return knoten.slice(0, 50).map((k) => cellWert(k, tiefe + 1)).filter(Boolean).join(" ");
  }
  const n = knoten as { props?: Record<string, unknown>; children?: unknown[] };
  const p = (n.props && typeof n.props === "object" ? n.props : (n as unknown as Record<string, unknown>)) || {};
  // children als Einzelobjekt (nicht Array) darf den Wert nicht verlieren
  const einzel = p.children;
  if (einzel && typeof einzel === "object" && !Array.isArray(einzel)) {
    const w = cellWert(einzel, tiefe + 1);
    if (w) return w;
  }
  // Zahlen-`value` (aus $-Bindung) schlaegt einen beschreibenden label-Text.
  if (typeof p.value === "number") return String(p.value);
  for (const k of ["label", "header", "text", "value", "children"]) {
    const v = p[k];
    if (typeof v === "string" || typeof v === "number") return String(v);
    if (Array.isArray(v)) {
      const g = v.map((x) => cellWert(x, tiefe + 1)).filter(Boolean).join(" ");
      if (g) return g;
    }
  }
  const kinder = (Array.isArray(n.children) ? n.children : []).slice(0, 50);
  return kinder.map((k) => cellWert(k, tiefe + 1)).filter(Boolean).join(" ");
}

/**
 * Inhalts-Fingerabdruck eines DIL-Baums (begrenzt, damit es billig bleibt).
 *
 * Hintergrund (Befund 23.11.2026, Build 132): `useRuntime` seedet seinen Zustand in der
 * Render-Phase neu, sobald `model.json !== json` (Objektidentität). Baut der Aufrufer das
 * JSON bei jedem Render neu (z. B. frisch geparst), konvergiert das nie: render →
 * setState → render → setState … Der UI-Thread hängt und iOS beendet die App per
 * Watchdog (0x8badf00d) — ohne JS-Exception, also ohne Eintrag in der Crash-Telemetrie.
 * Deshalb entscheidet jetzt der INHALT (Hash), nicht die Objektidentität.
 */
export function dilInhaltHash(json: unknown): string {
  let s: string;
  try {
    // Zyklen mit Marker serialisieren statt zu werfen: ein zyklischer Baum bekam vorher den
    // konstanten String "unserialisierbar", zwei VERSCHIEDENE zyklische Bäume kollidierten und
    // ein Reseed blieb aus (Review-Fund 23.11.2026).
    const gesehen = new WeakSet<object>();
    s =
      JSON.stringify(json, (_k, v) => {
        if (v && typeof v === "object") {
          if (gesehen.has(v as object)) return "[zyklisch]";
          gesehen.add(v as object);
        }
        return v as unknown;
      }) ?? "";
  } catch {
    // Nur noch Nicht-Serialisierbares (z. B. BigInt): stabiler Ersatzwert.
    return "unserialisierbar";
  }
  // Vollständig hashen statt Stichproben: der Hash läuft NUR bei geändertem JSON-Objekt
  // (Gate model.json !== json), nicht pro Render. Stichproben (Kopf/Mitte/Schwanz) hatten
  // eine strukturelle Lücke — eine Änderung zwischen den Stützstellen blieb unsichtbar und
  // der DIL-Zustand wurde nicht neu geseedet (Review-Fund 23.11.2026, gemessen).
  // Deckel erst bei absurden Größen (MAX_RESOLVED_NODES = 10.000 Knoten liegen weit darunter).
  const grenze = 500_000;
  let h = 5381;
  const bis = s.length > grenze ? grenze : s.length;
  for (let i = 0; i < bis; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  if (s.length > grenze) {
    // Rest am Ende wenigstens anteilig einbeziehen, damit ein geänderter Schlusswert zählt.
    for (let i = Math.max(bis, s.length - 4_000); i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

/** Muss der Runtime-Zustand neu geseedet werden? (gleicher Inhalt → nein) */
export function dilNeuSeeden(altHash: string | null, json: unknown): { neu: boolean; hash: string } {
  const hash = dilInhaltHash(json);
  return { neu: hash !== altHash, hash };
}
