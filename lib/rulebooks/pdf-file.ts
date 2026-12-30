import { Buffer } from "node:buffer";
import { constants, inflateSync } from "node:zlib";

import type { PdfPage, PdfPiece } from "@/lib/rulebooks/pdf";

/** A longer file is refused, not cut short: half a rulebook reads as all of
    it. The longest linked one has 62 pages. */
const MAX_PAGES = 300;
/** The most one packed part of the file, and all of them, may unpack to. A
    page-sized picture is 26 MB unpacked; pictures are never decoded here, so
    they are held to a size each and not added up. */
const MAX_PICTURE = 32 * 1024 * 1024;
const MAX_PART = 16 * 1024 * 1024;
const MAX_ALL = 48 * 1024 * 1024;
/** Pieces of text on a page, and in the file. The fullest real ones: 751 and
    8,000. */
const MAX_ON_PAGE = 10_000;
const MAX_PIECES = 100_000;

/**
 * Throws `too_large` for a file that unpacks to far more than its size. The
 * PDF library has no such limit, and a file of a few hundred kilobytes can
 * unpack to more memory than a Worker has. Every packed part is measured and
 * none is kept. This stops the ordinary ways of doing it, not every way: a
 * file that still stops the Worker is left alone for a while by the store.
 */
function checkUnpackedSize(bytes: Uint8Array): void {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let all = 0;
  for (let at = file.indexOf("stream"); at >= 0; at = file.indexOf("stream", at + 6)) {
    if (at >= 3 && file.toString("latin1", at - 3, at) === "end") continue;
    let from = at + 6;
    while (file[from] === 13 || file[from] === 10 || file[from] === 32 || file[from] === 9) from += 1;
    const about = file.toString("latin1", Math.max(0, at - 600), at);
    const entry = about.slice(Math.max(0, about.lastIndexOf(" obj")));
    // Packed twice over: nobody's rulebook, and the size is out of sight.
    if (/\/Filter\s*\[\s*\/\w+\s*\/(?:Fl|LZW)/.test(entry)) throw new Error("too_large");
    const picture = /\/Subtype\s*\/Image\b/.test(entry);
    if ((file[from] & 15) !== 8 || (file[from] * 256 + file[from + 1]) % 31 !== 0) continue;
    let part: Buffer;
    try {
      part = inflateSync(file.subarray(from), { maxOutputLength: picture ? MAX_PICTURE : MAX_PART, finishFlush: constants.Z_SYNC_FLUSH });
    } catch (error) {
      if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) throw new Error("too_large");
      continue;
    }
    if (!picture) all += part.length;
    if (all > MAX_ALL) throw new Error("too_large");
  }
}

/** The pieces of text in a PDF, with their places, typefaces and links. The
    PDF library (unpdf, a build of Mozilla's PDF.js that runs in a Worker) is
    1.5 MB, so it is loaded only when there is a PDF to read. */
export async function pdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  checkUnpackedSize(bytes);
  const { getDocumentProxy } = await import("unpdf");
  // Text only: nothing in the file is run, and pictures are passed over.
  const pdf = await getDocumentProxy(bytes, { disableFontFace: true, fontExtraProperties: true, maxImageSize: 1, verbosity: 0 });
  try {
    if (pdf.numPages > MAX_PAGES) throw new Error("too_large");
    const pages: PdfPage[] = [];
    let count = 0;
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      // Read bit by bit, so a page that never ends is left early.
      const items: { str?: string; transform?: number[]; width?: number; height?: number; fontName?: string }[] = [];
      const reader = page.streamTextContent().getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        for (const item of part.value.items) items.push(item);
        if (items.length > MAX_ON_PAGE) {
          await reader.cancel(new Error("too_large"));
          throw new Error("too_large");
        }
      }
      const notes = await page.getAnnotations();
      // A typeface's real name ("ABCDEF+Arial-BoldMT") is known once the
      // page's drawing list is read; that is where bold is.
      await page.getOperatorList();
      const fonts = new Map<string, { bold: boolean; italic: boolean }>();
      const fontOf = (id: string) => {
        let font = fonts.get(id);
        if (!font) {
          let name = "";
          try {
            name = page.commonObjs.has(id) ? String((page.commonObjs.get(id) as { name?: string })?.name ?? "") : "";
          } catch {
            // No name: plain text.
          }
          font = { bold: /bold|black|heavy|semibd|demi/i.test(name), italic: /italic|oblique/i.test(name) };
          fonts.set(id, font);
        }
        return font;
      };
      const links = (notes as { url?: string; rect?: number[] }[]).filter((note) => note.url && note.rect?.length === 4);
      const pieces: PdfPiece[] = [];
      for (const item of items) {
        if (!item.str || !item.transform) continue;
        const [, , c, d, x, y] = item.transform;
        const width = item.width ?? 0;
        const size = Math.hypot(c, d) || item.height || 1;
        const middle = { x: x + width / 2, y: y + size / 3 };
        const link = links.find(({ rect }) => middle.x >= rect![0] && middle.x <= rect![2] && middle.y >= rect![1] && middle.y <= rect![3]);
        pieces.push({ text: item.str, x, y, width, size, ...fontOf(item.fontName ?? ""), href: link?.url ?? null });
      }
      count += pieces.length;
      if (count > MAX_PIECES) throw new Error("too_large");
      pages.push({ height: page.getViewport({ scale: 1 }).height, pieces });
      page.cleanup();
    }
    return pages;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
