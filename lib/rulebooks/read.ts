import { outboundHost, outboundLink } from "@/lib/outbound-links";
import { rulebookAddress, type RulebookKind } from "@/lib/rulebooks/address";
import { directFetch } from "@/lib/rulebooks/direct";
import { googleMarkdown, withMissingPictures } from "@/lib/rulebooks/google-markdown";
import { pdfText } from "@/lib/rulebooks/pdf";
import { publishedDoc } from "@/lib/rulebooks/published-doc";
import { Pictures, type PictureFile } from "@/lib/rulebooks/pictures";
import { tidy } from "@/lib/rulebooks/runs";
import { untold, webPage } from "@/lib/rulebooks/web-page";
import { wordFile } from "@/lib/rulebooks/word";

// Asks for one linked document and turns it into markdown.
//
// THE ADDRESSES ARE STRANGERS'. An organizer typed them, so this never sends
// anything but a plain GET, follows redirects by hand and holds every step to
// the outbound link rules (no blocked site, no IP address, no port, no
// credentials), and stops at a time and a size. What comes back is only ever
// text for the Markdown renderer, which builds no HTML from it.

/** Raise it when the readers change what they make of the same file: every
    saved copy is then made again on its next check. */
export const READER_VERSION = 3;

const TIMEOUT_MS = 12_000;
/** For all of a document's pictures together, after its text. */
const PICTURES_MS = 10_000;
const ANSWER_MS = 5_000;
/** How long Google may take over a document's web page: only the pictures its
    markdown lacks come from there. */
const PAGE_MS = 14_000;
const MAX_DOC_PAGE = 24_000_000;
const MAX_BYTES = 10 * 1024 * 1024;
/** A Google Doc with its pictures written out in letters. Largest seen: 7.9 MB. */
const MAX_DOC = 16 * 1024 * 1024;
/** A web page: the longest with rules seen is 0.9 MB. */
const MAX_PAGE = 4 * 1024 * 1024;
const MAX_REDIRECTS = 6;
/** Longer than any rulebook seen (125,000 characters), and well inside what
    one database row holds. */
const MAX_TEXT = 600_000;
/** The renderer looks for marks along a whole line, so a line of a hundred
    thousand of them would hold up the page. The longest real one: 5,000. */
const MAX_LINE = 10_000;
/** Less text than this in a PDF is a picture of a page with a title on it. */
const MIN_PDF_TEXT = 200;

/** Why there is no text. `not_document` is a film, or a web page whose
    rules cannot be told from the rest: nothing is wrong, it stays a link. */
export type RulebookFailure =
  | "not_document"
  | "gone"
  | "not_shared"
  | "busy"
  | "unreachable"
  | "too_large"
  | "no_text"
  | "disguised";

export type RulebookRead =
  | { status: "text"; title: string | null; text: string; pictures: number; files: PictureFile[]; fingerprint: string; etag: string | null }
  | { status: "same" }
  | { status: "failed"; reason: RulebookFailure };

class ReadFailure extends Error {
  constructor(readonly reason: RulebookFailure) {
    super(reason);
  }
}

type Fetched = { response: Response; kind: RulebookKind; url: string };

async function open(id: string, etag: string | null, signal: AbortSignal): Promise<Fetched> {
  const faceit = /^faceit:([\w-]+)$/.exec(id);
  const start = faceit
    ? { kind: "faceit" as const, fetchUrl: `https://www.faceit.com/api/rules/v1/rules/${faceit[1]}` }
    : rulebookAddress(addressOf(id));
  if (!start) throw new ReadFailure("not_document");
  let { kind, fetchUrl } = start as { kind: RulebookKind; fetchUrl: string };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!outboundHost(fetchUrl) || !outboundLink(fetchUrl) || INSIDE.test(new URL(fetchUrl).hostname)) throw new ReadFailure("not_document");
    const headers = {
      "User-Agent": "Mozilla/5.0 (compatible; RulesReader/1.0)",
      Accept: faceit ? "application/json" : "*/*",
      ...(etag ? { "If-None-Match": etag } : {}),
    };
    let response = await fetch(fetchUrl, { redirect: "manual", signal, headers });
    // No secure connection from our domain (lib/rulebooks/direct.ts).
    if (response.status === 525 && fetchUrl.startsWith("https:")) {
      await response.body?.cancel();
      response = await directFetch(fetchUrl, headers, signal);
    }
    if (response.status < 300 || response.status > 399 || response.status === 304) return { response, kind, url: fetchUrl };
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!location) throw new ReadFailure("unreachable");
    const next = new URL(location, fetchUrl);
    // A private Google file answers with its sign-in page.
    if (next.hostname === "accounts.google.com") throw new ReadFailure("not_shared");
    // A short link to a Google Doc: ask for the document, not its page.
    const known = kind === "file" ? rulebookAddress(next.href) : null;
    if (kind === "file" && !known) throw new ReadFailure("not_document");
    if (known && known.kind !== "file") ({ kind, fetchUrl } = known);
    else fetchUrl = next.href;
  }
  throw new ReadFailure("unreachable");
}

/** Names that only mean something inside a network. */
const INSIDE = /(?:^|\.)(?:internal|intranet|local|localhost|localdomain|lan|home|corp|arpa|(?:nip|sslip|xip)\.io)\.?$/i;

/** A picture's bytes, by the same rules for where a read may go. */
async function pictureAt(address: string, most: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer> | "later" | "slow" | "failed" | null> {
  let url = address;
  for (let hop = 0; hop <= 3; hop += 1) {
    if (!outboundHost(url) || !outboundLink(url) || INSIDE.test(new URL(url).hostname)) return null;
    const headers = { "User-Agent": "Mozilla/5.0 (compatible; RulesReader/1.0)", Accept: "image/png,image/jpeg,image/webp,image/gif,*/*;q=0.1" };
    let response: Response;
    try {
      // Only the wait for an answer is held to ANSWER_MS, not the picture itself.
      const answer = new AbortController();
      const wait = setTimeout(() => answer.abort(), ANSWER_MS);
      response = await fetch(url, { redirect: "manual", signal: AbortSignal.any([signal, answer.signal]), headers }).finally(() => clearTimeout(wait));
    } catch {
      return signal.aborted ? "slow" : "failed";
    }
    if (response.status === 525 && url.startsWith("https:")) {
      await response.body?.cancel();
      response = await directFetch(url, headers, signal);
    }
    if (response.ok) return bytesOf(response, most).catch((error) => (error instanceof ReadFailure ? ("later" as const) : ("slow" as const)));
    await response.body?.cancel();
    const location = response.status > 300 && response.status < 400 && response.headers.get("location");
    // Not there, or not this time.
    if (!location) return response.status === 404 || response.status === 410 ? null : "failed";
    url = new URL(location, url).href;
  }
  return null;
}

/** The address a document id stands for (the opposite of rulebookAddress). */
function addressOf(id: string): string {
  const [kind, key] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (kind === "gdoc") return `https://docs.google.com/document/d/${key}/edit`;
  if (kind === "gpub") return `https://docs.google.com/document/d/e/${key}/pub`;
  if (kind === "drive") return `https://drive.google.com/file/d/${key}/view`;
  return key;
}

/** The body, up to the size limit. A Google Doc's pictures all come after its
    text, so with `some` a longer one is cut there and loses only pictures. */
async function bytesOf(response: Response, most: number, some = false): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(response.headers.get("content-length") ?? 0) > most && !some) {
    await response.body?.cancel();
    throw new ReadFailure("too_large");
  }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      if (some) break;
      throw new ReadFailure("too_large");
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

async function fingerprintOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `${READER_VERSION}:${[...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** A web page's bytes as text, in the character set it says it is in. */
function decodePage(bytes: Uint8Array, type: string, head: string): string {
  const named = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  try {
    // Old pages that name none are read as a browser reads them.
    if (!named) return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return new TextDecoder(named).decode(bytes);
  } catch {
    return new TextDecoder(named ? "utf-8" : "windows-1252").decode(bytes);
  }
}

/** The file's own name, without its ending. */
function fileName(response: Response): string | null {
  const header = response.headers.get("content-disposition") ?? "";
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)?.[1];
  let name = /filename\s*=\s*"([^"]*)"/i.exec(header)?.[1] ?? null;
  if (encoded) {
    try {
      name = decodeURIComponent(encoded);
    } catch {
      // The plain form, then.
    }
  }
  return name?.replace(/\.(?:md|pdf|docx?)$/i, "").trim().slice(0, 200) || null;
}

/**
 * Text written with letters of two alphabets inside its words ("VЕRIFIСАТIОN"
 * with Cyrillic Е, С, А and О). It reads as English and matches no English
 * word: the only reason to write so is to get past a filter. Found in a
 * FACEIT rules document that told players to "complete verification" on a
 * lookalike site. Such a document is not copied here.
 */
export function isDisguised(text: string): boolean {
  const all = text.match(/\p{L}{3,}/gu) ?? [];
  const mixed = all.filter((word) => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word));
  return mixed.length >= 5 && mixed.length * 20 > all.length;
}

/**
 * Reads one document. `known` is what the saved copy was made from: when the
 * file is still that, the answer is `same` and nothing is worked out again.
 * Never throws.
 */
export async function readRulebook(
  id: string,
  known: { fingerprint: string | null; etag: string | null } = { fingerprint: null, etag: null },
): Promise<RulebookRead> {
  const current = known.fingerprint?.startsWith(`${READER_VERSION}:`) ? known : { fingerprint: null, etag: null };
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let { response, kind, url } = await open(id, current.etag, signal);
    // A Google Doc is also shared by a Drive link, which looks like a file's
    // and gives nothing to download. Ask for the same id as a Doc.
    if (kind === "drive" && (response.status === 404 || response.status === 400)) {
      await response.body?.cancel();
      ({ response, kind, url } = await open(`gdoc:${id.slice(id.indexOf(":") + 1)}`, current.etag, signal));
    }
    if (response.status === 304 && current.fingerprint) return { status: "same" };
    if (!response.ok) {
      await response.body?.cancel();
      const { status } = response;
      console.warn(`rules document ${id}: answered ${status}`);
      throw new ReadFailure(
        status === 404 || status === 410 ? "gone" : status === 401 || status === 403 ? "not_shared" : status === 429 ? "busy" : "unreachable",
      );
    }
    const type = response.headers.get("content-type") ?? "";
    if (/^(?:video|audio)\//i.test(type)) {
      await response.body?.cancel();
      throw new ReadFailure("not_document");
    }
    const bytes = await bytesOf(response, kind === "gdoc" ? MAX_DOC : MAX_BYTES, kind === "gdoc");
    let fingerprint = await fingerprintOf(bytes);
    if (fingerprint === current.fingerprint) return { status: "same" };

    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 8192));
    let title = fileName(response);
    let made: { text: string; pictures: Pictures } | null = null;
    const alone = new Pictures();
    let partial = false;
    // A link straight to a picture: the picture is the rules.
    const only = alone.inside(bytes) || (kind === "file" && /^image\//i.test(type) ? alone.at(url, url) : "");
    if (only) {
      made = { text: only, pictures: alone };
    } else if (kind === "faceit") {
      const payload = (JSON.parse(new TextDecoder().decode(bytes)) as { payload?: { body?: unknown; name?: unknown } }).payload;
      title = typeof payload?.name === "string" ? payload.name.trim() || null : null;
      made = { // No rules text there has HTML in it: a "<" is only a "<".
        text: typeof payload?.body === "string" ? tidy(payload.body.replace(/</g, "&lt;")) : "", pictures: alone };
    } else if (head.includes("%PDF-")) {
      const { pdfPages } = await import("@/lib/rulebooks/pdf-file");
      made = { text: pdfText(await pdfPages(bytes)), pictures: alone };
      if (made.text.length < MIN_PDF_TEXT) throw new ReadFailure("no_text");
    } else if (head.startsWith("PK\u0003\u0004")) {
      made = await wordFile(bytes);
    } else if (kind === "gdoc" && !/^\s*<(?:!doctype|html)/i.test(head)) {
      made = googleMarkdown(new TextDecoder().decode(bytes).replace(/[\ufdd0-\ufdef]/g, ""));
      try {
        const page = await fetch(url.replace("format=md", "format=html"), { signal: AbortSignal.timeout(PAGE_MS) });
        if (page.ok) made.text = withMissingPictures(made.text, made.pictures, new TextDecoder().decode(await bytesOf(page, MAX_DOC_PAGE)));
        else {
          await page.body?.cancel();
          partial = page.status !== 404;
        }
      } catch (error) {
        // The text and the pictures it came with, then; the next visit asks
        // again, unless the page is simply too large.
        partial = !(error instanceof Error && /too_large/.test(`${error.message} ${(error as { reason?: string }).reason ?? ""}`));
      }
    } else if (kind === "gpub") {
      const page = publishedDoc(new TextDecoder().decode(bytes));
      title = page.title;
      made = page;
    } else if (kind !== "file") {
      // Google answered with a page about the file instead of the file.
      throw new ReadFailure("not_shared");
    } else if (/^text\/html\b|^application\/xhtml/i.test(type) || (!type && /^\s*<(?:!doctype html|html)/i.test(head))) {
      if (bytes.length > MAX_PAGE) throw new ReadFailure("too_large");
      const page = webPage(decodePage(bytes, type, head), url);
      if (page) {
        title = page.title;
        made = page;
        // A web page's bytes differ on every visit (a login token, a counter).
        // Its text is what is compared.
        fingerprint = await fingerprintOf(new TextEncoder().encode(page.pictures.written(page.text)));
        if (fingerprint === current.fingerprint) return { status: "same" };
      }
    }
    if (!made) throw new ReadFailure("not_document");
    if (!only && !/\p{L}/u.test(made.text)) throw new ReadFailure("no_text");
    if (made.text.length > MAX_TEXT || made.text.split("\n").some((line) => line.length > MAX_LINE)) throw new ReadFailure("too_large");
    if (isDisguised(made.text)) throw new ReadFailure("disguised");
    const pictureSignal = AbortSignal.timeout(PICTURES_MS);
    const before = made.text;
    made.text = await made.pictures.copy(before, (address, most) => pictureAt(address, most, pictureSignal));
    if (made.pictures.failed) partial = true;
    // A picture that told two parts apart turned out to be none.
    if (made.text !== before && untold(made.text)) throw new ReadFailure("not_document");
    if (!/[\p{L}\ufdd0]/u.test(made.text)) throw new ReadFailure("no_text");
    const { text, files } = await made.pictures.kept(made.text);
    return { status: "text", title, text, files, pictures: made.pictures.count, fingerprint: partial ? `${fingerprint}?` : fingerprint, etag: partial ? null : response.headers.get("etag") };
  } catch (error) {
    if (error instanceof ReadFailure) return { status: "failed", reason: error.reason };
    if (error instanceof Error && error.message === "too_large") return { status: "failed", reason: "too_large" };
    console.warn(`rules document ${id}: ${error}`);
    return { status: "failed", reason: "unreachable" };
  }
}
