// A small reader for the two kinds of markup a document comes in: the web
// page of a published Google Doc, and the XML inside a Word file. It hands
// over tags and text in order and runs nothing.

export type MarkupEvent =
  | { type: "open"; name: string; attrs: string; empty: boolean }
  | { type: "close"; name: string }
  | { type: "text"; text: string };

const TOKEN = /<!--[\s\S]*?-->|<[!?][^>]*>|<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;

export function* readMarkup(source: string): Generator<MarkupEvent> {
  for (const match of source.matchAll(TOKEN)) {
    if (match[2]) {
      if (match[1]) yield { type: "close", name: match[2] };
      else yield { type: "open", name: match[2], attrs: match[3], empty: match[3].endsWith("/") };
    } else if (match[4]) {
      yield { type: "text", text: decode(match[4]) };
    }
  }
}

export function attribute(attrs: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return match ? decode(match[1] ?? match[2] ?? "") : null;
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
