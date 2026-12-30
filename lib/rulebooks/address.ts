// Which linked addresses are documents that can be read into the Rules tab,
// and how each one is asked for its text.
//
// One document has many addresses (/edit, /view, /mobilebasic, ?tab=, #heading),
// and many tournaments link the same one, so a document is known by an id made
// from what names it: Google's own document id, else the address itself.
//
// Pure and import-free, like lib/rules-links.ts.

export type RulebookKind =
  /** A Google Doc by its id: Google writes it out as markdown. */
  | "gdoc"
  /** A Google Doc "published to the web": a web page only. */
  | "gpub"
  /** A file on Google Drive: a PDF or a Word file. */
  | "drive"
  /** A FACEIT rules document, which many championships share. FACEIT gives
      its id with the championship (`rules_id`), never as a link. */
  | "faceit"
  /** Any other address. A PDF or Word file, or a short link to one, or an
      ordinary web page: only asking tells. */
  | "file";

export type RulebookAddress = { id: string; kind: RulebookKind; fetchUrl: string };

/** Google pages that are not documents (a sheet, a form, a slide deck), and
    pictures: never asked for. */
const NOT_DOCUMENT = /\.(?:png|jpe?g|gif|webp|svg|mp4|zip|pptx?|xlsx?|csv)$/i;

/** The document at an address, or null when it cannot be one. */
export function rulebookAddress(value: string): RulebookAddress | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "docs.google.com") {
    const published = /^\/document\/(?:u\/\d+\/)?d\/e\/([\w-]{20,})/.exec(url.pathname);
    if (published) {
      return { id: `gpub:${published[1]}`, kind: "gpub", fetchUrl: `https://docs.google.com/document/d/e/${published[1]}/pub` };
    }
    const doc = /^\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(url.pathname);
    if (doc) {
      return { id: `gdoc:${doc[1]}`, kind: "gdoc", fetchUrl: `https://docs.google.com/document/d/${doc[1]}/export?format=md` };
    }
    const file = /^\/file\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(url.pathname);
    return file ? driveFile(file[1]) : null;
  }
  if (host === "drive.google.com" || host === "drive.usercontent.google.com") {
    const id = /^\/file\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(url.pathname)?.[1] ?? url.searchParams.get("id");
    return id && /^[\w-]{20,}$/.test(id) ? driveFile(id) : null;
  }
  if (NOT_DOCUMENT.test(url.pathname)) return null;
  url.hash = "";
  return { id: `file:${url.href}`, kind: "file", fetchUrl: url.href };
}

function driveFile(id: string): RulebookAddress {
  return { id: `drive:${id}`, kind: "drive", fetchUrl: `https://drive.google.com/uc?export=download&id=${id}` };
}

/** The id of a FACEIT rules document, or null for anything that is not one. */
export function faceitRulebookId(rulesId: unknown): string | null {
  return typeof rulesId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rulesId.trim())
    ? `faceit:${rulesId.trim().toLowerCase()}`
    : null;
}
