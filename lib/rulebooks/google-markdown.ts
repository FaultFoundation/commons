import { fromBase64, Pictures } from "@/lib/rulebooks/pictures";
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
  const body = (cut ? source.slice(0, cut.index) : source)
    .replace(/\r\n?/g, "\n")
    .replace(/!\[([^\]]{0,500})\]\[(image\d+)\]/g, (_whole, alt: string, name: string) => mark(files.get(name), alt))
    .replace(/!\[([^\]]{0,500})\]\(data:image\/[\w.+-]+;base64,([^)]*)\)/g, (_whole, alt: string, data: string) => mark(data, alt))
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
