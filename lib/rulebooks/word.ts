import { attribute, readMarkup } from "@/lib/rulebooks/markup";
import { runsToMarkdown, tableToMarkdown, tidy, withoutPageNumbers, type Run } from "@/lib/rulebooks/runs";

// A Word file (.docx): a zip of XML files, of which four matter here (the
// text, the styles that say what is a heading, the list numbering, and where
// the links go). Read without a library: the platform unzips.

/** The most any one file inside may unzip to. A small zip can hold a file of
    gigabytes, so the count is made while it unzips, never taken from the
    zip's own word. */
const MAX_PART = 12 * 1024 * 1024;

const PARTS = ["word/document.xml", "word/styles.xml", "word/numbering.xml", "word/_rels/document.xml.rels"] as const;

/** The named files of a zip, as text. Null when it is not a zip. */
async function unzip(bytes: Uint8Array): Promise<Map<string, string> | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 65557; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const files = new Map<string, string>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && at + 46 <= bytes.length; n -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!(PARTS as readonly string[]).includes(name) || local + 30 > bytes.length) continue;
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.slice(from, from + size);
    if (method === 0) files.set(name, new TextDecoder().decode(packed.subarray(0, MAX_PART)));
    else if (method === 8) files.set(name, await inflate(packed));
  }
  return files;
}

async function inflate(packed: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_PART) {
      await reader.cancel();
      throw new Error("too_large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Heading level by style id, following a style to the one it is based on. */
function headingStyles(xml: string): Map<string, number> {
  const own = new Map<string, { level: number | null; parent: string | null }>();
  for (const [, attrs, body] of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attribute(attrs, "w:styleId");
    if (!id) continue;
    const name = /<w:name w:val="([^"]*)"/.exec(body)?.[1]?.toLowerCase() ?? "";
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(body)?.[1];
    const named = /^heading (\d)$/.exec(name)?.[1];
    own.set(id, {
      level: name === "title" ? 1 : named ? Number(named) : outline && Number(outline) < 6 ? Number(outline) + 1 : null,
      parent: /<w:basedOn w:val="([^"]*)"/.exec(body)?.[1] ?? null,
    });
  }
  const levels = new Map<string, number>();
  for (const id of own.keys()) {
    let at: string | null = id;
    for (let hops = 0; at && hops < 10; hops += 1) {
      const style: { level: number | null; parent: string | null } | undefined = own.get(at);
      if (style?.level) {
        levels.set(id, Math.min(6, style.level));
        break;
      }
      at = style?.parent ?? null;
    }
  }
  return levels;
}

type Numbering = Map<string, { list: string; levels: Map<number, { ordered: boolean; start: number }> }>;

function numbering(xml: string): Numbering {
  const lists = new Map<string, Map<number, { ordered: boolean; start: number }>>();
  for (const [, attrs, body] of xml.matchAll(/<w:abstractNum\b([^>]*)>([\s\S]*?)<\/w:abstractNum>/g)) {
    const levels = new Map<number, { ordered: boolean; start: number }>();
    for (const [, level, rules] of body.matchAll(/<w:lvl\b[^>]*w:ilvl="(\d)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const format = /<w:numFmt w:val="([^"]*)"/.exec(rules)?.[1] ?? "decimal";
      levels.set(Number(level), {
        ordered: format !== "bullet" && format !== "none",
        start: Number(/<w:start w:val="(\d+)"/.exec(rules)?.[1] ?? 1),
      });
    }
    lists.set(attribute(attrs, "w:abstractNumId") ?? "", levels);
  }
  const out: Numbering = new Map();
  for (const [, attrs, body] of xml.matchAll(/<w:num\b([^>]*)>([\s\S]*?)<\/w:num>/g)) {
    const list = /<w:abstractNumId w:val="([^"]*)"/.exec(body)?.[1] ?? "";
    out.set(attribute(attrs, "w:numId") ?? "", { list, levels: lists.get(list) ?? new Map() });
  }
  return out;
}

/** The text of a Word file as markdown, or null when it is not one. */
export async function wordFile(bytes: Uint8Array): Promise<{ text: string; pictures: number } | null> {
  const files = await unzip(bytes);
  const document = files?.get("word/document.xml");
  if (!files || !document) return null;
  const headings = headingStyles(files.get("word/styles.xml") ?? "");
  const lists = numbering(files.get("word/numbering.xml") ?? "");
  const links = new Map<string, string>();
  for (const [, attrs] of (files.get("word/_rels/document.xml.rels") ?? "").matchAll(/<Relationship\b([^>]*)>/g)) {
    const id = attribute(attrs, "Id");
    if (id && attribute(attrs, "TargetMode") === "External") links.set(id, attribute(attrs, "Target") ?? "");
  }

  const out: string[] = [];
  const tables: { rows: string[][]; cell: string[] }[] = [];
  const counts = new Map<string, number>();
  let runs: Run[] = [];
  let style: Pick<Run, "bold" | "italic" | "strike"> = {};
  let href: string | null = null;
  let heading = 0;
  let list = null as { id: string; level: number } | null;
  let inRunProps = false;
  let inText = false;
  let pictures = 0;
  // Deleted text, field codes and the second copy of a drawing are in the
  // file and not on the page.
  let hidden: string | null = null;
  const HIDDEN = new Set(["w:del", "w:moveFrom", "w:instrText", "mc:Fallback", "w:pPrChange", "w:rPrChange", "w:txbxContent"]);
  const on = (attrs: string) => !/^(?:0|false|none)$/.test(attribute(attrs, "w:val") ?? "1");

  const endParagraph = () => {
    const line = runsToMarkdown(runs, heading > 0).trim();
    runs = [];
    const table = tables[tables.length - 1];
    if (line && table) table.cell.push(list ? `• ${line}` : line);
    else if (line && list && !heading) {
      const known = lists.get(list.id);
      const level = known?.levels.get(list.level);
      const key = `${known?.list ?? list.id}:${list.level}`;
      const n = counts.has(key) ? counts.get(key)! + 1 : (level?.start ?? 1);
      counts.set(key, n);
      // A step out starts the deeper numbers again.
      for (const other of [...counts.keys()]) {
        const [id, deep] = other.split(":");
        if (id === (known?.list ?? list.id) && Number(deep) > list.level) counts.delete(other);
      }
      const mark = `${"    ".repeat(list.level)}${level?.ordered ? `${n}.` : "-"} `;
      out.push(mark + line.replace(/\n/g, `\n${" ".repeat(mark.length)}`));
    } else if (line) out.push("", heading ? `${"#".repeat(heading)} ${line.replace(/\n/g, " ")}` : line, "");
    heading = 0;
    list = null;
  };

  for (const event of readMarkup(document)) {
    if (hidden) {
      if (event.type === "close" && event.name === hidden) hidden = null;
      continue;
    }
    if (event.type === "text") {
      if (inText) runs.push({ text: event.text, ...style, href });
      continue;
    }
    const { name } = event;
    if (event.type === "open") {
      if (HIDDEN.has(name)) {
        if (!event.empty) hidden = name;
      } else if (name === "w:t") inText = !event.empty;
      else if (name === "w:r") style = {};
      else if (name === "w:rPr") inRunProps = !event.empty;
      else if (inRunProps && name === "w:b") style.bold = on(event.attrs);
      else if (inRunProps && name === "w:i") style.italic = on(event.attrs);
      else if (inRunProps && (name === "w:strike" || name === "w:dstrike")) style.strike = on(event.attrs);
      else if (name === "w:tab") runs.push({ text: "\t" });
      else if (name === "w:br" || name === "w:cr") runs.push({ text: "\n" });
      else if (name === "w:drawing" || name === "w:pict") pictures += 1;
      else if (name === "w:hyperlink") href = links.get(attribute(event.attrs, "r:id") ?? "") ?? null;
      else if (name === "w:pStyle") heading = headings.get(attribute(event.attrs, "w:val") ?? "") ?? 0;
      else if (name === "w:ilvl") list = { id: list?.id ?? "", level: Number(attribute(event.attrs, "w:val") ?? 0) };
      else if (name === "w:numId") {
        const id = attribute(event.attrs, "w:val") ?? "0";
        list = id === "0" ? null : { id, level: list?.level ?? 0 };
      } else if (name === "w:tbl") tables.push({ rows: [], cell: [] });
      else if (name === "w:tr") tables[tables.length - 1]?.rows.push([]);
      else if (name === "w:tc" && tables.length) tables[tables.length - 1].cell = [];
      continue;
    }
    if (name === "w:t") inText = false;
    else if (name === "w:rPr") inRunProps = false;
    else if (name === "w:hyperlink") href = null;
    else if (name === "w:p") endParagraph();
    else if (name === "w:tc" && tables.length) {
      const table = tables[tables.length - 1];
      table.rows[table.rows.length - 1]?.push(table.cell.join(" "));
      table.cell = [];
    } else if (name === "w:tbl") {
      const markdown = tableToMarkdown(tables.pop()?.rows ?? []);
      const outer = tables[tables.length - 1];
      if (outer) outer.cell.push(markdown.replace(/\s*\n\s*/g, " "));
      else if (markdown) out.push("", markdown, "");
    }
  }
  return { text: withoutPageNumbers(tidy(out.join("\n"))), pictures };
}
