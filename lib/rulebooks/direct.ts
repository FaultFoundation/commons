// A plain GET over a connection of our own, for sites the Worker's fetch
// cannot reach. On our domain, fetch answers 525 ("no secure connection") for
// about one linked site in ten, github.com and imgur.com among them, while
// the same request over a socket is answered (measured on the domain,
// 2026-12-30). The certificate is still checked: `secureTransport: "on"`
// refuses a site that cannot prove its name.
//
// Reads HTTP/1.1 and nothing else: a status, headers and a body that is
// chunked, counted, or runs until the site hangs up.

type Socket = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close(): Promise<void> };
type Connect = (address: { hostname: string; port: number }, options: { secureTransport: "on"; allowHalfOpen: boolean }) => Socket;

/** The Worker's own sockets. The catch is for the build: without one right
    here, its bundler stops at a module that only exists on Cloudflare. */
const sockets = () =>
  (import(/* webpackIgnore: true */ "cloudflare:sockets" as string) as Promise<{ connect: Connect }>).catch((error: unknown) => {
    throw error;
  });

const MAX_HEAD = 64 * 1024;

/** The site's bytes, taken by line or by count. */
class Bytes {
  private held = new Uint8Array();
  private ended = false;
  constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>,
    private readonly signal: AbortSignal,
  ) {}

  private async more(): Promise<boolean> {
    if (this.ended) return false;
    const { done, value } = await this.reader.read();
    if (done) {
      // Our own time limit closes the connection too, and that is not the end
      // of the page: half of the rules must not pass for all of them.
      if (this.signal.aborted) throw new Error("the site took too long");
      this.ended = true;
      return false;
    }
    const joined = new Uint8Array(this.held.length + value.length);
    joined.set(this.held);
    joined.set(value, this.held.length);
    this.held = joined;
    return true;
  }

  async line(): Promise<string> {
    for (let from = 0; ; ) {
      const end = this.held.indexOf(10, from);
      if (end >= 0) {
        const line = new TextDecoder("latin1").decode(this.held.subarray(0, end)).replace(/\r$/, "");
        this.held = this.held.slice(end + 1);
        return line;
      }
      from = this.held.length;
      if (from > MAX_HEAD || !(await this.more())) throw new Error("the site's answer broke off");
    }
  }

  /** Up to `most` bytes, as they come; null at the end. */
  async some(most: number): Promise<Uint8Array | null> {
    if (!this.held.length && !(await this.more())) return null;
    const part = this.held.slice(0, most);
    this.held = this.held.slice(part.length);
    return part;
  }
}

async function* bodyOf(bytes: Bytes, headers: Headers): AsyncGenerator<Uint8Array> {
  const chunked = /\bchunked\b/i.test(headers.get("transfer-encoding") ?? "");
  const length = headers.get("content-length");
  if (!chunked) {
    if (length !== null && !/^\d+$/.test(length)) throw new Error("the site's answer could not be read");
    let left = length === null ? Infinity : Number(length);
    while (left > 0) {
      const part = await bytes.some(left);
      if (!part) {
        if (left !== Infinity) throw new Error("the site's answer broke off");
        return;
      }
      left -= part.length;
      yield part;
    }
    return;
  }
  for (;;) {
    let left = parseInt(await bytes.line(), 16);
    if (!(left >= 0)) throw new Error("the site's answer could not be read");
    if (left === 0) return;
    while (left > 0) {
      const part = await bytes.some(left);
      if (!part) throw new Error("the site's answer broke off");
      left -= part.length;
      yield part;
    }
    await bytes.line();
  }
}

export async function directFetch(address: string, headers: Record<string, string>, signal: AbortSignal, connect?: Connect): Promise<Response> {
  const url = new URL(address);
  if (url.protocol !== "https:" || url.port) throw new Error("only plain https addresses");
  const open = connect ?? (await sockets()).connect;
  const socket = open({ hostname: url.hostname, port: 443 }, { secureTransport: "on", allowHalfOpen: false });
  const close = () => void socket.close().catch(() => undefined);
  signal.addEventListener("abort", close, { once: true });
  try {
    const lines = Object.entries({ Host: url.host, ...headers, "Accept-Encoding": "identity", Connection: "close" });
    const request = `GET ${url.pathname}${url.search} HTTP/1.1\r\n${lines.map(([name, value]) => `${name}: ${value.replace(/[\r\n]/g, "")}\r\n`).join("")}\r\n`;
    const writer = socket.writable.getWriter();
    await writer.write(new TextEncoder().encode(request));
    writer.releaseLock();
    const bytes = new Bytes(socket.readable.getReader(), signal);
    const status = Number(/^HTTP\/1\.[01] (\d{3})\b/.exec(await bytes.line())?.[1]);
    if (!(status >= 200 && status <= 599)) throw new Error("the site's answer could not be read");
    const answer = new Headers();
    for (let line = await bytes.line(), size = 0; line; line = await bytes.line()) {
      if ((size += line.length) > MAX_HEAD) throw new Error("the site's answer could not be read");
      const at = line.indexOf(":");
      if (at > 0) answer.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
    }
    // Asked for as it is; an answer packed anyway is unpacked here.
    const packed = /^\s*(gzip|deflate)\s*$/i.exec(answer.get("content-encoding") ?? "")?.[1].toLowerCase() as "gzip" | "deflate" | undefined;
    const empty = status === 204 || status === 304;
    const parts = bodyOf(bytes, answer);
    let body: ReadableStream<Uint8Array> = new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await parts.next();
          if (done) {
            controller.close();
            close();
          } else controller.enqueue(value);
        } catch (error) {
          controller.error(error);
          close();
        }
      },
      cancel: close,
    });
    if (packed && !empty) {
      body = body.pipeThrough(new DecompressionStream(packed) as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
      answer.delete("content-length");
    }
    if (empty) close();
    return new Response(empty ? null : (body as BodyInit), { status, headers: answer });
  } catch (error) {
    close();
    throw error;
  }
}
