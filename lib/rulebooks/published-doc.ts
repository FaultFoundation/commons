import { straightenLists } from "@/lib/rulebooks/lists";
import { attribute, readMarkup } from "@/lib/rulebooks/markup";
import { Pictures, widthOf } from "@/lib/rulebooks/pictures";
import { runsToMarkdown, tableToMarkdown, tidy, withoutPageNumbers, type Run } from "@/lib/rulebooks/runs";

// A Google Doc that was "published to the web" (`/d/e/2PACX-…/pub`). Google
// offers no export for these, only the page, where bold and italic are style
// classes ("c5") and a list's depth is in its class name ("lst-kix_abc-2").

const SKIPPED = new Set(["script", "style", "head", "noscript", "svg"]);
const VOID = new Set(["br", "img", "hr", "meta", "link", "input", "col", "wbr"]);

/** Google wraps every link in its own redirect. */
function realAddress(href: string | null): string | null {
  if (!href) return null;
  const wrapped = /^https?:\/\/www\.google\.com\/url\?(.*)$/i.exec(href);
  if (!wrapped) return href;
  return new URLSearchParams(wrapped[1]).get("q");
}

export function publishedDoc(page: string): { text: string; pictures: Pictures; title: string | null } {
  const from = page.indexOf('id="contents"');
  if (from < 0) return { text: "", pictures: new Pictures(), title: null };
  const title = /<title>([^<]*)<\/title>/i.exec(page)?.[1]?.trim() || null;
  const source = page.slice(page.lastIndexOf("<", from));

  const styles = { bold: new Set<string>(), italic: new Set<string>(), strike: new Set<string>() };
  for (const [, name, rules] of source.matchAll(/\.(c\d+)\{([^}]*)\}/g)) {
    if (/font-weight:\s*(?:[6-9]00|bold)/.test(rules)) styles.bold.add(name);
    if (/font-style:\s*italic/.test(rules)) styles.italic.add(name);
    if (/text-decoration:[^;]*line-through/.test(rules)) styles.strike.add(name);
  }

  const out: string[] = [];
  const open: { name: string; bold?: boolean; italic?: boolean; strike?: boolean; href?: string | null }[] = [];
  const lists: { ordered: boolean; level: number; key: string }[] = [];
  const counts = new Map<string, number>();
  const tables: { rows: string[][]; cell: string[] | null }[] = [];
  let runs: Run[] = [];
  let heading = 0;
  let item: string | null = null;
  const pictures = new Pictures();
  let skipping: string | null = null;
  let depth = 0;

  const flush = () => {
    const line = runsToMarkdown(runs, heading > 0).trim();
    runs = [];
    if (!line) return;
    const table = tables[tables.length - 1];
    if (table?.cell) table.cell.push(item ? `• ${line}` : line);
    else if (item !== null) out.push(item + line.replace(/\n/g, `\n${" ".repeat(item.length)}`));
    else if (heading) out.push("", `${"#".repeat(heading)} ${line.replace(/\n/g, " ")}`, "");
    else out.push("", line, "");
    // The rest of an item sits under it.
    if (item !== null) item = " ".repeat(item.length);
  };

  for (const event of readMarkup(source)) {
    if (skipping) {
      if (event.type === "close" && event.name.toLowerCase() === skipping) skipping = null;
      continue;
    }
    if (event.type === "text") {
      const top = open[open.length - 1];
      runs.push({ text: event.text.replace(/\s+/g, " "), bold: top?.bold, italic: top?.italic, strike: top?.strike, href: top?.href });
      continue;
    }
    const name = event.name.toLowerCase();
    if (event.type === "open") {
      if (SKIPPED.has(name)) {
        if (!event.empty) skipping = name;
        continue;
      }
      if (name === "br") runs.push({ text: "\n" });
      else if (name === "img") runs.push({ text: pictures.at(attribute(event.attrs, "src"), "https://docs.google.com/", attribute(event.attrs, "alt") ?? "", widthOf(null, attribute(event.attrs, "style")), true) });
      else if (name === "hr") {
        flush();
        out.push("", "---", "");
      }
      if (VOID.has(name) || event.empty) continue;
      const parent = open[open.length - 1];
      const classes = (attribute(event.attrs, "class") ?? "").split(/\s+/);
      const has = (set: Set<string>) => classes.some((c) => set.has(c));
      // The document ends with the box it began in: the page's own footer
      // and script text come after.
      depth += 1;
      open.push({
        name,
        bold: parent?.bold || has(styles.bold) || name === "b" || name === "strong",
        italic: parent?.italic || has(styles.italic) || name === "i" || name === "em",
        strike: parent?.strike || has(styles.strike) || name === "s",
        href: name === "a" ? realAddress(attribute(event.attrs, "href")) : (parent?.href ?? null),
      });
      if (/^(?:p|div|h[1-6]|li|ul|ol|table|tr|td|th)$/.test(name)) flush();
      if (/^h[1-6]$/.test(name)) heading = Number(name[1]);
      else if (name === "ul" || name === "ol") {
        // One list in the document is written as many, so its own name says
        // how deep it is and where its numbers had got to.
        const named = classes.map((c) => /^(lst-kix_[\w]+)-(\d)$/.exec(c)).find(Boolean);
        const level = named ? Number(named[2]) : lists.length;
        const key = named ? `${named[1]}-${level}` : `list-${out.length}-${level}`;
        if (name === "ol" && (classes.includes("start") || !counts.has(key))) {
          counts.set(key, Number(attribute(event.attrs, "start") ?? 1) - 1);
        }
        lists.push({ ordered: name === "ol", level, key });
      } else if (name === "li") {
        const list = lists[lists.length - 1] ?? { ordered: false, level: 0, key: "" };
        const n = (counts.get(list.key) ?? 0) + 1;
        counts.set(list.key, n);
        item = `${"    ".repeat(list.level)}${list.ordered ? `${n}.` : "-"} `;
      } else if (name === "table") tables.push({ rows: [], cell: null });
      else if (name === "tr") tables[tables.length - 1]?.rows.push([]);
      else if ((name === "td" || name === "th") && tables.length) tables[tables.length - 1].cell = [];
      continue;
    }
    if (/^(?:p|div|h[1-6]|li|ul|ol|table|tr|td|th)$/.test(name)) flush();
    if (/^h[1-6]$/.test(name)) heading = 0;
    else if (name === "li") item = null;
    else if (name === "ul" || name === "ol") {
      lists.pop();
      if (!lists.length) out.push("\u0000");
    } else if ((name === "td" || name === "th") && tables.length) {
      const table = tables[tables.length - 1];
      table.rows[table.rows.length - 1]?.push((table.cell ?? []).join(" "));
      table.cell = null;
    } else if (name === "table") {
      const markdown = tableToMarkdown(tables.pop()?.rows ?? []);
      const outer = tables[tables.length - 1];
      if (outer?.cell) outer.cell.push(markdown.replace(/\s*\n\s*/g, " "));
      else if (markdown) out.push("", markdown, "");
    }
    const at = open.map((tag) => tag.name).lastIndexOf(name);
    if (at >= 0) {
      depth -= open.length - at;
      open.length = at;
    }
    if (depth <= 0) break;
  }
  flush();
  return { text: withoutPageNumbers(straightenLists(tidy(out.join("\n").replace(/\n?\u0000\n?/g, "\n")))), pictures, title };
}
