import { attribute, readMarkup } from "@/lib/rulebooks/markup";
import { fromBase64, MAX_PICTURES, Pictures, widthOf } from "@/lib/rulebooks/pictures";
import { straightenLists } from "@/lib/rulebooks/lists";
import { tidy, withoutPageNumbers } from "@/lib/rulebooks/runs";

// A Google Doc in Google's own markdown (`export?format=md`). Google already
// did the converting; this takes out what only works inside the document (a
// contents list's links, page numbers, heading anchors).

/** Where the pictures start: Google puts them all after the text, each as a
    whole file written out in letters. */
const PICTURES_START = /\n\[image\d+\]:\s*</;

/** The pictures after the text, by the name the text calls them. */
function filesAfter(source: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const line of source.split("\n")) {
    const file = /^\[(image\d+)\]:\s*<data:image\/[\w.+-]+;base64,/.exec(line);
    // One cut off by the size limit has no end mark.
    if (file && line.trimEnd().endsWith(">")) files.set(file[1], line.trimEnd().slice(file[0].length, -1));
  }
  return files;
}

export function googleMarkdown(source: string): { text: string; pictures: Pictures } {
  const cut = PICTURES_START.exec(source);
  const pictures = new Pictures();
  const files = cut ? filesAfter(source.slice(cut.index)) : new Map<string, string>();
  const GONE = "\u0000";
  const mark = (data: string | undefined, alt: string) => (data && pictures.inside(fromBase64(data), alt)) || GONE;
  // Worked out once, however many times the text shows it.
  const marks = new Map<string, string>();
  const named = (name: string, alt: string) => {
    if (!marks.has(name)) marks.set(name, mark(files.get(name), alt));
    return marks.get(name)!;
  };
  const body = (cut ? source.slice(0, cut.index) : source)
    .replace(/\r\n?/g, "\n")
    .replace(/!\[([^\]]{0,500})\]\[(image\d+)\]/g, (_whole, alt: string, name: string) => named(name, alt))
    .replace(/!\[([^\]]{0,500})\]\(data:image\/[\w.+-]+;base64,([^()\s]*)\)/g, (_whole, alt: string, data: string) => mark(data, alt))
    // The marks round a picture.
    .replace(/(\*{1,3})[ \t]{0,20}(\ufdd0[\ufdd1-\ufde0]+\ufdd0)[ \t]{0,20}\1/g, "$2")
    .replace(/(\*{1,3})[ \t]{0,20}\u0000[ \t]{0,20}\1/g, "")
    .replace(/`?\u0000`?/g, "")
    .replace(/[ \t]{0,20}\{#[^}\n]{0,300}\}/g, "")
    // A link to a place in the same document goes nowhere here.
    .replace(/(?<!\\)\[((?:\\.|[^\]\\]){0,500})\]\(#[^)\n]{0,300}\)/g, "$1")
    .replace(/\\</g, "&lt;")
    .replace(/\\>/g, "&gt;")
    // Marks this site's renderer does not take as escapes.
    .replace(/\\([:=/"'$%^,;?@])/g, "$1");
  const lines = body.split("\n").map((line) => {
    // Google writes a paragraph set in from the margin as a quote in a quote.
    line = line.replace(/^\s*(?:>\s?)+(?=\S)/, "");
    // A line break typed inside a paragraph, or inside a table's cell.
    const text = /^\s*\|/.test(line) ? line.replace(/\\ (?=\S)|\u000b/g, " · ") : line;
    // "# **Title**": a heading is already bold.
    const heading = /^(\s*)((?:(?:[-*+]|\d+[.)])\s+)?)(#{1,6})\s+(.*)$/.exec(text);
    if (!heading) return text;
    const words = heading[4].replace(/\*\*/g, "").trim();
    if (!words) return "";
    // A numbered heading is written as a heading inside a list item, which
    // the renderer has no such thing as: the item keeps the words in bold.
    return heading[2] ? `${heading[1]}${heading[2]}**${words}**` : `${heading[3]} ${words}`;
  });
  return { text: withoutPageNumbers(straightenLists(tidy(oneCellTables(lines).join("\n").replace(/\u000b/g, "\n")))), pictures };
}

const ANCHOR = 24;
const letters = (part: string) => part.toLowerCase().replace(/[^\p{L}]+/gu, "");
/** How far apart, in letters, the same place may be in the two versions. */
const DRIFT = 400;

/**
 * Google's markdown leaves out some pictures that its web page of the same
 * document has. Those are put in where they stand: right after the same words,
 * at about the same place in the document. A drawing is taken only when it is
 * as wide as the page (a screenshot with marks on it) or large enough to be a
 * diagram or a box of words: arrows, lines and labels laid over the page mean
 * nothing beside it.
 */
export function withMissingPictures(text: string, pictures: Pictures, page: string): string {
  // Every letter of the text, and where it is; link addresses are not words.
  let all = "";
  const at: number[] = [];
  const shown: { at: number; shape: number | null }[] = [];
  for (const part of text.matchAll(/\]\([^)\n]*\)|\ufdd0[\ufdd1-\ufde0]+\ufdd0|&(?:lt|gt|amp);|\p{L}/gu)) {
    if (part[0].startsWith("\ufdd0")) shown.push({ at: all.length, shape: pictures.shapeOf(part[0]) });
    else if (/^\p{L}/u.test(part[0]))
      for (const letter of letters(part[0])) {
        all += letter;
        at.push(part.index + part[0].length);
      }
  }

  // Each picture of the page, and where the text has the words before it.
  let before = "";
  let read = 0;
  let drift = 0;
  const stands: { at: number; src: string; width: number | null; shape: number | null; drawing: boolean }[] = [];
  for (const event of readMarkup(page.slice(Math.max(0, page.indexOf("<body"))))) {
    if (event.type === "text") {
      const words = letters(event.text);
      read += words.length;
      before = (before + words).slice(-ANCHOR);
      continue;
    }
    if (event.type !== "open" || event.name !== "img") continue;
    const src = attribute(event.attrs, "src") ?? "";
    const style = attribute(event.attrs, "style");
    const width = widthOf(null, style);
    const height = Number(/(?:^|;)\s*height\s*:\s*([\d.]+)px/i.exec(style ?? "")?.[1] ?? NaN);
    const drawing = src.startsWith("https://docs.google.com/drawings/");
    if (!src.startsWith("data:image/") && !(drawing && width !== null && (width >= 450 || (width >= 180 && height >= 100)))) continue;
    if (stands.length >= MAX_PICTURES) return text;
    let place = -1;
    if (!before) place = 0;
    else {
      // The nearest place with these words, close to where it should be.
      const near = read + drift - before.length;
      for (let found = all.indexOf(before, Math.max(0, near - DRIFT)); found >= 0 && found <= near + DRIFT; found = all.indexOf(before, found + 1))
        if (place < 0 || Math.abs(found - near) < Math.abs(place - before.length - near)) place = found + before.length;
      // Words the document has only once are the place, however far.
      if (place < 0 && before.length === ANCHOR) {
        const only = all.indexOf(before);
        if (only >= 0 && all.indexOf(before, only + 1) < 0) place = only + before.length;
      }
      if (place >= 0) drift = place - read;
    }
    stands.push({ at: place, src, width, shape: width && height ? width / height : null, drawing });
  }

  // The ones the text has already: the same place and, of two that stand
  // together, the same shape.
  const missing = new Set(stands.filter((one) => one.at >= 0));
  for (const have of shown) {
    const here = [...missing].filter((one) => !one.drawing && Math.abs(one.at - have.at) <= 8);
    const same = here.find((one) => !one.shape || !have.shape || Math.abs(one.shape / have.shape - 1) < 0.05) ?? here[0];
    if (same) missing.delete(same);
  }
  // More left over than the text lacks: the two do not tell the same story.
  if ([...missing].filter((one) => !one.drawing).length > stands.filter((one) => !one.drawing).length - shown.length) return text;

  const add: [number, string][] = [];
  for (const { at: place, src, width, drawing } of missing) {
    const mark = drawing ? pictures.at(src, "https://docs.google.com/", "", width) : pictures.inside(fromBase64(src.slice(src.indexOf(",") + 1)), "", width);
    if (!mark) continue;
    if (!place) {
      add.push([0, `${mark}\n\n`]);
      continue;
    }
    const end = at[place - 1];
    const line = text.indexOf("\n", end) < 0 ? text.length : text.indexOf("\n", end);
    const cell = text.lastIndexOf("\n", end - 1) + 1;
    // In a table it stays in its cell; else it follows the line.
    add.push(text[cell] === "|" ? [text.indexOf("|", end), ` ${mark} `] : [line, `\n\n${mark}\n`]);
  }
  // From the end, so that places stay right; two at one place keep their order.
  for (const [place, mark] of add.reverse().sort((a, b) => b[0] - a[0])) text = text.slice(0, place) + mark + text.slice(place);
  return tidy(text);
}

/** A one-column, one-row table is a box round some text. */
function oneCellTables(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const box = /^\|((?:\\.|[^|\\])*)\|\s*$/.exec(lines[i]);
    if (box && /^\|\s*:?-+:?\s*\|\s*$/.test(lines[i + 1] ?? "") && !/^\|/.test(lines[i + 2] ?? "")) {
      out.push("", box[1].trim(), "");
      i += 1;
    } else {
      out.push(lines[i]);
    }
  }
  return out;
}
