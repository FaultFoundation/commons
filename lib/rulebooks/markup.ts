// A small reader for the two kinds of markup a document comes in: the web
// page of a published Google Doc, and the XML inside a Word file. It hands
// over tags and text in order and runs nothing.

export type MarkupEvent =
  | { type: "open"; name: string; attrs: string; empty: boolean }
  | { type: "close"; name: string }
  | { type: "text"; text: string };

/** Where a tag that starts at `from` ends: the first ">" outside quotes.
    -1 when it never does. */
function tagEnd(source: string, from: number): number {
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === ">") return i;
    if (ch === '"' || ch === "'") {
      i = source.indexOf(ch, i + 1);
      if (i < 0) return -1;
    }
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

export function attribute(attrs: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attrs);
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? "") : null;
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  bull: "•", middot: "·", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®",
  trade: "™", times: "×", deg: "°", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê",
  uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß", ntilde: "ñ", oacute: "ó", iacute: "í", aacute: "á",
  uacute: "ú", iexcl: "¡", iquest: "¿", rarr: "→", larr: "←", ge: "≥", le: "≤", euro: "€", pound: "£",
};

export function decode(text: string): string {
  return text
    .replace(/&(?:#(x[0-9a-f]{1,6}|\d{1,7})|([a-z]{2,6}));/gi, (whole, code: string | undefined, name: string | undefined) => {
      if (name) return NAMED[name] ?? whole;
      const point = /^x/i.test(code!) ? parseInt(code!.slice(1), 16) : parseInt(code!, 10);
      return point >= 9 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : "";
    })
    .replace(/\u00a0/g, " ");
}
