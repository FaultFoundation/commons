// The one place document text becomes markdown: pieces of text with their
// formatting in, a line for components/dashboard/tournaments/Markdown.tsx out.
// The HTML, Word and PDF readers all end here, so a character that means
// something in markdown is escaped the same way whichever file it came from.
//
// Nothing a document holds can become HTML: "<" leaves here as an entity, and
// the renderer builds React nodes and checks every link by itself.

export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  /** Where the text links to. Only a web address is kept. */
  href?: string | null;
};

/** Text with the characters markdown reads taken literally. An address is
    left as it is: the renderer links it whole. */
export function escapeText(text: string): string {
  return text
    .split(/(https?:\/\/[^\s<)]+)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/&(?=#?\w{1,8};)/g, "&amp;")
            .replace(/[\\`*_[\]|~]/g, "\\$&")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;"),
    )
    .join("");
}

function webAddress(href: string | null | undefined): string | null {
  const url = href?.trim();
  return url && /^https?:\/\/[^\s]+$/i.test(url) ? url.replace(/\(/g, "%28").replace(/\)/g, "%29") : null;
}

const same = (a: Run, b: Run) =>
  !a.bold === !b.bold && !a.italic === !b.italic && !a.strike === !b.strike && (a.href ?? null) === (b.href ?? null);

/** Runs as one piece of markdown. A "\n" in a run stays a line break. */
export function runsToMarkdown(runs: readonly Run[], plain = false): string {
  const merged: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = merged[merged.length - 1];
    // A space between two bold words is part of the bold.
    if (last && (same(last, run) || (!run.text.trim() && !run.href && !last.href))) last.text += run.text;
    else merged.push({ ...run });
  }
  return merged
    .flatMap((run) => run.text.split("\n").flatMap((text, i) => (i ? ["\n", { ...run, text }] : [{ ...run, text }])))
    .map((run) => {
      if (typeof run === "string") return run;
      const words = run.text.trim();
      const from = run.text.indexOf(words);
      const [before, after] = [run.text.slice(0, from), run.text.slice(from + words.length)];
      if (!words) return run.text;
      const href = webAddress(run.href);
      const isAddress = /^https?:\/\/\S+$/.test(words);
      let out = escapeText(words);
      if (href && !(isAddress && words === href)) out = `[${isAddress ? words.replace(/[[\]]/g, "") : out}](${href})`;
      if (!plain) {
        // Marks go round words only: "**: **" would print its stars.
        if (run.strike) out = `~~${out}~~`;
        if (/[\p{L}\p{N}]/u.test(words)) {
          if (run.bold && run.italic) out = `***${out}***`;
          else if (run.bold) out = `**${out}**`;
          else if (run.italic) out = `*${out}*`;
        }
      }
      return before + out + after;
    })
    .join("");
}

/** Words only, for comparing a contents entry with the heading it names. */
const words = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(?:\d{1,3} )+(?=\D)/, "");

/** Which of these lines are a contents page's: three or more together, each a
    title and a page number that never goes down, most of whose titles come up
    again further on. "Stocks ..... 4" and a table of points are neither, and
    a number taken off a rule by mistake would change the rule. */
export function contentsLines(lines: readonly { title: string; page: number | null }[]): Set<number> {
  const found = new Set<number>();
  const all = lines.map((line) => words(line.title));
  for (let i = 0; i < lines.length; ) {
    let end = i;
    for (let before = 0; end < lines.length && lines[end].page !== null && lines[end].page! >= before; end += 1) before = lines[end].page!;
    if (end - i >= 3) {
      const later = new Set(all.slice(end));
      const text = ` ${all.slice(end).join(" ")} `;
      const named = all.slice(i, end).filter((title) => title && (later.has(title) || text.includes(` ${title} `)));
      if (named.length * 2 >= end - i) for (let k = i; k < end; k += 1) found.add(k);
    }
    i = Math.max(end, i + 1);
  }
  return found;
}

/** A finished document without its contents page's dots and page numbers:
    they number pages this site does not have. */
export function withoutPageNumbers(markdown: string): string {
  const entry = /^(.*?\S)(?:\s*(?:\\?[._…·]){4,}[\s*]*|\s*\t\s*)(\d{1,3})(\**)\s*$/;
  const lines = markdown.split("\n");
  const at = lines.flatMap((line, i) => (line.trim() ? [i] : []));
  const parts = at.map((i) => entry.exec(lines[i]));
  const contents = contentsLines(parts.map((part, k) => ({ title: part ? part[1] : lines[at[k]], page: part ? Number(part[2]) : null })));
  for (const k of contents) {
    const [, title, , marks] = parts[k]!;
    lines[at[k]] = title + ((title.match(/\*\*/g)?.length ?? 0) % 2 ? marks || "**" : "");
  }
  return lines.join("\n").replace(/(\S)\t+/g, "$1 ");
}

const MAX_CELLS = 50_000;

/** Rows of cells as a markdown table; the first row is the header. A table of
    one cell is a box drawn round text, so it is that text. */
export function tableToMarkdown(rows: readonly (readonly string[])[]): string {
  const filled = rows.filter((row) => row.some((cell) => cell.trim()));
  if (!filled.length) return "";
  const width = Math.max(...filled.map((row) => row.length));
  if (width * filled.length > MAX_CELLS) throw new Error("too_large");
  if (width === 1) return filled.map((row) => row[0].trim()).join("\n\n");
  const line = (row: readonly string[]) =>
    `| ${Array.from({ length: width }, (_, i) => (row[i] ?? "").replace(/\s*\n\s*/g, " ").trim()).join(" | ")} |`;
  return [line(filled[0]), `|${" --- |".repeat(width)}`, ...filled.slice(1).map(line)].join("\n");
}

/** Lines tidied for storage: no trailing space, one blank line at most. */
export function tidy(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200b\u200c\u2060\ufeff\u00ad]/g, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\n+$/g, "");
}
