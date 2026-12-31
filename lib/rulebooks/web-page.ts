import { attribute, decode, readMarkup } from "@/lib/rulebooks/markup";
import { hasPicture, joined, lastPicture, Pictures, unjoined, widthOf, withoutPictures } from "@/lib/rulebooks/pictures";
import { runsToMarkdown, tableToMarkdown, tidy, type Run } from "@/lib/rulebooks/runs";

// The rules on an ordinary web page. A page is mostly not rules: menus,
// banners, sign-up boxes, footers. This finds the part that is the page's own
// text by what the markup says (main, article, nav, footer) and by where the
// words that are not links are, and writes that part out as markdown.
//
// NO SITE IS KNOWN BY NAME HERE. A page whose text cannot be told from the
// rest, or that is not about rules, gives nothing and stays a link: wrong
// text under "Rules" is worse than a link.

type Node = { name: string; attrs: string; kids: (Node | string)[]; words: number; linked: number; titled?: boolean; tabled?: boolean; named?: boolean; links?: number; toRules?: number; listed?: boolean; /** Boxes named as messages ("error", "feedback"), here and below. */
  notices?: number;
  accounts?: number };

const DROPPED = /<(script|style|noscript|template|svg|iframe|select|textarea|object|canvas|audio|video)\b/gi;
const VOID = new Set(["br", "img", "hr", "meta", "link", "input", "col", "wbr", "source", "area", "base", "embed", "param", "track"]);
const BLOCK = new Set([
  "p", "div", "section", "article", "main", "header", "footer", "nav", "aside", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "dl",
  "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "blockquote", "pre", "figure", "figcaption", "form",
  "fieldset", "details", "summary", "address", "hr", "body",
]);
/** What a tag closes when it opens, where pages leave the closing out. */
const CLOSES: Record<string, { these: RegExp; within: RegExp }> = {
  li: { these: /^li$/, within: /^(?:ul|ol)$/ },
  dt: { these: /^d[td]$/, within: /^dl$/ },
  dd: { these: /^d[td]$/, within: /^dl$/ },
  tr: { these: /^tr$/, within: /^table$/ },
  td: { these: /^t[dh]$/, within: /^(?:tr|table)$/ },
  th: { these: /^t[dh]$/, within: /^(?:tr|table)$/ },
};
const MAX_DEPTH = 256;
const MAX_NODES = 200_000;

/** The page without the elements whose insides are not text. */
function withoutCode(page: string): string {
  const out: string[] = [];
  const unclosed = new Set<string>();
  let at = 0;
  DROPPED.lastIndex = 0;
  for (let open = DROPPED.exec(page); open; open = DROPPED.exec(page)) {
    const name = open[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const close = new RegExp(`</${name}\\s*>`, "gi");
    close.lastIndex = open.index;
    const end = close.exec(page);
    if (!end) {
      unclosed.add(name);
      continue;
    }
    out.push(page.slice(at, open.index));
    at = DROPPED.lastIndex = end.index + end[0].length;
  }
  out.push(page.slice(at));
  return out.join("");
}

function parse(source: string): Node {
  const root: Node = { name: "body", attrs: "", kids: [], words: 0, linked: 0 };
  const open = [root];
  let nodes = 0;
  const closeTo = (at: number) => {
    if (at > 0) open.length = at;
  };
  for (const event of readMarkup(source)) {
    const top = open[open.length - 1];
    if (event.type === "text") {
      top.kids.push(event.text);
      continue;
    }
    const name = event.name.toLowerCase();
    if (event.type === "close") {
      const at = open.map((node) => node.name).lastIndexOf(name);
      if (at > 0) closeTo(at);
      continue;
    }
    if ((nodes += 1) > MAX_NODES) throw new Error("too_large");
    const rule = CLOSES[name];
    if (rule) {
      for (let i = open.length - 1; i > 0 && !rule.within.test(open[i].name); i -= 1) {
        if (rule.these.test(open[i].name)) {
          closeTo(i);
          break;
        }
      }
    } else if (BLOCK.has(name) && top.name === "p") closeTo(open.length - 1);
    const node: Node = { name, attrs: event.attrs, kids: [], words: 0, linked: 0 };
    open[open.length - 1].kids.push(node);
    if (!VOID.has(name) && !event.empty && open.length < MAX_DEPTH) open.push(node);
    // "<div/>" is an open div to a browser; the reader only drops its mark.
    else if (event.empty && !VOID.has(name) && BLOCK.has(name) && open.length < MAX_DEPTH) open.push(node);
  }
  return root;
}

/** The page as a wide screen styles it: without the `@media { … }` parts
    meant for a phone or for paper. */
function onDesktop(page: string): string {
  const out: string[] = [];
  let at = 0;
  for (let from = page.indexOf("@media"); from >= 0; from = page.indexOf("@media", at)) {
    out.push(page.slice(at, from));
    const query = /^@media([^{]{0,200})/i.exec(page.slice(from, from + 220))?.[1] ?? "";
    const wide = Number(/min-width\s*:\s*(\d+)/i.exec(query)?.[1] ?? 9999) <= 1440 && !/max-width|print/i.test(query);
    const brace = /[{};<]/g;
    brace.lastIndex = from;
    let depth = 0;
    at = from + 6;
    for (let mark = brace.exec(page); mark; mark = brace.exec(page)) {
      at = brace.lastIndex;
      if (wide && mark[0] === "{") break;
      if (mark[0] === "{") depth += 1;
      else if (mark[0] === "}") depth -= 1;
      if (mark[0] === "<" || depth <= 0) break;
    }
  }
  out.push(page.slice(at));
  return out.join("");
}

/** Which row of its box each element is placed in, by the page's own styling.
    Page builders store boxes in the order they were made and place them with
    a grid, so a title can come after the text it is drawn over. */
function placedRows(page: string): Map<string, number> {
  const rows = new Map<string, number>();
  for (const rule of onDesktop(page).matchAll(/(?:\[id="([\w-]{1,80})"\]|#([\w-]{1,80}))\s?\{([^{}]{0,1000})\}/g)) {
    const id = rule[1] ?? rule[2];
    const row = /(?:^|;)\s*grid-(?:area|row|row-start)\s*:\s*(\d{1,4})\b/.exec(rule[3])?.[1];
    if (row) rows.set(id, Number(row));
  }
  return rows;
}

/** Puts placed elements in the order they are seen in, and says how many. */
function inOrder(node: Node, rows: Map<string, number>): number {
  let last = 0;
  let placed = 0;
  const keyed = node.kids.map((kid) => {
    if (typeof kid !== "string") {
      placed += inOrder(kid, rows);
      const row = rows.get(attribute(kid.attrs, "id") ?? "");
      if (row !== undefined) placed += 1;
      last = row ?? last;
    }
    return { kid, row: last };
  });
  node.kids = keyed.sort((a, b) => a.row - b.row).map(({ kid }) => kid);
  return placed;
}

/** The start of a node's text, without reading all of it. */
function startOf(node: Node, most = 200, left = { nodes: 2000 }): string {
  let text = "";
  for (const kid of node.kids) {
    if (text.length >= most || (left.nodes -= 1) < 0) break;
    text += typeof kid === "string" ? kid.slice(0, most * 5).replace(/\s+/g, " ") : startOf(kid, most - text.length, left);
  }
  return text.slice(0, most);
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
/** `data-tab="2"`, `data-w-tab="Day 2"`: how pages tie a tab to its part. */
const TIED = /(?:^|\s)data-[\w-]*tab\s*=\s*"([^"]{1,80})"/i;
const MAX_TABS = 200;
/** Marks a heading that nameParts wrote. */
const PART = "data-part";
/** Folds that hold the page's tools, not a part of its text. */
const NOT_A_PART = /^(?:(?:share|menu|search|filter|login|log in|sign in)\W*$|share (?:this|on)\b)/i;

/** Puts the name of a tab, or of a part that folds, over the part it opens.
    The tabs themselves are a menu and go, and the button of a fold goes with
    the page's other buttons: without this nothing would say which game a part
    is about, and its rules would read as the last game's. */
function nameParts(body: Node): void {
  const names = new Map<string, string>();
  const tied = new Map<string, string>();
  // Two sets of tabs that both count from 1 tie nothing for certain.
  const unsure = new Set<string>();
  const tabs = new Map<string, Node>();
  const collect = (node: Node, titled: boolean, following?: Node) => {
    for (const [at, kid] of node.kids.entries()) {
      if (typeof kid === "string" || names.size + tied.size >= MAX_TABS) continue;
      const opens = attribute(kid.attrs, "aria-controls");
      const next = node.kids.slice(at + 1, at + 4).find((other): other is Node => typeof other !== "string") ?? following;
      // A heading inside the button is the part's title, number and all.
      const inner = kid.name === "button" && !titled ? find(kid, (one) => /^h[1-6]$/.test(one.name))[0] : undefined;
      const whole = inner ? startOf(kid, 201).trim().replace(/^(\d[\d.]*)(?=\p{Lu}\p{Ll})/u, "$1 ") : "";
      if (inner && whole.length <= 200) {
        node.kids[at] = { name: inner.name, attrs: PART, kids: [whole], words: 0, linked: 0 };
        continue;
      }
      const heading = titled || /^h[1-6]$/.test(kid.name);
      const name = opens || /^(?:a|button|li)$/.test(kid.name) ? startOf(kid, 121).trim() : "";
      if (name && name.length <= 120 && !heading) {
        if (opens && (/^tab$/i.test(attribute(kid.attrs, "role") ?? "") || /aria-expanded/i.test(kid.attrs)) && !NOT_A_PART.test(name)) {
          names.set(opens, name.replace(/^(\d[\d.]*)(?=\p{Lu}\p{Ll})/u, "$1 "));
          tabs.set(opens, kid);
        }
        const tie = /^(?:a|button|li)$/.test(kid.name) ? TIED.exec(kid.attrs)?.[1] : undefined;
        if (tie && tied.has(tie) && tied.get(tie) !== name) unsure.add(tie);
        else if (tie) tied.set(tie, name);
        // A fold that does not say what it opens opens what comes next.
        if (!opens && !NOT_A_PART.test(name) && kid.name === "button" && /aria-expanded/i.test(kid.attrs) && next && BLOCK.has(next.name) && weight(startOf(next)) >= 25) {
          node.kids[at] = { name: "h3", attrs: PART, kids: [name.replace(/\s*[+\u2212\u25bc\u25be\u203a-]$/, "")], words: 0, linked: 0 };
          continue;
        }
      }
      if (!/^(?:nav|footer)$/.test(kid.name)) collect(kid, heading, next);
    }
  };
  collect(body, false);
  for (const tie of unsure) tied.delete(tie);
  // "View rules" on every fold names none of them.
  const used = new Map<string, number>();
  for (const name of names.values()) used.set(name, (used.get(name) ?? 0) + 1);
  for (const [opens, name] of names) if ((used.get(name) ?? 0) >= 3) names.delete(opens);
  if (!names.size && !tied.size) return;
  let captions = 60;
  const visit = (node: Node) => {
    for (const kid of node.kids) if (typeof kid !== "string") visit(kid);
    const tie = /^(?:div|section|article)$/.test(node.name) ? TIED.exec(node.attrs)?.[1] : undefined;
    const id = attribute(node.attrs, "id") ?? "";
    const name = names.get(id) ?? (tie ? tied.get(tie) : undefined);
    if (!name || startOf(node, 25).trim().length < 2) return;
    // Folded until it is opened, and as much the page's text as the rest.
    node.attrs = node.attrs.replace(/(^|\s)hidden(?=\s|=|$)/i, "$1data-folded").replace(/display\s*:\s*none/i, "");
    // The name is over the part now; a tab beside it would say it twice.
    const tab = tabs.get(id);
    if (tab) tab.kids = [];
    if (plain(startOf(node)).startsWith(plain(name))) return;
    // The name again further down is a picture's caption, not a new part.
    if ((captions -= 1) >= 0) for (const heading of find(node, (inner) => /^h[1-6]$/.test(inner.name))) if (plain(startOf(heading)) === plain(name)) heading.kids = [];
    node.kids.unshift({ name: "h3", attrs: PART, kids: [name], words: 0, linked: 0 });
  };
  visit(body);
}

/** Letters and digits, so scripts written without spaces weigh the same. */
const weight = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

/** Counts each node's text, and how much of it is links. */
function measure(node: Node, inLink = false): void {
  node.words = 0;
  node.linked = 0;
  node.titled = false;
  node.tabled = node.name === "table";
  node.named = false;
  node.links = node.toRules = node.accounts = 0;
  node.notices = /(?:^|\s)(?:error|feedback|warning)(?:\s|$)/i.test(attribute(node.attrs, "class") ?? "") ? 1 : 0;
  node.listed = node.name === "li";
  const link = inLink || node.name === "a" || node.name === "button";
  for (const kid of node.kids) {
    if (typeof kid === "string") {
      const n = weight(kid);
      node.words += n;
      if (link) node.linked += n;
    } else {
      measure(kid, link);
      node.notices += kid.notices ?? 0;
      node.words += kid.words;
      node.linked += kid.linked;
      if (kid.titled || (/^h[1-3]$/.test(kid.name) && kid.words > 0)) node.titled = true;
      if (kid.tabled) node.tabled = true;
      if (kid.named || kid.attrs === PART) node.named = true;
      if (kid.listed) node.listed = true;
      if (kid.name === "a") {
        const href = attribute(kid.attrs, "href") ?? "";
        if (kid.words > 0) node.links += 1;
        if (kid.words > 0 && IS_RULES.test(href)) node.toRules += 1;
        if (ACCOUNT.test(href)) node.accounts += 1;
      } else {
        node.links += kid.links ?? 0;
        node.toRules += kid.toRules ?? 0;
        node.accounts += kid.accounts ?? 0;
      }
    }
  }
}

const ACCOUNT = /^(?:https?:)?\/\/(?:[\w-]+\.)*(?:discord|instagram|facebook|youtube|twitch|tiktok|twitter|x|linkedin|bsky)\.[a-z.]+(?:\/|$)/i;
const own = (node: Node) => node.words - node.linked;

const FURNITURE_ROLE = /^(?:navigation|banner|contentinfo|search|dialog|alertdialog|menu|menubar|complementary|toolbar|tablist)$/i;
/** Class and id words that name page furniture. Whole words of a name only:
    "has-sidebar" on the page's own box would take everything with it, so the
    size of the element decides too (below). */
const named = (words: string) => new RegExp(`(?:^|[\\s_-])(?:${words})(?:$|[\\s_-])`, "i");
const FURNITURE_NAME = named(
  "nav|navbar|navigation|breadcrumbs?|footer|cookies?|consent|gdpr|newsletter|popup|modal|skip|toc|sr-only|visually-hidden|screen-reader-text|noprint|jump-link|pagination|advert|ads|promo|sponsored|siteSub",
);
/** Words that name furniture around the text and a part of it inside: a note
    boxed as an "alert", a rule about "social" conduct or match "comments". */
const MAYBE_NAME = named("menu|sidebar|share|sharing|social|related|comments?|editsection|printfooter|catlinks");
/** A boxed note is furniture above the text (a cookie line, an appeal) and a
    part of the text in it or after it. */
const NOTE_NAME = named("alert|announcement|banner");

type State = { after: boolean; missed: boolean };
const POPUP = named("popup|popmake|modal|dialog|lightbox");

/** Takes the page's furniture out. `page` is how much text the page has;
    `core` is
    the smallest box that holds most of it. */
function clear(node: Node, page: number, core: Node, inside = false, within = node === core, state: State = { after: false, missed: false }): void {
  node.kids = node.kids.filter((kid) => {
    if (typeof kid === "string") return true;
    const { name, attrs } = kid;
    // Rules behind a button that opens a box: the page without them is half.
    if (own(kid) >= 300 && own(kid) < page / 2 && (name === "dialog" || POPUP.test(`${attribute(attrs, "class") ?? ""} ${attribute(attrs, "role") ?? ""}`)) && IS_RULES.test(startOf(kid)) && !/cookie|privacy/i.test(startOf(kid))) state.missed = true;
    // A heading's id is made of its own words ("match-comments").
    if (/^h[1-6]$/.test(name)) {
      clear(kid, page, core, inside, within, state);
      return true;
    }
    if (name === "nav" || name === "footer" || name === "dialog" || name === "label") return false;
    // An aside in the text is a box of it ("At a glance"); others are menus.
    if (name === "aside" && !(inside && own(kid) >= 60)) return false;
    if (name === "button") {
      // The title of a part that folds is a button too; every other one goes
      // (a fold with no heading was given its name above).
      if (!/^h[1-6]$/.test(node.name)) return false;
      kid.name = "strong";
      return true;
    }
    // The mark beside a heading that links to itself ("¶", "⚓").
    if (name === "a" && kid.words === 0 && !find(kid, (inner) => inner.name === "img").length && /^\s*#|#[\w.-]+$/.test(attribute(attrs, "href") ?? "")) return false;
    if (name === "header" && !inside && kid.words < page / 2 && !(within && kid.named)) return false;
    // Some themes put the parts themselves in the "tablist" with their tabs.
    if (FURNITURE_ROLE.test(attribute(attrs, "role") ?? "") && !(/tablist/i.test(attrs) && kid.named)) return false;
    // A column of the site's accounts and counters beside the text.
    if (!within && (kid.accounts ?? 0) >= 3 && own(kid) < page / 10 && !RULES_TOPIC.test(startOf(kid, 2000))) return false;
    if (name === "form" && kid.words < page / 3) return false;
    // Every message a sign-in can end with, kept in the page unseen.
    if (kid.notices! >= 3 && own(kid) < page / 2 && kid !== core && /\b(?:password|username|facebook|google)\b/i.test(startOf(kid, 3000)) && (startOf(kid, 3000).match(/\b(?:sign(?:ed)?|log(?:ged)?)[ -]?in\b|\baccounts?\b/gi)?.length ?? 0) >= 4) return false;
    // "not-footer" says what it is not; a card's footer is the card's own.
    const names = `${attribute(attrs, "class") ?? ""} ${attribute(attrs, "id") ?? ""}`.replace(/(?<![\w-])(?:[\w-]*\bnot-[\w-]+|(?:card|panel)-footer)/g, "");
    const speaks = within && own(kid) * 2 > kid.words;
    // A theme's top "banner" can hold the first part of the rules.
    const start = NOTE_NAME.test(names) && kid.titled && own(kid) >= 200 ? startOf(kid) : "";
    if (NAMES_RULES.test(start) && !/cookie|privacy|consent/i.test(start)) {
      clear(kid, page, core, true, true, state);
      return true;
    }
    if (kid.words < page / 3 && (FURNITURE_NAME.test(names) || (MAYBE_NAME.test(names) && !speaks) || (NOTE_NAME.test(names) && !speaks && !(state.after && own(kid) >= 60 && own(kid) * 2 > kid.words)))) return false;
    // What is folded away until a click is still the page's text, but only a
    // stretch of it: a hidden line or a hidden menu is not.
    const hidden = /(?:^|\s)hidden(?:\s|=|$)/i.test(attrs) || /display\s*:\s*none/i.test(attribute(attrs, "style") ?? "");
    const parts = hidden && within && find(kid, (inner) => /^(?:p|li|h[1-6]|td)$/.test(inner.name)).length > 0;
    if (hidden && own(kid) < (parts ? 25 : 200)) return false;
    clear(kid, page, core, inside || name === "main" || name === "article", within || kid === core, state);
    if (kid === core) state.after = true;
    return true;
  });
}

function find(node: Node, test: (node: Node) => boolean, out: Node[] = []): Node[] {
  for (const kid of node.kids) {
    if (typeof kid === "string") continue;
    if (test(kid)) out.push(kid);
    else find(kid, test, out);
  }
  return out;
}

const textOf = (node: Node): string => node.kids.map((kid) => (typeof kid === "string" ? kid : textOf(kid))).join("");

const isMain = (node: Node) => node.name === "main" || /^main$/i.test(attribute(node.attrs, "role") ?? "");
const isArticle = (node: Node) => node.name === "article" || /articleBody/i.test(attribute(node.attrs, "itemprop") ?? "");

/** A heading or a line of text, not a stray label ("Report abuse"). */
function saysSomething(node: Node | string): boolean {
  if (typeof node === "string") return weight(node.trim().slice(0, 1000)) >= 25;
  if (/^h[1-4]$/.test(node.name)) return node.words > 0;
  if (node.titled || (node.tabled && own(node) >= 25)) return true;
  return own(node) >= 25 && (node.kids.some(saysSomething) || !node.kids.some((kid) => typeof kid !== "string" && BLOCK.has(kid.name)));
}

/** The element that holds the page's own text. */
function mainPart(body: Node): Node {
  let part = body;
  for (const test of [isMain, isArticle]) {
    const best = find(part, test).sort((a, b) => own(b) - own(a))[0];
    if (best && own(best) >= own(part) * 0.6) part = best;
  }
  for (;;) {
    const [next, more] = part.kids.filter(saysSomething);
    if (!next || more || typeof next === "string" || !/^(?:div|section|article|main|body|form)$/.test(next.name)) return part;
    part = next;
  }
}

/** Takes out boxes that are nothing but links: a menu nobody marked as one. */
function withoutMenus(node: Node, marked: boolean): void {
  node.kids = node.kids.filter((kid, at) => {
    if (typeof kid === "string") return true;
    if (/^(?:ul|ol|div|section|td|p)$/.test(kid.name) && kid.words > 0 && own(kid) <= kid.words * 0.1) {
      const links = kid.links ?? 0;
      const over = node.kids.slice(0, at).filter((other) => typeof other !== "string" || other.trim()).pop();
      const listsRules = over && typeof over !== "string" && /^h[1-6]$/.test(over.name) && IS_RULES.test(textOf(over));
      // A list under its own heading with more of the text after it is a list
      // the rules give ("Starter stages"), and so is one in a marked article.
      const isList = kid.listed;
      const inText = isList && (marked || (over !== undefined && typeof over !== "string" && /^(?:h[1-6]|p)$/.test(over.name) && node.kids.slice(at + 1).some(saysSomething)));
      // It ends the sentence above it ("one of these:").
      const ends = over !== undefined && /:\s*$/.test(typeof over === "string" ? over : over.name === "p" ? textOf(over) : "");
      const toRules = (kid.toRules ?? 0) * 2 >= links;
      if (links >= (/^(?:td|p)$/.test(kid.name) ? 5 : 3) && kid.words / links < 25 && !(kid.name === "p" && over && typeof over !== "string" && /^h[1-6]$/.test(over.name)) && !listsRules && !toRules && !inText && !(isList && ends)) return false;
    }
    withoutMenus(kid, marked);
    return true;
  });
}

const LETTERED: Record<string, string> = { a: "a", A: "A", i: "i", I: "I", "lower-alpha": "a", "upper-alpha": "A", "lower-latin": "a", "upper-latin": "A", "lower-roman": "i", "upper-roman": "I" };

function roman(n: number): string {
  const parts: [number, string][] = [[100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [value, mark] of parts) for (; n >= value; n -= value) out += mark;
  return out;
}

/** An item's own mark: "3.", or "- c." where the page counts in letters. */
function marker(style: string | undefined, n: number): string {
  if (!style || n < 1 || n > 399) return `${n}.`;
  const mark = /a/i.test(style) ? String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26)) : roman(n);
  return `- ${/[AI]/.test(style) ? mark.toUpperCase() : mark}.`;
}

const whole = (text: string | null, otherwise: number): number => (text && /^\s*-?\d{1,6}\s*$/.test(text) ? Number(text) : otherwise);

/** Lists deeper than this are drawn at this depth. */
const MAX_LISTS = 8;
/** Written text stops here; a page this long is a trick, not rules. */
const MAX_WRITTEN = 1_500_000;

type Written = { text: string; pictures: Pictures };

function write(part: Node, base: string): Written {
  const out: string[] = [];
  /** How much is written, table cells counted each time they are repeated. */
  let size = 0;
  const grow = (by: number) => {
    if ((size += by) > MAX_WRITTEN) throw new Error("too_large");
  };
  let runs: Run[] = [];
  let heading = 0;
  /** The mark of the item being written, then spaces of its width. */
  let item: string | null = null;
  let cell: string[] | null = null;
  const pictures = new Pictures();
  // Counted once, and only for a page that has a logo.
  let kinds: Map<string, number> | null = null;
  const series = (kind: string) => (kinds ??= kindsOfPictures(part)).get(kind) ?? 0;
  // "Street Fighter 6 Logo" over the part headed "Street Fighter 6".
  let headed: Set<string> | null = null;
  const heads = (alt: string) => {
    const name = LOGO.test(alt) ? plain(alt.replace(LOGO, "")) : "";
    if (name.length < 3) return false;
    headed ??= new Set(find(part, (inner) => /^h[2-6]$/.test(inner.name)).map((inner) => plain(textOf(inner))));
    return headed.has(name);
  };

  const flush = () => {
    const line = runsToMarkdown(runs, heading > 0)
      .split("\n")
      .map((text) => text.trim())
      .join("\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
    runs = [];
    if (!line) return;
    grow(line.length + (item?.length ?? 0) * line.split("\n").length);
    if (cell) cell.push(item?.trim() ? `• ${line}` : line);
    else if (item !== null) out.push(item + line.replace(/\n/g, `\n${" ".repeat(item.length)}`));
    else if (heading) out.push("", `${"#".repeat(heading)} ${line.replace(/\n/g, " ")}`, "");
    else out.push("", line, "");
    if (item !== null) item = " ".repeat(item.length);
  };

  const addressOf = (attrs: string): string | null => {
    const href = attribute(attrs, "href")?.trim();
    if (!href || href.startsWith("#")) return null;
    try {
      const url = new URL(href, base);
      return url.href.split("#")[0] === base.split("#")[0] ? null : url.href;
    } catch {
      return null;
    }
  };

  let asTyped = false;
  /** Inside a part only drawn, which a page hides from who listens to it. */
  let backdrop = 0;
  /** Inside a box that holds room open for one picture, and no words. */
  let boxed = 0;
  /** Inside a figure, which a page uses for a picture of the text. */
  let figures = 0;

  const walk = (node: Node, style: Run, lists: number) => {
    const drawn = /(?:^|[\s"'])pointer-events-none(?:$|[\s"'])/i.test(node.attrs) || (node.name !== "picture" && attribute(node.attrs, "aria-hidden") === "true");
    const room = !node.words && /padding-(?:bottom|top)\s*:\s*\d+(?:\.\d+)?%/i.test(attribute(node.attrs, "style") ?? "");
    if (drawn) backdrop += 1;
    if (room) boxed += 1;
    if (node.name === "figure") figures += 1;
    walkIn(node, style, lists);
    if (drawn) backdrop -= 1;
    if (room) boxed -= 1;
    if (node.name === "figure") figures -= 1;
  };
  const walkIn = (node: Node, style: Run, lists: number) => {
    for (const kid of node.kids) {
      if (typeof kid === "string") {
        runs.push({ ...style, text: asTyped ? kid : kid.replace(/\s+/g, " ") });
        continue;
      }
      const { name, attrs } = kid;
      if (name === "br") {
        runs.push({ text: "\n" });
        continue;
      }
      if (name === "img") {
        const alt = attribute(attrs, "alt")?.trim() ?? "";
        // An emoji drawn as a picture is the emoji.
        if (alt && alt.length <= 8 && /^\p{Extended_Pictographic}/u.test(alt)) runs.push({ ...style, text: alt });
        else if (!backdrop) {
          const small = !style.href && (/\p{L}{3}/u.test(alt) || cell !== null || figures > 0 || (/^(?:p|li|dd|dt)$/.test(node.name) && node.words > 0));
          if ((!style.href && heads(alt)) || !isFurniture(boxed ? attrs.replace(/position\s*:\s*absolute/i, "") : attrs, alt, style.href ?? null, series, small))
            runs.push({ text: pictures.at(sourceOf(node, attrs), base, alt, widthOf(attribute(attrs, "width"), attribute(attrs, "style")), small) });
        }
        continue;
      }
      if (name === "hr") {
        flush();
        if (!cell && item === null) out.push("", "---", "");
        continue;
      }
      const css = attribute(attrs, "style") ?? "";
      const next: Run = {
        text: "",
        bold: style.bold || name === "b" || name === "strong" || name === "th" || /font-weight:\s*(?:[6-9]00|bold)/i.test(css),
        italic: style.italic || name === "i" || name === "em" || /font-style:\s*italic/i.test(css),
        strike: style.strike || name === "s" || name === "del" || name === "strike" || /text-decoration[^;]*line-through/i.test(css),
        href: name === "a" ? addressOf(attrs) : style.href,
      };
      if (!BLOCK.has(name)) {
        walk(kid, next, lists);
        continue;
      }
      flush();
      if (/^h[1-6]$/.test(name)) {
        const before = heading;
        heading = Number(name[1]);
        walk(kid, style, lists);
        flush();
        heading = before;
      } else if (name === "ul" || name === "ol") {
        const type = attribute(attrs, "type") ?? /list-style(?:-type)?:\s*([a-z-]+)/i.exec(css)?.[1] ?? "";
        let n = whole(attribute(attrs, "start"), 1) - 1;
        const outer = item;
        for (const entry of kid.kids) {
          // Text put straight in the list, beside its items, is still text.
          if (typeof entry === "string") {
            if (!weight(entry)) continue;
            walk({ ...kid, name: "div", kids: [entry] }, style, lists);
            flush();
            continue;
          }
          if (entry.name !== "li") {
            walk({ ...kid, kids: [entry] }, style, lists + 1);
            continue;
          }
          n = whole(attribute(entry.attrs, "value"), n + 1);
          // Folding parts are often items of a list; they are still parts.
          if (name === "ul" && !cell && !lists && entry.words >= 40 && find(entry, (inner) => /^h[1-4]$/.test(inner.name)).length) {
            item = null;
            walk(entry, style, 0);
            flush();
            continue;
          }
          item = `${"    ".repeat(Math.min(lists, MAX_LISTS))}${name === "ol" ? marker(LETTERED[type], n) : "-"} `;
          walk(entry, style, lists + 1);
          flush();
        }
        item = outer === null ? null : " ".repeat(outer.length);
        if (!lists && !cell) out.push("");
      } else if (name === "pre") {
        asTyped = true;
        walk(kid, style, lists);
        flush();
        asTyped = false;
      } else if (name === "table") {
        table(kid, style, lists);
      } else {
        walk(kid, name === "dt" || name === "summary" ? { ...next, bold: true } : next, lists);
        flush();
      }
    }
  };

  const table = (node: Node, style: Run, lists: number) => {
    for (const title of node.kids) if (typeof title !== "string" && title.name === "caption") { walk(title, { ...style, bold: true }, lists); flush(); }
    const rows = find(node, (inner) => inner.name === "tr").map((row) => find(row, (c) => /^t[dh]$/.test(c.name)));
    // A table that only places things on the page holds whole parts of it.
    const layout = rows.some((row) => row.some((c) => find(c, (inner) => /^(?:h[1-6]|table)$/.test(inner.name)).length || c.words > 1500));
    if (layout || cell) {
      for (const row of rows) for (const c of row) { walk(c, style, lists); flush(); }
      return;
    }
    const held = { item, cell };
    /** Cells that reach down into the rows below: their text and how far. */
    const down: { text: string; rows: number }[] = [];
    const filled = rows.map((row) => {
      const line: string[] = [];
      const above = () => {
        for (let at = down[line.length]; at?.rows > 0; at = down[line.length]) {
          at.rows -= 1;
          grow(at.text.length + 4);
          line.push(at.text);
        }
      };
      for (const c of row) {
        above();
        cell = [];
        item = null;
        walk(c, style, 0);
        flush();
        const text = cell.join(" ");
        const span = Math.min(Number(attribute(c.attrs, "colspan") ?? 1) || 1, 20);
        const deep = Math.min(Number(attribute(c.attrs, "rowspan") ?? 1) || 1, rows.length);
        grow(span * 4);
        for (let i = 0; i < span; i += 1) {
          down[line.length] = { text: i ? "" : text, rows: deep - 1 };
          line.push(i ? "" : text);
        }
      }
      above();
      return line;
    });
    item = held.item;
    cell = held.cell;
    const markdown = tableToMarkdown(filled);
    if (markdown) out.push("", markdown, "");
  };

  walk(part, { text: "" }, 0);
  flush();
  return { text: tidy(out.join("\n")), pictures };
}

const LOGO = /\b(?:logos?|logotipo)\b/iu;
const FURNITURE = /\b(?:sponsors?|partners?|patrocinador(?:es)?|adverts?|advertisement|banner|avatars?|author|gravatar|ico(?:ns?)?|favicon|spacer|loader|loading|smil(?:ey|ies?)|emoji|buttons?|badges?|background|backdrop|fallback|placeholder|arrows?|\w*(?:left|right) ?corner|pdf|administrador|administrator|creative commons|powere?d[ -]?by)\b/iu;
/** Short words that the random letters of a file's name hold too. */
const IN_CLASS = /\b(?:ads?|btn|bg|header|footer)\b/iu;

/** Pictures that belong to the site and not to the rules, by what the page
    calls them or how small it draws them, and those that are a button: a link
    to anything but a larger copy of a picture (an advert, a menu, another
    article). A logo among many pictures of its kind (`series`) stays: it is
    one of the games the page goes through. */
function isFurniture(attrs: string, alt: string, href: string | null, series: (kind: string) => number, small: boolean): boolean {
  const spread = (text: string) => text.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^\p{L}]+/gu, " ");
  // "/_next/image?url=…" is a service that sends the picture named in it.
  const address = attribute(attrs, "src") ?? "";
  const path = (/[?&]url=([^&]+)/.exec(address)?.[1].replace(/%2f/gi, "/") ?? address).split(/[?#]/)[0].replace(/^\w*:?\/\/[^/]*/, "");
  const file = path.split("/").pop() ?? "";
  const css = `${attribute(attrs, "class") ?? ""} ${attribute(attrs, "id") ?? ""}`;
  const width = widthOf(attribute(attrs, "width"), attribute(attrs, "style"));
  if (attribute(attrs, "role") === "presentation") return true;
  // Laid under the page's words: a backdrop.
  if (!alt && (/(?:^|\s)(?:absolute|fixed)(?:\s|$)/.test(css) || /position\s*:\s*(?:absolute|fixed)/i.test(attribute(attrs, "style") ?? "") || /(?:^|[-_])(?:bg|background)[-_.]/i.test(file))) return true;
  if (FURNITURE.test(spread(css)) || IN_CLASS.test(spread(css))) return true;
  if (IS_RULES.test(`${spread(alt)} ${spread(file)}`)) return false;
  if (width !== null && width < 50 && !small) return true;
  // "blur_2": the first, unreadable copy a page shows while it loads.
  if (/\/(?:avatars?|favicons?|sponsors?|partners?|partenaires|patrocinadores)\/|\bblur_\d/i.test(path) || /\/(?:our-|nos-)?(?:sponsors|partners|partenaires)\//i.test(attribute(attrs, "data-permalink") ?? "") || /[?&=](?:author|avatar)[_-]/i.test(address)) return true;
  // One of many of its kind is named for what it shows: "avatar.jpg" is a game.
  const many = series(kindOf(attrs)) >= 5;
  if (FURNITURE.test(spread(alt)) || (!many && FURNITURE.test(spread(file).replace(/banner/gi, "")))) return true;
  if (LOGO.test(spread(`${alt} ${css} ${file}`)) && !many) return true;
  // A small copy that opens the same address in full.
  if (href && path.length > 1 && href.split(/[?#]/)[0].endsWith(path)) return false;
  return href !== null && /^https?:/i.test(href) && !/\.(?:png|jpe?g|gif|webp|avif|pdf)(?:[?#].*)?$/i.test(href);
}

/** What a page calls pictures of one kind: their classes, without numbers. */
const kindOf = (attrs: string) => (attribute(attrs, "class") ?? "").replace(/\d+/g, "");

/** How many pictures of each kind there are, those named as logos not counted. */
function kindsOfPictures(part: Node): Map<string, number> {
  const kinds = new Map<string, number>();
  for (const stack = [part]; stack.length; ) {
    for (const kid of stack.pop()!.kids) {
      if (typeof kid === "string") continue;
      if (kid.name === "img" && kindOf(kid.attrs) && !LOGO.test((attribute(kid.attrs, "src") ?? "").replace(/[^a-z]+/gi, " "))) kinds.set(kindOf(kid.attrs), (kinds.get(kindOf(kid.attrs)) ?? 0) + 1);
      stack.push(kid);
    }
  }
  return kinds;
}

/** Where a picture is. Many pages name it elsewhere until it is scrolled to,
    with a blank one in its place. */
function sourceOf(parent: Node, attrs: string): string | null {
  if ([attribute(attrs, "width"), attribute(attrs, "height")].some((side) => /^[0-3](?:px)?$/.test(side ?? ""))) return null;
  const first = (set: string | null | undefined) => set?.trim().split(/\s+/)[0] ?? null;
  const other = parent.name === "picture" ? parent.kids.find((kid): kid is Node => typeof kid !== "string" && kid.name === "source") : undefined;
  return (
    [
      ...["data-src", "data-lazy-src", "data-original"].map((name) => attribute(attrs, name)),
      attribute(attrs, "src"),
      ...["data-srcset", "data-lazy-srcset", "srcset"].map((name) => first(attribute(attrs, name))),
      first(other && (attribute(other.attrs, "srcset") ?? attribute(other.attrs, "data-srcset"))),
    ].find((address) => address && !/^(?:data|blob|about):/i.test(address.trim())) ??
    // Written into the page itself, and more than a blank held in its place.
    (/^data:image\/[^,]{1,40},.{3000}/.test(attribute(attrs, "src") ?? "") ? attribute(attrs, "src") : null)
  );
}

/** The text without a "more from us" end (two or more lines in a row that are
    each only a link to the same site, and the headings over them), and without
    the owner's line some pages carry at the top or the bottom. */
function withoutMore(text: string, address: string): string {
  const host = new URL(address).host;
  // The same line again and again is a moving banner.
  // An advert's label says nothing, wherever it stands.
  const blocks = text.split("\n\n").filter((block, i, all) => !/^#{0,6} ?\W*(?:return|back) to (?:the )?top\W*$/i.test(block.replace(/\]\([^)]*\)/g, "]")) && !(/^#{1,6} /.test(block) && /^#{1,6} /.test(all[i + 1] ?? "") && block.replace(/^#+/, "") === all[i + 1].replace(/^#+/, ""))).filter((block) => !/^\W*(?:advertisement|reklama|anuncio|publicidad|publicidade|publicité|werbung|anzeige|pubblicità|advertentie|annonse?|реклама)\W*$/iu.test(block)).filter((block, i, all) => !/\p{L}{4}/u.test(block) || !((block === all[i - 1] && block === all[i - 2]) || (block === all[i - 1] && block === all[i + 1])));
  const owners = (whole: string | undefined, block = withoutPictures(whole ?? "").trim()) => block !== "" && block.length < 400 && block.split("\n")[0].length < 200 && /^\W*(?:©|\(c\)|copyright\b|all rights reserved(?! (?:by|to) the)|all material copyright|sponsored(?: message)?\W*$|advertisement\W*$)/i.test(block.split("\n")[0]);
  while (owners(blocks[0])) blocks.shift();
  // "-->" at the end is what a broken page left of a hidden note.
  while (owners(blocks[blocks.length - 1]) || /^\S{0,12}--&gt;$/.test(blocks[blocks.length - 1]?.trim() ?? "")) blocks.pop();
  let end = blocks.length;
  let links = 0;
  while (end > 0) {
    const block = withoutPictures(blocks[end - 1]).trim();
    const inside = [...block.matchAll(/\[(?:[^\]\\]|\\.)*\]\((https?:\/\/[^\s)]+)\)/g)];
    // Nothing but links to the site's own pages, and it is no list.
    const menu = inside.length > 0 && !/^(?:[-+] |\d)/.test(block) && inside.every((link) => new URL(link[1]).host === host) && !weight(inside.reduce((rest, link) => rest.replace(link[0], ""), block));
    if (menu) links += inside.length;
    else if (!(links && /^#{1,6} [^\n]*$/.test(block))) break;
    end -= 1;
  }
  // A list of the rules of each game is no menu, unless it is the site's
  // other articles, each with its "read more".
  if (links >= 2 && ((blocks.slice(end).some((block) => READ_MORE.test(block)) && blocks.slice(end).some((block) => /^#{1,6} \**\[/.test(block) && !IS_RULES.test(block))) || !blocks.slice(end).some((block) => IS_RULES.test(block)))) blocks.length = end;
  postEnd(blocks);
  // A heading with nothing left under it says something is missing.
  // One over nothing but the logos of sponsors goes with them.
  const bare = (block: string) => /^#{1,6} [^\n]*$/.test(block) && (!hasPicture(block) || /sponsor|partner|partenaire|patrocin/i.test(block));
  // One that is a whole sentence is a rule itself.
  while (blocks.length > 1 && bare(blocks[blocks.length - 1].trim()) && weight(blocks[blocks.length - 1]) < 60) blocks.pop();
  // Titles over pictures with bare titles between them are tiles (events,
  // products), not parts of the rules; one over deeper ones is their part.
  const level = (block: string) => /^(#{1,6}) [^\n]*$/.exec(withoutPictures(block).trim())?.[1].length ?? 0;
  let tiles = blocks.length;
  while (tiles > 1 && level(blocks[tiles - 1])) tiles -= 1;
  const empty = blocks.slice(tiles).filter((block, i, all) => !hasPicture(block) && !(all[i + 1] && level(all[i + 1]) > level(block)));
  if (empty.length >= 2) blocks.length = tiles;
  return blocks.join("\n\n");
}

const READ_MORE = /^\**\[(?:read (?:more|article|on)|continue reading|weiterlesen|mehr lesen|lire la suite|leer más|seguir leyendo|leia mais|leggi tutto|czytaj (?:więcej|dalej)|lees meer|læs mere|les mer|läs mer|читать далее)\W*\]\(/iu;
/** A page's way to sign in or to answer a post. */
const SIGN_IN = /^\**\[(?:[^\]\\]|\\.)*\]\(https?:\/\/[^\s)]*\/(?:login|log-in|signin|sign-in|posting|reply)\b[^\s)]*\)\**$/i;
const DOCUMENTS = /^\W*(?:recommended publications|related documents)[\s*:]*$/i;
const MORE = /^\W*(?:similar topics|recommended publications|related documents|related (?:posts|articles)|you (?:may|might) also like|sujets similaires|articles similaires|temas similares|entradas relacionadas|artículos relacionados|ähnliche (?:themen|beiträge)|verwandte beiträge|tópicos semelhantes|posts relacionados|argomenti simili|articoli correlati|podobne tematy|powiązane|похожие темы)[\s*:]*$/iu;

/** What forums and blogs put under each post: "similar topics", more posts,
    what a visitor may do. */
function postEnd(blocks: string[]): void {
  const from = Math.max(1, Math.floor(blocks.length * 0.4));
  let at = blocks.findIndex((block, i) => i >= from && MORE.test(withoutPictures(block).trim().split("\n")[0]));
  if (at < 1) return;
  // A site that keeps documents ends with long parts of its others.
  if (DOCUMENTS.test(withoutPictures(blocks[at]).trim())) {
    blocks.length = at;
    return;
  }
  // Up to the next part of the page's own; a link's title is another post.
  const next = blocks.findIndex((block, i) => i > at && (/^#{1,6} (?!\**\[)/.test(block) || (/^\*\*[^*\n]+\*\*$/.test(block.trim()) && !/:\W*$/.test(block))) && !MORE.test(block.trim()));
  const end = next < 0 ? blocks.length : next;
  const read = (part: string[]) => part.join("\n").replace(/\]\([^)\s]*\)/g, "]");
  if (read(blocks.slice(at, end)).length >= read(blocks).length * 0.3 || blocks.slice(at, end).some((block) => NUMBERED.test(block))) return;
  while (at > 1 && SIGN_IN.test(withoutPictures(blocks[at - 1]).trim())) at -= 1;
  blocks.splice(at, end - at);
}

/** Without the links that stand above the title the rules are under: news,
    accounts, a menu. Any other words there may be a rule and stay. */
function fromTitle(text: string, title: string): string {
  const blocks = text.split("\n\n");
  let at = blocks.findIndex((block) => {
    const name = /^#{1,2} (.*)$/.exec(block.trim())?.[1].replace(/\\(.)/g, "$1").trim();
    return name !== undefined && (NAMES_RULES.test(name) || (name.length >= 8 && plain(title).includes(plain(name))));
  });
  // A page's one main heading is its title, whatever it says.
  if (at < 0 && blocks.filter((block) => /^# /.test(block)).length === 1) at = blocks.findIndex((block) => /^# /.test(block));
  if (at < 1 || blocks.slice(0, at).join("").length * 4 > text.length) return text;
  const links = (block: string) => {
    const rest = weight(block.replace(/\[(?:[^\]\\]|\\.)*\]\([^)]*\)/g, ""));
    return /\]\(/.test(block) && !IS_RULES.test(block) && rest * 5 < weight(block.replace(/\]\([^)]*\)/g, ""));
  };
  // One link by itself may be what the rules ask ("Discord is required").
  const above = blocks.slice(0, at);
  if (above.filter(links).reduce((sum, block) => sum + (block.match(/\]\(/g)?.length ?? 0), 0) < 3) return text;
  // A short label goes with the list right under it.
  const kept = above.filter((block, i) => !links(block) && !(above[i + 1] !== undefined && links(above[i + 1]) && weight(block) < 12 && !/\d/.test(block)));
  return [...kept, ...blocks.slice(at)].join("\n\n");
}

/** Pages built by dragging boxes around keep them in any order, and only the
    styling puts a title over its text. When many headings have nothing under
    them, the text would be shown under the wrong titles. */
function outOfOrder(text: string): boolean {
  const blocks = text.split("\n\n");
  const level = (block: string | undefined) => /^(#{1,6}) /.exec(block ?? "")?.[1].length ?? 0;
  const headings = blocks.filter((block) => level(block)).length;
  const bare = blocks.filter((block, i) => level(block) && !hasPicture(block) && level(blocks[i + 1]) && level(blocks[i + 1]) <= level(block)).length;
  return bare >= 8 && bare * 3 >= headings;
}

/** The same heading over many parts beside each other ("PS5", "PS5", "PC",
    "PS5"), with no picture over them to tell them apart: nothing would say
    which game each part's rules are for. */
export function untold(text: string): boolean {
  const over: string[] = [];
  const seen = new Map<string, number>();
  let above: string | null = null;
  for (const line of text.split("\n")) {
    const heading = /^(#{1,6}) (.*)$/.exec(line);
    if (!heading) {
      above = lastPicture(line) ?? above;
      continue;
    }
    const [, marks, name] = heading;
    over.length = Math.min(over.length, marks.length - 1);
    const key = `${over.join("\n")}\n\n${name}\n${above ?? ""}`;
    above = null;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if ((seen.get(key) ?? 0) >= 5) return true;
    over[marks.length - 1] = name.slice(0, 200);
  }
  return false;
}

/** The narrower words, for a list of links: "Terms" names a footer too. */
const IS_RULES = /\brule|ruleset|spielordnung|sportordnung|turnierordnung|t[äa]vlingsbest[äa]mmels|pravilnik|правилник|szab[áa]ly|s[äa][äa]nn[öo]|s[äa][äa]nt[öo]|reegli|peraturan|luật thi đ[ấậ]u|y[öo]netmeli|rulebook|r[eè]gle|reglas|reglamento|regeln|regelwerk|regole|regolamento|regulamin|regras|regler\b|regels[æe]t|regelverk|pravidla|правила|ルール|规则|規則|규정|규칙/iu;

/** Words that name rules, in the languages organizers' pages are written in. */
const NAMES_RULES =
  /\brule(?:s|set|sets|book|books)?\b|rules(?![a-z])|ruleset|spielordnung|sportordnung|turnierordnung|t[äa]vlingsbest[äa]mmels|s[úu][ťt]a[žz]n[ýy] poriadok|laws of|propozic|propozíci|pravilnik|правилник|положення|умови турніру|y[öo]netmeli|luật thi đ[ấậ]u|điều lệ|peraturan|tata tertib|szab[áa]ly|versenykiír|s[äa][äa]nn[öo]|s[äa][äa]nt[öo]|juhend|reegli|reglament|경기 ?방법|참가 ?요강|대회 ?요강|競技会規定|要項|rulebook|code[\s_-]*of[\s_-]*conduct|\bconduct\b|polic(?:y|ies)|regulations?\b|terms|guidelines|diretrizes|directrices|richtlinien|linee guida|lignes directrices|wytyczne|handbook|by-?laws|settings|r[eè]glement|r[eè]gles|reglas|\bnormas\b|normativa|reglamento|regeln|regelwerk|regole|regolamento|regulamin|regras|regulamento|regler\b|reglerne|regels[æe]t|regelverk|regelbok|regels\b|s[äa]{1,2}nn[öo]t|zasady|pravidla|pravil[ao]|правила|регламент|regulament|kurallar|noteikumi|szab[áa]lyzat|taisykl[ėe]s|reeglid|κανον|κανόν|ルール|規約|規則|规则|規則|규정|규칙/iu;

/** A page needs this much text in lines long enough to say something: a tool
    for picking stages is only names and buttons. */
const MIN_PROSE = 300;
const LONG_LINE = 30;

/** The words of the page's address. A page that says it is really the site's
    front page ("canonical") has none: an old rules link often ends there. */
function pathOf(page: string, address: string): string {
  try {
    const link = /<link\b[^>]{0,300}\brel\s*=\s*["']?canonical\b[^>]{0,500}>/i.exec(page)?.[0];
    const own = new URL((link && attribute(link.slice(5), "href")) || address, address);
    return own.pathname === "/" ? "" : decodeURIComponent(new URL(address).pathname).replace(/[-_/]+/g, " ");
  } catch {
    return "";
  }
}

/** What rules are about, and the words they are written with ("must", "may
    not", an age, a count of rounds), in the languages of the pages. */
const RULES_TOPIC = new RegExp(
  "conduct|eligib|penalt|format\\b|formát|disqualif|disqualifi|not allowed|prohibit|forbidden|best of \\d|double[ -]elimination|\\b[23]/[35]\\b|consent|minimum of|mínimo de|minimum age|mindestalter|verboten|erlaubt|interdit|prohibid|proibid|vietat|zakáz|zakaz|zabronion|tillåt|tillad|tillatt|verplicht|запрещ|должн|обязан|禁止|실격|금지|해야|출전할 수|" +
    "(?<![\\p{L}])(?:banned|must|may not|cannot|can't|shall|müssen|muss|dürfen|darf|doit|doivent|debe|deben|deberán?|deve|devem|deverão|devono|musí|musz[ąa]|musi|skal|ska|måste|må|moet|moeten|mag|täytyy|pitää|köteles|trebuie|mora|moraju)(?![\\p{L}])|" +
    "\\b\\d{1,3} ?(?:rounds?|seconds?|minutes?|runden|sekunden|minuten|rounds?|minutos|segundos|minut|minuter|years? old|or older|and older|jahren?|ans\\b|años|anos\\b|år\\b|let\\b|lat\\b)|\\b1[0-9]\\+",
  "iu",
);
const TOPICS = new RegExp(RULES_TOPIC.source, "giu");
const NUMBERED = /^#{1,6} \W*\d{1,2}(?:[.):]|\s*[-\u2013])/;

/** Headings of a part of the rules that do not say "rules". */
const PART_OF_RULES =
  /regulations?\b|\bformat\b|\bsettings\b|eligib|requirements|\bconditions\b|penalt|conduct|disqualif|ban ?list|stage ?list|formato|formát|bedingungen|teilnahmevoraussetzung|conditions|sanctions|requisitos|sanciones|penalizaciones|レギュレーション|参加条件|参加資格|競技形式|競技方法|大会概要|注意事項|禁止|罰則|ペナルティ|大会形式|試合形式|参赛资格|注意事项|참가 ?자격|유의 ?사항|경기 ?방법|참가 ?신청|소청|競技会規定/iu;

/** Only the parts under a heading that names rules, each to the next heading
    of its own level. Nothing when what is left out has rules in it too: half
    a rulebook reads as the whole of it. */
function rulesParts(text: string): string {
  const blocks = text.split("\n\n");
  const kept = new Set<number>();
  let level = 0;
  // They count only on a page that has a part named for rules.
  const rules = (text.match(/^#{1,6} .*$/gm) ?? []).some((name) => IS_RULES.test(name));
  for (const [i, block] of blocks.entries()) {
    const heading = /^(#{1,6}) (.*)$/.exec(block);
    if (heading && (!level || heading[1].length <= level)) {
      level = IS_RULES.test(heading[2]) || (rules && PART_OF_RULES.test(heading[2])) ? heading[1].length : 0;
      if (NUMBERED.test(block)) return "";
    }
    if (level) kept.add(i);
    else if (RULES_TOPIC.test(block) || (heading && NAMES_RULES.test(heading[2]))) return "";
  }
  const parts = blocks.filter((_, i) => kept.has(i)).join("\n\n");
  // Mostly rules: what stands between them (the teams, how to appeal) is about
  // the same tournament, and may hold a rule under any name.
  return parts.length >= text.length * MOSTLY ? blocks.slice(Math.min(...kept), Math.max(...kept) + 1).join("\n\n") : parts;
}

/** With this share of a page under rules headings, nothing between them goes. */
const MOSTLY = 0.35;

export function webPage(page: string, address: string): { text: string; pictures: Pictures; title: string | null } | null {
  const title = decode(/<title[^>]*>([^<]*)<\/title>/i.exec(page)?.[1] ?? "").replace(/\s+/g, " ").trim() || null;
  const from = /<body\b/i.exec(page)?.index ?? 0;
  const body = parse(withoutCode(page.slice(from)));
  const rows = placedRows(page);
  const placed = rows.size ? inOrder(body, rows) : 0;
  nameParts(body);
  measure(body);
  let core = body;
  for (let next: Node | undefined = body; next; ) {
    core = next;
    next = core.kids.find((kid): kid is Node => typeof kid !== "string" && !/^(?:p|h[1-6]|ul|ol|li|dl|dd|blockquote|pre|a|span|b|strong|font)$/.test(kid.name) && own(kid) >= own(body) * 0.6);
  }
  const state: State = { after: false, missed: false };
  clear(body, body.words, core, false, body === core, state);
  if (state.missed) return null;
  measure(body);
  const part = mainPart(body);
  withoutMenus(part, isMain(part) || isArticle(part));
  measure(part);
  const { text: all, pictures } = write(part, address);
  const whole = withoutMore(joined(all), address);
  const headings = whole.match(/^#{1,6} .*$/gm) ?? [];
  // The page itself is named for rules, or at least half its parts are. Of a
  // page about more than that (news, tickets, schedules), only the parts that
  // say they are rules are taken, and only when no others look like rules.
  const parts = headings.filter((name) => NAMES_RULES.test(name)).length;
  const named = [title ?? "", pathOf(page, address), headings[0] ?? ""].some((name) => NAMES_RULES.test(name)) || (parts > 0 && parts * 2 >= headings.length);
  const text = unjoined(named ? fromTitle(whole, title ?? "") : rulesParts(whole));
  // An address that says "rules" can open the site's front page.
  if (named && ![title ?? "", ...headings].some((name) => NAMES_RULES.test(name)) && (text.match(TOPICS)?.length ?? 0) * 800 < Math.min(text.length, 4000)) return null;
  // Marks typed for another program, never drawn as headings by this page.
  if (text.split("\n").some((line) => (line.match(/\S\s+\\?#{2,4} \S/g)?.length ?? 0) >= 3)) return null;
  const prose = text.split("\n").reduce((sum, line) => {
    const n = weight(line.replace(/\]\([^)]*\)/g, ""));
    return n >= LONG_LINE || (n >= 12 && /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(line)) ? sum + n : sum;
  }, 0);
  if (prose < MIN_PROSE) return null;
  if (untold(text) || (placed < headings.length && outOfOrder(text))) return null;
  return { text, pictures, title };
}
