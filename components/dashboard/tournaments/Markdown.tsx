import { Fragment, type ReactNode } from "react";

import {
  looksLikeAddress,
  outboundImage,
  outboundLink,
  outboundRel,
  REMOVED_LINK_TEXT,
} from "@/lib/outbound-links";

// A tiny, dependency-free markdown renderer for provider-authored blurbs
// (start.gg widget markdown, FACEIT descriptions) and member-written ones
// (a sign-up form's description). It builds React nodes directly — no
// dangerouslySetInnerHTML — so untrusted text can never inject markup.
//
// Nothing in the text can link to or load from a blocked site
// (lib/outbound-links.ts): a link to one becomes its label as plain text (or
// "[link removed]" when the label is itself the address), a bare address
// becomes "[link removed]", and a picture hosted on one is not rendered at
// all. Anyone can write a description, and a lookalike domain behind an
// "Official FACEIT verification" label is exactly what one did. A link to any
// other site off the listed ones is still a link: the warning it carries is
// OutboundLinkGuard's, which reads the address when it is clicked.
// Deliberately a SUBSET: headings, bold, italic, inline code, links, images,
// bare URLs, unordered/ordered lists (nested by their indent), tables,
// blockquotes, thematic breaks, paragraphs with soft line breaks.
//
// Blocks are read a LINE at a time, not a blank-line-separated chunk at a
// time: organizers write "Game Rules:" and the list straight under it, a
// divider of dashes with the next heading on the following line, a table
// right after its caption. Read by chunk, each of those was one paragraph
// with the "- " and "|" showing.
//
// start.gg's "MarkdownWidget" content is markdown MIXED with raw HTML — organizers
// wrap text in <div style>, link with styled <a>, and embed <img>. A markdown
// subset renders those tags as literal text, so we first fold the common HTML
// into markdown (links, images, breaks, emphasis) and strip the rest (the styling
// wrappers), keeping the structure while dropping the untrusted inline CSS.

/** Where a link in the text may go: an email address, or a web address that
    is not blocked. Anything else is not a link. That includes a relative
    address: one written on start.gg never meant a page of ours, and "//host"
    reads as relative while leaving the site. */
function safeHref(url: string): string | null {
  if (/^mailto:/i.test(url)) return url;
  return outboundLink(url);
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'",
  ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", bull: "\u2022", middot: "\u00b7",
  lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  copy: "\u00a9", reg: "\u00ae", trade: "\u2122", times: "\u00d7", deg: "\u00b0",
};

/** Decode the HTML entities that show up in provider blurbs: the named ones
    above and any numbered one. `&amp;` goes last, so "&amp;lt;" stays the
    text "&lt;" its writer meant. The result is only ever a text node. */
function decodeEntities(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (whole, code: string) => {
      const point = code[0] === "x" || code[0] === "X" ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      if (!Number.isFinite(point) || point < 9 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return whole;
      return point === 160 ? " " : String.fromCodePoint(point);
    })
    .replace(/&([a-z]{2,6});/gi, (whole, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/&amp;/gi, "&");
}

/** The text of one HTML table cell or list item as a single markdown line. */
function oneLine(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** An HTML table (rulebooks pasted from a document editor carry them whole,
    styling and all) as a markdown one: a row per `<tr>`, the first row the
    header when it is made of `<th>` cells. */
function htmlTableToMarkdown(table: string): string {
  const rows: { cells: string[]; head: boolean }[] = [];
  for (const row of table.match(/<tr\b[\s\S]*?<\/tr\s*>/gi) ?? []) {
    const cells = [...row.matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)];
    if (!cells.length) continue;
    rows.push({
      cells: cells.map((cell) => oneLine(cell[2]).replace(/\|/g, "\\|")),
      head: cells.every((cell) => cell[1].toLowerCase() === "th"),
    });
  }
  if (!rows.length) return "";
  const width = Math.max(...rows.map((row) => row.cells.length));
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  const head = rows[0].head ? rows.shift()! : { cells: [] as string[] };
  return ["", "", line(head.cells), `|${" --- |".repeat(width)}`, ...rows.map((row) => line(row.cells)), "", ""].join("\n");
}

/** Fold the common inline HTML organizers embed in start.gg markdown into
    markdown equivalents, then drop every remaining tag (the <div>/<span> styling
    wrappers) while keeping their text. Order matters: images and links are
    converted before the blanket tag strip. */
function htmlToMarkdown(source: string): string {
  let text = source;
  // <img src alt> → ![alt](src) (attributes in any order).
  text = text.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!src) return "";
    const alt = /alt\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "";
    return `![${alt}](${src})`;
  });
  // <a href>INNER</a> → an image link collapses to just the image; otherwise a
  // normal [text](href). Inner tags in the label are dropped by the later strip.
  text = text.replace(
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_full, href: string, inner: string) => {
      const trimmed = inner.trim();
      if (/^!\[[^\]]*\]\([^)\s]+\)$/.test(trimmed)) return trimmed;
      return `[${trimmed}](${href})`;
    },
  );
  text = text.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**");
  text = text.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*");
  // Tables and lists become their markdown forms (after the links and
  // emphasis inside them have been folded, before the blanket strip takes
  // their tags). A list's nesting is not kept.
  text = text.replace(/<table\b[\s\S]*?<\/table\s*>/gi, htmlTableToMarkdown);
  text = text.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol\s*>/gi, (_full, inner: string) => {
    let n = 0;
    return `\n\n${inner.replace(/<li\b[^>]*>([\s\S]*?)(?:<\/li\s*>|(?=<li\b)|$)/gi, (_li, item: string) => `${++n}. ${oneLine(item)}\n`)}\n\n`;
  });
  text = text.replace(/<li\b[^>]*>([\s\S]*?)(?:<\/li\s*>|(?=<li\b)|(?=<\/ul)|$)/gi, (_li, item: string) => `\n- ${oneLine(item)}\n`);
  text = text.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_full, level: string, inner: string) => `\n\n${"#".repeat(Number(level))} ${oneLine(inner)}\n\n`);
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<hr\s*\/?>/gi, "\n\n---\n\n");
  // Everything else (div/span/p wrappers, unclosed tags) — strip the tag, keep
  // the text. A blank line after block wrappers keeps paragraphs from merging.
  text = text.replace(/<\/(div|p|section|h[1-6]|ul|blockquote)\s*>/gi, "\n\n");
  text = text.replace(/<[^>]+>/g, "");
  return decodeEntities(text);
}

// Tried left-to-right at each position: a backslash escape, ![img](url),
// ***bold italic***, **bold** / __bold__, `code`, [text](url), *italic* /
// _italic_, a bare http(s) URL, then ~~struck out~~.
//
// Emphasis follows the usual flanking rules, so a marker that is not one
// stays text: the footnote stars in "Hybrid*, Control* (*if necessary)" and
// the underscores inside "team_name_here" are not italics.
const INLINE = new RegExp(
  [
    /(\\([\\`*_{}[\]()#+\-.!|>~&<]))/, // 1, 2
    /(!\[([^\]]{0,1000}?)\]\(([^)\s]+?)\))/, // 3, 4 alt, 5 url
    /(\*\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*\*)/, // 6, 7
    /(\*\*([\s\S]+?)\*\*|(?<![A-Za-z0-9_])__(?=\S)([\s\S]+?)(?<=\S)__(?![A-Za-z0-9_]))/, // 8, 9 | 10
    /(`([^`]+?)`)/, // 11, 12
    /(\[([^\]]{1,1000}?)\]\(([^)\s]+?)\))/, // 13, 14 label, 15 url
    /((?:(?<![A-Za-z0-9*])\*(?=[^\s*])|\*(?=[A-Za-z0-9]))([^*\n]+?)(?<=[^\s*])\*|(?<![A-Za-z0-9_])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?![A-Za-z0-9_]))/, // 16, 17 | 18
    /(https?:\/\/[^\s<)]+)/, // 19
    /(~~(?=\S)([^\n~]{1,500}?)(?<=\S)~~)/, // 20, 21
  ]
    .map((part) => part.source)
    .join("|"),
);

/** A bare address ends before the punctuation that closes the sentence it
    sits in: "see https://start.gg/x." links to the page, not to "x.". */
function splitTrailingPunctuation(url: string): [string, string] {
  const trimmed = url.replace(/[.,;:!?'"]+$/, "");
  return [trimmed, url.slice(trimmed.length)];
}

/** `inLink`: the text is a link's label, where a bare URL or a nested link
    stays text. An anchor inside an anchor is invalid HTML, and React's
    hydration fails on it (start.gg About text often links a URL to itself). */
function inline(text: string, inLink = false): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest.length) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    let consumed = m[0].length;
    if (m.index > 0) out.push(rest.slice(0, m.index));
    if (m[1]) {
      // An escaped character is that character, and no markup.
      out.push(m[2]);
    } else if (m[3]) {
      // Image: ![alt](url). One hosted on a blocked site is left out whole,
      // alt text included: the alt of a lure is part of the lure.
      // How wide the source draws it, when that is narrower than the text.
      const [address, width] = m[5].split("#width=");
      const src = outboundImage(address);
      if (src) {
        out.push(
          <img key={key++} className="ff-md__img" src={src} alt={m[4] ?? ""} width={/^\d{1,3}$/.test(width ?? "") ? Number(width) : undefined} loading="lazy" />,
        );
      }
    } else if (m[6]) {
      out.push(
        <strong key={key++}>
          <em>{inline(m[7], inLink)}</em>
        </strong>,
      );
    } else if (m[8]) {
      out.push(<strong key={key++}>{inline(m[9] ?? m[10], inLink)}</strong>);
    } else if (m[11]) {
      out.push(
        <code key={key++} className="ff-md__code">
          {m[12]}
        </code>,
      );
    } else if (m[13]) {
      const href = safeHref(m[15]);
      out.push(
        !href ? (
          // Not a link we make. The label stays as text unless it is itself
          // an address, which would point at the same place in words.
          looksLikeAddress(m[14]) ? (
            REMOVED_LINK_TEXT
          ) : (
            <Fragment key={key++}>{inline(m[14], true)}</Fragment>
          )
        ) : inLink ? (
          <Fragment key={key++}>{inline(m[14], true)}</Fragment>
        ) : (
          <a key={key++} href={href} target="_blank" rel={outboundRel(href)}>
            {inline(m[14], true)}
          </a>
        ),
      );
    } else if (m[16]) {
      out.push(<em key={key++}>{inline(m[17] ?? m[18], inLink)}</em>);
    } else if (m[19]) {
      // A bare address. A link (plain text inside another link's label)
      // unless it is blocked: then it is taken out, wherever it sits.
      const [url, after] = splitTrailingPunctuation(m[19]);
      consumed -= after.length;
      const href = safeHref(url);
      out.push(
        !href ? (
          REMOVED_LINK_TEXT
        ) : inLink ? (
          url
        ) : (
          <a key={key++} href={href} target="_blank" rel={outboundRel(href)}>
            {url}
          </a>
        ),
      );
    }
    if (m[20]) {
      // Struck out: a rule an organizer crossed out must not read as one.
      out.push(<s key={key++}>{inline(m[21], inLink)}</s>);
    }
    rest = rest.slice(m.index + consumed);
  }
  return out;
}

/** Whether inline content has anything to show: a picture that was left out
    (a blocked site's, above) renders nothing, and the line, paragraph or quote
    that held only that picture should not stay behind as an empty box. */
function hasContent(nodes: ReactNode[]): boolean {
  return nodes.some((node) => (typeof node === "string" ? node.trim() !== "" : node != null));
}

/** Lines of text with single newlines preserved as soft line breaks. Lines
    that render nothing are dropped. */
function softLines(lines: string[]): ReactNode[] | null {
  const shown = lines.map((line) => inline(line)).filter(hasContent);
  if (!shown.length) return null;
  return shown.map((line, i) => (
    <Fragment key={i}>
      {line}
      {i < shown.length - 1 ? <br /> : null}
    </Fragment>
  ));
}

// --- Blocks ------------------------------------------------------------------

/** A divider: a line of nothing but three or more dashes, underscores, stars
    or equals signs. */
const DIVIDER = /^\s*(?:-{3,}|_{3,}|\*{3,}|={3,})\s*$/;
const HEADING = /^\s{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
/** A list item: 1 its indent, 2 a bullet or 3 a number with 4 its "." or ")",
    5 the text. A marker with nothing after it is not one. */
const ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))[ \t]+(\S.*)$/;
const QUOTE = /^\s*>\s?/;
/** The row under a table's header: dashes, optional colons for alignment. */
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** A line's indent in columns: a tab runs to the next multiple of four. */
function indentOf(line: string): number {
  let columns = 0;
  for (const ch of line) {
    if (ch === " ") columns += 1;
    else if (ch === "\t") columns += 4 - (columns % 4);
    else break;
  }
  return columns;
}

function isItem(line: string): RegExpExecArray | null {
  return DIVIDER.test(line) ? null : ITEM.exec(line);
}

function isTableStart(lines: string[], i: number): boolean {
  const rule = lines[i + 1];
  return (
    lines[i].includes("|") &&
    rule !== undefined &&
    rule.includes("|") &&
    TABLE_RULE.test(rule)
  );
}

/** Whether a line starts a block of its own, and so ends a paragraph. */
function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i];
  return DIVIDER.test(line) || HEADING.test(line) || QUOTE.test(line) || ITEM.test(line) || isTableStart(lines, i);
}

/** A table row's cells. `\|` is a bar inside a cell. */
function tableCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\" && text[i + 1] === "|") {
      cell += "|";
      i += 1;
    } else if (text[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += text[i];
    }
  }
  cells.push(cell.trim());
  return cells;
}

type Align = "left" | "center" | "right" | undefined;

/**
 * A table. Rulebooks use them for dates, tiers and map rotations. It scrolls
 * sideways inside its own box on a narrow screen instead of widening the
 * page. A table whose header row is empty is a list of labels and values:
 * its first column is the row's heading.
 */
function table(lines: string[], key: number): ReactNode {
  const head = tableCells(lines[0]);
  const align: Align[] = tableCells(lines[1]).map((cell) =>
    /^:-+:$/.test(cell) ? "center" : /^-+:$/.test(cell) ? "right" : /^:-+$/.test(cell) ? "left" : undefined,
  );
  const rows = lines.slice(2).map(tableCells);
  const width = Math.max(head.length, ...rows.map((row) => row.length));
  const columns = Array.from({ length: width }, (_, i) => i);
  const hasHead = head.some((cell) => cell !== "");
  const style = (i: number) => (align[i] ? { textAlign: align[i] } : undefined);
  return (
    <div key={key} className="ff-md__tablewrap">
      <table className="ff-md__table">
        {hasHead ? (
          <thead>
            <tr>
              {columns.map((i) => (
                <th key={i} scope="col" style={style(i)}>
                  {inline(head[i] ?? "")}
                </th>
              ))}
            </tr>
          </thead>
        ) : null}
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {columns.map((i) =>
                !hasHead && i === 0 ? (
                  <th key={i} scope="row" style={style(i)}>
                    {inline(row[i] ?? "")}
                  </th>
                ) : (
                  <td key={i} style={style(i)}>
                    {inline(row[i] ?? "")}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type ListItem = { lines: string[]; lists: List[]; number: number };
/** `marker`: the bullet character, or the "." or ")" after a number. */
type List = { ordered: boolean; marker: string; start: number; indent: number; items: ListItem[] };

/** How far past its parent's marker an item sits to be that item's child.
    Two columns is the least anyone writes ("  - "); a tab is four. */
const NEST_INDENT = 2;

function renderList(list: List, key: number, numbered: boolean): ReactNode {
  const items = list.items.map((item, i) => (
    <li key={i} value={numbered && list.ordered && item.number !== (i ? list.items[i - 1].number + 1 : list.start) ? item.number : undefined}>
      {softLines(item.lines)}
      {item.lists.map((child, c) => renderList(child, c, numbered))}
    </li>
  ));
  return list.ordered ? (
    <ol key={key} start={list.start === 1 ? undefined : list.start}>
      {items}
    </ol>
  ) : (
    <ul key={key}>{items}</ul>
  );
}

/**
 * A list, from its first item at line `from`. An item indented under another
 * is that item's own list (rulebooks nest three and four deep, by tabs or by
 * spaces); an indented line that is not an item carries on the item above
 * it; a blank line between two items does not end the list. A line back at
 * the margin that is not an item does: organizers write the next sentence
 * straight under a list and mean a new paragraph. So does an item at the
 * margin with another marker ("*" after "-", bullets after numbers), which
 * is the next list. Returns the list and the line after it.
 */
function readList(lines: string[], from: number): { list: List; next: number } {
  const first = ITEM.exec(lines[from])!;
  const markerOf = (item: RegExpExecArray) => item[2] ?? item[4];
  const root: List = { ordered: first[3] !== undefined, marker: markerOf(first), start: Number(first[3] ?? 1), indent: indentOf(lines[from]), items: [] };
  const open: List[] = [root];
  let i = from;
  while (i < lines.length) {
    let line = lines[i];
    if (!line.trim()) {
      // A blank line: the list goes on only if an item or an indented line
      // of this list follows it.
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j += 1;
      if (j >= lines.length) break;
      const item = isItem(lines[j]);
      const carriesOn = item
        ? indentOf(lines[j]) >= root.indent + NEST_INDENT || markerOf(item) === root.marker
        : indentOf(lines[j]) >= root.indent + NEST_INDENT && !startsBlock(lines, j);
      if (!carriesOn) break;
      i = j;
      line = lines[i];
    }
    const item = isItem(line);
    const indent = indentOf(line);
    if (item) {
      const ordered = item[3] !== undefined;
      while (open.length > 1 && indent < open[open.length - 1].indent) open.pop();
      let list = open[open.length - 1];
      const parent = list.items[list.items.length - 1];
      if (parent && indent >= list.indent + NEST_INDENT) {
        list = { ordered, marker: markerOf(item), start: Number(item[3] ?? 1), indent, items: [] };
        parent.lists.push(list);
        open.push(list);
      } else if (list === root && markerOf(item) !== root.marker) {
        break;
      }
      list.items.push({ lines: [item[5]], lists: [], number: Number(item[3] ?? 0) });
    } else if (indent >= root.indent + NEST_INDENT && !startsBlock(lines, i)) {
      // More of the item above: the deepest open one this line sits under.
      let list = open[open.length - 1];
      for (let depth = open.length - 1; depth > 0 && indent < open[depth].indent; depth -= 1) list = open[depth - 1];
      list.items[list.items.length - 1].lines.push(line.trim());
    } else {
      break;
    }
    i += 1;
  }
  return { list: root, next: i };
}

function renderBlocks(lines: string[], numbered: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  let key = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (DIVIDER.test(line)) {
      out.push(<hr key={key++} />);
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      const Tag = (level <= 2 ? "h4" : level === 3 ? "h5" : "h6") as "h4";
      out.push(<Tag key={key++}>{inline(heading[2])}</Tag>);
      i += 1;
      continue;
    }
    if (isTableStart(lines, i)) {
      let end = i + 2;
      while (end < lines.length && lines[end].trim() && lines[end].includes("|")) end += 1;
      out.push(table(lines.slice(i, end), key++));
      i = end;
      continue;
    }
    if (QUOTE.test(line)) {
      let end = i;
      while (end < lines.length && QUOTE.test(lines[end])) end += 1;
      const quoted = inline(lines.slice(i, end).map((l) => l.replace(QUOTE, "")).join("\n"));
      if (hasContent(quoted)) out.push(<blockquote key={key++}>{quoted}</blockquote>);
      i = end;
      continue;
    }
    if (ITEM.test(line)) {
      const { list, next } = readList(lines, i);
      out.push(renderList(list, key++, numbered));
      i = next;
      continue;
    }
    // A paragraph: every line up to a blank one or the start of another
    // block. Single newlines stay as line breaks.
    let end = i + 1;
    while (end < lines.length && lines[end].trim() && !startsBlock(lines, end)) end += 1;
    const body = softLines(lines.slice(i, end).map((l) => l.trim()));
    if (body) out.push(<p key={key++}>{body}</p>);
    i = end;
  }
  return out;
}

/** `numbered`: the text's list numbers are the document's own, so each item
    keeps its number where the count starts again or skips. Off for text typed
    by hand, where "1. 1. 1." means 1, 2, 3. */
export function Markdown({ source, numbered = false }: { source: string; numbered?: boolean }) {
  const lines = htmlToMarkdown(source)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    // A backslash that ends a line is markdown's "break the line here". Lines
    // already break where they are written, so it is only taken off; a line
    // of nothing else is a blank one.
    .map((line) => line.replace(/[ \t]*\\$/, ""));
  return <>{renderBlocks(lines, numbered)}</>;
}
