// A browser check of what the site sends Google Analytics, against the REAL
// Google tag — the half scripts/analytics.test.mjs can only fake.
//
//   npm run dev                      # in another terminal
//   node scripts/ga-check.mjs [port] # default 3000; CHROME=/path/to/chrome to override
//
// Nothing reaches Analytics: every request to Google's collection endpoints is
// read over the DevTools protocol and then failed. Headless Chrome is pointed
// at the local server under the production hostname (the sender only runs
// there), so the real tag loads and the real sender drives it.
//
// It checks two things:
//   1. The tag still behaves the way lib/analytics-client.ts is built on: the
//      off switch is read when an event is handed over; an event queued while
//      it is shut is dropped but its `event_callback` still reports back; the
//      first event sent after that starts the session; and a history change or
//      a scroll while the switch is shut sends nothing. These are observed
//      behaviours, not documented ones — if Google changes one, the unit tests
//      still pass and the site quietly stops reporting.
//   2. A visit across public and private pages sends only our own events, each
//      naming an allowlisted page — no automatic page view, nothing to the
//      marketing site's data stream, no private URL anywhere in any request.
//
// No dependencies: Node 22's global WebSocket and fetch speak the protocol.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOST = "commons.fault.foundation";
const PRIMARY = "G-30LNQEGVTY";
const PORT = Number(process.argv[2] ?? 3000);
const SITE = `http://${HOST}:${PORT}`;
const CHROME =
  process.env.CHROME ??
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].find((path) => existsSync(path));
if (!CHROME) {
  console.error("No Chrome found: set CHROME=/path/to/chrome");
  process.exit(2);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const profile = mkdtempSync(join(tmpdir(), "ga-check-"));
const debugPort = 9400 + (process.pid % 400);
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    `--host-resolver-rules=MAP ${HOST} 127.0.0.1`,
    "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable",
    "--no-first-run",
    "about:blank",
  ],
  { stdio: "ignore" },
);
process.on("exit", () => {
  try {
    chrome.kill("SIGKILL");
  } catch {}
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {}
});

async function pageSocket() {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      const page = targets.find((target) => target.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}
const ws = new WebSocket(await pageSocket());
await new Promise((done, fail) => {
  ws.addEventListener("open", done, { once: true });
  ws.addEventListener("error", fail, { once: true });
});

let nextId = 0;
const replies = new Map();
/** Every event Google would have received, in order. */
let hits = [];
/** Every request to a Google collection endpoint, whatever it is: URL and body. */
let requests = [];
const BLOCKED = "G-Z2WXL1G9FP";
function send(method, params = {}) {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((done, fail) => replies.set(id, { done, fail, method }));
}
ws.addEventListener("message", ({ data }) => {
  const message = JSON.parse(data);
  if (message.id && replies.has(message.id)) {
    const { done, fail, method } = replies.get(message.id);
    replies.delete(message.id);
    if (message.error) fail(new Error(`${method}: ${message.error.message}`));
    else done(message.result);
    return;
  }
  if (message.method !== "Fetch.requestPaused") return;
  const { requestId, request } = message.params;
  if (/gtag\/js/.test(request.url)) {
    send("Fetch.continueRequest", { requestId }).catch(() => {});
    return;
  }
  requests.push({ url: request.url, body: request.postData ?? "" });
  // The tag retries a failed hit on a second endpoint: count the first only.
  const url = new URL(request.url);
  if (url.host.endsWith("google-analytics.com")) {
    const common = Object.fromEntries(url.searchParams);
    // A batch carries one event per line of the body.
    for (const line of request.postData ? request.postData.split(/\r?\n/).filter(Boolean) : [""]) {
      hits.push({ ...common, ...Object.fromEntries(new URLSearchParams(line)) });
    }
  }
  send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
});

await send("Page.enable");
await send("Runtime.enable");
// The tag only counts time on a page that has focus, which a headless one
// otherwise doesn't.
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
await send("Fetch.enable", {
  patterns: ["*google-analytics.com*", "*analytics.google.com*", "*doubleclick.net*", "*google.com/g/*", "*google.com/ccm/*", "*google.com/pagead/*"].map(
    (urlPattern) => ({ urlPattern }),
  ),
});

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}
async function open(url) {
  await send("Page.navigate", { url });
  for (let i = 0; i < 100; i++) {
    await sleep(300);
    if (await evaluate(`document.readyState === "complete" && !!document.querySelector(".ff-dash")`).catch(() => false)) break;
  }
  await sleep(2000);
}
/** The tag batches hits for up to five seconds. */
const settle = () => sleep(6500);

let failures = 0;
function check(ok, label, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label}${ok || !detail ? "" : `\n          ${detail}`}`);
}
const named = (name) => hits.filter((hit) => hit.en === name);

// ---------------------------------------------------------------------------
// 1. The tag, on a host the site's own sender ignores
// ---------------------------------------------------------------------------
console.log("\nThe Google tag behaves the way the sender is built on");
hits = [];
requests = [];
await open(`http://localhost:${PORT}/weekly/`);
check((await evaluate(`typeof window.gtag`)) === "undefined", "the site loads no tag off the production host");
// What the sender does as it boots: the switch shut before the tag exists, one
// marker event queued behind the configuration, and a page view handed over
// in a task of its own once the marker's callback says the tag has caught up.
await evaluate(`(() => {
  const FLAG = "ga-disable-${PRIMARY}";
  const page = { page_location: "https://${HOST}/weekly/?utm_source=discord&utm_medium=social", page_title: "Weekly Roundup", page_referrer: "https://${HOST}/" };
  window.__probe = { loaded: false, callbacks: 0, shutAtCallback: null };
  window["ga-disable-${BLOCKED}"] = true;
  window[FLAG] = true;
  window.dataLayer = [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  gtag("js", new Date());
  gtag("config", "${PRIMARY}", { send_page_view: false });
  gtag("set", page);
  gtag("event", "probe_marker", {
    event_callback: () => {
      window.__probe.callbacks += 1;
      window.__probe.shutAtCallback = window[FLAG] === true;
      setTimeout(() => {
        window[FLAG] = false;
        gtag("event", "page_view", page);
        window[FLAG] = true;
      }, 0);
    },
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=${PRIMARY}";
  script.onload = () => { window.__probe.loaded = true; };
  document.head.appendChild(script);
  // While the tag loads and drains: the things it reports by itself.
  history.pushState(null, "", "/weekly/?private=0");
  window.scrollTo(0, document.body.scrollHeight);
})()`);
await settle();
check(await evaluate(`window.__probe.loaded`), "the tag loaded (if not: no network, or the tag is blocked here)");
check(named("probe_marker").length === 0, "an event queued while the switch is shut is dropped");
check(
  (await evaluate(`window.__probe.callbacks`)) === 1 && (await evaluate(`window.__probe.shutAtCallback`)) === true,
  "its event_callback reports back all the same, once",
);
check(named("page_view").length === 1, "an event handed over a task later, with the switch opened for it, is sent", JSON.stringify(hits.map((hit) => hit.en)));
check(
  named("page_view")[0]?.dl === `https://${HOST}/weekly/?utm_source=discord&utm_medium=social`,
  "it carries the location it was given, campaign tags included, not the address bar",
  named("page_view")[0]?.dl,
);
check(
  named("page_view")[0]?._ss === "1",
  "it starts the session, though the tag was shut while it loaded",
  JSON.stringify(Object.fromEntries(Object.entries(named("page_view")[0] ?? {}).filter(([key]) => /^_|^s(id|ct|eg)$/.test(key)))),
);
check(
  hits.every((hit) => hit.en === "page_view"),
  "nothing else was sent while the tag loaded: no history change, no scroll",
  JSON.stringify(hits.map((hit) => [hit.en, hit.dl])),
);

hits = [];
await evaluate(`(() => {
  const FLAG = "ga-disable-${PRIMARY}";
  gtag("event", "probe_while_shut");
  window[FLAG] = false; gtag("event", "probe_opened"); window[FLAG] = true;
  history.pushState(null, "", "/weekly/?private=1");
  window.scrollTo(0, 0);
  window.scrollTo(0, document.body.scrollHeight);
})()`);
await settle();
check(named("probe_while_shut").length === 0, "an event handed over while the switch is shut is dropped");
check(named("probe_opened").length === 1, "an event handed over while it is open is sent, though it is shut before the hit leaves");
check(
  hits.every((hit) => hit.en === "probe_opened"),
  "a history change and a scroll while shut send nothing",
  JSON.stringify(hits.map((hit) => [hit.en, hit.dl])),
);
check(!/private=/.test(JSON.stringify(requests)), "the address bar's URL is in no request", JSON.stringify(requests.filter((r) => /private=/.test(r.url + r.body)).map((r) => r.url.slice(0, 200))));
check(!JSON.stringify(requests).includes(BLOCKED), "the marketing site's data stream is contacted by no request");

// ---------------------------------------------------------------------------
// 2. The site, under its production hostname
// ---------------------------------------------------------------------------
console.log("\nThe site sends only its own events, for public pages");
hits = [];
requests = [];
await open(`${SITE}/login/?next=%2Fjoin%2Fsecret-token-123%2F&utm_source=discord`);
await settle();
check(requests.length === 0 && (await evaluate(`typeof window.gtag`)) === "undefined", "a public page with a private ?next= loads nothing");

hits = [];
requests = [];
await open(`${SITE}/weekly/?utm_source=discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50`);
check(
  (await evaluate(`location.pathname + location.search + location.hash`)) === "/weekly/#2026-w50",
  "the campaign tags are taken out of the address bar",
);
await evaluate(`window.scrollTo(0, document.body.scrollHeight)`);
await evaluate(`window.next.router.push("/tournaments/")`);
await sleep(4000);
await evaluate(`window.next.router.push("/join/secret-token-123/?x=1")`);
await sleep(4000);
await evaluate(`window.next.router.push("/weekly/#2026-w49")`);
await sleep(4000);
// The page is left, and in the same breath the address moves to a private
// one: the time on the public page is reported, the private address is not.
await evaluate(`(() => {
  window.dispatchEvent(new PageTransitionEvent("pagehide"));
  window.__shutAfterHide = window["ga-disable-${PRIMARY}"] === true;
  history.pushState(null, "", "/join/secret-token-456/?x=1");
})()`);
await settle();

const tagged = `https://${HOST}/weekly/?utm_source=discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50`;
const views = named("page_view");
check(
  JSON.stringify(views.map((hit) => hit.dl)) ===
    JSON.stringify([tagged, `https://${HOST}/tournaments/`, `https://${HOST}/weekly/`]),
  "one page view per public page, the first carrying the campaign tags",
  JSON.stringify(views.map((hit) => hit.dl)),
);
check(views[0]?._ss === "1", "the landing page view starts the session", JSON.stringify(views[0] ?? null).slice(0, 400));
check(
  named("roundup_arrival").length === 1 && named("roundup_arrival")[0]["ep.week_id"] === "2026-w50",
  "one arrival on the roundup, for the linked week",
);
check(
  views.concat(named("roundup_arrival")).every((hit) => hit["ep.entry_channel"] === "discord"),
  "every event carries the visit's entry channel",
);
check(hits.every((hit) => hit.tid === PRIMARY), "only the Commons' own data stream receives anything", JSON.stringify([...new Set(hits.map((hit) => hit.tid))]));
const allowed = new Set(["page_view", "roundup_arrival", "user_engagement"]);
check(
  hits.every((hit) => allowed.has(hit.en)),
  "nothing but our events and engagement time is sent",
  JSON.stringify([...new Set(hits.map((hit) => hit.en))]),
);
check(
  hits.every((hit) => hit.dl?.startsWith(`https://${HOST}/`) && (!hit.dr || hit.dr.startsWith(`https://${HOST}/`))),
  "every location and referrer is one this site built, never the address bar's",
  JSON.stringify(hits.filter((hit) => !hit.dl?.startsWith(`https://${HOST}/`)).map((hit) => [hit.en, hit.dl, hit.dr])),
);
// Over every request to Google, not only the ones read as hits above.
const everything = JSON.stringify(requests);
check(
  !new RegExp(`secret-token|x=1|:${PORT}`).test(everything),
  "no private URL appears in any request",
  JSON.stringify(requests.filter((r) => new RegExp(`secret-token|x=1|:${PORT}`).test(r.url + r.body)).map((r) => r.url.slice(0, 200))),
);
check(!everything.includes(BLOCKED), "the marketing site's data stream is contacted by no request");
check(named("user_engagement").length >= 1, "time on the last public page is reported as it is left");
check(await evaluate(`window.__shutAfterHide`), "the switch is shut again before that event is over");

// The way back from a sign-in: a new document on the roundup, reached from
// this site's own /login/. Still the same visit, and not another click.
hits = [];
requests = [];
await send("Page.navigate", { url: `${SITE}/weekly/`, referrer: `${SITE}/login/?next=%2Fweekly%2F` });
await sleep(6000);
const cameFrom = await evaluate(`document.referrer`);
await settle();
if (cameFrom.startsWith(SITE)) {
  check(
    named("page_view").length === 1 && named("roundup_arrival").length === 0,
    "coming back from a sign-in is a page view, not a second arrival",
    JSON.stringify(hits.map((hit) => hit.en)),
  );
  check(named("page_view")[0]?.["ep.entry_channel"] === "discord", "and the visit keeps the source it arrived with");
  check(!new RegExp(`next=|:${PORT}`).test(JSON.stringify(requests)), "and its referrer is reported nowhere");
} else {
  console.log(`  skip  the sign-in return (this Chrome did not take the referrer: ${JSON.stringify(cameFrom)})`);
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
ws.close();
process.exit(failures ? 1 : 0);
