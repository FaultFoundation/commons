import type { PdfPage, PdfPiece } from "@/lib/rulebooks/pdf";

/** Pages read from one file. The longest linked rulebook has 62. */
const MAX_PAGES = 200;

/** The pieces of text in a PDF, with their places, typefaces and links. The
    PDF library (unpdf, a build of Mozilla's PDF.js that runs in a Worker) is
    1.5 MB, so it is loaded only when there is a PDF to read. */
export async function pdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  const { getDocumentProxy } = await import("unpdf");
  // Text only: nothing in the file is run, and no picture is decoded.
  const pdf = await getDocumentProxy(bytes, { disableFontFace: true, fontExtraProperties: true, verbosity: 0 });
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
      const page = await pdf.getPage(n);
      const [content, notes] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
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
      for (const item of content.items) {
        if (!("str" in item) || !item.str) continue;
        const [, , c, d, x, y] = item.transform as number[];
        const size = Math.hypot(c, d) || item.height || 1;
        const middle = { x: x + item.width / 2, y: y + size / 3 };
        const link = links.find(({ rect }) => middle.x >= rect![0] && middle.x <= rect![2] && middle.y >= rect![1] && middle.y <= rect![3]);
        pieces.push({ text: item.str, x, y, width: item.width, size, ...fontOf(item.fontName), href: link?.url ?? null });
      }
      pages.push({ height: page.getViewport({ scale: 1 }).height, pieces });
      page.cleanup();
    }
    return pages;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
