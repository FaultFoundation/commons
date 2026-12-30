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

type Line = { x: number; right: number; y: number; size: number; page: number; edge: boolean; cells: { x: number; runs: Run[] }[]; parts: { x: number; right: number; pieces: { x: number; right: number; run: Run }[] }[]; text: string; bold: boolean };

const BULLET = /^\s*([●○■□•▪▫◦‣➢➤❖✓◆◇⁃·\uf0b7\uf0a7]|[-–—*](?=\s)|o(?=\s))\s*/;
const NUMBER = /^\s*(\d{1,3})([.)])\s+/;
/** "4.1.2 …", "a. …", "iv) …", "Article 3 …": the start of a clause, which
    never carries on the line above. */
const CLAUSE = /^\s*(?:\d{1,3}(?:\.\d{1,3})+\.?\s|[a-zA-Z][.)]\s|[ivxIVX]{1,5}[.)]\s|\(\w{1,3}\)\s|(?:article|section|§)\s*\d)/i;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** The pieces of a page as lines, each cut into cells at its wide gaps. */
function linesOf(page: PdfPage, number: number): Line[] {
  const rows: PdfPiece[][] = [];
  // Pieces the file puts a space after. In tight type that space is too
  // narrow to be seen in the gap alone.
  const spaced = new Set<PdfPiece>();
  for (const piece of page.pieces) {
    const row = rows[rows.length - 1];
    const last = row?.[row.length - 1];
    if (!piece.text.trim()) {
      if (last && piece.text && Math.abs(last.y - piece.y) < last.size * 0.45 && piece.x >= last.x) spaced.add(last);
      continue;
    }
    if (last && Math.abs(last.y - piece.y) < Math.max(last.size, piece.size) * 0.45) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const size = median(row.flatMap((piece) => Array<number>(Math.min(piece.text.length, 200)).fill(piece.size)));
    const cells: Line["cells"] = [];
    // Cut finer than cells: what a table's columns are worked out from.
    const parts: Line["parts"] = [];
    let right = -Infinity;
    for (const [i, piece] of row.entries()) {
      const gap = piece.x - right;
      const space = i > 0 && spaced.has(row[i - 1]);
      const run: Run = { text: piece.text, bold: piece.bold, italic: piece.italic, href: piece.href };
      const cell = cells[cells.length - 1];
      const before = cell?.runs[cell.runs.length - 1]?.text ?? "";
      const onlyMark = cells.length === 1 && /^\s*(?:\S{1,2}|\d{1,3}(?:\.\d{1,3})*[.)]?|[a-z]{1,4}[.)])\s*$/i.test(cell.runs.map((r) => r.text).join(""));
      if (!cell || (gap > size * 1.6 && !onlyMark)) cells.push({ x: piece.x, runs: [run] });
      else {
        if ((gap > size * (/[“‘"([]$/.test(before) ? 0.35 : 0.15) || space || onlyMark) && !/\s$/.test(before) && !/^\s/.test(piece.text)) cell.runs.push({ text: " " });
        cell.runs.push(run);
      }
      const part = parts[parts.length - 1];
      const placed = { x: piece.x, right: piece.x + piece.width, run };
      if (!part || gap > size) parts.push({ x: placed.x, right: placed.right, pieces: [placed] });
      else {
        // A word cut into pieces is one word, so it goes to one column.
        const before = part.pieces[part.pieces.length - 1];
        if (gap <= size * 0.15 && !space && !/\s$/.test(before.run.text) && !/^\s/.test(piece.text) && before.run.bold === run.bold && before.run.italic === run.italic && before.run.href === run.href) {
          part.pieces[part.pieces.length - 1] = { x: before.x, right: placed.right, run: { ...run, text: before.run.text + run.text } };
        } else part.pieces.push(placed);
        part.right = Math.max(part.right, placed.right);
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
      parts,
      text: cells.map((cell) => cell.runs.map((run) => run.text).join("")).join(" ").trim(),
      bold: words.length > 0 && words.every((piece) => piece.bold),
    };
  });
}

type Span = { x: number; right: number };

/** Stretches of a table's width that hold text in any row: its columns. */
function columnsOf(rows: readonly (readonly Span[])[]): Span[] {
  const out: Span[] = [];
  for (const { x, right } of rows.flat().sort((a, b) => a.x - b.x)) {
    const last = out[out.length - 1];
    if (last && x < last.right + 2) last.right = Math.max(last.right, right);
    else out.push({ x, right });
  }
  return out;
}

/**
 * The table that starts at a line, or null: rows of two cells or more whose
 * text keeps to the same columns. The columns are worked out from the rows
 * together, so an empty cell stays empty instead of the next one moving into
 * its place.
 */
function tableAt(lines: Line[], from: number, margin: number): { end: number; rows: string[][] } | null {
  // A wide space in a full line of text is not a column.
  const prose = (line: Line) => line.parts.length === 2 && line.right > margin - line.size * 6 && /[\p{Ll},]$/u.test(line.parts[0].pieces.map(({ run }) => run.text).join("").trim());
  const isRow = (line: Line | undefined) => line !== undefined && line.page === lines[from].page && line.cells.length > 1 && line.parts.length > 1 && line.parts.length <= 60 && !prose(line);
  if (!isRow(lines[from])) return null;
  // A line cut into this many is not one a reader would call a row.
  if (lines[from].parts.length > 60) return null;
  const gapTo = (i: number) => (lines[i].page === lines[i - 1].page ? lines[i - 1].y - lines[i].y : -1);
  const crosses = (line: Line, columns: Span[]) => line.parts.some((part) => columns.filter((column) => part.x < column.right && part.right > column.x).length > 1);

  // "…on April 14," / "2025." is a full line and the rest of it, back at the
  // left margin: not a new first cell.
  const wraps = (i: number) => lines[i].cells.length === 1 && lines[i].x < lines[i - 1].cells[1]?.x && lines[i - 1].right > margin - lines[i].size * 9 && /,$/.test(lines[i - 1].text);

  let end = from + 1;
  let step = Infinity;
  // The first row is often a heading set wider than its column, so the
  // columns come from the rows under it.
  let columns: Span[] = [];
  while (end < lines.length) {
    const line = lines[end];
    const gap = gapTo(end);
    if (gap <= 0 || gap > line.size * 4) break;
    // A line with one cell is the rest of a cell above, or it is a title or
    // text after the table: then it stands further off, or runs across.
    if (!isRow(line) && (line.page !== lines[from].page || prose(line) || line.cells.length > 1 || gap > step * 1.6 || (!columns.length && !wraps(end)))) break;
    if (columns.length && crosses(line, columns)) break;
    columns = columnsOf([columns, line.parts]);
    step = Math.min(step, gap);
    end += 1;
  }
  const last = (i: number) => lines[i].cells.length === 1 && lines[i].parts[0]?.x < (columns[1]?.x ?? 0);
  while (end > from + 1 && last(end - 1) && !wraps(end - 1)) end -= 1;
  if (end - from < 2) return null;
  // Two lines alone may each only have a wide space in them, so two rows are
  // a table only when every cell starts right under the one above.
  if (end - from === 2) {
    const [one, two] = [lines[from], lines[from + 1]];
    if (one.parts.length !== two.parts.length || one.parts.some((part, i) => Math.abs(part.x - two.parts[i].x) > one.size * 0.5)) return null;
  }
  columns = columnsOf(lines.slice(from + 1, end).map((line) => line.parts));
  // A title over the table that only happens to have a wide space in it.
  if (end - from > 2 && gapTo(from + 1) > step * 1.6) return null;
  const over = (span: Span) => columns.filter((column) => span.x < column.right && span.right > column.x).length;
  if (lines[from].parts.some((part) => part.pieces.some((piece) => over(piece) > 1))) return null;
  if (!crosses(lines[from], columns)) {
    // A heading with nothing under it is a column too, unless it is only the
    // end of the heading beside it.
    for (const part of lines[from].parts) {
      const under = columns.some((column) => part.x < column.right + 2 && part.right > column.x - 2);
      const beside = lines[from].parts.some((other) => other.right < part.x && part.x - other.right < lines[from].size * 2);
      if (!under && !beside) columns.push({ x: part.x, right: part.right });
    }
    columns = columnsOf([columns]);
  }
  if (columns.length < 2) return null;

  const at = (span: Span) => {
    const middle = (span.x + span.right) / 2;
    let best = 0;
    let off = Infinity;
    columns.forEach((column, i) => {
      const away = Math.max(column.x - middle, middle - column.right, 0);
      if (away < off) [best, off] = [i, away];
    });
    return best;
  };
  const rows: Run[][][] = [];
  for (let i = from; i < end; i += 1) {
    const cells = columns.map((): Run[] => []);
    for (const piece of lines[i].parts.flatMap((part) => part.pieces)) {
      const cell = cells[at(piece)];
      const before = cell[cell.length - 1];
      cell.push(...(before && !/\s$/.test(before.text) && !/^\s/.test(piece.run.text) ? [{ text: " " }] : []), piece.run);
    }
    const filled = cells.flatMap((cell, c) => (cell.length ? [c] : []));
    // Text in one later column only, right under a row: the rest of its cell.
    const above = rows[rows.length - 1];
    if (above && wraps(i)) above[above.findLastIndex((cell) => cell.length > 0)].push({ text: " " }, ...cells[0]);
    else if (above && filled.length === 1 && filled[0] > 0 && above[filled[0]].length && gapTo(i) < lines[i].size * 1.5) above[filled[0]].push({ text: " " }, ...cells[filled[0]]);
    else rows.push(cells);
  }
  // Two columns that each hold text in two rows, or it is only spacing.
  if (columns.filter((_, c) => rows.filter((row) => row[c].length).length > 1).length < 2) return null;
  return { end, rows: rows.map((row) => row.map((cell) => runsToMarkdown(cell).trim())) };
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
    return { ...line, right: -Infinity, parts: [], text: parts[i].title, cells: [{ x: line.x, runs: [{ text: parts[i].title }] }] };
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
    const table = tableAt(lines, i, right);
    if (table) {
      close();
      out.push("", tableToMarkdown(table.rows), "");
      i = table.end - 1;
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
