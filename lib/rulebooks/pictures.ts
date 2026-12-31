// The pictures in linked rules (owner, 2026-12-30: "I want to show the photos
// on our site too").
//
// Their bytes are kept in our picture bucket under their own hash
// (lib/avatars.ts serves them), so the same picture is kept once and its
// address never changes what it shows. A Google Doc's and a Word file's have
// no address of their own. A web page's do, but about one in ten will not
// load on another site, and Google's stop working within hours. One its site
// will not give, and one that turns out to be an icon, is left out. One past
// the limits below loads from where the organizer put it, as the About
// section's do.
//
// While a document is being read a picture is one mark in its text, so
// nothing that counts, escapes or trims words has to know about pictures. The
// marks become markdown at the very end.

import { tidy } from "@/lib/rulebooks/runs";

/** Characters Unicode sets aside as never being text: no document has them. */
const EDGE = "\ufdd0";
const DIGIT = 0xfdd1;
const MARK = /\ufdd0([\ufdd1-\ufde0]+)\ufdd0/g;

export const MAX_PICTURES = 300;
const MAX_PICTURE = 6 * 1024 * 1024;
const MAX_ALL = 24 * 1024 * 1024;
/** Copies made at the same time, and in all for one document. */
const AT_ONCE = 6;
const MAX_COPIES = 80;
/** Wider than the text column: such a picture needs no width of its own. */
const FULL_WIDTH = 640;

export type PictureFile = { key: string; type: string; bytes: Uint8Array<ArrayBuffer> };

type Picture = { alt: string; width: number | null; address: string | null; bytes: Uint8Array<ArrayBuffer> | null; gone?: boolean; small?: boolean; named?: boolean };

/** The kind of picture the bytes themselves say they are. Only these are
    ever kept: they are served from our own address, and a drawing file (SVG)
    or a page dressed as a picture could run script there. */
export function pictureType(bytes: Uint8Array): string | null {
  const starts = (at: number, ...signature: number[]) => signature.every((byte, i) => bytes[at + i] === byte);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (starts(4, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69)) return "image/avif";
  return null;
}

/** A picture's own width and height, from its first bytes. */
function sizeOf(bytes: Uint8Array): [number, number] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = pictureType(bytes);
  if (bytes.length < 30) return null;
  if (type === "image/png") return [view.getUint32(16), view.getUint32(20)];
  if (type === "image/gif") return [view.getUint16(6, true), view.getUint16(8, true)];
  if (type === "image/webp") {
    const kind = String.fromCharCode(...bytes.subarray(12, 16));
    if (kind === "VP8 ") return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    if (kind === "VP8L") return [(view.getUint32(21, true) & 0x3fff) + 1, ((view.getUint32(21, true) >> 14) & 0x3fff) + 1];
    return [(view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1];
  }
  if (type === "image/jpeg") {
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] !== 0xff) return null;
      const mark = bytes[at + 1];
      if (mark === 0xff) at += 1;
      else if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return [view.getUint16(at + 7), view.getUint16(at + 5)];
      else at += 2 + view.getUint16(at + 2);
    }
  }
  return null;
}

/** How large a drawing (SVG) says it is, or null for anything else. */
function drawingSize(start: string): [number, number] | null {
  const tag = /<svg\b[^>]{0,2000}>/i.exec(start)?.[0];
  if (!tag) return null;
  const box = /\bviewBox\s*=\s*["'][-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
  const side = (name: string) => Number(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, "i").exec(tag)?.[1] ?? NaN);
  const size: [number, number] = [side("width") || Number(box?.[1]), side("height") || Number(box?.[2])];
  return size.every((n) => n > 0) ? size : [0, 0];
}

/** Too small to show a rule: a button, a flag, a dot that holds a gap open. */
const isIcon = (width: number, height: number) => Math.min(width, height) < 50 || Math.max(width, height) <= 120;

export class Pictures {
  private readonly all: Picture[] = [];
  private size = 0;
  /** Whether a picture is missing that another try may bring. */
  failed = false;

  get count(): number {
    return this.all.length;
  }

  /** A picture on the web, by its address. Answers with its mark, or nothing
      for one that cannot be shown. `width` is how wide the page draws it, and
      `small` that it says something at any size (a flag beside its meaning). */
  at(address: string | null | undefined, base: string, alt = "", width: number | null = null, small = false): string {
    if (!address?.trim()) return "";
    // Written out in the page itself.
    const written = /^data:image\/[\w.+-]{1,20};base64,/.exec(address);
    if (written) {
      const bytes = this.all.length < MAX_PICTURES ? fromBase64(address.slice(written[0].length)) : null;
      const size = bytes && sizeOf(bytes);
      return size && !small && isIcon(...size) ? "" : this.inside(bytes, alt, width);
    }
    try {
      const url = new URL(address.trim(), base);
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      url.hash = "";
      return this.add({ alt, width, address: url.href.replace(/[()|\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`), bytes: null, small });
    } catch {
      return "";
    }
  }

  /** A picture that is inside the document. */
  inside(bytes: Uint8Array<ArrayBuffer> | null | undefined, alt = "", width: number | null = null): string {
    // A picture a few dots high is a drawn line.
    const size = bytes && sizeOf(bytes);
    if (size && Math.min(...size) < 6) return "";
    if (!bytes || bytes.length > MAX_PICTURE || this.size + bytes.length > MAX_ALL || !pictureType(bytes)) return "";
    this.size += bytes.length;
    return this.add({ alt, width, address: null, bytes });
  }

  private add(picture: Picture): string {
    // The same picture twice is one picture with one mark.
    const known = picture.address ? this.all.findIndex((one) => one.address === picture.address && one.width === picture.width && one.alt === picture.alt) : -1;
    if (known >= 0) return this.markOf(known);
    if (this.all.length >= MAX_PICTURES) return "";
    this.all.push(picture);
    return this.markOf(this.all.length - 1);
  }

  private markOf(index: number): string {
    const digits = index.toString(16);
    return `${EDGE}${[...digits].map((digit) => String.fromCharCode(DIGIT + parseInt(digit, 16))).join("")}${EDGE}`;
  }

  /** Width over height of the picture behind a mark, when it is known. */
  shapeOf(mark: string): number | null {
    const bytes = this.all.find((_, i) => this.markOf(i) === mark)?.bytes;
    const size = bytes ? sizeOf(bytes) : null;
    return size && size[1] ? size[0] / size[1] : null;
  }

  private write(text: string, addressOf: (picture: Picture) => string | null): string {
    return text.replace(MARK, (_whole, digits: string) => {
      const picture = this.all[parseInt([...digits].map((digit) => (digit.charCodeAt(0) - DIGIT).toString(16)).join(""), 16)];
      const address = picture && addressOf(picture);
      if (!address) return "";
      const alt = picture.alt.replace(/[[\]()|\\*_`<>\s]+/g, " ").trim().slice(0, 200);
      const width = picture.width && picture.width < FULL_WIDTH ? `#width=${Math.max(16, Math.round(picture.width))}` : "";
      return `![${alt}](${address}${width})`;
    });
  }

  /** The text with its pictures in, when all of them have an address. */
  written(text: string): string {
    return this.write(text, (picture) => picture.address);
  }

  /** Copies the pictures the text still has from the web, and answers with the
      text without those that are none. `read` gives a picture's bytes, null
      when it is not there, "later" when it is too large, "slow" when it did
      not come in time, or "failed" when its site did not answer this time. */
  async copy(text: string, read: (address: string, most: number) => Promise<Uint8Array<ArrayBuffer> | "later" | "slow" | "failed" | null>): Promise<string> {
    const wanted = this.all.filter((picture, i) => picture.address && text.includes(this.markOf(i))).slice(0, MAX_COPIES);
    const next = async (): Promise<void> => {
      for (let picture = wanted.shift(); picture; picture = wanted.shift()) {
        const bytes = await read(picture.address!, MAX_PICTURE).catch(() => "failed" as const);
        if (bytes === "slow") this.failed = true;
        if (bytes === "later" || bytes === "slow") continue;
        if (bytes === "failed") {
          this.failed = true;
          picture.gone = true;
          continue;
        }
        const start = bytes && !pictureType(bytes) ? new TextDecoder().decode(bytes.subarray(0, 4000)) : "";
        // A "please wait" page in a picture's place.
        if (/^\s*<(?:!doctype html|html)/i.test(start)) this.failed = true;
        // A drawing is never kept here, where it could run script. As a
        // picture from its own address it cannot.
        const drawn = drawingSize(start);
        if (drawn && !isIcon(...(picture.width && picture.width < drawn[0] ? ([picture.width, (picture.width * drawn[1]) / drawn[0]] as const) : drawn))) continue;
        const size = bytes && sizeOf(bytes);
        // A drawing with next to nothing in its file is an empty box.
        if (picture.address?.startsWith("https://docs.google.com/drawings/") && bytes && size && bytes.length * 70 < size[0] * size[1]) {
          picture.gone = true;
          continue;
        }
        if (!bytes || !pictureType(bytes) || (size && (picture.small ? Math.min(...size) < 12 : isIcon(...size)))) {
          picture.named = bytes !== null && !size;
          picture.gone = true;
          continue;
        }
        if (this.size + bytes.length > MAX_ALL) continue;
        this.size += bytes.length;
        picture.bytes = bytes;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    // In place of a small one of a kind not kept here stands what it is called.
    const gone = new Map(this.all.flatMap((picture, i) => (picture.gone ? [[this.markOf(i), picture.named && picture.small && /\p{L}{3}/u.test(picture.alt) && picture.alt.length <= 40 && !/\.\w{3,4}$/.test(picture.alt) ? ` ${picture.alt.replace(/[[\]()|\\*_`<>\s]+/g, " ").trim()} ` : ""] as const] : [])));
    const words = (part: string) => ` ${part.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
    let titles: string[] | null = null;
    const left = text.replace(MARK, (mark, _digits, at: number) => {
      const name = gone.get(mark) ?? mark;
      if (!name || name === mark) return name;
      // Not where the line says it already, nor one that repeats a heading.
      const line = text.slice(text.lastIndexOf("\n", at) + 1, (text.indexOf("\n", at) + 1 || text.length + 1) - 1);
      titles ??= (text.match(/^#{1,6} .+$/gm) ?? []).map(words).filter((title) => title.length > 6);
      return words(line).includes(words(name)) || titles.some((title) => words(name).includes(title)) ? "" : name;
    });
    return left === text ? text : tidy(left.replace(/^#{1,6} *$/gm, ""));
  }

  /** The text with its pictures in, and the files to keep for it. */
  async kept(text: string): Promise<{ text: string; files: PictureFile[] }> {
    const files = new Map<string, PictureFile>();
    const keys = new Map<Picture, string>();
    for (const picture of this.all) {
      if (!picture.bytes) continue;
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", picture.bytes));
      const key = `rules/${[...digest.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      files.set(key, { key, type: pictureType(picture.bytes)!, bytes: picture.bytes });
      keys.set(picture, key);
    }
    return {
      text: this.write(text, (picture) => keys.has(picture) ? `/api/avatars/${keys.get(picture)}` : picture.address),
      files: [...files.values()],
    };
  }
}

/** Whether a piece of text holds a picture's mark. */
export const hasPicture = (text: string) => text.includes(EDGE);

const JOINT = "\ufde1";
/** Text in which a paragraph of only pictures is a part of the one before it,
    so that whatever cuts or keeps those words does the same with it. */
export const joined = (text: string) => text.replace(/(?<=[^\n])\n\n(?=(?:[\ufdd0-\ufde0\s]|\*\*)+(?:\n\n|$))/g, JOINT);
export const unjoined = (text: string) => text.replaceAll(JOINT, "\n\n");

/** Text without its pictures: what trimming decides by. */
export const withoutPictures = (text: string) => text.replace(MARK, "").replaceAll(JOINT, "");

/** The last picture in a piece of text, by its mark. */
export const lastPicture = (text: string) => text.match(MARK)?.at(-1) ?? null;

/** Bytes written out in letters ("data:image/png;base64,…"). */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const raw = atob(text.replace(/\s+/g, ""));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** How wide an element is drawn, from its own `width` or styling. */
export function widthOf(width: string | null, style: string | null): number | null {
  const n = Number(/(?:^|;)\s*(?:--)?width\s*:\s*([\d.]+)px/i.exec(style ?? "")?.[1] ?? /^\s*(\d+)(?:px)?\s*$/.exec(width ?? "")?.[1] ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : null;
}
