// A small reader for the two kinds of markup a document comes in: the web
// page of a published Google Doc, and the XML inside a Word file. It hands
// over tags and text in order and runs nothing.

export type MarkupEvent =
  | { type: "open"; name: string; attrs: string; empty: boolean }
  | { type: "close"; name: string }
  | { type: "text"; text: string };

/** Where a tag that starts at `from` ends: the first ">" outside a quoted
    value. A quote opens a value only after "=", as in a browser, so one typed
    by mistake (`href="/a""`) does not take the rest of the page with it.
    -1 when the tag never ends. */
function tagEnd(source: string, from: number): number {
  let value = false;
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === ">") return i;
    if (value && (ch === '"' || ch === "'")) {
      const close = source.indexOf(ch, i + 1);
      if (close < 0) return source.indexOf(">", i);
      i = close;
      value = false;
    } else if (ch === "=") value = true;
    else if (!/\s/.test(ch)) value = false;
  }
  return -1;
}

/** Goes through the source once. A tag or comment that never closes ends the
    read, so a broken file cannot make it start over again and again. */
export function* readMarkup(source: string): Generator<MarkupEvent> {
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf("<", at);
    if (open !== at) yield { type: "text", text: decode(source.slice(at, open < 0 ? undefined : open)) };
    if (open < 0) return;
    if (source[open + 1] === "!" || source[open + 1] === "?") {
      const comment = source.startsWith("<!--", open);
      const end = source.indexOf(comment ? "-->" : ">", open + 2);
      if (end < 0) return;
      at = end + (comment ? 3 : 1);
      continue;
    }
    const name = /^<(\/?)([a-zA-Z][\w:.-]{0,60})/.exec(source.slice(open, open + 64));
    if (!name) {
      // "<3" and "< 8 entrants" are text.
      yield { type: "text", text: "<" };
      at = open + 1;
      continue;
    }
    const end = tagEnd(source, open + name[0].length);
    if (end < 0) return;
    const attrs = source.slice(open + name[0].length, end);
    if (name[1]) yield { type: "close", name: name[2] };
    else yield { type: "open", name: name[2], attrs, empty: attrs.endsWith("/") };
    at = end + 1;
  }
}

/** Every `<name …>…</name>` in the source, as its attributes and what is
    inside it. For elements that never hold one of their own kind. */
export function* elements(source: string, name: string): Generator<[attrs: string, inside: string]> {
  for (let at = source.indexOf(`<${name}`); at >= 0; at = source.indexOf(`<${name}`, at)) {
    const start = at + name.length + 1;
    at = start;
    if (!/[\s/>]/.test(source[start] ?? "")) continue;
    const end = tagEnd(source, start);
    if (end < 0) return;
    at = end + 1;
    if (source[end - 1] === "/") continue;
    const close = source.indexOf(`</${name}>`, end);
    if (close < 0) return;
    yield [source.slice(start, end), source.slice(end + 1, close)];
    at = close;
  }
}

/** One pattern for each name asked for; the names are the reader's own. */
const patterns = new Map<string, RegExp>();

export function attribute(attrs: string, name: string): string | null {
  if (!attrs) return null;
  let pattern = patterns.get(name);
  if (!pattern) patterns.set(name, (pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i")));
  const match = pattern.exec(attrs);
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? "") : null;
}

/** The named letters and signs from 160 to 255, in their order. */
const LATIN =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";

const NAMED: Record<string, string> = {
  ...Object.fromEntries(LATIN.split(" ").map((name, i) => [name, String.fromCharCode(160 + i)])),
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", hellip: "…", bull: "•", shy: "",
  lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", lsaquo: "‹", rsaquo: "›", trade: "™", OElig: "Œ", oelig: "œ",
  Scaron: "Š", scaron: "š", rarr: "→", larr: "←", uarr: "↑", darr: "↓", harr: "↔", ge: "≥", le: "≤", ne: "≠", minus: "−", euro: "€",
  ensp: " ", emsp: " ", thinsp: " ", zwnj: "", zwj: "\u200d", check: "✓", star: "☆", starf: "★", infin: "∞",
  radic: "√", asymp: "≈", equiv: "≡", sum: "∑", prime: "′", Prime: "″", frasl: "⁄", permil: "‰", sdot: "⋅", rArr: "⇒", lArr: "⇐", hArr: "⇔",
  pi: "π", Pi: "Π", alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", mu: "μ", sigma: "σ", Sigma: "Σ", omega: "ω", Omega: "Ω",
  spades: "♠", clubs: "♣", hearts: "♥", diams: "♦", dagger: "†", Dagger: "‡", loz: "◊", nbhy: "-", hyphen: "-", lpar: "(", rpar: ")", comma: ",", period: ".", colon: ":",
};

export function decode(text: string): string {
  return text
    .replace(/&(?:#(x[0-9a-f]{1,6}|\d{1,7})|([a-z][a-z0-9]{1,7}));/gi, (whole, code: string | undefined, name: string | undefined) => {
      if (name) return NAMED[name] ?? whole;
      const point = /^x/i.test(code!) ? parseInt(code!.slice(1), 16) : parseInt(code!, 10);
      return point >= 9 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : "";
    })
    .replace(/\u00a0/g, " ")
    // What marks a picture while a document is read (pictures.ts) is ours alone.
    .replace(/[\ufdd0-\ufdef]/g, "");
}
