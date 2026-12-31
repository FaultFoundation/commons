import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { deflateRawSync, deflateSync } from "node:zlib";
import ts from "typescript";
import { drizzle } from "drizzle-orm/d1";

// Linked rules documents (lib/rulebooks/): which links are documents, what
// each kind of file becomes, what a failed read leaves alone, that a file is
// read once however many visitors ask, and where the text lands on the tab.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");

function loader(mocks = {}, globals = {}) {
  const modules = new Map();
  return function load(id) {
    if (id in mocks) return mocks[id];
    if (!id.startsWith("@/")) return require(id);
    if (modules.has(id)) return modules.get(id);
    const path = resolve(root, id.slice(2) + ".ts");
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    modules.set(id, exports);
    runInNewContext(
      code,
      {
        exports, require: load, Date, URL, URLSearchParams, Request, Response, Headers, AbortController, AbortSignal, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, DataView,
        Blob, DecompressionStream, ReadableStream, crypto, atob, setTimeout, clearTimeout, Error, console: { ...console, error() {} }, ...globals,
      },
      { filename: path },
    );
    return exports;
  };
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, ...message) => assert.deepEqual(plain(actual), plain(expected), ...message);
const load = loader();

const DOC = "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd/edit?usp=sharing";
const DOC_ID = "gdoc:1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd";

test("one document has one id, whichever way it is linked", () => {
  const { rulebookAddress, faceitRulebookId } = load("@/lib/rulebooks/address");
  assert.equal(rulebookAddress(DOC).id, DOC_ID);
  assert.equal(rulebookAddress(DOC.replace("/edit?usp=sharing", "/preview#heading=h.1")).id, DOC_ID);
  assert.equal(rulebookAddress("https://example.org/rules.pdf").kind, "file");
  assert.equal(rulebookAddress("https://example.org/stages.png").kind, "file");
  assert.equal(rulebookAddress("https://example.org/final.mp4"), null);
  assert.equal(rulebookAddress("https://docs.google.com/forms/d/e/1abc/viewform"), null);
  assert.equal(rulebookAddress("not an address"), null);
  assert.equal(faceitRulebookId("DC59B3BA-4857-42dd-8451-1a713deee999"), "faceit:dc59b3ba-4857-42dd-8451-1a713deee999");
  for (const bad of [null, "", "../x", 7]) assert.equal(faceitRulebookId(bad), null);
});

test("Google's markdown: headings, a broken picture left out, no dead links inside the document", () => {
  const { googleMarkdown } = load("@/lib/rulebooks/google-markdown");
  const { text, pictures } = googleMarkdown(
    "# **Ruleset** {#ruleset}\n\n[Stages](#stages)\n\n**![][image1]**\n\nBring **a controller**.\n\n| Game | Stocks |\n| :---- | :---- |\n| Melee | 4 |\n\n[image1]: <data:image/png;base64,AAAA>",
  );
  assert.equal(pictures.count, 0);
  assert.match(text, /^# Ruleset$/m);
  assert.match(text, /^Stages$/m);
  assert.match(text, /Bring \*\*a controller\*\*\./);
  assert.match(text, /\| Melee \| 4 \|/);
  assert.doesNotMatch(text, /image1|base64|#stages|\*\*\*\*/);
});

test("a numbered item goes back to the list its number belongs to, and nothing else moves", () => {
  const { straightenLists } = load("@/lib/rulebooks/lists");
  assert.equal(
    straightenLists("1. Type\n   2. Set Length\n      Best of 3\n\n   3. Procedure\n1. Pick\n2. Strike\n   1. One stage\n   2. Two stages\n3. Play\n\n   4. Agreement\n      Both agree"),
    "1. Type\n2. Set Length\n   Best of 3\n\n3. Procedure\n   1. Pick\n   2. Strike\n      1. One stage\n      2. Two stages\n   3. Play\n\n4. Agreement\n   Both agree",
  );
  // A later number under a bullet is a list of its own.
  assert.equal(straightenLists("- Stocks: 4\n- Pause: off\n        3. Stage List"), "- Stocks: 4\n- Pause: off\n\n3. Stage List");
  for (const right of ["1. a\n   1. b\n   2. c\n2. d\n   - e\n   - f\n3. g", "- a\n  - b\n- c", "1. a\n\ntext\n\n1. b\n2. c", "- a\n   1. b\n   2. c", "1. a\n   2) b\n2. c"]) {
    assert.equal(straightenLists(right), right);
  }
});

test("a published Google Doc keeps its list numbers and its real link addresses", () => {
  const { publishedDoc } = load("@/lib/rulebooks/published-doc");
  const { text } = publishedDoc(
    '<html><head><title>Rulebook</title></head><body><div id="contents"><style>.c1{font-weight:700}</style><div class="doc-content"><h2><span>Teams</span></h2><ol class="lst-kix_a-0 start" start="1"><li><span>Four players</span></li></ol><p><span class="c1">Note</span></p><ol class="lst-kix_a-0"><li><span><a href="https://www.google.com/url?q=https://example.org/x&amp;sa=D">Form</a></span></li></ol></div></div></body></html>',
  );
  assert.match(text, /^## Teams$/m);
  assert.match(text, /^1\. Four players$/m);
  assert.match(text, /\*\*Note\*\*/);
  assert.match(text, /^2\. \[Form\]\(https:\/\/example\.org\/x\)$/m);
});

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

test("a Google Doc's pictures stand where they stood, kept under their own hash", async () => {
  const { googleMarkdown } = load("@/lib/rulebooks/google-markdown");
  const file = `data:image/png;base64,${PNG.toString("base64")}`;
  const made = googleMarkdown(`# Rules\n\nBefore\n\n**![Stage list][image1]**\n\nAfter ![][image2] ![][image1]\n\n[image1]: <${file}>\n\n[image2]: <data:image/svg+xml;base64,PHN2Zz4=>`);
  const { text, files } = await made.pictures.kept(made.text);
  assert.match(text, /Before\n\n!\[Stage list\]\(\/api\/avatars\/rules\/[a-f0-9]{32}\)\n\nAfter/);
  assert.equal(text.match(/!\[/g).length, 2);
  // The same picture is kept once, and a drawing file (it can hold script) never.
  assert.equal(files.length, 1);
  assert.equal(files[0].type, "image/png");
  assert.doesNotMatch(text, /image2|base64|[\ufdd0-\ufdef]/);
});

test("a Word file's picture stands where it stood, at the width Word draws it", async () => {
  const { wordFile } = load("@/lib/rulebooks/word");
  const made = await wordFile(zip({
    "word/document.xml": '<w:document><w:body><w:p><w:r><w:t>Legal stages</w:t></w:r></w:p><w:p><w:r><w:drawing><wp:inline><wp:extent cx="2857500" cy="100"/><a:blip r:embed="rId4"/></wp:inline></w:drawing></w:r></w:p><w:p><w:r><w:t>Bans</w:t></w:r></w:p></w:body></w:document>',
    "word/_rels/document.xml.rels": '<Relationships><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>',
    "word/media/image1.png": PNG,
  }));
  const { text, files } = await made.pictures.kept(made.text);
  assert.match(text, /^Legal stages\n\n!\[\]\(\/api\/avatars\/rules\/[a-f0-9]{32}#width=300\)\n\nBans$/);
  assert.equal(files.length, 1);
});

test("a web page's pictures: real addresses, lazy ones, sizes, and no trackers", () => {
  const made = rulesOf(`<h1>Rules</h1><p>${LONG}</p>
    <img src="/stages_(1).png" alt="Legal [stages]" width="300"><p>${LONG}</p>
    <img src="data:image/gif;base64,R0lGOD" data-src="//cdn.example.org/lazy.jpg"><p>${LONG}</p>
    <img src="https://track.example.org/p.gif" width="1" height="1"><img src="javascript:alert(1)"><img src="data:image/png;base64,AAAA">`);
  const text = made.pictures.written(made.text);
  assert.match(text, /!\[Legal stages\]\(https:\/\/example\.org\/stages_%281%29\.png#width=300\)/);
  assert.match(text, /!\[\]\(https:\/\/cdn\.example\.org\/lazy\.jpg\)/);
  assert.equal(text.match(/!\[/g).length, 2);
  assert.doesNotMatch(text, /track|javascript|data:/);
});

test("tiles of other events after the rules are cut, a stage list in pictures is kept", () => {
  const tiles = [1, 2, 3, 4].map((n) => `<h3>0${n}/20</h3><h2>Open to anyone</h2><img src="/${n}.png"><h2>Old game ${n}</h2>`).join("");
  assert.doesNotMatch(rulesOf(`<h1>Rules</h1><p>${LONG}</p>${tiles}`).text, /Open to anyone|\.png/);
  const kept = rulesOf(`<h1>Rules</h1><p>${LONG}</p><h2>Stages</h2><h3>Starters</h3><img src="/s.png"><h3>Counterpicks</h3><img src="/c.png">`);
  const text = kept.pictures.written(kept.text);
  assert.match(text, /## Stages\n\n### Starters\n\n!\[\]\([^)]*s\.png\)\n\n### Counterpicks\n\n!\[\]\([^)]*c\.png\)$/);
});

test("a link straight to a picture shows the picture", async () => {
  const { readRulebook } = loader({}, { fetch: async () => new Response(PNG, { headers: { "content-type": "image/png" } }) })("@/lib/rulebooks/read");
  const read = await readRulebook("file:https://example.org/stages.png");
  assert.equal(read.status, "text");
  assert.match(read.text, /^!\[\]\(\/api\/avatars\/rules\/[a-f0-9]{32}\)$/);
  assert.equal(read.files.length, 1);
});

test("a page's pictures are copied; one its site will not give, or that is no picture, is left out", async () => {
  const asked = [];
  const answers = {
    "https://example.org/rules": () => new Response(sitePage(`<h1>Rules</h1><p>${LONG}</p><img src="/a.png"><p>${LONG}</p><img src="/gone.png"><img src="/page.png"><img src="/away.png"><img src="http://127.0.0.1/x.png">`), { headers: { "content-type": "text/html" } }),
    "https://example.org/a.png": () => new Response(PNG),
    "https://example.org/gone.png": () => new Response("", { status: 404 }),
    "https://example.org/page.png": () => new Response("<svg onload=alert(1)>", { headers: { "content-type": "image/png" } }),
    "https://example.org/away.png": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }),
  };
  const { readRulebook } = loader({}, { fetch: async (url) => (asked.push(String(url)), answers[url]()) })("@/lib/rulebooks/read");
  const read = await readRulebook("file:https://example.org/rules");
  assert.equal(read.files.length, 1);
  assert.equal(read.text.match(/\/api\/avatars\/rules\//g).length, 1);
  assert.doesNotMatch(read.text, /example\.org/);
  assert.ok(asked.every((url) => url.startsWith("https://example.org/")), "never a private address");
  // The same page again is the same, without copying anything twice.
  asked.length = 0;
  eq(await readRulebook("file:https://example.org/rules", read), { status: "same" });
  assert.equal(asked.length, 1);
});

test("only pictures this site kept load from its own address", () => {
  const { outboundImage } = load("@/lib/outbound-links");
  const kept = `/api/avatars/rules/${"a".repeat(32)}`;
  assert.equal(outboundImage(kept), kept);
  for (const other of ["/api/avatars/users/x/y.webp", "/api/auth/sign-out", `${kept}/../x`, `${kept}?x=1`]) assert.equal(outboundImage(other), null);
});

/** A zip of these files, as Word writes one. */
function zip(files) {
  const locals = [];
  const central = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(body));
    const sizes = Buffer.alloc(12);
    sizes.writeUInt32LE(data.length, 4);
    sizes.writeUInt32LE(Buffer.byteLength(body), 8);
    const names = Buffer.alloc(4);
    names.writeUInt16LE(name.length, 0);
    const local = Buffer.concat([Buffer.from("504b0304140000000800" + "00000000", "hex"), sizes, names, Buffer.from(name), data]);
    const offset = Buffer.alloc(4);
    offset.writeUInt32LE(at);
    central.push(Buffer.concat([Buffer.from("504b01021400140000000800" + "00000000", "hex"), sizes, names, Buffer.alloc(10), offset, Buffer.from(name)]));
    locals.push(local);
    at += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("504b0506", 0, "hex");
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

test("a Word file: heading, bold, table, and deleted text stays deleted", async () => {
  const { wordFile } = load("@/lib/rulebooks/word");
  const p = (text, props = "") => `<w:p>${props}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const made = await wordFile(
    zip({
      "word/document.xml": `<w:document><w:body>${p("Conduct", '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>')}<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>No smoking</w:t></w:r><w:del><w:r><w:delText>old rule</w:delText></w:r></w:del></w:p><w:tbl><w:tr><w:tc>${p("Tier")}</w:tc><w:tc>${p("Prize")}</w:tc></w:tr><w:tr><w:tc>${p("1")}</w:tc><w:tc>${p("50")}</w:tc></w:tr></w:tbl></w:body></w:document>`,
      "word/styles.xml": '<w:styles><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>',
    }),
  );
  assert.match(made.text, /^# Conduct$/m);
  assert.match(made.text, /\*\*No smoking\*\*/);
  assert.match(made.text, /\| Tier \| Prize \|/);
  assert.doesNotMatch(made.text, /old rule/);
});

const reader = (fetch) => loader({}, { fetch })("@/lib/rulebooks/read");
const answer = (body, init) => async () => new Response(body, init);

test("a read says why it has no text, and an unchanged file is `same`", async () => {
  const good = reader(answer("# Rules\n\nBe kind.", { headers: { "content-disposition": "attachment; filename*=UTF-8''My%20Rules.md" } }));
  const first = await good.readRulebook(DOC_ID);
  assert.equal(first.status, "text");
  assert.equal(first.title, "My Rules");
  eq(await good.readRulebook(DOC_ID, first), { status: "same" });
  const reason = async (id, fetch) => (await reader(fetch).readRulebook(id)).reason;
  assert.equal(await reason(DOC_ID, answer("", { status: 410 })), "gone");
  assert.equal(await reason(DOC_ID, answer("", { status: 401 })), "not_shared");
  assert.equal(await reason(DOC_ID, answer("", { status: 429 })), "busy");
  assert.equal(await reason(DOC_ID, answer("", { status: 500 })), "unreachable");
  assert.equal(await reason(DOC_ID, answer("<!doctype html><p>Sign in</p>")), "not_shared");
  assert.equal(await reason(DOC_ID, answer("  \n ")), "no_text");
  assert.equal(await reason("file:https://example.org/rules", answer("<html><p>page</p></html>")), "not_document");
  assert.equal(await reason("file:https://example.org/r.pdf", answer("x", { headers: { "content-length": "99000000" } })), "too_large");
  assert.equal(await reason(DOC_ID, async () => { throw new Error("down"); }), "unreachable");
});

test("redirects: a short link to a Google Doc is read as one, and none leads inside or to a sign-in", async () => {
  const asked = [];
  const to = (location) => reader(async (url) => {
    asked.push(String(url));
    return asked.length === 1 ? new Response(null, { status: 302, headers: { location } }) : new Response("# Rules\n\nPlay fair.");
  });
  assert.equal((await to(DOC).readRulebook("file:https://bit.ly/rules")).status, "text");
  assert.match(asked[1], /\/export\?format=md/);
  for (const [location, reason] of [
    ["http://127.0.0.1/admin", "not_document"],
    ["http://169.254.169.254/latest/", "not_document"],
    ["https://user:pass@example.org/r.pdf", "not_document"],
    ["https://accounts.google.com/v3/signin", "not_shared"],
  ]) {
    asked.length = 0;
    assert.equal((await to(location).readRulebook("file:https://bit.ly/rules")).reason, reason, location);
    assert.equal(asked.length, 1, "never asked for");
  }
});

test("text disguised with another alphabet's letters is not copied; two languages side by side are", () => {
  const { isDisguised } = load("@/lib/rulebooks/read");
  assert.equal(isDisguised("VЕRIFIСАTIOН: соmрlеte thе vеrifiсаtiоn аt оur sitе to rеceive yоur skins"), true);
  assert.equal(isDisguised("Правила турнира CS2: играть честно. Rules of the tournament: play fair on FACEIT."), false);
});

function store(read) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(resolve(root, "drizzle/0028_linked_rulebooks.sql"), "utf8"));
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    all: async () => ({ results: sqlite.prepare(sql).all(...args), success: true, meta: {} }),
    run: async () => ({ results: [], success: true, meta: sqlite.prepare(sql).run(...args) }),
    raw: async () => sqlite.prepare(sql).setReturnArrays?.(true) ?? sqlite.prepare(sql).all(...args).map((row) => Object.values(row)),
  });
  const db = drizzle({ prepare: (sql) => statement(sql) });
  return {
    sqlite,
    ...loader({ "@/lib/db": { getDb: () => db }, "@/lib/rulebooks/read": { readRulebook: read } })("@/lib/rulebooks/store"),
    row: (id) => sqlite.prepare("SELECT * FROM linked_rulebooks WHERE id = ?").get(id),
    age: () => sqlite.exec("UPDATE linked_rulebooks SET checked_at = checked_at - 60000"),
  };
}
const text = (body, fingerprint = body) => ({ status: "text", title: "Rules", text: body, pictures: 0, files: [], fingerprint, etag: null });

test("a changed file changes the version, a failed read keeps the last good text", async () => {
  let next = text("one");
  let reads = 0;
  const s = store(async () => ((reads += 1), next));
  const v1 = await s.checkRulebooks(["a:1"]);
  assert.equal(s.row("a:1").body, "one");
  assert.equal(await s.checkRulebooks(["a:1"]), v1);
  assert.equal(reads, 1, "not asked again while fresh");
  s.age();
  next = { status: "same" };
  assert.equal(await s.checkRulebooks(["a:1"]), v1);
  s.age();
  next = text("one", "new export of the same words");
  assert.equal(await s.checkRulebooks(["a:1"]), v1);
  s.age();
  const readAt = s.row("a:1").read_at;
  next = { status: "failed", reason: "unreachable" };
  assert.equal(await s.checkRulebooks(["a:1"]), v1);
  assert.equal(s.row("a:1").body, "one");
  assert.equal(s.row("a:1").read_at, readAt);
  assert.equal((await s.savedRulebooks(["a:1"])).get("a:1").failing, true);
  s.age();
  next = text("two");
  await s.checkRulebooks(["a:1"]);
  assert.equal(s.row("a:1").body, "two");
  assert.equal(s.row("a:1").last_error, null);
  assert.equal(reads, 5);
});

test("visitors arriving together share one read, and a web page is not asked for on every visit", async () => {
  let reads = 0;
  const s = store(async (id) => {
    reads += 1;
    await new Promise((done) => setTimeout(done, 20));
    return id === "page" ? { status: "failed", reason: "not_document" } : text("shared");
  });
  const versions = await Promise.all([s.checkRulebooks(["doc", "page"]), s.checkRulebooks(["doc", "page"]), s.checkRulebooks(["doc", "page"])]);
  assert.equal(reads, 2);
  assert.equal(new Set(versions).size, 1);
  s.age();
  await s.checkRulebooks(["page"]);
  assert.equal(reads, 2);
});

test("with no table the page still draws, with its links", async () => {
  const s = store(async () => text("x"));
  s.sqlite.exec("DROP TABLE linked_rulebooks");
  assert.equal((await s.savedRulebooks(["a:1"])).size, 0);
  await assert.rejects(s.checkRulebooks(["a:1"]));
});

test("the text takes its link's place on the Rules tab, once", () => {
  const { ruleDocuments, withSavedRules } = load("@/lib/rulebooks/tournament-rules");
  const saved = (rows) => new Map(rows.map((row) => [row.id, { title: null, pictures: 0, changedAt: 1, readAt: 5, failing: false, ...row }]));
  const place = (platform, links, rows, faceit = null) => {
    const documents = ruleDocuments(platform, links, faceit);
    return withSavedRules(platform, { sections: [], links }, documents, saved(rows));
  };
  const link = { url: DOC, label: "Full ruleset is HERE.", kind: "gdoc" };
  // Not read yet: the link stays.
  eq(place([], [link], []), { rules: [], links: [link] });
  const read = place([], [link], [{ id: DOC_ID, text: "Be kind", title: "Our_Rules" }]);
  eq(read.links, []);
  eq(read.rules, [{ kind: "document", title: "Our Rules", text: "Be kind", document: { url: DOC, pictures: 0 } }]);
  // A LeagueOS rulebook that is only a link keeps its name and gains the text.
  const book = { kind: "rulebook", title: "Fall Rulebook", text: `[Fall Rulebook](${DOC})` };
  const filled = place([book], [link], [{ id: DOC_ID, text: "Be kind", failing: true }]).rules;
  assert.equal(filled.length, 1);
  assert.equal(filled[0].title, "Fall Rulebook");
  assert.equal(filled[0].text, "Be kind");
  eq(place([book], [], []).rules, [book]);
  // The same words already on the tab are not repeated, nor is the link.
  const typed = { kind: "tournament", title: null, text: "Be kind" };
  eq(place([typed], [link], [{ id: DOC_ID, text: "Be kind" }]), { rules: [typed], links: [] });
  // FACEIT's own document is the tournament's rules.
  const rulesId = "2874b206-4720-417f-aa7a-877c23364e80";
  const faceit = { rulesId, url: "https://www.faceit.com/en/championship/x" };
  assert.equal(place([], [], [{ id: `faceit:${rulesId}`, text: "Rules" }], faceit).rules[0].kind, "tournament");
});

/** A line of a PDF: [text, left edge] pairs at one height. */
const line = (y, ...cells) => cells.map(([text, x]) => ({ text, x, y, width: text.length * 5.5, size: 11, bold: false, italic: false, href: null }));

test("a PDF table keeps its empty cells, so a value stays under its own column", () => {
  const { pdfText } = load("@/lib/rulebooks/pdf");
  const text = pdfText([{ height: 800, pieces: [
    ...line(600, ["Stage", 215], ["Port 1", 298], ["Port 2", 352], ["Port 3", 406], ["Port 4", 460]),
    ...line(583, ["Final Destination", 180], ["X", 310], ["X", 364]),
    ...line(566, ["Dream Land 64", 180], ["X", 364], ["X", 472]),
    ...line(549, ["Battlefield", 180], ["X", 418], ["X", 472]),
  ] }]);
  assert.match(text, /\| Stage \| Port 1 \| Port 2 \| Port 3 \| Port 4 \|/);
  assert.match(text, /\| Final Destination \| X \| X \|\s+\|\s+\|/);
  assert.match(text, /\| Dream Land 64 \|\s+\| X \|\s+\| X \|/);
  assert.match(text, /\| Battlefield \|\s+\|\s+\| X \| X \|/);
});

test("two lines of a PDF that only have a wide space in them are not a table", () => {
  const { pdfText } = load("@/lib/rulebooks/pdf");
  const text = pdfText([{ height: 800, pieces: [
    ...line(600, ["2.2.4 Raleigh", 72], ["Major In-Person Event Format", 190]),
    ...line(585, ["The Raleigh", 72], ["Major begins with a Swiss Stage", 165]),
  ] }]);
  assert.doesNotMatch(text, /\|/);
});

test("a Word file keeps its text boxes and the numbers Word writes", async () => {
  const { wordFile } = load("@/lib/rulebooks/word");
  const p = (text, props = "") => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const at = (level) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="5"/></w:numPr>`;
  const box = (text) => `<w:txbxContent>${p(text)}</w:txbxContent>`;
  const made = await wordFile(zip({
    "word/document.xml": `<w:document><w:body><w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing>${box("No coaching")}</w:drawing></mc:Choice><mc:Fallback><w:pict>${box("No coaching")}</w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>${p("Conduct", '<w:pStyle w:val="H"/>' + at(0))}${p("Be on time", at(1))}${p("Be kind", at(1))}${p("By style", '<w:pStyle w:val="N"/>')}</w:body></w:document>`,
    "word/styles.xml": '<w:style w:styleId="H"><w:name w:val="heading 1"/></w:style><w:style w:styleId="N"><w:name w:val="List Number"/><w:pPr><w:numPr><w:numId w:val="5"/></w:numPr></w:pPr></w:style>',
    "word/numbering.xml": '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="1"/></w:num>',
  }));
  assert.equal(made.text.match(/No coaching/g).length, 1);
  assert.match(made.text, /^# 1\. Conduct$/m);
  assert.match(made.text, /- 1\.a Be on time/);
  assert.match(made.text, /- 1\.b Be kind/);
  assert.match(made.text, /^2\. By style$/m);
});

test("a file built to use up memory or time is refused", async () => {
  const { readMarkup } = load("@/lib/rulebooks/markup");
  const started = Date.now();
  for (const _event of readMarkup("<!".repeat(200_000))) assert.fail("no event in broken markup");
  for (const _event of readMarkup(`<a b="${"<a ".repeat(100_000)}`)) assert.fail("no event in broken markup");
  assert.ok(Date.now() - started < 1000);

  const { pdfPages } = loader({ unpdf: { getDocumentProxy: () => assert.fail("the file was opened") } })("@/lib/rulebooks/pdf-file");
  const packed = deflateSync(Buffer.alloc(60 * 1024 * 1024, 32));
  const file = Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj <</Filter/FlateDecode>>stream\n"), packed, Buffer.from("\nendstream")]);
  assert.ok(file.length < 100_000);
  await assert.rejects(pdfPages(new Uint8Array(file)), /too_large/);

  const { wordFile } = load("@/lib/rulebooks/word");
  const half = " ".repeat(7 * 1024 * 1024);
  await assert.rejects(wordFile(zip({ "word/document.xml": half, "word/styles.xml": half })), /too_large/);
});

test("a Google Doc shared by a Drive link is read as a Doc", async () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd";
  const asked = [];
  const { readRulebook } = loader({}, {
    fetch: async (url) => {
      asked.push(url);
      return url.includes("/export?format=md") ? new Response("# Rules\n\nBe on time.", { headers: { "content-type": "text/markdown" } }) : new Response("", { status: 404 });
    },
  })("@/lib/rulebooks/read");
  const read = await readRulebook(`drive:${id}`);
  assert.equal(read.status, "text");
  assert.match(read.text, /Be on time/);
  // The file, the document, and its web page for the pictures markdown lacks.
  assert.equal(asked.length, 3);
});

const LIT = "\ufdd0\ufdd1\ufdd0";
test("a Google Doc's pictures its markdown lacks are put in after the same words; arrows drawn over the page are not", () => {
  const { googleMarkdown, withMissingPictures } = load("@/lib/rulebooks/google-markdown");
  const data = (n) => `data:image/png;base64,${Buffer.concat([PNG, Buffer.from([n])]).toString("base64")}`;
  const img = (n) => `<img src="${data(n)}" style="width: 300.00px; height: 200.00px">`;
  const made = googleMarkdown(`# Rules\n\nOpen the custom game settings first.\n\n![][image1]\n\nThen pick the tournament stage list.\n\nPlay the match.\n\n[image1]: <${data(1)}>`);
  const page = `<h1>Rules</h1><p>Open the custom game settings first.</p><p>${img(1)}</p><p>Then pick the tournament stage list.</p><p>${img(2)}</p><p><img src="https://docs.google.com/drawings/d/x/image"></p><p>Play the match.</p>`;
  const text = withMissingPictures(made.text, made.pictures, page);
  assert.equal(made.pictures.count, 2);
  assert.match(text, /stage list\.\n\n\ufdd0[^\n]*\ufdd0\n\nPlay the match/);
  // The same words twice: its place in the document says which.
  const twice = googleMarkdown("Pick the tournament stage list.\n\nPick the tournament stage list.");
  assert.equal(withMissingPictures(twice.text, twice.pictures, `<p>Pick the tournament stage list.</p>${img(3)}<p>Pick the tournament stage list.</p>`), `Pick the tournament stage list.\n\n${LIT}\n\nPick the tournament stage list.`);
  // A drawing as wide as the page is a screenshot with marks on it.
  const drawn = googleMarkdown("Then open the match page.\n\nReport the score.");
  // A box of words or a diagram laid over the page is taken, an arrow is not.
  const boxOf = (w, h) => withMissingPictures("# Rules\n\nThen open the match page.\n\nReport the score.\n", googleMarkdown("x").pictures, `<h1>Rules</h1><p>Then open the match page.</p><img src="https://docs.google.com/drawings/d/x/image" style="width: ${w}px; height: ${h}px"><p>Report the score.</p>`);
  assert.match(boxOf(340, 220), /page\.\n\n\ufdd0/);
  assert.doesNotMatch(boxOf(340, 40), /\ufdd0/);
  const wide = '<p>Then open the match page.</p><img src="https://docs.google.com/drawings/d/x/image?w=624" style="width: 624.00px; height: 321.00px"><p>Report the score.</p>';
  assert.equal(withMissingPictures(drawn.text, drawn.pictures, wide), `Then open the match page.\n\n${LIT}\n\nReport the score.`);
});

test("a page's adverts, logos, buttons and icons are no rules pictures; its screenshots and game titles are", () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  const pictures = (html) => { const page = webPage(sitePage(`<h1>Rules</h1><p>${LONG}</p>${html}<p>${LONG}</p>`), "https://example.org/rules"); return page.pictures.written(page.text).match(/!\[[^\]]*\]\([^)]*\)/g) ?? []; };
  for (const html of [
    '<a href="https://shop.example/"><img src="/x.png"></a>', '<img src="/team-logo.png">', '<img src="/images/partners/x.png">',
    '<img class="author-avatar" src="/x.png">', '<img src="/arrow.png" width="24">', '<img src="/loading.gif">', '<img src="/v1/fill/w_160,blur_2/x.jpg">',
    '<img src="/bg-dots.png" alt="">', '<img class="absolute object-cover" alt="" src="/x.png">', '<div aria-hidden="true"><img src="/x.png"></div>', '<img src="/Powerd-byX.png">',
  ]) eq(pictures(html), []);
  for (const html of [
    '<img src="/settings.png">', '<a href="/big/settings.png"><img src="/settings.png"></a>', '<a href="https://example.org/files/7/"><img src="/files/7/"></a>', '<img src="/rules-banner.png">',
    '<img src="/game_banner.jpg">', '<img alt="Rainmaker" width="33" src="/RM.avif">', '<table><tr><td><img width="40" src="/pits.gif"></td><td>Start from the pit lane.</td></tr></table>',
  ]) assert.equal(pictures(html).length, 1, html);
  assert.equal(pictures(["a", "b", "c", "d", "e"].map((name) => `<img class="game" src="/${name}.png">`).join("") + '<img class="game" src="/kof-logo.png">').length, 6);
  assert.equal(pictures('<img alt="Tekken 8 Logo" src="/t8.webp"><h3>Tekken 8</h3><p>Best of three.</p>').length, 1);
});

test("a picture its site fails to give is asked for again on the next visit; one that is not there is not", async () => {
  const png = Buffer.alloc(64); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); png.writeUInt32BE(600, 16); png.writeUInt32BE(400, 20);
  let answer = () => new Response("", { status: 503 });
  const page = () => new Response(sitePage(`<h1>Rules</h1><p>${LONG}</p><img src="/a.png"><p>${LONG}</p>`), { headers: { "content-type": "text/html" } });
  const { readRulebook } = loader({}, { fetch: async (url) => (url.endsWith(".png") ? answer() : page()) })("@/lib/rulebooks/read");
  const id = "file:https://example.org/rules";
  const first = await readRulebook(id);
  assert.equal(first.files.length, 0);
  answer = () => new Response(png);
  const second = await readRulebook(id, { fingerprint: first.fingerprint, etag: first.etag });
  assert.equal(second.files.length, 1);
  assert.equal((await readRulebook(id, { fingerprint: second.fingerprint, etag: second.etag })).status, "same");
  answer = () => new Response("", { status: 404 });
  const gone = await readRulebook(id);
  assert.equal((await readRulebook(id, { fingerprint: gone.fingerprint, etag: gone.etag })).status, "same");
});

test("a diagram drawn as SVG loads from its own address, and a picture written into the page is kept", async () => {
  const drawn = (size) => new Response(`<?xml version="1.0"?><svg viewBox="0 0 ${size} ${size}" onload="alert(1)"></svg>`, { headers: { "content-type": "image/svg+xml" } });
  const png = Buffer.alloc(4000); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); png.writeUInt32BE(230, 16); png.writeUInt32BE(225, 20);
  const html = sitePage(`<h1>Rules</h1><p>${LONG}</p><img alt="Table" src="/table.svg"><p>${LONG}</p><img src="data:image/png;base64,${png.toString("base64")}"><p>${LONG}</p><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><img src="/dot.svg"><p>${LONG}</p>`);
  const { readRulebook } = loader({}, { fetch: async (url) => (url.endsWith("table.svg") ? drawn(600) : url.endsWith("dot.svg") ? drawn(16) : new Response(html, { headers: { "content-type": "text/html" } })) })("@/lib/rulebooks/read");
  const read = await readRulebook("file:https://example.org/rules");
  assert.equal(read.files.length, 1, "only the PNG is ever kept here");
  assert.match(read.text, /!\[Table\]\(https:\/\/example\.org\/table\.svg\)/);
  assert.doesNotMatch(read.text, /dot\.svg|data:/);
  assert.equal(read.text.match(/!\[/g).length, 2);
});

test("a picture answered with a waiting page, or that stops halfway, is asked for again", async () => {
  for (const answer of [() => new Response("<!doctype html><title>One moment</title>"), () => new Response(new ReadableStream({ start: (stream) => stream.error(new Error("reset")) }))]) {
    const html = sitePage(`<h1>Rules</h1><p>${LONG}</p><img src="/a.png"><p>${LONG}</p>`);
    const { readRulebook } = loader({}, { fetch: async (url) => (url.endsWith(".png") ? answer() : new Response(html, { headers: { "content-type": "text/html" } })) })("@/lib/rulebooks/read");
    const read = await readRulebook("file:https://example.org/rules");
    assert.match(read.fingerprint, /\?$/);
  }
});

test("cells behind a stray tag, a picture in a box of its own and other documents' extracts", () => {
  const { text } = rulesOf(`<h1>Rules</h1><p>${LONG}</p><table><tr><center><td>1st</td><td>100 points</td></center></tr><tr><td>2nd</td><td>50 points</td></tr></table><p>${LONG}</p><p>${LONG}</p><div>Recommended publications</div><h3><a href="/doc/2">2. Other rules</a></h3><p>${LONG}</p>`);
  assert.match(text, /\| 1st \| 100 points \|/);
  assert.doesNotMatch(text, /Recommended|Other rules/);
  const over = (box) => rulesOf(`<h1>Rules</h1><p>${LONG}</p><div style="${box}"><img src="/a.jpg" width="1169" height="865" style="width:100%;position:absolute"></div><p>${LONG}</p>`).pictures.all.length;
  assert.equal(over("padding-bottom:73.99%"), 1);
  assert.equal(over("height:100%"), 0);
});

test("rules named in more languages, old text encodings, and what stands between two rules sections", async () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  for (const name of ["Natjecateljski pravilnik", "Laws of Carrom", "Propozice", "Sääntökirja", "Yönetmelik", "Szabályok"]) assert.ok(webPage(sitePage(`<h1>${name}</h1><p>${LONG}</p>`, "Club"), "https://example.org/p"), name);
  const page = (more) => webPage(sitePage(`<h1>Our cup</h1><p>Welcome.</p><h2>Match format</h2><p>${PROSE}</p><h2>Teams</h2><p>Eight teams.</p>${more}<h2>Game rules</h2><p>${LONG}</p><h2>Hotel</h2><p>Nearby.</p>`, "Cup"), "https://example.org/cup").text;
  assert.match(page(""), /Eight teams/);
  assert.doesNotMatch(page(""), /Welcome|Hotel/);
  assert.doesNotMatch(page(`<h2>News</h2><p>${"We had a lovely day out by the sea. ".repeat(60)}</p>`), /Eight teams|lovely/);
  const old = Buffer.from(sitePage(`<h1>Rules</h1><p>${LONG}</p><p>Spillet g\u00e6lder i 8 kast.</p>`), "latin1");
  const { readRulebook } = loader({}, { fetch: async () => new Response(old, { headers: { "content-type": "text/html" } }) })("@/lib/rulebooks/read");
  assert.match((await readRulebook("file:https://example.org/rules")).text, /g\u00e6lder/);
});

test("a card's footer, a last rule written as a heading, a list of links and a small sign in a figure are kept", () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  const last = "In every case these rules do not cover, the tournament management decides alone";
  const read = webPage(sitePage(`<h1>Rules</h1><p>${LONG}</p><div class="card"><p>Move first.</p><div class="card-footer">Then press the clock.</div></div>
    <p>Only these mods may be installed:</p><ul><li><a href="https://a.example/x">Optifine</a></li><li><a href="https://b.example/y">Toggle Sneak</a></li></ul>
    <figure><img src="/king.jpg" width="25" alt=""></figure><p>The king.</p><h2>${last}</h2>`), "https://example.org/rules");
  const text = read.pictures.written(read.text);
  for (const kept of ["Then press the clock", "Optifine", "Toggle Sneak", "king.jpg", last]) assert.ok(text.includes(kept), kept);
});

test("a small icon is dropped once its size is known", async () => {
  const png = (width, height) => { const file = Buffer.alloc(64); file.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); file.writeUInt32BE(width, 16); file.writeUInt32BE(height, 20); return file; };
  const answers = {
    "https://example.org/rules": () => new Response(sitePage(`<h1>Rules</h1><p>${LONG}</p><img src="/a.png"><p>${LONG}</p><img src="/b.png">`), { headers: { "content-type": "text/html" } }),
    "https://example.org/a.png": () => new Response(png(600, 400)),
    "https://example.org/b.png": () => new Response(png(600, 12)),
  };
  const { readRulebook } = loader({}, { fetch: async (url) => answers[url]() })("@/lib/rulebooks/read");
  assert.equal((await readRulebook("file:https://example.org/rules")).files.length, 1);
});

test("a PDF title over a table stays a title, a wrapped line stays with its row, and narrow spaces are kept", () => {
  const { pdfText } = load("@/lib/rulebooks/pdf");
  const row = (y, event, date) => [...line(y, [event, 72]), { ...line(y, [date, 380])[0], width: 140 }];
  const text = pdfText([{ height: 800, pieces: [
    { ...line(700, ["Points Structure - Raleigh", 72])[0], width: 158 }, ...line(700, ["Open 4, 5, and 6", 248]),
    ...line(675, ["Place", 97], ["Teams Total", 156], ["Open Points", 273]),
    ...line(651, ["1st", 103], ["1", 184], ["18", 298]),
    ...line(627, ["2nd", 101], ["1", 184], ["12", 298]),
    ...row(500, "Raleigh Open 4", "11:59 PM PT on April 14,"), ...line(485, ["2025.", 72]),
    ...row(470, "Raleigh Open 5", "11:59 PM PT on April 28,"), ...line(455, ["2025.", 72]),
    { ...line(300, ["both", 72])[0], width: 21 }, { ...line(300, [" ", 93])[0], width: 1.5 }, { ...line(300, ["on", 94.5])[0], width: 11 },
  ] }]);
  assert.match(text, /^Points Structure - Raleigh +Open 4, 5, and 6$/m);
  assert.match(text, /\| Place \| Teams Total \| Open Points \|\n\| ---/);
  assert.match(text, /\| Raleigh Open 4 \| 11:59 PM PT on April 14, 2025\. \|/);
  assert.match(text, /\| Raleigh Open 5 \| 11:59 PM PT on April 28, 2025\. \|/);
  assert.match(text, /^both on$/m);
});

test("page-sized pictures in a PDF do not make it too large; the same size of text does", async () => {
  const opened = new Error("opened");
  const { pdfPages } = loader({ unpdf: { getDocumentProxy: () => { throw opened; } } })("@/lib/rulebooks/pdf-file");
  const packed = deflateSync(Buffer.alloc(14 * 1024 * 1024));
  const file = (about) => new Uint8Array(Buffer.concat([Buffer.from("%PDF-1.4\n"), ...Array.from({ length: 6 }, (_, i) => Buffer.concat([Buffer.from(`${i + 1} 0 obj <<${about}/Filter/FlateDecode>>stream \n`), packed, Buffer.from("\nendstream endobj\n")]))]));
  await assert.rejects(pdfPages(file("/Subtype/Image")), opened);
  await assert.rejects(pdfPages(file("")), /too_large/);
});

test("a read that never finished is tried again after two minutes, not at once and not much later", async () => {
  const asked = [];
  const { sqlite, checkRulebooks } = store(async (id) => (asked.push(id), { status: "failed", reason: "unreachable" }));
  const ago = (ms) => Date.now() - ms;
  const add = (id, checked) => sqlite.prepare("INSERT INTO linked_rulebooks (id, lease_until, checked_at, created_at) VALUES (?, ?, ?, ?)").run(id, checked + 60_000, checked, checked);
  add("file:https://a.example/soon.pdf", ago(90_000));
  add("file:https://a.example/later.pdf", ago(150_000));
  await checkRulebooks(["file:https://a.example/soon.pdf", "file:https://a.example/later.pdf"]);
  eq(asked, ["file:https://a.example/later.pdf"]);
});

const PROSE = "Players must be at their station five minutes before the match starts, or the match is forfeited to the other side.";
const LONG = Array(4).fill(PROSE).join(" ");
const sitePage = (body, title = "Tournament Rules") => `<!doctype html><html><head><title>${title}</title><style>.a{}</style></head><body>${body}</body></html>`;
const rulesOf = (body, title) => load("@/lib/rulebooks/web-page").webPage(sitePage(body, title), "https://example.org/rules");

test("a web page gives its rules and none of its menus, banners, forms or footers", () => {
  const menu = `<ul>${["Home", "News", "Teams", "Shop"].map((name) => `<li><a href="/${name}">${name}</a></li>`).join("")}</ul>`;
  const { text, title } = rulesOf(`
    <header><img src="/logo.png">${menu}</header><div class="side">${menu}</div>
    <div id="cookie-banner"><p>We use cookies to make this website better for every visitor who comes here.</p></div>
    <div class="content"><h1>Tournament Rules <a href="#rules">¶</a></h1><p>${PROSE}</p><h2>Settings</h2>
      <ol><li>4 stocks</li><li value="4">8 minutes<ol type="a"><li>No pause</li><li>No items</li></ol></li></ol>
      <aside><h3>At a glance</h3><p>Dropped here: this box is outside the article.</p></aside>
      <h3><button aria-controls="x">Forfeits</button></h3><div hidden id="x"><p>${LONG}</p></div>
      <p>Fee &lt; $5 & up <3</p></div>
    <form><input type="email"><p>Get our newsletter every single week</p><button>Join</button></form>
    <footer>© 2026 Example</footer><script>var a = "</div>";</script>`);
  assert.equal(title, "Tournament Rules");
  assert.match(text, /^# Tournament Rules\n/);
  assert.match(text, /\n1\. 4 stocks\n4\. 8 minutes\n    - a\. No pause\n    - b\. No items\n/);
  assert.match(text, /### Forfeits\n\nPlayers must be/);
  assert.match(text, /Fee &lt; \$5 & up &lt;3$/);
  assert.doesNotMatch(text, /Home|Shop|cookies|newsletter|Join|2026|¶/);
});

test("a box inside an article is part of it, and only the article is read", () => {
  const { text } = rulesOf(`<main><article><h1>Rules</h1><aside><h2>At a glance</h2><ul><li>Five players on a team, and up to two substitutes for the season.</li></ul></aside><p>${LONG}</p></article><div><h2>More news</h2><p>Read about our newest event.</p></div></main>`);
  assert.match(text, /## At a glance\n\n- Five players on a team/);
  assert.doesNotMatch(text, /More news/);
});

test("markup without quotes is read, and a page's \"more from us\" end is left out", () => {
  const { text } = rulesOf(`<h1>Rules<a class=headerlink href=#rules>⚓</a></h1><p>${LONG}</p><p><a href=/full.pdf>Full rules</a> are here.</p><h3>Want more of this?</h3><p><a href=/a>Our newest story</a></p><p><a href=/b>Another story of ours</a></p>`);
  assert.match(text, /^# Rules\n/);
  assert.match(text, /\[Full rules\]\(https:\/\/example\.org\/full\.pdf\) are here\.$/);
});

test("a cell that reaches down or across keeps the others in their columns", () => {
  const { text } = rulesOf(`<h1>Rules</h1><p>${LONG}</p><table><tr><th rowspan="2">Place</th><th colspan="2">Points</th></tr><tr><th>Major</th><th>Minor</th></tr><tr><td>1st</td><td>800</td><td>300</td></tr></table>`);
  assert.match(text, /\| Place \| Points \|  \|\n\| --- \| --- \| --- \|\n\| Place \| Major \| Minor \|\n\| 1st \| 800 \| 300 \|/);
});

test("a page that is not rules, or only buttons and names, stays a link", () => {
  assert.ok(rulesOf(`<h1>Welcome</h1><p>${LONG}</p>`, "Home"), "its address names rules");
  const { webPage } = load("@/lib/rulebooks/web-page");
  assert.equal(webPage(sitePage(`<h1>Welcome</h1><p>${LONG}</p>`, "Home"), "https://example.org/"), null);
  assert.equal(rulesOf(`<h1>Stage Ruleset</h1>${"<div>Battlefield</div><div>Smashville</div>".repeat(30)}`), null);
  assert.equal(rulesOf(`<div id="root"></div><script src="/app.js"></script>`), null);
});

test("a page's own words are kept whatever its boxes are called", () => {
  const { text } = rulesOf(`<div class="wrap"><div class="social-share"><a href="/x">Share</a></div><div class="banner"><p>Donate to keep this site alive.</p></div><div class="content"><h1>Rules</h1><p>${LONG}</p>
    <h2 id="match-comments">Match comments</h2><p>${PROSE}</p><div class="alert"><p>Cheating means a ban.</p></div><p>See <a href="/a"">the map list</a>.</p><p>&sect;1 M&uuml;ssen &Auml;nderungen</p>
    <h2>Game rulebooks</h2><ul><li><a href="https://a.example/1">Chess</a></li><li><a href="https://a.example/2">Go</a></li><li><a href="https://a.example/3">Shogi</a></li></ul>
    <div class="product-promo"><p>Our drink</p><a href="/drink">Learn more</a></div></div><p>© 2026 Example. All rights reserved.</p></div>`);
  for (const kept of [/^## Match comments$/m, /Cheating means a ban/, /the map list/, /§1 Müssen Änderungen/, /- \[Shogi\]/]) assert.match(text, kept);
  assert.doesNotMatch(text, /Share|Donate|drink|2026/);
});

test("boxes are read in the order they are placed in, each under its tab's name", () => {
  const page = `<html><head><title>Rules</title><style>[id="b"]{margin:0;grid-area:2 / 1 / 3 / 2;}[id="a"]{grid-area:1 / 1 / 2 / 2;}</style></head><body><div class="grid"><div id="b"><p>${LONG}</p></div><div id="a"><h2>Chess</h2></div></div>
    <div role="tablist"><div role="tab" aria-controls="t1">Go</div><div role="tab" aria-controls="t2">Shogi</div></div><div id="t1"><p>Black starts.</p></div><div id="t2" hidden><p>${PROSE}</p><h2>Shogi</h2></div></body></html>`;
  const { text } = load("@/lib/rulebooks/web-page").webPage(page, "https://example.org/rules");
  assert.match(text, /^## Chess\n\nPlayers must/);
  assert.match(text, /### Go\n\nBlack starts\.\n\n### Shogi\n\nPlayers must[^#]*$/);
});

test("a part that folds keeps its name, tied by id, by a tab's value or by coming next", () => {
  const { text } = rulesOf(`<h1>Rules</h1><p>${LONG}</p><ul><li><button aria-expanded="false" aria-controls="c1">Go</button><div id="c1" role="region"><p>${PROSE}</p></div></li></ul>
    <div><button aria-expanded="false"><span>Shogi</span> <span>+</span></button><div><p>${PROSE}</p></div></div>
    <div><a data-w-tab="T1">Day one</a><a data-w-tab="T2">Day two</a></div><div data-w-tab="T1"><p>${PROSE}</p></div><div data-w-tab="T2"><p>${PROSE}</p></div>`);
  assert.deepEqual(text.match(/^#+ .*$/gm), ["# Rules", "### Go", "### Shogi", "### Day one", "### Day two"]);
});

test("only the rules parts of a page about more than rules are taken", () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  const expo = (rules) => webPage(sitePage(`<h1>Our weekend</h1><p>Games, music and food for the whole family.</p><h2>Tickets</h2><p>Buy a ticket at the door or on our site.</p><h2>House rules</h2>${rules}<h3>Chess</h3><p>Touch move.</p><h2>Hours</h2><p>Open late every evening of the weekend.</p>`, "Expo"), "https://example.org/expo");
  assert.match(expo(`<p>${LONG}</p>`).text, /^## House rules\n\nPlayers must[^]*### Chess\n\nTouch move\.$/);
  assert.equal(expo("<p>Be kind.</p>"), null);
  // An old rules address that now opens the front page.
  assert.equal(webPage(sitePage(`<h1>Welcome</h1><p>${LONG}</p>`, "Home").replace("<head>", '<head><link rel="canonical" href="https://example.org/">'), "https://example.org/rules"), null);
  assert.equal(rulesOf(`<p>${LONG}</p>${"<h2>Game</h2><h2>Other</h2>".repeat(6)}<p>${LONG}</p>`), null);
});

test("a list of links the rules give is kept, and a menu is not", () => {
  const list = (names) => `<ul>${names.map((name) => `<li><a href="/${name}">${name}</a></li>`).join("")}</ul>`;
  const { text } = rulesOf(`<h1>Rules</h1><p>${LONG}</p><h2>Starter stages</h2>${list(["Battlefield", "Smashville", "Yoshi"])}<h2>Bans</h2><p>${PROSE}</p><div>${list(["News", "Shop", "About"])}</div>`);
  assert.match(text, /## Starter stages\n\n- \[Battlefield\]/);
  assert.doesNotMatch(text, /Shop/);
});

test("a page whose rules would be shown in part stays a link", () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  const event = (inner) => webPage(sitePage(`<h1>Our weekend</h1><p>Come along and bring your friends.</p>${inner}<h2>Tickets</h2><p>At the door.</p><h2>Hours</h2><p>Open late.</p>`, "Expo"), "https://example.org/expo");
  assert.ok(event(`<h2>House rules</h2><p>${LONG}</p>`));
  // Other parts are rules too: numbered with it, a game's own.
  assert.equal(event(`<h2>7. Teams</h2><p>Five each.</p><h2>8. House rules</h2><p>${LONG}</p>`), null);
  // A part named for what rules hold comes along, and the rest does not.
  const both = event(`<h2>Match format</h2><p>Best of 3.</p><h2>House rules</h2><p>${LONG}</p><h2>Code of Conduct</h2><p>Be kind.</p>`).text;
  assert.match(both, /Best of 3[\s\S]*House rules[\s\S]*Be kind\.$/);
  assert.doesNotMatch(both, /Tickets|Open late/);
  assert.equal(event(`<h2>House rules</h2><p>${LONG}</p><h2>Shogi</h2><p>Best of 3, no takebacks.</p>`), null);
  // The rules open in a box of their own.
  assert.equal(event(`<h2>House rules</h2><p>${LONG}</p><div class="popup"><h3>Game rules</h3><p>${LONG}</p></div>`), null);
  // Nothing says which game each part is for, and one picture over all of
  // them does not either. A picture of its own over each does.
  const games = (picture) => rulesOf(`<h1>Rules</h1><p>${LONG}</p>${[1, 2, 3, 4, 5, 6].map((n) => `${picture(n)}<h2>PS5</h2><p>${PROSE}</p>`).join("")}`);
  assert.equal(games(() => ""), null);
  assert.equal(games(() => '<img src="/a.png">'), null);
  const told = games((n) => `<img src="/${n}.png">`);
  assert.match(told.pictures.written(told.text), /!\[\]\(https:\/\/example\.org\/6\.png\)\n\n## PS5/);
});

test("text kept inside a tab list is read, and a column of accounts is not", () => {
  const { text } = rulesOf(`<h1>Rules</h1><p>${LONG}</p><div role="tablist"><p role="tab" aria-controls="t1">1. Teams</p><div id="t1"><p>${PROSE}</p></div></div>`);
  assert.match(text, /### 1\. Teams\n\nPlayers must/);
  assert.equal(text.match(/1\. Teams/g).length, 1);
  const column = `<div><a href="https://discord.gg/a"></a><a href="https://www.instagram.com/a"></a><a href="https://twitch.tv/a"></a><p>Ordered: 2, paid: 41, free: 47 of 90 seats</p></div>`;
  assert.doesNotMatch(rulesOf(`<div><div><h1>Rules</h1><p>${LONG}</p><p>${LONG}</p></div>${column}</div>`).text, /Ordered/);
});

test("a section's title inside its button is kept with its number", () => {
  const { text } = rulesOf(`<h1>Rules</h1><p>${LONG}</p><div><div><button aria-expanded="false"><div><span>4</span><h3>Roster</h3></div></button></div><div><p>${PROSE}</p></div></div>`);
  assert.match(text, /### 4 Roster\n\nPlayers must/);
});

test("the text starts at its title, and a forum's own lines after a post go", () => {
  const { text } = rulesOf(`<div><p><a href="/n1">Season nine is over</a></p><p><a href="/n2">New season soon</a></p><p><a href="/n3">Photos of the final</a></p></div><h1>League rules</h1><p>${LONG}</p><p>${LONG}</p>
    <p><a href="/login?to=reply">Sign in to reply</a></p><p>Similar topics</p><p><a href="/t30-x">Other</a></p><p>You cannot reply to topics in this forum</p>`);
  assert.match(text, /^# League rules\n\nPlayers must/);
  assert.match(text, /other side\.$/);
  assert.match(rulesOf(`<p>Doors open 10:00</p><p><a href="/n1">Discord is required</a></p><h1>League rules</h1><p>${LONG}</p><p>${LONG}</p>`).text, /^Doors open 10:00\n\n\[Discord is required\]/);
  // Text beside a list's items, and a table's title, are text.
  assert.match(rulesOf(`<h1>Rules</h1><p>${LONG}</p><ul>These count as fouls:<li>Pushing</li></ul><table><caption>Points per win</caption><tr><td>1</td><td>2</td></tr></table>`).text, /These count as fouls:\n\n- Pushing\n\n\*\*Points per win\*\*/);
  // An age limit above the title is a rule.
  assert.match(rulesOf(`<p>You must be 18 or older.</p><h1>League rules</h1><p>${LONG}</p><p>${LONG}</p>`).text, /^You must be 18/);
});

test("a site's own articles, partners and sign-in messages are not rules", () => {
  const long = `<h1>League rules</h1><p>${LONG}</p><p>${LONG}</p>`;
  const more = (n) => `<h3><a href="/a${n}">Our week ${n}</a></h3><p><a href="/a${n}">Read more</a></p>`;
  assert.match(rulesOf(`${long}<h2>See also</h2>${more(1)}${more(2)}`).text, /other side\.$/);
  assert.match(rulesOf(`${long}<h2>Related articles</h2><p><a href="/a">Week one</a></p><h2>Before you come</h2><p>Bring a photo ID.</p>`).text, /side\.\n\n## Before you come\n\nBring a photo ID\.$/);
  assert.match(rulesOf(`${long}<h2>Rules per game</h2><h3><a href="/c">Chess rules</a></h3><p><a href="/c">Read more</a></p>`).text, /Chess rules/);
  assert.match(rulesOf(`${long}<h2>Sponsors</h2><p>A team must not wear a betting logo.</p>`).text, /betting logo\.$/);
  const said = (text) => `<div class="feedback error">${text}</div>`;
  assert.match(rulesOf(`${long}<div>${said("You are now signed in with your account.")}${said("No account was found for that password.")}${said("Admins cannot sign in here.")}</div>`).text, /other side\.$/);
  // A list of each game's rules is a part of the page.
  assert.match(rulesOf(`${long}<h2>Rules per game</h2><p><a href="/chess">Chess rules</a></p><p><a href="/go">Go rules</a></p>`).text, /Go rules\]\([^)]*\)$/);
});

test("a rules address that opens some other page stays a link", () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  const calm = "Our club has met every week since the spring of 2004 and welcomes new faces from all over the region. ".repeat(6);
  assert.equal(webPage(sitePage(`<h1>Welcome</h1><p>${calm}</p>`, "Our club"), "https://example.org/rules"), null);
  assert.ok(webPage(sitePage(`<h1>Welcome</h1><p>${LONG}</p>`, "Our club"), "https://example.org/rules"));
});

test("a hostile page ends quickly", () => {
  const { webPage } = load("@/lib/rulebooks/web-page");
  for (const body of ["<div>".repeat(150_000), "<ul><li>".repeat(60_000), "<table><tr><td>".repeat(50_000), "<script>".repeat(200_000), "<a href='#'>x</a>".repeat(100_000), "<".repeat(1_000_000), "<b".repeat(400_000), `<table>${"<tr><td rowspan=9999 colspan=20>x</td></tr>".repeat(20_000)}</table>`, "<ul><li>x".repeat(60_000), "<a b=".repeat(300_000), "#a{".repeat(400_000), "@media{".repeat(400_000), `${"<div>".repeat(240)}${"rules ".repeat(170_000)}`, Array.from({ length: 200 }, (_, i) => `<button role=tab aria-controls=t${i}>Tab ${i}</button>`).join("") + Array.from({ length: 200 }, (_, i) => `<div id=t${i}>`).join("") + "rules ".repeat(170_000)]) {
    const started = performance.now();
    try {
      webPage(sitePage(body + PROSE), "https://example.org/rules");
    } catch (error) {
      assert.equal(error.message, "too_large");
    }
    assert.ok(performance.now() - started < 3000, `${body.slice(0, 12)} (${body.length}) took ${Math.round(performance.now() - started)} ms`);
  }
});

const socketFor = (answer, sent = []) => () => ({
  readable: new Blob([answer]).stream(),
  writable: new WritableStream({ write: (chunk) => void sent.push(Buffer.from(chunk).toString()) }),
  close: async () => {},
});

test("a direct connection reads counted, chunked and open-ended answers, and refuses broken ones", async () => {
  const { directFetch } = load("@/lib/rulebooks/direct");
  const signal = AbortSignal.timeout(5000);
  const ask = async (answer, sent) => directFetch("https://example.org/rules?a=1", { Accept: "*/*", Bad: "x\r\nInjected: 1" }, signal, socketFor(answer, sent));
  const sent = [];
  const counted = await ask("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 5\r\n\r\nrulesEXTRA", sent);
  assert.equal(await counted.text(), "rules");
  assert.equal(counted.headers.get("content-type"), "text/html");
  assert.match(sent.join(""), /^GET \/rules\?a=1 HTTP\/1\.1\r\nHost: example\.org\r\n/);
  assert.doesNotMatch(sent.join(""), /^Injected/m);
  assert.equal(await (await ask("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nrul\r\n2;x=1\r\nes\r\n0\r\n\r\n")).text(), "rules");
  assert.equal(await (await ask("HTTP/1.1 200 OK\r\n\r\nrules")).text(), "rules");
  assert.equal((await ask("HTTP/1.1 302 Found\r\nLocation: /b\r\nContent-Length: 0\r\n\r\n")).headers.get("location"), "/b");
  await assert.rejects(ask("nonsense\r\n\r\n"));
  await assert.rejects(async () => (await ask("HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\nrules")).text());
  await assert.rejects(ask("HTTP/1.1 200 OK\r\nContent-Length: many\r\n\r\nrules").then((answer) => answer.text()));
  // Our time limit ends a page that stalls, and half a page is not a page.
  const stalled = () => {
    let end;
    return { readable: new ReadableStream({ start(c) { end = c; c.enqueue(new TextEncoder().encode("HTTP/1.1 200 OK\r\n\r\nhalf of the rules")); } }), writable: new WritableStream(), close: async () => end.close() };
  };
  const limit = new AbortController();
  setTimeout(() => limit.abort(), 100);
  await assert.rejects(directFetch("https://example.org/", {}, limit.signal, stalled).then((answer) => answer.text()));
  await assert.rejects(directFetch("http://example.org/", {}, signal, socketFor("")));
});

test("a site our domain cannot reach is asked over a connection of our own, and a web page is the same while its text is", async () => {
  let visit = 0;
  const html = () => sitePage(`<h1>Rules</h1><p data-visit="${(visit += 1)}">${LONG}</p>`);
  const direct = [];
  const { readRulebook } = loader(
    { "@/lib/rulebooks/direct": { directFetch: async (url) => (direct.push(url), new Response(html(), { headers: { "content-type": "text/html" } })) } },
    { fetch: async () => new Response(null, { status: 525 }) },
  )("@/lib/rulebooks/read");
  const first = await readRulebook("file:https://example.org/rules");
  assert.equal(first.status, "text");
  eq(direct, ["https://example.org/rules"]);
  eq(await readRulebook("file:https://example.org/rules", first), { status: "same" });
});
