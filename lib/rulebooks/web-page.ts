import { attribute, decode, readMarkup } from "@/lib/rulebooks/markup";
import { runsToMarkdown, tableToMarkdown, tidy, type Run } from "@/lib/rulebooks/runs";

// The rules on an ordinary web page. A page is mostly not rules: menus,
// banners, sign-up boxes, footers. This finds the part that is the page's own
// text by what the markup says (main, article, nav, footer) and by where the
// words that are not links are, and writes that part out as markdown.
//
// NO SITE IS KNOWN BY NAME HERE. A page whose text cannot be told from the
// rest, or that is not about rules, gives nothing and stays a link: wrong
// text under "Rules" is worse than a link.

type Node = { name: string; attrs: string; kids: (Node | string)[]; words: number; linked: number; titled?: boolean; tabled?: boolean };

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

/** The page without its `@media { … }` styling. */
function withoutMedia(page: string): string {
  const out: string[] = [];
  let at = 0;
  for (let from = page.indexOf("@media"); from >= 0; from = page.indexOf("@media", at)) {
    out.push(page.slice(at, from));
    const brace = /[{};<]/g;
    brace.lastIndex = from;
    let depth = 0;
    at = from + 6;
    for (let mark = brace.exec(page); mark; mark = brace.exec(page)) {
      at = brace.lastIndex;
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
  // What a phone sees is not the order everyone else does.
  for (const rule of withoutMedia(page).matchAll(/(?:\[id="([\w-]{1,80})"\]|#([\w-]{1,80}))\s?\{([^{}]{0,1000})\}/g)) {
    const id = rule[1] ?? rule[2];
    const row = /(?:^|;)\s*grid-(?:area|row|row-start)\s*:\s*(\d{1,4})\b/.exec(rule[3])?.[1];
    if (row && !rows.has(id)) rows.set(id, Number(row));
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

/** Puts the name of a tab, or of a part that folds, over the part it opens.
    The tabs themselves are a menu and go, and the button of a fold goes with
    the page's other buttons: without this nothing would say which game a part
    is about, and its rules would read as the last game's. */
function nameParts(body: Node): void {
  const names = new Map<string, string>();
  const tied = new Map<string, string>();
  const collect = (node: Node, titled: boolean) => {
    for (const [at, kid] of node.kids.entries()) {
      if (typeof kid === "string" || names.size + tied.size >= MAX_TABS) continue;
      const opens = attribute(kid.attrs, "aria-controls");
      const heading = titled || /^h[1-6]$/.test(kid.name);
      const name = opens || /^(?:a|button|li)$/.test(kid.name) ? startOf(kid, 121).trim() : "";
      if (name && name.length <= 120 && !heading) {
        if (opens && (/^tab$/i.test(attribute(kid.attrs, "role") ?? "") || /aria-expanded/i.test(kid.attrs))) names.set(opens, name);
        const tie = /^(?:a|button|li)$/.test(kid.name) ? TIED.exec(kid.attrs)?.[1] : undefined;
        if (tie && !tied.has(tie)) tied.set(tie, name);
        // A fold that does not say what it opens opens what comes next.
        const next = node.kids.slice(at + 1, at + 4).find((other): other is Node => typeof other !== "string");
        if (!opens && kid.name === "button" && /aria-expanded/i.test(kid.attrs) && next && BLOCK.has(next.name) && weight(startOf(next)) >= 25) {
          node.kids[at] = { name: "h3", attrs: "", kids: [name.replace(/\s*[+\u2212\u25bc\u25be\u203a-]$/, "")], words: 0, linked: 0 };
          continue;
        }
      }
      if (!/^(?:nav|footer)$/.test(kid.name)) collect(kid, heading);
    }
  };
  collect(body, false);
  if (!names.size && !tied.size) return;
  const visit = (node: Node) => {
    for (const kid of node.kids) if (typeof kid !== "string") visit(kid);
    const tie = /^(?:div|section|article)$/.test(node.name) ? TIED.exec(node.attrs)?.[1] : undefined;
    const name = names.get(attribute(node.attrs, "id") ?? "") ?? (tie ? tied.get(tie) : undefined);
    if (!name || startOf(node, 25).trim().length < 2) return;
    // Folded until it is opened, and as much the page's text as the rest.
    node.attrs = node.attrs.replace(/(^|\s)hidden(?=\s|=|$)/i, "$1data-folded").replace(/display\s*:\s*none/i, "");
    if (plain(startOf(node)).startsWith(plain(name))) return;
    // The name again further down is a picture's caption, not a new part.
    for (const heading of find(node, (inner) => /^h[1-6]$/.test(inner.name))) if (plain(startOf(heading)) === plain(name)) heading.kids = [];
    node.kids.unshift({ name: "h3", attrs: "", kids: [name], words: 0, linked: 0 });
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
  const link = inLink || node.name === "a" || node.name === "button";
  for (const kid of node.kids) {
    if (typeof kid === "string") {
      const n = weight(kid);
      node.words += n;
      if (link) node.linked += n;
    } else {
      measure(kid, link);
      node.words += kid.words;
      node.linked += kid.linked;
      if (kid.titled || (/^h[1-3]$/.test(kid.name) && kid.words > 0)) node.titled = true;
      if (kid.tabled) node.tabled = true;
    }
  }
}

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

/** Takes the page's furniture out. `page` is how much text the page has;
    `core` is
    the smallest box that holds most of it. */
function clear(node: Node, page: number, core: Node, inside = false, within = node === core, state = { after: false }): void {
  node.kids = node.kids.filter((kid) => {
    if (typeof kid === "string") return true;
    const { name, attrs } = kid;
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
    if (name === "header" && !inside && kid.words < page / 2) return false;
    if (FURNITURE_ROLE.test(attribute(attrs, "role") ?? "")) return false;
    if (name === "form" && kid.words < page / 3) return false;
    const names = `${attribute(attrs, "class") ?? ""} ${attribute(attrs, "id") ?? ""}`;
    const speaks = within && own(kid) * 2 > kid.words;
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
    if (/^(?:ul|ol|div|section|td)$/.test(kid.name) && kid.words > 0 && own(kid) <= kid.words * 0.1) {
      const links = find(kid, (inner) => inner.name === "a").filter((link) => link.words > 0);
      const over = node.kids.slice(0, at).filter((other) => typeof other !== "string" || other.trim()).pop();
      const listsRules = over && typeof over !== "string" && /^h[1-6]$/.test(over.name) && IS_RULES.test(textOf(over));
      // A list under its own heading with more of the text after it is a list
      // the rules give ("Starter stages"), and so is one in a marked article.
      const isList = /^(?:ul|ol)$/.test(kid.name) || find(kid, (inner) => inner.name === "li").length > 0;
      const inText = isList && (marked || (over !== undefined && typeof over !== "string" && /^(?:h[1-6]|p)$/.test(over.name) && node.kids.slice(at + 1).some(saysSomething)));
      const toRules = links.filter((link) => IS_RULES.test(attribute(link.attrs, "href") ?? "")).length * 2 >= links.length;
      if (links.length >= (kid.name === "td" ? 5 : 3) && kid.words / links.length < 25 && !listsRules && !toRules && !inText) return false;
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

type Written = { text: string; pictures: number };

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
  let pictures = 0;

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

  const walk = (node: Node, style: Run, lists: number) => {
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
        else pictures += 1;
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
          if (typeof entry === "string") continue;
          if (entry.name !== "li") {
            walk({ ...kid, kids: [entry] }, style, lists + 1);
            continue;
          }
          n = whole(attribute(entry.attrs, "value"), n + 1);
          // Folding parts are often items of a list; they are still parts.
          if (!cell && !lists && entry.words >= 40 && find(entry, (inner) => /^h[1-4]$/.test(inner.name)).length) {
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
    const rows = find(node, (inner) => inner.name === "tr").map((row) => row.kids.filter((c): c is Node => typeof c !== "string" && /^t[dh]$/.test(c.name)));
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

/** The text without a "more from us" end (two or more lines in a row that are
    each only a link to the same site, and the headings over them), and without
    the owner's line some pages carry at the top or the bottom. */
function withoutMore(text: string, address: string): string {
  const host = new URL(address).host;
  // The same line again and again is a moving banner.
  const blocks = text.split("\n\n").filter((block, i, all) => !block.trim() || block !== all[i - 1]);
  const owners = (block: string | undefined) => block !== undefined && block.length < 200 && /^\W*(?:©|\(c\)|copyright\b)/i.test(block);
  while (owners(blocks[0])) blocks.shift();
  while (owners(blocks[blocks.length - 1])) blocks.pop();
  let end = blocks.length;
  let links = 0;
  while (end > 0) {
    const link = /^\**\[(?:[^\]\\]|\\.)*\]\((https?:\/\/[^\s)]+)\)\**$/.exec(blocks[end - 1].trim());
    if (link && new URL(link[1]).host === host) links += 1;
    else if (!(links && /^#{1,6} [^\n]*$/.test(blocks[end - 1].trim()))) break;
    end -= 1;
  }
  if (links >= 2) blocks.length = end;
  // A heading with nothing left under it says something is missing.
  while (blocks.length > 1 && /^#{1,6} [^\n]*$/.test(blocks[blocks.length - 1].trim())) blocks.pop();
  return blocks.join("\n\n");
}

/** Pages built by dragging boxes around keep them in any order, and only the
    styling puts a title over its text. When many headings have nothing under
    them, the text would be shown under the wrong titles. */
function outOfOrder(text: string): boolean {
  const blocks = text.split("\n\n");
  const level = (block: string | undefined) => /^(#{1,6}) /.exec(block ?? "")?.[1].length ?? 0;
  const headings = blocks.filter((block) => level(block)).length;
  const bare = blocks.filter((block, i) => level(block) && level(blocks[i + 1]) && level(blocks[i + 1]) <= level(block)).length;
  return bare >= 8 && bare * 3 >= headings;
}

/** The narrower words, for a list of links: "Terms" names a footer too. */
const IS_RULES = /\brule|ruleset|rulebook|r[eè]gle|reglas|reglamento|regeln|regelwerk|regole|regolamento|regulamin|regras|regler\b|regels[æe]t|regelverk|pravidla|правила|ルール|规则|規則|규정|규칙/iu;

/** Words that name rules, in the languages organizers' pages are written in. */
const NAMES_RULES =
  /\brule(?:s|set|sets|book|books)?\b|ruleset|rulebook|code[\s_-]*of[\s_-]*conduct|\bconduct\b|polic(?:y|ies)|regulations?\b|terms|guidelines|handbook|by-?laws|settings|r[eè]glement|r[eè]gles|reglas|normativa|reglamento|regeln|regelwerk|regole|regolamento|regulamin|regras|regulamento|regler\b|reglerne|regels[æe]t|regelverk|regelbok|regels\b|s[äa]{1,2}nn[öo]t|zasady|pravidla|pravil[ao]|правила|регламент|regulament|kurallar|noteikumi|szab[áa]lyzat|taisykl[ėe]s|reeglid|κανον|κανόν|ルール|規約|規則|规则|規則|규정|규칙/iu;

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

/** Only the parts under a heading that names rules, each to the next heading
    of its own level. */
function rulesParts(text: string): string {
  const out: string[] = [];
  let level = 0;
  for (const block of text.split("\n\n")) {
    const heading = /^(#{1,6}) (.*)$/.exec(block);
    if (heading && (!level || heading[1].length <= level)) level = IS_RULES.test(heading[2]) ? heading[1].length : 0;
    if (level) out.push(block);
  }
  return out.join("\n\n");
}

export function webPage(page: string, address: string): { text: string; pictures: number; title: string | null } | null {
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
  clear(body, body.words, core);
  measure(body);
  const part = mainPart(body);
  withoutMenus(part, isMain(part) || isArticle(part));
  measure(part);
  const { text: all, pictures } = write(part, address);
  const whole = withoutMore(all, address);
  const headings = whole.match(/^#{1,6} .*$/gm) ?? [];
  // The page itself is named for rules, or most of its parts are. Of a page
  // about more than that (news, tickets, schedules), only the parts that say
  // they are rules are taken.
  const parts = headings.filter((name) => NAMES_RULES.test(name)).length;
  const named = [title ?? "", pathOf(page, address), headings[0] ?? ""].some((name) => NAMES_RULES.test(name)) || (parts > 0 && parts * 2 >= headings.length);
  const text = named ? whole : rulesParts(whole);
  const prose = text.split("\n").reduce((sum, line) => {
    const n = weight(line.replace(/\]\([^)]*\)/g, ""));
    return n >= LONG_LINE || (n >= 12 && /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(line)) ? sum + n : sum;
  }, 0);
  if (prose < MIN_PROSE) return null;
  if (placed < headings.length && outOfOrder(text)) return null;
  return { text, pictures, title };
}
