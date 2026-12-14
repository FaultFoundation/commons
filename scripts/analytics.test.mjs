import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Google Analytics: what may be sent (lib/analytics-shared.ts, pure rules) and
// how it is sent (lib/analytics-client.ts, driven here against a fake window
// and a fake Google tag). The fake tag models the behaviours of the real one
// that the sender is built on, each observed against the live tag:
//   - commands queued before the tag loads are worked through when it arrives;
//   - the off switch (`window['ga-disable-<ID>']`) is read when an event is
//     handed over, not when the hit leaves;
//   - `event_callback` is called once the tag has dealt with an event, whether
//     or not it was sent;
//   - a history change, a scroll or a hidden page makes the tag raise an event
//     of its own, with the real address-bar URL, unless the switch is shut.
// It is also deliberately awkward where the real tag's behaviour is not known:
// a command pushed while the tag is working through its queue waits its turn.
// If Google changes one of the observed behaviours these tests still pass and
// the site stops reporting — so a change to the sender is also checked in a
// browser against the real tag (`node scripts/ga-check.mjs`).
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const compiled = new Map();
function compile(name) {
  if (!compiled.has(name)) {
    const source = readFileSync(resolve(root, name.slice(2) + ".ts"), "utf8");
    compiled.set(
      name,
      ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
    );
  }
  return compiled.get(name);
}
/** A module loader whose modules see `globals` (a browser, or nothing). */
function loader(globals = {}) {
  const cache = new Map();
  const load = (name) => {
    if (!name.startsWith("@/")) return require(name);
    if (cache.has(name)) return cache.get(name);
    const module = { exports: {} };
    cache.set(name, module.exports);
    runInNewContext(compile(name), {
      URL,
      URLSearchParams,
      Date,
      console,
      ...globals,
      module,
      exports: module.exports,
      require: load,
    });
    return module.exports;
  };
  return load;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const shared = loader()("@/lib/analytics-shared");

const ID = "G-30LNQEGVTY";
const OTHER = "G-Z2WXL1G9FP";
const HOST = "https://commons.fault.foundation";

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

test("only the four campaign tags are read, each as a short lowercase slug", () => {
  const campaign = shared.campaignFromSearch(
    "?utm_source=Discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50&utm_term=x&next=%2Fjoin%2Ftok%2F",
  );
  assert.deepEqual(plain(campaign), {
    source: "discord",
    medium: "social",
    campaign: "weekly-roundup",
    content: "2026-w50",
  });
  assert.equal(
    shared.pageLocation("/weekly/", campaign),
    `${HOST}/weekly/?utm_source=discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50`,
  );
  assert.equal(shared.pageLocation("/weekly/"), `${HOST}/weekly/`);

  // No usable source: untagged, whatever else is there.
  assert.equal(shared.campaignFromSearch("?utm_medium=social&utm_campaign=x"), null);
  assert.equal(shared.campaignFromSearch("?utm_source=a%20b"), null, "free text is not a slug");
  assert.equal(shared.campaignFromSearch("?utm_source=https%3A%2F%2Fevil.example%2F"), null);
  assert.equal(shared.campaignFromSearch(`?utm_source=${"a".repeat(51)}`), null, "too long");
  assert.equal(shared.campaignFromSearch(""), null);
  assert.equal(shared.campaignFromSearch(null), null);
  // A bad value drops that tag, not the campaign.
  assert.deepEqual(plain(shared.campaignFromSearch("?utm_source=x&utm_campaign=some%20text&utm_medium=social")), {
    source: "x",
    medium: "social",
    campaign: null,
    content: null,
  });
});

test("the tags come out of the address bar and nothing else does", () => {
  assert.equal(shared.stripCampaignParams("?utm_source=discord&utm_medium=social"), "");
  assert.equal(
    shared.stripCampaignParams("?game=overwatch&utm_source=discord&tab=a%20b&UTM_Content=x"),
    "?game=overwatch&tab=a%20b",
    "other parameters are kept byte for byte",
  );
  assert.equal(shared.stripCampaignParams("?game=overwatch"), null, "nothing to strip");
  assert.equal(shared.stripCampaignParams(""), null);
  assert.equal(shared.stripCampaignParams("?utm_source=x&%E0%A4%A=1"), "?%E0%A4%A=1", "a malformed escape is kept");
});

test("a visit's entry: the tag first, then the referring site, else direct", () => {
  const tag = (search) => plain(shared.classifyEntry(shared.campaignFromSearch(search), null));
  assert.deepEqual(tag("?utm_source=discord&utm_medium=social"), { channel: "discord", source: "discord" });
  assert.deepEqual(tag("?utm_source=twitter&utm_medium=social"), { channel: "social", source: "x" });
  assert.deepEqual(tag("?utm_source=bluesky"), { channel: "social", source: "bluesky" });
  assert.deepEqual(tag("?utm_source=somewhere&utm_medium=social"), { channel: "social", source: "somewhere" });
  assert.deepEqual(tag("?utm_source=share&utm_medium=referral"), { channel: "share", source: "share" });
  assert.deepEqual(tag("?utm_source=newsletter&utm_medium=email"), { channel: "email", source: "newsletter" });
  assert.deepEqual(tag("?utm_source=website"), { channel: "website", source: "website" });
  assert.deepEqual(tag("?utm_source=flyer&utm_medium=print"), { channel: "campaign", source: "flyer" });

  const from = (referrer) =>
    plain(shared.classifyEntry(null, shared.referrerHost(referrer, HOST)));
  assert.deepEqual(from("https://t.co/abc"), { channel: "social", source: "x" });
  assert.deepEqual(from("https://l.facebook.com/l.php?u=x"), { channel: "social", source: "facebook" });
  assert.deepEqual(from("https://www.google.com/"), { channel: "search", source: "google" });
  assert.deepEqual(from("https://www.google.co.uk/"), { channel: "search", source: "google" });
  assert.deepEqual(from("https://duckduckgo.com/"), { channel: "search", source: "duckduckgo" });
  assert.deepEqual(from("https://mail.google.com/mail/u/0/"), { channel: "email", source: "gmail" });
  assert.deepEqual(from("https://docs.google.com/document/d/x"), { channel: "referral", source: "docs.google.com" });
  assert.deepEqual(from("https://fault.foundation/programs/"), { channel: "website", source: "fault.foundation" });
  assert.deepEqual(from("https://www.fault.foundation/"), { channel: "website", source: "fault.foundation" });
  assert.deepEqual(from("https://www.example.org/post"), { channel: "referral", source: "example.org" });
  assert.deepEqual(from("android-app://com.discord/"), { channel: "discord", source: "discord" });
  assert.deepEqual(from(""), { channel: "direct", source: "direct" });
  // A sign-in or checkout the visitor is coming BACK from is not a source.
  for (const back of ["https://discord.com/oauth2/authorize", "https://eu.battle.net/login", "https://givebutter.com/x"]) {
    assert.deepEqual(from(back), { channel: "direct", source: "direct" }, back);
  }
  // Our own pages are never a source, and only a host is ever read.
  assert.equal(shared.referrerHost(`${HOST}/join/secret-token/`, HOST), null);
  assert.equal(shared.referrerHost("https://Example.org/a/b?c=d", HOST), "example.org");
  assert.equal(shared.referrerHost("not a url", HOST), null);
  assert.equal(shared.referrerHost("ftp://example.org/", HOST), null);
  // What a landing reports as its referrer: an outside origin, or nothing.
  assert.equal(shared.landingReferrer("https://www.google.com/search?q=private+words", HOST), "https://www.google.com/");
  assert.equal(shared.landingReferrer(`${HOST}/join/secret-token/`, HOST), null);
  assert.equal(shared.landingReferrer("https://discord.com/oauth2/authorize?client_id=1", HOST), null);
  assert.equal(shared.landingReferrer("android-app://com.discord/", HOST), null);
  assert.equal(shared.landingReferrer("", HOST), null);
  // The tag wins over the referrer.
  assert.deepEqual(
    plain(shared.classifyEntry(shared.campaignFromSearch("?utm_source=discord"), "www.google.com")),
    { channel: "discord", source: "discord" },
  );
});

test("an entry is remembered for a visit, not for good", () => {
  const now = 1_800_000_000_000;
  const direct = { channel: "direct", source: "direct" };
  const stored = { channel: "discord", source: "discord", at: now - 10 * 60_000 };
  assert.deepEqual(plain(shared.resolveEntry(direct, stored, now)), { channel: "discord", source: "discord" });
  assert.deepEqual(
    plain(shared.resolveEntry(direct, { ...stored, at: now - shared.ENTRY_TTL_MS }, now)),
    direct,
    "expired",
  );
  assert.deepEqual(plain(shared.resolveEntry(direct, { ...stored, at: now + 60_000 }, now)), direct, "from the future");
  assert.deepEqual(plain(shared.resolveEntry(direct, null, now)), direct);
  assert.deepEqual(
    plain(shared.resolveEntry({ channel: "search", source: "google" }, stored, now)),
    { channel: "search", source: "google" },
    "a load that names a source starts a new entry",
  );

  assert.deepEqual(plain(shared.parseStoredEntry(JSON.stringify(stored))), stored);
  for (const junk of [
    null,
    "",
    "{",
    "[]",
    JSON.stringify({ channel: "nope", source: "x", at: 1 }),
    JSON.stringify({ channel: "discord", source: "a b", at: 1 }),
    JSON.stringify({ channel: "discord", source: "https://commons.fault.foundation/join/tok/", at: 1 }),
    JSON.stringify({ channel: "discord", source: "discord", at: "1" }),
  ]) {
    assert.equal(shared.parseStoredEntry(junk), null, String(junk));
  }
});

test("event parameters are one line, cut to length, and never empty", () => {
  assert.equal(shared.eventText("  Winter \n Clash\t2026 "), "Winter Clash 2026");
  assert.equal(Array.from(shared.eventText("é".repeat(150))).length, 100);
  assert.equal(shared.eventText(`${"a".repeat(99)}😀😀`), `${"a".repeat(99)}😀`, "cut on a whole character");
  assert.deepEqual(
    plain(shared.eventParams({ a: " x ", b: "", c: null, d: undefined, e: 3, f: Number.NaN, g: "  " })),
    { a: "x", e: 3 },
  );
});

test("the week a roundup link names", () => {
  assert.equal(shared.weekIdFromHash("#2026-w50"), "2026-w50");
  assert.equal(shared.weekIdFromHash("2026-w50"), "2026-w50");
  for (const hash of ["", "#", "#2026-w5", "#2026-W50", "#2026-w50-body", "#secret", null]) {
    assert.equal(shared.weekIdFromHash(hash), null, String(hash));
  }
  const campaign = shared.campaignFromSearch("?utm_source=x&utm_content=2026-w49");
  assert.equal(shared.arrivalWeek("#2026-w50", campaign), "2026-w50", "the fragment wins");
  assert.equal(shared.arrivalWeek("", campaign), "2026-w49");
  assert.equal(shared.arrivalWeek("#nope", shared.campaignFromSearch("?utm_source=x&utm_content=bio")), "latest");
  assert.equal(shared.arrivalWeek("", null), "latest");
});

test("a tournament is named the same way in every event", () => {
  assert.equal(shared.tournamentPlatform("startgg:956899:g44087"), "startgg");
  assert.equal(shared.tournamentPlatform("faceit:b19af459"), "faceit");
  assert.equal(shared.tournamentPlatform("123456"), "commons");
  assert.deepEqual(
    plain(
      shared.eventParams(
        shared.tournamentParams({ id: "startgg:1:g2", name: "Winter Clash", game: "Overwatch", organizer: null }),
      ),
    ),
    { tournament_id: "startgg:1:g2", tournament_name: "Winter Clash", game: "Overwatch", platform: "startgg" },
  );
});

test("an outbound click reports a site and a kind, never a URL", () => {
  const out = (href, hint) => plain(shared.outboundLink(href, HOST, hint));
  assert.deepEqual(out("https://www.start.gg/tournament/winter-clash/event/x?utm=1"), {
    domain: "start.gg",
    kind: "provider",
  });
  assert.deepEqual(out("https://www.faceit.com/en/championship/abc", "match"), { domain: "faceit.com", kind: "match" });
  assert.deepEqual(out("https://twitch.tv/someone", "stream"), { domain: "twitch.tv", kind: "stream" });
  assert.deepEqual(out("https://discord.gg/abc123"), { domain: "discord.gg", kind: "other" });
  assert.deepEqual(out("https://discord.gg/abc123", "made-up"), { domain: "discord.gg", kind: "other" });
  assert.equal(shared.outboundLink("mailto:someone@example.org", HOST), null, "an address is never sent");
  assert.equal(shared.outboundLink(`${HOST}/tournaments/`, HOST), null, "a page of ours is a page view");
  assert.equal(shared.outboundLink("/teams/", HOST), null);
  assert.equal(shared.outboundLink("javascript:alert(1)", HOST), null);
  for (const value of Object.values(out("https://user:pass@www.start.gg:8443/a/b?c=d#e"))) {
    assert.doesNotMatch(value, /[/:?#@]/);
  }
});

test("one document load: the source, and whether it is a link that was followed", () => {
  const now = 1_800_000_000_000;
  const live = { channel: "search", source: "google", at: now - 5 * 60_000 };
  const read = (referrer, stored = null, search = "") =>
    plain(
      shared.readLanding({
        campaign: shared.campaignFromSearch(search),
        referrer,
        pageOrigin: HOST,
        stored,
        now,
      }),
    );
  const discord = { channel: "discord", source: "discord" };
  const direct = { channel: "direct", source: "direct" };
  const google = { channel: "search", source: "google" };

  // Followed from outside, or typed.
  assert.deepEqual(read(""), { entry: direct, referrer: null, followed: true });
  assert.deepEqual(read("https://www.google.com/search?q=x"), {
    entry: google,
    referrer: "https://www.google.com/",
    followed: true,
  });
  assert.deepEqual(read("", live), { entry: google, referrer: null, followed: true }, "a typed address continues the visit");
  // A tagged link is a link whatever the referrer says.
  assert.deepEqual(read(`${HOST}/login/`, live, "?utm_source=discord"), { entry: discord, referrer: null, followed: true });

  // A step inside a visit: our own page (a new tab, the way back from
  // /login/). It keeps the visit's source and is never an arrival.
  for (const inside of [`${HOST}/login/?next=%2Fweekly%2F`, `${HOST}/tournaments/`]) {
    assert.deepEqual(read(inside, live), { entry: google, referrer: null, followed: false }, inside);
    assert.deepEqual(read(inside), { entry: direct, referrer: null, followed: false }, inside);
  }

  // Somewhere a visitor comes back from — a sign-in provider, the organizer's
  // page a tournament linked out to, the Discord app. With a visit under way
  // it is the way back; with none (or a stale one) it is a link from there.
  const stale = { ...live, at: now - shared.ENTRY_TTL_MS };
  for (const back of ["https://discord.com/oauth2/authorize", "https://eu.battle.net/login", "https://www.start.gg/tournament/x"]) {
    assert.deepEqual(read(back, live), { entry: google, referrer: null, followed: false }, back);
    assert.deepEqual(read(back), { entry: direct, referrer: null, followed: true }, back);
    assert.deepEqual(read(back, stale), { entry: direct, referrer: null, followed: true }, back);
  }
  assert.deepEqual(read("android-app://com.discord/", live), { entry: google, referrer: null, followed: false });
  assert.deepEqual(read("android-app://com.discord/"), { entry: discord, referrer: null, followed: true });
  assert.deepEqual(read("android-app://com.discord/", stale), { entry: discord, referrer: null, followed: true });
  // Other apps only ever open links.
  assert.deepEqual(read("android-app://com.twitter.android/", live), {
    entry: { channel: "social", source: "x" },
    referrer: null,
    followed: true,
  });
});

// ---------------------------------------------------------------------------
// The sender, against a fake window and a fake Google tag
// ---------------------------------------------------------------------------

/**
 * A browser: just what lib/analytics-client.ts touches.
 *
 * `tag.load()` is the moment gtag.js arrives and works through its queue.
 * `go(path)` is a client-side navigation as Next performs one: the address
 * changes first — which is when the tag raises its own page view, with the
 * real URL, if the switch is open — and the page reports afterwards.
 * `runTimers()` lets everything scheduled with `setTimeout` run.
 */
function browser({
  url = `${HOST}/weekly/`,
  referrer = "",
  dnt = null,
  navType = "navigate",
  stored = null,
  storage = "ok",
  /** Whether the tag calls `event_callback`. */
  reports = true,
} = {}) {
  const at = new URL(url);
  const location = {
    hostname: at.hostname,
    origin: at.origin,
    pathname: at.pathname,
    search: at.search,
    hash: at.hash,
  };
  const address = () => `${location.origin}${location.pathname}${location.search}${location.hash}`;
  const timers = [];
  const listeners = [];
  const scripts = [];
  const store = new Map();
  if (stored) store.set("ff-ga-entry", JSON.stringify(stored));
  const document = {
    referrer,
    visibilityState: "visible",
    createElement: () => ({}),
    head: { appendChild: (el) => scripts.push(el) },
  };
  const window = {
    location,
    setTimeout: (fn) => timers.push(fn),
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture: Boolean(capture) }),
    removeEventListener(type, fn, capture) {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === Boolean(capture));
      if (i !== -1) listeners.splice(i, 1);
    },
    history: {
      replaceState(_state, _title, next) {
        const to = new URL(next, location.origin);
        Object.assign(location, { pathname: to.pathname, search: to.search, hash: to.hash });
      },
    },
  };
  Object.defineProperty(window, "localStorage", {
    get() {
      if (storage === "blocked") throw new Error("SecurityError");
      return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
    },
  });
  const navigator = dnt == null ? {} : { doNotTrack: dnt };
  const performance = { getEntriesByType: () => [{ type: navType }] };
  const client = loader({ window, document, navigator, performance })("@/lib/analytics-client");

  const sent = [];
  const commands = [];
  const pinned = {};
  const queue = [];
  let draining = false;
  const closed = () => window[`ga-disable-${ID}`] === true;
  function handle(args) {
    const [command, a, b] = Array.from(args);
    commands.push(plain([command, a, typeof b === "object" ? { ...b, event_callback: undefined } : b]));
    if (command === "set" && a && typeof a === "object") Object.assign(pinned, a);
    if (command !== "event") return;
    const { event_callback: callback, ...params } = b ?? {};
    if (!closed()) {
      sent.push({ name: a, ...plain(params) });
      listen();
    }
    // Reported from inside the queue: the least convenient moment.
    if (callback && reports) callback();
  }
  /** The tag's own listeners for a page being hidden or left. Registered
      with its first hit — after the sender is ready, the awkward order. */
  let listening = false;
  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener("pagehide", () => tag.auto("user_engagement"));
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") tag.auto("user_engagement");
    });
  }
  function drain() {
    if (draining) return; // a command pushed from inside one waits its turn
    draining = true;
    while (queue.length) handle(queue.shift());
    draining = false;
  }
  const tag = {
    loaded: false,
    load() {
      tag.loaded = true;
      queue.push(...window.dataLayer.splice(0));
      window.dataLayer.push = (args) => {
        queue.push(args);
        drain();
        return 0;
      };
      drain();
      scripts[0].onload?.();
    },
    /** An event the tag raises by itself. Enhanced measurement's carry the
        real address; engagement time carries the pinned page. */
    auto(name) {
      if (!tag.loaded || closed()) return;
      const location = name === "user_engagement" ? pinned.page_location : address();
      sent.push({ name, auto: true, page_location: location });
    },
  };

  return {
    client,
    window,
    document,
    location,
    scripts,
    sent,
    commands,
    tag,
    store,
    closed,
    names: () => sent.map((hit) => hit.name),
    /** What the tag raised by itself and got out. */
    leaked: () => sent.filter((hit) => hit.auto && hit.name !== "user_engagement"),
    go(path) {
      const to = new URL(path, location.origin);
      Object.assign(location, { pathname: to.pathname, search: to.search, hash: to.hash });
      tag.auto("page_view");
      client.pageView(to.pathname);
    },
    runTimers() {
      for (let round = 0; round < 10 && timers.length; round++) {
        for (const fn of timers.splice(0)) fn();
      }
    },
    /** The tag arrives, drains its queue, and the sender's own turn runs. */
    start() {
      tag.load();
      this.runTimers();
    },
    /** As Chrome dispatches an event on the window: in the order the
        listeners were added, and none added (or re-added) during it. */
    dispatch(type) {
      const event = { type };
      for (const l of listeners.filter((l) => l.type === type)) {
        if (listeners.includes(l)) l.fn(event);
      }
    },
  };
}

/** The page fields every event carries. */
const on = (path, title, referrer = `${HOST}/`) => ({
  page_location: `${HOST}${path}`,
  page_title: title,
  page_referrer: referrer,
});
const from = (channel, source = channel) => ({ entry_channel: channel, entry_source: source });

test("nothing loads off the production host, with Do Not Track, or on a member page", () => {
  for (const options of [
    { url: "http://localhost:3000/weekly/" },
    { url: "https://commons.example.workers.dev/weekly/" },
    { dnt: "1" },
    { dnt: "yes" },
    { url: `${HOST}/home/` },
    { url: `${HOST}/join/secret-token/?utm_source=discord` },
    { url: `${HOST}/f/abcdefghij/` },
    { url: `${HOST}/login/?next=%2Fjoin%2Fsecret-token%2F` },
  ]) {
    const b = browser(options);
    b.client.pageView(b.location.pathname);
    b.client.trackEvent("tournament_click", { tournament_id: "1" });
    assert.equal(b.scripts.length, 0, JSON.stringify(options));
    assert.equal(b.window.gtag, undefined, JSON.stringify(options));
    assert.equal(b.window.dataLayer, undefined, JSON.stringify(options));
  }
  // Do Not Track "0" is not a request, and a public `next` is not private.
  const allowed = browser({ url: `${HOST}/login/?next=%2Ftournaments%2F`, dnt: "0" });
  allowed.client.pageView("/login/");
  assert.equal(allowed.scripts.length, 1);
});

test("the tags leave the address bar for a visitor who is not measured, too", () => {
  // Do Not Track, another host, a page that isn't measured: nothing is sent,
  // but the URL they might copy and pass on is still cleaned.
  for (const options of [
    { url: `${HOST}/weekly/?utm_source=discord&utm_medium=social&game=overwatch#2026-w50`, dnt: "1" },
    { url: "http://localhost:3999/weekly/?utm_source=discord&utm_medium=social&game=overwatch#2026-w50" },
    { url: `${HOST}/home/?utm_source=discord&game=overwatch#2026-w50` },
  ]) {
    const b = browser(options);
    b.client.pageView(b.location.pathname);
    b.runTimers();
    assert.equal(`${b.location.search}${b.location.hash}`, "?game=overwatch#2026-w50", JSON.stringify(options));
    assert.equal(b.scripts.length, 0, JSON.stringify(options));
  }
});

test("a tagged landing on the roundup: one page view with the tags, one arrival", () => {
  const b = browser({
    url: `${HOST}/weekly/?utm_source=Discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50&game=overwatch#2026-w50`,
  });
  b.client.pageView("/weekly/");

  // The tag is requested for the Commons' own data stream. Both switches are
  // shut before it exists: the marketing site's stream for good, ours until
  // an event of our own is handed over.
  assert.equal(b.scripts.length, 1);
  assert.equal(b.scripts[0].src, `https://www.googletagmanager.com/gtag/js?id=${ID}`);
  assert.equal(b.window[`ga-disable-${OTHER}`], true);
  assert.equal(b.closed(), true);

  // The tag arrives and works through its queue: nothing of ours is in it but
  // the marker that tells us it has caught up, and that is dropped.
  assert.equal(b.location.search.includes("utm_"), true, "the tags are still in the bar: Next hasn't taken over history yet");
  b.tag.load();
  assert.deepEqual(b.sent, []);
  assert.equal(b.closed(), true);

  // Our turn: the tags leave the address bar (the filter and the fragment
  // stay), and what was waiting is sent in order.
  b.runTimers();
  assert.equal(`${b.location.pathname}${b.location.search}${b.location.hash}`, "/weekly/?game=overwatch#2026-w50");
  const tagged = `${HOST}/weekly/?utm_source=discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50`;
  assert.deepEqual(b.sent, [
    { name: "page_view", ...on("/weekly/", "Weekly Roundup"), page_location: tagged, ...from("discord") },
    { name: "roundup_arrival", ...on("/weekly/", "Weekly Roundup"), week_id: "2026-w50", ...from("discord") },
  ]);
  assert.deepEqual(b.commands.find(([command]) => command === "config"), ["config", ID, { send_page_view: false }]);
  assert.equal(b.commands.filter(([command]) => command === "config").length, 1, "one destination is configured");
  assert.equal(JSON.parse(b.store.get("ff-ga-entry")).channel, "discord");

  // The switch is shut again: what the tag would send by itself is dropped.
  assert.equal(b.closed(), true);
  b.tag.auto("page_view");
  b.tag.auto("scroll");
  b.tag.auto("form_start");
  assert.deepEqual(b.names(), ["page_view", "roundup_arrival"]);
});

test("each event opens the switch for itself and shuts it behind it", () => {
  const b = browser();
  b.client.pageView("/weekly/");
  b.start();
  b.client.trackEvent("tournament_click", {
    tournament_id: "startgg:1:g2",
    tournament_name: "Winter  Clash",
    organizer: "",
    link_position: 3,
  });
  assert.equal(b.closed(), true);
  assert.deepEqual(b.sent.at(-1), {
    name: "tournament_click",
    ...on("/weekly/", "Weekly Roundup"),
    tournament_id: "startgg:1:g2",
    tournament_name: "Winter Clash",
    link_position: 3,
    ...from("direct"),
  });
  assert.equal(b.window[`ga-disable-${OTHER}`], true);
});

test("navigating: the next public page is a page view; a member page is silence", () => {
  const b = browser({ url: `${HOST}/tournaments/?game=overwatch`, referrer: "https://www.google.com/search?q=private+words" });
  b.client.pageView("/tournaments/");
  b.start();
  assert.deepEqual(b.sent, [
    { name: "page_view", ...on("/tournaments/", "Tournaments", "https://www.google.com/"), ...from("search", "google") },
  ]);

  // On to the roundup inside the site: a page view, but not an arrival.
  b.go("/weekly/#2026-w49");
  assert.deepEqual(b.sent.at(-1), {
    name: "page_view",
    ...on("/weekly/", "Weekly Roundup", `${HOST}/tournaments/`),
    ...from("search", "google"),
  });
  assert.deepEqual(b.names(), ["page_view", "page_view"]);
  b.client.pageView("/weekly/"); // a re-render
  assert.equal(b.sent.length, 2);

  // A member page (here an invite link): nothing, by any route.
  b.go("/join/secret-token-123/?x=1");
  b.client.trackEvent("tournament_click", { tournament_id: "1" });
  b.tag.auto("scroll");
  b.dispatch("pagehide");
  b.runTimers();
  assert.equal(b.sent.length, 2);
  assert.equal(b.closed(), true);

  // Back on a public page: its referrer is our root, never the page before.
  b.go("/login/");
  assert.deepEqual(b.sent.at(-1), { name: "page_view", ...on("/login/", "Sign in"), ...from("search", "google") });
  // The tag's own page view, raised at each change of address, never got out.
  assert.deepEqual(b.leaked(), []);
  for (const hit of b.sent) assert.doesNotMatch(JSON.stringify(hit), /secret-token|\?x=1|game=overwatch|private/);
});

test("time on a public page is reported as it is hidden, and only that", () => {
  const b = browser();
  b.client.pageView("/weekly/");
  b.start();
  b.dispatch("pagehide");
  assert.deepEqual(b.sent.at(-1), { name: "user_engagement", auto: true, page_location: `${HOST}/weekly/` });
  // Shut again before the event is over — not on a timer, which a hidden tab
  // holds back while a navigation still in flight lands.
  assert.equal(b.closed(), true);

  b.document.visibilityState = "hidden";
  b.dispatch("visibilitychange");
  assert.equal(b.sent.filter((hit) => hit.name === "user_engagement").length, 2);
  assert.equal(b.closed(), true);
  b.go("/teams/abc123/"); // lands while the tab is hidden, timers not yet run
  assert.deepEqual(b.leaked(), []);

  // Becoming visible opens nothing.
  b.go("/weekly/");
  const count = b.sent.length;
  b.document.visibilityState = "visible";
  b.dispatch("visibilitychange");
  b.tag.auto("scroll");
  assert.equal(b.sent.length, count);

  // The address has moved on to a member page and the page hasn't reported
  // yet: the time is not reported from there.
  Object.assign(b.location, { pathname: "/home/" });
  b.dispatch("pagehide");
  assert.equal(b.sent.length, count);
  assert.equal(b.closed(), true);
});

test("an event raised before its page's view waits for it; another page's is dropped", () => {
  const path = "/tournaments/winter-clash-overwatch-startgg_1_g2/";
  const b = browser({ url: `${HOST}${path}` });
  // A page's mount effect runs ahead of the root layout's.
  b.client.trackEvent("tournament_view", { tournament_id: "startgg:1:g2" });
  assert.equal(b.scripts.length, 0, "an event alone doesn't load the tag");
  b.client.pageView(path);
  b.start();
  assert.deepEqual(b.names(), ["page_view", "tournament_view"]);
  assert.equal(b.sent[1].page_location, `${HOST}${path}`);

  // Queued on one page, then the visitor is on another before it reports.
  Object.assign(b.location, { pathname: "/weekly/" });
  b.client.trackEvent("roundup_more_click", { link_kind: "more" });
  b.go("/tournaments/");
  assert.deepEqual(b.names(), ["page_view", "tournament_view", "page_view"]);
});

test("what happens while the tag loads is sent once it is ready, each event naming its own page", () => {
  const path = "/tournaments/winter-clash-overwatch-startgg_1_g2/";
  const b = browser({ url: `${HOST}${path}` });
  b.client.pageView(path);
  b.client.trackEvent("tournament_view", { tournament_id: "startgg:1:g2" });
  b.go("/weekly/");
  assert.deepEqual(b.sent, []);
  b.start();
  assert.deepEqual(b.sent, [
    { name: "page_view", ...on(path, "Tournament"), ...from("direct") },
    { name: "tournament_view", ...on(path, "Tournament"), tournament_id: "startgg:1:g2", ...from("direct") },
    { name: "page_view", ...on("/weekly/", "Weekly Roundup", `${HOST}${path}`), ...from("direct") },
  ]);
  assert.equal(b.closed(), true);
});

test("a reload, the back button or the way back from a sign-in is a page view, not another arrival", () => {
  for (const navType of ["reload", "back_forward"]) {
    const b = browser({ url: `${HOST}/weekly/#2026-w50`, navType });
    b.client.pageView("/weekly/");
    b.start();
    assert.deepEqual(b.names(), ["page_view"], navType);
  }
  const untagged = browser({ url: `${HOST}/weekly/` });
  untagged.client.pageView("/weekly/");
  untagged.start();
  assert.deepEqual(untagged.sent.at(-1), {
    name: "roundup_arrival",
    ...on("/weekly/", "Weekly Roundup"),
    week_id: "latest",
    ...from("direct"),
  });

  // One click on a Discord post, then "Sign in" from the roundup: a full
  // navigation to /login/ and a new document back on /weekly/. Still one click.
  const visit = { channel: "discord", source: "discord", at: Date.now() - 60_000 };
  for (const referrer of [
    `${HOST}/login/?next=%2Fweekly%2F`,
    "https://discord.com/oauth2/authorize?client_id=1",
    "android-app://com.discord/",
    `${HOST}/tournaments/`, // the rail's tab opened in a new tab
  ]) {
    const back = browser({ url: `${HOST}/weekly/`, referrer, stored: visit });
    back.client.pageView("/weekly/");
    back.start();
    assert.deepEqual(back.names(), ["page_view"], referrer);
    assert.equal(back.sent[0].entry_channel, "discord", referrer);
    assert.equal(back.sent[0].page_referrer, `${HOST}/`, referrer);
  }
  // With no visit under way, the Discord app is a link tapped in Discord.
  const tapped = browser({ url: `${HOST}/weekly/#2026-w50`, referrer: "android-app://com.discord/" });
  tapped.client.pageView("/weekly/");
  tapped.start();
  assert.deepEqual(tapped.names(), ["page_view", "roundup_arrival"]);
  assert.equal(tapped.sent[1].entry_channel, "discord");
});

test("the entry carries across page loads of one visit", () => {
  const recent = { channel: "discord", source: "discord", at: Date.now() - 5 * 60_000 };
  // A tournament opened in a new tab, or the page after a sign-in round trip.
  const next = browser({ url: `${HOST}/tournaments/`, stored: recent, referrer: "https://discord.com/oauth2/authorize" });
  next.client.pageView("/tournaments/");
  next.start();
  assert.equal(next.sent[0].entry_channel, "discord");
  assert.equal(next.sent[0].page_referrer, `${HOST}/`, "a sign-in provider is not a referrer");

  const stale = browser({ url: `${HOST}/tournaments/`, stored: { ...recent, at: Date.now() - 31 * 60_000 } });
  stale.client.pageView("/tournaments/");
  stale.start();
  assert.equal(stale.sent[0].entry_channel, "direct");

  // A new source replaces the remembered one.
  const fresh = browser({ url: `${HOST}/tournaments/`, stored: recent, referrer: "https://t.co/x" });
  fresh.client.pageView("/tournaments/");
  assert.equal(JSON.parse(fresh.store.get("ff-ga-entry")).source, "x");

  // Storage blocked: the entry lasts for the document, and nothing throws.
  const blocked = browser({ url: `${HOST}/weekly/?utm_source=bluesky&utm_medium=social`, storage: "blocked" });
  blocked.client.pageView("/weekly/");
  blocked.start();
  blocked.go("/tournaments/");
  assert.equal(blocked.sent.at(-1).entry_source, "bluesky");
});

test("leaving for a member page before the tag arrives sends nothing", () => {
  const b = browser({ url: `${HOST}/weekly/?utm_source=discord` });
  b.client.pageView("/weekly/");
  b.go("/home/");
  b.start();
  assert.deepEqual(b.sent, []);
  assert.equal(b.closed(), true);
  // The visit goes on: the next public page is measured, without the tags the
  // first page never reported.
  b.go("/tournaments/");
  assert.deepEqual(b.sent, [{ name: "page_view", ...on("/tournaments/", "Tournaments"), ...from("discord") }]);
  assert.deepEqual(b.leaked(), []);
});

test("the switch is never open while the tag loads, drains or fails to report back", () => {
  // The tag is live but hasn't said so: a click straight through to a member
  // page raises the tag's own page view, and it is dropped.
  const quiet = browser({ reports: false });
  quiet.client.pageView("/weekly/");
  assert.equal(quiet.closed(), true);
  quiet.tag.load();
  quiet.tag.auto("scroll");
  quiet.go("/home/");
  assert.deepEqual(quiet.sent, []);
  // It never reports back: after a wait the sender carries on regardless, and
  // the next public page is measured.
  quiet.runTimers();
  assert.deepEqual(quiet.sent, []);
  quiet.go("/tournaments/");
  assert.deepEqual(quiet.names(), ["page_view"]);
  assert.deepEqual(quiet.leaked(), []);
  assert.equal(quiet.closed(), true);

  // The tag never loads at all (a blocker): nothing, and no error.
  const blocked = browser();
  blocked.client.pageView("/weekly/");
  blocked.client.trackEvent("roundup_more_click", { link_kind: "more" });
  blocked.runTimers();
  blocked.go("/tournaments/");
  blocked.dispatch("pagehide");
  assert.deepEqual(blocked.sent, []);
  assert.equal(blocked.closed(), true);
});

test("a link reports a plain click and a middle click, not a right click", () => {
  const b = browser();
  let clicks = 0;
  const handlers = b.client.onLinkClick(() => {
    clicks += 1;
  });
  handlers.onClick();
  handlers.onAuxClick({ button: 1 });
  handlers.onAuxClick({ button: 2 });
  assert.equal(clicks, 2);
});
