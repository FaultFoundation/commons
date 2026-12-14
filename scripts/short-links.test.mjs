import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Short links for posts (lib/short-links.ts): `/go/<where>[/<what>]`, which
// middleware redirects to a tagged page. Checked here against the modules that
// read the result: the analytics rules that parse the tags, and the roundup's
// own path and campaign name. Pure modules, loaded like weekly.test.mjs.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const cache = new Map();
function load(name) {
  if (!name.startsWith("@/")) return require(name);
  if (cache.has(name)) return cache.get(name);
  const source = readFileSync(resolve(root, name.slice(2) + ".ts"), "utf8");
  const module = { exports: {} };
  cache.set(name, module.exports);
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, { module, exports: module.exports, require: load, console, URL, URLSearchParams, Date, Intl });
  return module.exports;
}
const links = load("@/lib/short-links");
const analytics = load("@/lib/analytics-shared");
const weekly = load("@/lib/weekly-shared");

const ORIGIN = "https://commons.fault.foundation";
const ROUNDUP = "utm_medium=social&utm_campaign=weekly-roundup";

test("each form of short link redirects to the tagged page it stands for", () => {
  const cases = [
    // The roundup, newest week: the link a bio keeps for good.
    ["/go/ig", `/weekly/?utm_source=instagram&${ROUNDUP}`],
    ["/go/instagram/", `/weekly/?utm_source=instagram&${ROUNDUP}`],
    // A week of it, for a post about that week.
    ["/go/x/2026-w50", `/weekly/?utm_source=x&${ROUNDUP}&utm_content=2026-w50#2026-w50`],
    ["/go/DC/2026-W50/", `/weekly/?utm_source=discord&${ROUNDUP}&utm_content=2026-w50#2026-w50`],
    ["/go/bsky/2027-w01", `/weekly/?utm_source=bluesky&${ROUNDUP}&utm_content=2027-w01#2027-w01`],
    // A label tells two links posted in one place apart.
    ["/go/ig/bio", `/weekly/?utm_source=instagram&${ROUNDUP}&utm_content=bio`],
    // Email and the Share button are not social posts.
    ["/go/email/2026-w50", "/weekly/?utm_source=newsletter&utm_medium=email&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50"],
    ["/go/share/2026-w50", "/weekly/?utm_source=share&utm_medium=referral&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50"],
    // A tournament: the readable address, the bare id, an internal id, the list.
    [
      "/go/x/t/winter-clash-overwatch-startgg_956899_g44087",
      "/tournaments/winter-clash-overwatch-startgg_956899_g44087/?utm_source=x&utm_medium=social&utm_campaign=tournaments",
    ],
    ["/go/fb/t/startgg_956899_g44087/", "/tournaments/startgg_956899_g44087/?utm_source=facebook&utm_medium=social&utm_campaign=tournaments"],
    ["/go/li/t/123456", "/t/123456/?utm_source=linkedin&utm_medium=social&utm_campaign=tournaments"],
    ["/go/dc/t", "/tournaments/?utm_source=discord&utm_medium=social&utm_campaign=tournaments"],
  ];
  for (const [path, target] of cases) assert.equal(links.shortLinkTarget(path), target, path);

  // Not short links: middleware carries on with these.
  for (const path of ["/", "/weekly/", "/gopher/", "/google", "/tournaments/go/x/"]) {
    assert.equal(links.shortLinkTarget(path), null, path);
  }
  assert.equal(links.shortLinkPath("share", "2026-w50"), "/go/share/2026-w50");
  assert.equal(links.shortLinkPath("ig"), "/go/ig");
});

test("every place is read back by the analytics rules as the place it names", () => {
  const channels = { discord: "discord", share: "share", newsletter: "email" };
  for (const [code, place] of links.SHORT_LINK_PLACES) {
    const target = new URL(links.shortLinkTarget(`/go/${code}/2026-w50`), ORIGIN);
    const campaign = analytics.campaignFromSearch(target.search);
    assert.deepEqual(
      { ...campaign },
      { source: place.source, medium: place.medium, campaign: weekly.WEEKLY_CAMPAIGN, content: "2026-w50" },
      code,
    );
    const entry = analytics.classifyEntry(campaign, null);
    assert.equal(entry.channel, channels[place.source] ?? "social", code);
    assert.equal(entry.source, place.source, code);
    assert.equal(target.pathname, weekly.WEEKLY_PATH, code);
    assert.equal(analytics.isTrackedPath(target.pathname), true, code);
    assert.equal(analytics.arrivalWeek(target.hash, campaign), "2026-w50", code);
  }
  // A tournament link lands on a measured page too.
  for (const path of ["/go/x/t/startgg_1_g2", "/go/x/t/123456", "/go/x/t"]) {
    const target = new URL(links.shortLinkTarget(path), ORIGIN);
    assert.equal(analytics.isTrackedPath(target.pathname), true, path);
    assert.equal(analytics.campaignFromSearch(target.search).campaign, links.TOURNAMENT_LINK_CAMPAIGN);
  }
});

test("a short link never fails, and never leads off the site", () => {
  // A place we have no code for is reported under the name as typed.
  assert.equal(
    links.shortLinkTarget("/go/flyer/2026-w50"),
    "/weekly/?utm_source=flyer&utm_medium=referral&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50",
  );
  // No place at all, or one that isn't a slug: the page still opens, untagged.
  assert.equal(links.shortLinkTarget("/go"), "/weekly/");
  assert.equal(links.shortLinkTarget("/go/"), "/weekly/");
  assert.equal(links.shortLinkTarget("/go/%20/2026-w50"), "/weekly/#2026-w50");
  // A destination that can't be read falls back to the roundup or the list.
  assert.equal(links.shortLinkTarget("/go/x/2026-w5"), `/weekly/?utm_source=x&${ROUNDUP}&utm_content=2026-w5`);
  assert.equal(links.shortLinkTarget("/go/x/not%20a%20week"), `/weekly/?utm_source=x&${ROUNDUP}`);
  assert.equal(links.shortLinkTarget("/go/x/t/a.b"), "/tournaments/?utm_source=x&utm_medium=social&utm_campaign=tournaments");
  // An object's own machinery is not a place.
  assert.equal(links.SHORT_LINK_PLACES.get("constructor"), undefined);

  const pages = /^\/(weekly\/|tournaments\/([A-Za-z0-9_-]+\/)?|t\/[0-9]{6}\/)$/;
  for (const path of [
    "/go//evil.example/x",
    "/go/x//evil.example",
    "/go/x/t//evil.example",
    "/go/x/t/..%2F..%2Fadmin",
    "/go/x/t/%2F%2Fevil.example",
    "/go/x/https:%2F%2Fevil.example",
    "/go/x/t/startgg_1?next=//evil.example",
    "/go/x/2026-w50/../../admin",
    "/go/constructor/__proto__",
  ]) {
    const target = links.shortLinkTarget(path);
    assert.equal(typeof target, "string", path);
    assert.equal(target.startsWith("/") && !target.startsWith("//"), true, path);
    const url = new URL(target, ORIGIN);
    assert.equal(url.origin, ORIGIN, path);
    assert.match(url.pathname, pages, path);
    // Only our own four tags are ever in the query.
    for (const key of url.searchParams.keys()) assert.match(key, /^utm_(source|medium|campaign|content)$/, path);
  }
});

test("the roundup's Share button hands out a short link to its week", () => {
  const url = weekly.weeklyShareUrl(ORIGIN, "2026-w50");
  assert.equal(url, `${ORIGIN}/go/share/2026-w50`);
  const target = new URL(links.shortLinkTarget(new URL(url).pathname), ORIGIN);
  assert.equal(analytics.classifyEntry(analytics.campaignFromSearch(target.search), null).channel, "share");
  assert.equal(analytics.weekIdFromHash(target.hash), "2026-w50");
});
