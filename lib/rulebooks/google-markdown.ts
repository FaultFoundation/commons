import { straightenLists } from "@/lib/rulebooks/lists";
import { tidy, withoutPageNumbers } from "@/lib/rulebooks/runs";

// A Google Doc in Google's own markdown (`export?format=md`). Google already
// did the converting; this takes out what only works inside the document (a
// contents list's links, page numbers, heading anchors) and the pictures.

/** Where the pictures start: Google puts them all after the text, each as a
    whole file written out in letters. Nothing past here is read. */
export const PICTURES_START = /\n\[image\d+\]:\s*</;

/** Holds a removed picture's place until the marks round it are gone too. */
const GONE = "\u0000";

export function googleMarkdown(source: string): { text: string; pictures: number } {
  const cut = PICTURES_START.exec(source);
  const pictures = new Set<string>();
  const body = (cut ? source.slice(0, cut.index) : source)
    .replace(/\r\n?/g, "\n")
    .replace(/!\[[^\]]{0,500}\]\[(image\d+)\]/g, (_whole, name: string) => (pictures.add(name), GONE))
    .replace(/!\[[^\]]{0,500}\]\(data:[^)]*\)/g, () => (pictures.add(`inline${pictures.size}`), GONE))
    // The marks round a picture, left holding nothing.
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
  return { text: withoutPageNumbers(straightenLists(tidy(oneCellTables(lines).join("\n").replace(/\u000b/g, "\n")))), pictures: pictures.size };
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
