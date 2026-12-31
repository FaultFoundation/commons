import { attribute, decode, elements, readMarkup } from "@/lib/rulebooks/markup";
import { Pictures } from "@/lib/rulebooks/pictures";
import { runsToMarkdown, tableToMarkdown, tidy, withoutPageNumbers, type Run } from "@/lib/rulebooks/runs";

// A Word file (.docx): a zip of XML files, of which four matter here (the
// text, the styles that say what is a heading, the list numbering, and where
// the links go). Read without a library: the platform unzips.

/** The most the files inside may unzip to together. A small zip can hold a file of
    gigabytes, so the count is made while it unzips, never taken from the
    zip's own word. */
const MAX_ALL = 12 * 1024 * 1024;

/** Pictures past this many bytes are left out; the text is not. */
const MAX_MEDIA = 24 * 1024 * 1024;

const PARTS = ["word/document.xml", "word/styles.xml", "word/numbering.xml", "word/_rels/document.xml.rels"] as const;

/** The wanted files of a zip. Null when it is not a zip. Past `most` bytes it
    stops with an error, or, with `some`, with the files so far. */
async function unzip(
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
  most: number,
  some = false,
): Promise<Map<string, Uint8Array<ArrayBuffer>> | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 65557; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  let left = most;
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && at + 46 <= bytes.length; n -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!wanted(name) || files.has(name) || local + 30 > bytes.length) continue;
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.slice(from, from + size);
    if (method !== 0 && method !== 8) continue;
    const file = method === 0 ? (packed.length > left ? null : packed) : await inflate(packed, left);
    if (!file) {
      if (some) break;
      throw new Error("too_large");
    }
    left -= file.length;
    files.set(name, file);
  }
  return files;
}

/** Null past the limit. */
async function inflate(packed: Uint8Array<ArrayBuffer>, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(chunks).arrayBuffer());
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
}

/** Levels a Word list can have. */
const LEVELS = 9;

type Place = { id: string; level: number };
type Style = { heading: number; list: Place | null };

/** What a paragraph's style makes it, a heading or an item of a list,
    following each style to the one it is based on. */
function stylesOf(xml: string): Map<string, Style> {
  const own = new Map<string, { level: number | null; list: Place | null; parent: string | null }>();
  for (const [attrs, body] of elements(xml, "w:style")) {
    const id = attribute(attrs, "w:styleId");
    if (!id) continue;
    const name = /<w:name w:val="([^"]*)"/.exec(body)?.[1]?.toLowerCase() ?? "";
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(body)?.[1];
    const named = /^heading (\d)$/.exec(name)?.[1];
    const listed = /<w:numId w:val="(\d+)"/.exec(body)?.[1];
    own.set(id, {
      level: name === "title" ? 1 : named ? Number(named) : outline && Number(outline) < 6 ? Number(outline) + 1 : null,
      list: listed ? { id: listed, level: Number(/<w:ilvl w:val="(\d)"/.exec(body)?.[1] ?? 0) } : null,
      parent: /<w:basedOn w:val="([^"]*)"/.exec(body)?.[1] ?? null,
    });
  }
  const out = new Map<string, Style>();
  for (const id of own.keys()) {
    const style: Style = { heading: 0, list: null };
    let at = own.get(id);
    for (let hops = 0; at && hops < 10; hops += 1) {
      if (!style.heading && at.level) style.heading = Math.min(6, at.level);
      if (!style.list && at.list) style.list = at.list;
      at = at.parent ? own.get(at.parent) : undefined;
    }
    out.set(id, style);
  }
  return out;
}

/** One level of a list: `pattern` is how Word writes its number ("%1.%2."). */
type Level = { format: string; pattern: string; start: number };
type Numbering = Map<string, { list: string; levels: Map<number, Level> }>;

function numbering(xml: string): Numbering {
  const lists = new Map<string, Map<number, Level>>();
  for (const [attrs, body] of elements(xml, "w:abstractNum")) {
    const levels = new Map<number, Level>();
    for (const [level, rules] of elements(body, "w:lvl")) {
      levels.set(Number(attribute(level, "w:ilvl") ?? 0), {
        format: /<w:numFmt w:val="([^"]*)"/.exec(rules)?.[1] ?? "decimal",
        pattern: decode(/<w:lvlText w:val="([^"]*)"/.exec(rules)?.[1]?.slice(0, 60) ?? ""),
        start: Number(/<w:start w:val="(\d+)"/.exec(rules)?.[1] ?? 1),
      });
    }
    lists.set(attribute(attrs, "w:abstractNumId") ?? "", levels);
  }
  const out: Numbering = new Map();
  for (const [attrs, body] of elements(xml, "w:num")) {
    const list = /<w:abstractNumId w:val="([^"]*)"/.exec(body)?.[1] ?? "";
    out.set(attribute(attrs, "w:numId") ?? "", { list, levels: lists.get(list) ?? new Map() });
  }
  return out;
}

const isOrdered = (level: Level | undefined) => level !== undefined && level.format !== "bullet" && level.format !== "none";

/** A number as its level writes it: 4, D, d, IV or iv. */
function written(n: number, format: string): string {
  if (/Letter$/.test(format)) {
    const letter = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(5, Math.floor((n - 1) / 26) + 1));
    return format === "upperLetter" ? letter.toUpperCase() : letter;
  }
  if (/Roman$/.test(format) && n < 400) {
    let left = n;
    let roman = "";
    for (const [value, mark] of [[100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) {
      for (; left >= value; left -= value) roman += mark;
    }
    return format === "upperRoman" ? roman.toUpperCase() : roman;
  }
  return String(n);
}

/** The text of a Word file as markdown, or null when it is not one. */
export async function wordFile(bytes: Uint8Array): Promise<{ text: string; pictures: Pictures } | null> {
  const files = await unzip(bytes, (name) => (PARTS as readonly string[]).includes(name), MAX_ALL);
  const textOf = (name: string) => new TextDecoder().decode(files?.get(name) ?? new Uint8Array());
  const document = files?.has("word/document.xml") ? textOf("word/document.xml") : null;
  if (!files || !document) return null;
  const styles = stylesOf(textOf("word/styles.xml"));
  const lists = numbering(textOf("word/numbering.xml"));
  const links = new Map<string, string>();
  const named = new Map<string, string>();
  for (const event of readMarkup(textOf("word/_rels/document.xml.rels"))) {
    if (event.type !== "open" || event.name !== "Relationship") continue;
    const { attrs } = event;
    const id = attribute(attrs, "Id");
    const target = attribute(attrs, "Target") ?? "";
    if (id && attribute(attrs, "TargetMode") === "External") links.set(id, target);
    else if (id && /\/image$/.test(attribute(attrs, "Type") ?? "")) named.set(id, `word/${target.replace(/^\/?word\//, "")}`);
  }
  const media = new Map<string, Uint8Array<ArrayBuffer>>();
  if (named.size) {
    const wanted = new Set(named.values());
    const kept = await unzip(bytes, (name) => wanted.has(name), MAX_MEDIA, true);
    for (const [id, name] of named) if (kept?.has(name)) media.set(id, kept.get(name)!);
  }

  const out: string[] = [];
  const tables: { rows: string[][]; cell: string[] }[] = [];
  const counts = new Map<string, number>();
  let runs: Run[] = [];
  let style: Pick<Run, "bold" | "italic" | "strike"> = {};
  let href: string | null = null;
  let heading = 0;
  let list = null as Place | null;
  let inRunProps = false;
  let inText = false;
  const pictures = new Pictures();
  let wide: number | null = null;
  // Deleted text, field codes and the second copy of a drawing are in the
  // file and not on the page.
  let hidden: string | null = null;
  const HIDDEN = new Set(["w:del", "w:moveFrom", "w:instrText", "mc:Fallback", "w:pPrChange", "w:rPrChange"]);
  const on = (attrs: string) => !/^(?:0|false|none)$/.test(attribute(attrs, "w:val") ?? "1");

  const endParagraph = () => {
    const line = runsToMarkdown(runs, heading > 0).trim();
    runs = [];
    const table = tables[tables.length - 1];
    const known = list ? lists.get(list.id) : undefined;
    const level = list ? known?.levels.get(list.level) : undefined;
    let number = "";
    if (line && list) {
      const key = `${known?.list ?? list.id}:${list.level}`;
      const n = counts.has(key) ? counts.get(key)! + 1 : (level?.start ?? 1);
      counts.set(key, n);
      // A step out starts the deeper numbers again.
      for (let deep = list.level + 1; deep < LEVELS; deep += 1) counts.delete(`${known?.list ?? list.id}:${deep}`);
      if (level && isOrdered(level)) {
        const { id, level: deepest } = list;
        number = level.pattern.replace(/%(\d)/g, (_whole, k: string) => {
          const depth = Number(k) - 1;
          const other = known?.levels.get(depth);
          return written(depth === deepest ? n : (counts.get(`${known?.list ?? id}:${depth}`) ?? other?.start ?? 1), other?.format ?? "decimal");
        });
      }
      // The renderer's lists count 1, 2, 3 only. "2.1" or "a)" is written
      // out in front of the words instead, so a rule keeps its number.
      const plain = number === "" || number === `${n}.` || number === `${n})`;
      if (table) table.cell.push(`${isOrdered(level) ? number || `${n}.` : "•"} ${line}`);
      else if (heading) out.push("", `${"#".repeat(heading)} ${number ? `${number} ` : ""}${line.replace(/\n/g, " ")}`, "");
      else {
      const mark = `${"    ".repeat(list.level)}${isOrdered(level) && plain ? number || `${n}.` : "-"} ${plain ? "" : `${number} `}`;
      out.push(mark + line.replace(/\n/g, `\n${" ".repeat(mark.length)}`));
      }
    } else if (line && table) table.cell.push(line);
    else if (line) out.push("", heading ? `${"#".repeat(heading)} ${line.replace(/\n/g, " ")}` : line, "");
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
      // A picture's size is in 9,525ths of a pixel.
      else if (name === "wp:extent") wide = Number(attribute(event.attrs, "cx")) / 9525 || null;
      else if (name === "a:blip" || name === "v:imagedata") {
        const file = media.get(attribute(event.attrs, name === "a:blip" ? "r:embed" : "r:id") ?? "");
        const mark = pictures.inside(file, "", name === "a:blip" ? wide : null);
        if (mark) runs.push({ text: mark });
        wide = null;
      }
      else if (name === "w:hyperlink") href = links.get(attribute(event.attrs, "r:id") ?? "") ?? null;
      else if (name === "w:pStyle") {
        const named = styles.get(attribute(event.attrs, "w:val") ?? "");
        heading = named?.heading ?? 0;
        list = named?.list ?? null;
      }
      else if (name === "w:ilvl") list = { id: list?.id ?? "", level: Math.min(LEVELS - 1, Number(/^\d+$/.exec(attribute(event.attrs, "w:val") ?? "")?.[0] ?? 0)) };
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
