import { attribute, readMarkup } from "@/lib/rulebooks/markup";
import { fromBase64, Pictures, widthOf } from "@/lib/rulebooks/pictures";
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
    .replace(/\u0000/g, "")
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

/**
 * Google's markdown leaves out some pictures that its web page of the same
 * document has. Those are put in where they stand: right after the same words.
 * Where the two do not tell the same story nothing is put in. Drawings laid
 * over the page (arrows, a watermark) mean nothing beside it and stay out.
 */
export function withMissingPictures(text: string, pictures: Pictures, page: string): string {
  const letters = (part: string) => part.toLowerCase().replace(/[^\p{L}]+/gu, "");
  const ANCHOR = 24;
  // Every letter of the text, and where it is; link addresses are not words.
  let all = "";
  const at: number[] = [];
  const shown: string[] = [];
  for (const part of text.matchAll(/\]\([^)\n]*\)|\ufdd0[\ufdd1-\ufde0]+\ufdd0|&(?:lt|gt|amp);|\p{L}/gu)) {
    if (part[0].startsWith("\ufdd0")) shown.push(all.slice(-ANCHOR));
    else if (/^\p{L}/u.test(part[0]))
      for (const letter of letters(part[0])) {
        all += letter;
        at.push(part.index + part[0].length);
      }
  }
  let before = "";
  const missing: { anchor: string; src: string; style: string | null }[] = [];
  let count = 0;
  for (const event of readMarkup(page)) {
    if (event.type === "text") before = (before + letters(event.text)).slice(-ANCHOR);
    else if (event.type === "open" && event.name === "img") {
      const src = attribute(event.attrs, "src") ?? "";
      if (!src.startsWith("data:image/")) continue;
      count += 1;
      const known = shown.indexOf(before);
      if (known >= 0) shown.splice(known, 1);
      else missing.push({ anchor: before, src, style: attribute(event.attrs, "style") });
    }
  }
  if (!missing.length || missing.length > count - pictures.count) return text;
  const add: [number, string][] = [];
  for (const { anchor, src, style } of missing) {
    const found = all.indexOf(anchor);
    if (anchor.length < 8 || found < 0 || all.indexOf(anchor, found + 1) >= 0) continue;
    const mark = pictures.inside(fromBase64(src.slice(src.indexOf(",") + 1)), "", widthOf(null, style));
    const end = at[found + anchor.length - 1];
    const line = text.indexOf("\n", end) < 0 ? text.length : text.indexOf("\n", end);
    const cell = text.lastIndexOf("\n", end - 1) + 1;
    // In a table it stays in its cell; else it follows the line.
    if (mark) add.push(text[cell] === "|" ? [text.indexOf("|", end), ` ${mark} `] : [line, `\n\n${mark}\n`]);
  }
  for (const [place, mark] of add.sort((a, b) => b[0] - a[0])) text = text.slice(0, place) + mark + text.slice(place);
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
