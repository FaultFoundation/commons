import { contentsLines, runsToMarkdown, tableToMarkdown, tidy, type Run } from "@/lib/rulebooks/runs";

// A PDF holds no headings, lists or paragraphs: only pieces of text, each
// with a place, a size and a typeface. This puts them back together from
// those alone. Pure: lib/rulebooks/read.ts gets the pieces out of the file.

export type PdfPiece = {
  text: string;
  /** Left edge, baseline (from the page's bottom), width and type size. */
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
  italic: boolean;
  href: string | null;
};
export type PdfPage = { height: number; pieces: PdfPiece[] };

type Line = { x: number; right: number; y: number; size: number; page: number; edge: boolean; cells: { x: number; runs: Run[] }[]; text: string; bold: boolean };

const BULLET = /^\s*([●○■□•▪▫◦‣➢➤❖✓◆◇⁃·\uf0b7\uf0a7]|[-–—*](?=\s)|o(?=\s))\s*/;
const NUMBER = /^\s*(\d{1,3})([.)])\s+/;
/** "4.1.2 …", "a. …", "iv) …", "Article 3 …": the start of a clause, which
    never carries on the line above. */
const CLAUSE = /^\s*(?:\d{1,3}(?:\.\d{1,3})+\.?\s|[a-zA-Z][.)]\s|[ivxIVX]{1,5}[.)]\s|\(\w{1,3}\)\s|(?:article|section|§)\s*\d)/i;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** The pieces of a page as lines, each cut into cells at its wide gaps. */
function linesOf(page: PdfPage, number: number): Line[] {
  const rows: PdfPiece[][] = [];
  for (const piece of page.pieces) {
    if (!piece.text.trim()) continue;
    const row = rows[rows.length - 1];
    const last = row?.[row.length - 1];
    if (last && Math.abs(last.y - piece.y) < Math.max(last.size, piece.size) * 0.45) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const size = median(row.flatMap((piece) => Array<number>(Math.min(piece.text.length, 200)).fill(piece.size)));
    const cells: Line["cells"] = [];
    let right = -Infinity;
    for (const piece of row) {
      const gap = piece.x - right;
      const run: Run = { text: piece.text, bold: piece.bold, italic: piece.italic, href: piece.href };
      const cell = cells[cells.length - 1];
      const before = cell?.runs[cell.runs.length - 1]?.text ?? "";
      const onlyMark = cells.length === 1 && /^\s*(?:\S{1,2}|\d{1,3}(?:\.\d{1,3})*[.)]?|[a-z]{1,4}[.)])\s*$/i.test(cell.runs.map((r) => r.text).join(""));
      if (!cell || (gap > size * 1.6 && !onlyMark)) cells.push({ x: piece.x, runs: [run] });
      else {
        if ((gap > size * (/[“‘"([]$/.test(before) ? 0.35 : 0.15) || onlyMark) && !/\s$/.test(before) && !/^\s/.test(piece.text)) cell.runs.push({ text: " " });
        cell.runs.push(run);
      }
      right = Math.max(right, piece.x + piece.width);
    }
    const words = row.filter((piece) => /[\p{L}\p{N}]/u.test(piece.text));
    return {
      x: row[0].x,
      right,
      y: row[0].y,
      size,
      page: number,
      edge: row[0].y < page.height * 0.08 || row[0].y > page.height * 0.92,
      cells,
      text: cells.map((cell) => cell.runs.map((run) => run.text).join("")).join(" ").trim(),
      bold: words.length > 0 && words.every((piece) => piece.bold),
    };
  });
}

/** The end of a run of lines that are the rows of one table: at least two
    rows, two columns or more, each column starting at the same place. */
function tableEnd(lines: Line[], from: number, margin: number): number {
  const first = lines[from];
  if (first.cells.length < 2) return from;
  let end = from + 1;
  // A wide space in a full line of text is not a column.
  const prose = (line: Line) => line.cells.length === 2 && line.right > margin - line.size * 6 && /[\p{Ll},]$/u.test(line.cells[0].runs.map((run) => run.text).join("").trim());
  if (prose(first)) return from;
  while (
    end < lines.length &&
    lines[end].page === first.page &&
    lines[end].cells.length === first.cells.length &&
    lines[end].cells.every((cell, i) => Math.abs(cell.x - first.cells[i].x) < first.size * 1.2)
  )
    end += 1;
  return end - from >= 2 ? end : from;
}

/** The contents page's lines without their page numbers. */
function withoutContentsNumbers(lines: Line[]): Line[] {
  const text = (cell: Line["cells"][number]) => cell.runs.map((run) => run.text).join("");
  const parts = lines.map((line) => {
    const last = line.cells[line.cells.length - 1];
    if (line.cells.length > 1 && /^\s*\d{1,3}\s*$/.test(text(last))) {
      return { title: line.cells.slice(0, -1).map(text).join(" "), page: Number(text(last)) };
    }
    const dots = /^(.*?)\s*(?:[._…·]\s?){4,}\s*(\d{1,3})\s*$/.exec(line.text);
    return dots ? { title: dots[1], page: Number(dots[2]) } : { title: line.text, page: null };
  });
  const contents = contentsLines(parts);
  return lines.map((line, i) => {
    if (!contents.has(i)) return line;
    return { ...line, right: -Infinity, text: parts[i].title, cells: [{ x: line.x, runs: [{ text: parts[i].title }] }] };
  });
}

/** Takes a mark ("●", "3.") off the front of a line's runs. */
function withoutMark(runs: Run[], length: number): Run[] {
  const out = runs.map((run) => ({ ...run }));
  for (const run of out) {
    const cut = Math.min(length, run.text.length);
    run.text = run.text.slice(cut);
    length -= cut;
    if (!length) break;
  }
  return out;
}

export function pdfText(pages: readonly PdfPage[]): string {
  let lines = pages.flatMap((page, i) => linesOf(page, i));

  // The running header and footer: the same words at a page's edge on three
  // pages or more, and page numbers.
  const shape = (line: Line) => line.text.replace(/\d+/g, "#").toLowerCase();
  const repeats = new Map<string, Set<number>>();
  for (const line of lines) if (line.edge) (repeats.get(shape(line)) ?? repeats.set(shape(line), new Set()).get(shape(line))!).add(line.page);
  lines = lines.filter((line) => !line.edge || !((repeats.get(shape(line))?.size ?? 0) >= Math.min(3, Math.max(2, pages.length)) || /^(?:page\s*)?\d{1,4}(?:\s*(?:\/|of)\s*\d{1,4})?$/i.test(line.text)));
  if (!lines.length) return "";
  lines = withoutContentsNumbers(lines);

  const body = median(lines.flatMap((line) => Array<number>(Math.min(line.text.length, 200)).fill(line.size)));
  const larger = [...new Set(lines.filter((line) => line.size > body * 1.12).map((line) => Math.round(line.size)))].sort((a, b) => b - a);
  const right = [...lines].map((line) => line.right).sort((a, b) => a - b)[Math.floor(lines.length * 0.9)];
  const steps = lines.slice(1).flatMap((line, i) => (line.page === lines[i].page && lines[i].y > line.y ? [(lines[i].y - line.y) / line.size] : []));
  const spacing = median(steps) || 1.2;
  // Where the list marks above this one sit, outermost first.
  let marks: number[] = [];
  const depthAt = (x: number) => {
    while (marks.length && marks[marks.length - 1] > x + 4) marks.pop();
    if (!marks.length || x > marks[marks.length - 1] + 8) marks.push(x);
    return marks.length - 1;
  };

  const out: string[] = [];
  let open: { runs: Run[]; mark: string; heading: number; last: Line } | null = null;
  const close = () => {
    if (!open) return;
    const text = runsToMarkdown(open.runs, open.heading > 0).trim();
    if (text) {
      // Body text set large is still body text.
      const long = text.length > 180;
      if (open.heading && !long) out.push("", `${"#".repeat(open.heading)} ${text}`, "");
      else if (open.mark) out.push(open.mark + text);
      else out.push("", text, "");
    }
    open = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const end = tableEnd(lines, i, right);
    if (end > i) {
      close();
      out.push("", tableToMarkdown(lines.slice(i, end).map((row) => row.cells.map((cell) => runsToMarkdown(cell.runs)))), "");
      i = end - 1;
      continue;
    }
    const runs = line.cells.flatMap((cell, n) => (n ? [{ text: "  " }, ...cell.runs] : cell.runs));
    const rank = larger.indexOf(Math.round(line.size));
    const heading = rank >= 0 && line.text.length <= 160 && /\p{L}/u.test(line.text) ? Math.min(4, rank + 1) : 0;
    const bullet = heading ? null : BULLET.exec(line.text);
    const number = heading || bullet ? null : NUMBER.exec(line.text);
    const previous: Line | undefined = open ? (open as { last: Line }).last : undefined;
    const current = open as { runs: Run[]; mark: string; heading: number; last: Line } | null;
    const gap = previous && previous.page === line.page ? (previous.y - line.y) / line.size : spacing;
    const carriesOn =
      current !== null &&
      previous !== undefined &&
      !bullet &&
      !number &&
      current.heading === heading &&
      gap > 0 &&
      gap < spacing * 1.35 + 0.1 &&
      Math.abs(previous.size - line.size) < 0.6 &&
      !(heading > 0 && NUMBER.test(line.text)) &&
      // "…as outlined in Section" / "2.6. The bracket…" is one sentence.
      (!CLAUSE.test(line.text) || (previous.right > right - line.size * 9 && /[\p{Ll},]$/u.test(previous.text))) &&
      // A line that stops well short of the margin ended there on purpose.
      (heading > 0 || previous.right > right - line.size * 9) &&
      (heading > 0 || previous.bold === line.bold || !previous.bold || !/[.:!?]$/.test(previous.text));
    if (carriesOn) {
      const last = current.runs[current.runs.length - 1];
      if (last && !/\s$/.test(last.text)) current.runs.push({ text: " " });
      current.runs.push(...runs);
      current.last = line;
      continue;
    }
    close();
    if (heading || (!bullet && !number && marks.length && line.x < marks[0] - 4)) marks = [];
    const indent = bullet || number ? "    ".repeat(depthAt(line.x)) : "";
    const mark = bullet ? `${indent}- ` : number ? `${indent}${number[1]}${number[2]} ` : "";
    const lead = /^\s*/.exec(runs.map((run) => run.text).join(""))![0].length;
    open = { runs: bullet || number ? withoutMark(runs, lead + (bullet ?? number)![0].trimStart().length) : runs, mark, heading, last: line };
  }
  close();
  return tidy(out.join("\n"));
}
