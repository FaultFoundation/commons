import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Readable tournament URLs, the /tournaments/ filter presets and their
// indexing rules (lib/tournaments-shared.ts, lib/seo-shared.ts), the first
// view the list page is rendered with (lib/tournament-list-shared.ts), and what
// a crawler is answered (lib/crawlers.ts, lib/seo.ts `tournamentPageIsMissing`).
// Pure modules, loaded the same way as statistics-formats.test.mjs.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const cache = new Map();
/** Stand-ins for the server-only modules lib/seo.ts imports. Its tournament
    reads are the two functions below, set by the test that needs them. */
const reads = { external: async () => "missing", internal: async () => null };
const mocks = {
  react: { cache: (f) => f },
  "@/components/brand/SourceLogo": { sourceKey: (source) => source },
  "@/lib/games": { getGameName: async () => null },
  "@/lib/external-tournaments": { readExternalTournament: (id) => reads.external(id) },
  "@/lib/tournaments": { getTournament: (id) => reads.internal(id) },
};
function load(name) {
  if (name in mocks) return mocks[name];
  if (!name.startsWith("@/")) return require(name);
  if (cache.has(name)) return cache.get(name);
  const source = readFileSync(resolve(root, name.slice(2) + ".ts"), "utf8");
  const module = { exports: {} };
  cache.set(name, module.exports);
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, {
    module,
    exports: module.exports,
    require: load,
    console: { ...console, error() {} },
    URL,
    Date,
  });
  return module.exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const shared = load("@/lib/tournaments-shared");
const seo = load("@/lib/seo-shared");

test("readable tournament paths round-trip to the id for every provider shape", () => {
  const cases = [
    ["startgg:956899:g44087", "Winter Clash 2026", "Overwatch", "/tournaments/winter-clash-2026-overwatch-startgg_956899_g44087/"],
    ["startgg:99957", "Old Event", null, "/tournaments/old-event-startgg_99957/"],
    ["faceit:034e9f2c-fed1-4571-b2e3-936606c7aed4", "Crown Cup", "VALORANT", "/tournaments/crown-cup-valorant-faceit_034e9f2c-fed1-4571-b2e3-936606c7aed4/"],
    ["leagueos:03aa9fqx69olid3j8tw1md8f4:3m6w1wdf3odbnjqcyhpow0siy", "Spring League", "Rocket League", "/tournaments/spring-league-rocket-league-leagueos_03aa9fqx69olid3j8tw1md8f4_3m6w1wdf3odbnjqcyhpow0siy/"],
    // A name that already says the game doesn't repeat it.
    ["startgg:912091:g1", "ECG SUMMERFEST - OVERWATCH", "Overwatch", "/tournaments/ecg-summerfest-overwatch-startgg_912091_g1/"],
    // No name: the bare id form still resolves.
    ["startgg:1:g2", undefined, undefined, "/tournaments/startgg_1_g2/"],
  ];
  for (const [id, name, game, path] of cases) {
    assert.equal(shared.tournamentPagePath(id, name, game), path);
    const segment = path.split("/")[2];
    assert.equal(shared.tournamentIdFromParam(segment), id, segment);
  }
  // Internal ids are untouched, and their canonical stays /t/<id>/.
  assert.equal(shared.tournamentPagePath("123456", "Overfault", "Overwatch"), "/tournaments/123456/");
  assert.equal(shared.canonicalTournamentPath("123456", "Overfault"), "/t/123456/");
  assert.equal(shared.tournamentIdFromParam("123456"), "123456");
});

test("an outdated slug or an old encoded param still finds the tournament", () => {
  assert.equal(shared.tournamentIdFromParam("a-renamed-event-startgg_956899_g44087"), "startgg:956899:g44087");
  assert.equal(shared.tournamentIdFromParam("startgg%3A956899%3Ag44087"), "startgg:956899:g44087");
  assert.equal(shared.tournamentIdFromParam("startgg:956899:g44087"), "startgg:956899:g44087");
  assert.equal(shared.tournamentIdFromParam("%E0%A4%A"), "%E0%A4%A", "malformed escapes are looked up as written");
});

test("long names are cut on a word boundary and keep the game", () => {
  const path = shared.tournamentPagePath(
    "startgg:1:g2",
    "The Extremely Long Annual Collegiate Invitational Championship Series Finals Weekend",
    "Super Smash Bros. Ultimate",
  );
  const slug = path.slice("/tournaments/".length, path.indexOf("-startgg_"));
  assert.ok(slug.length <= 60, slug);
  assert.ok(slug.endsWith("-super-smash-bros-ultimate"), slug);
  assert.ok(!slug.includes("--"), slug);
  assert.equal(shared.tournamentIdFromParam(path.split("/")[2]), "startgg:1:g2");
});

test("only old encoded tournament URLs are redirected", () => {
  assert.equal(shared.legacyTournamentPath("/tournaments/startgg%3A956899%3Ag44087/"), "/tournaments/startgg_956899_g44087/");
  assert.equal(shared.legacyTournamentPath("/tournaments/startgg%3a956899%3ag44087"), "/tournaments/startgg_956899_g44087/");
  assert.equal(shared.legacyTournamentPath("/tournaments/faceit:034e9f2c-fed1-4571-b2e3-936606c7aed4/"), "/tournaments/faceit_034e9f2c-fed1-4571-b2e3-936606c7aed4/");
  assert.equal(shared.legacyTournamentPath("/tournaments/winter-clash-startgg_1_g2/"), null);
  assert.equal(shared.legacyTournamentPath("/tournaments/123456/"), null);
  // A tournament once shown inside its series page is the tournament's own
  // page now; the league page itself is left alone.
  assert.equal(shared.legacySeriesTournamentPath("/tournaments/discovery/series%3Aleagueos%3Aabc/leagueos%3Aabc%3Adef/"), "/tournaments/leagueos_abc_def/");
  assert.equal(shared.legacySeriesTournamentPath("/tournaments/discovery/series%3Aleagueos%3Aabc/123456"), "/tournaments/123456/");
  assert.equal(shared.legacySeriesTournamentPath("/tournaments/discovery/series%3Aleagueos%3Aabc/"), null);
  assert.equal(shared.legacySeriesTournamentPath("/tournaments/discovery/a/b/c/"), null);
  assert.equal(shared.legacySeriesTournamentPath("/tournaments/discovery/a/%E0%A4%A/"), null);
  assert.equal(shared.legacyTournamentPath("/tournaments/"), null);
  assert.equal(shared.legacyTournamentPath("/tournaments/discovery/"), null);
  assert.equal(shared.legacyTournamentPath("/tournaments/discovery/series%3Aleagueos%3Aabc/startgg%3A1%3Ag2/"), null);
});

const entries = [
  { game: "Overwatch", country: "US", status: "registration" },
  { game: "Overwatch", country: "EU", status: "active" },
  { game: "Overwatch", country: "US", status: "completed" },
  { game: "Rocket League", country: "CA", status: "completed" },
  { game: "VALORANT", country: "GLOBAL", status: "registration" },
];

test("filter slugs resolve against what is listed", () => {
  assert.deepEqual(plain(seo.resolveListPreset({}, entries)), { game: null, region: null, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "overwatch" }, entries)), { game: "Overwatch", region: null, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: ["Rocket-League", "x"], region: "ca" }, entries)), { game: "Rocket League", region: "CA", unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "chess" }, entries)), { game: null, region: null, unmatched: true });
  // "+" is spelled out; the slug it had before still resolves (its canonical
  // is then the new one, built from the game name).
  const plus = [{ game: "Project+" }, { game: "Project M" }];
  assert.equal(seo.gameSlug("Project+"), "project-plus");
  assert.equal(seo.tournamentListPath({ game: "Project+" }), "/tournaments/?game=project-plus");
  assert.deepEqual(plain(seo.resolveListPreset({ game: "project-plus" }, plus)), { game: "Project+", region: null, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "project" }, plus)), { game: "Project+", region: null, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "project-m" }, plus)), { game: "Project M", region: null, unmatched: false });
  assert.equal(seo.tournamentListPath({ game: "Rocket League", region: "CA" }), "/tournaments/?game=rocket-league&region=ca");
  assert.equal(seo.tournamentListPath({ game: "Super Smash Bros. Ultimate" }), "/tournaments/?game=super-smash-bros-ultimate");
  assert.equal(seo.tournamentListPath(), "/tournaments/");
});

test("one filter with something upcoming is indexable; everything else is not", () => {
  const page = (game, region, unmatched = false) => seo.listPageSeo({ game, region, unmatched }, entries);
  const bare = page(null, null);
  assert.equal(bare.index, true);
  assert.equal(bare.canonical, "/tournaments/");

  const game = page("Overwatch", null);
  assert.equal(game.index, true);
  assert.equal(game.canonical, "/tournaments/?game=overwatch");
  assert.equal(game.title, "Esports Commons | Overwatch Tournaments: Upcoming Brackets and Results");
  assert.match(game.description, /2 upcoming now\.$/);

  assert.equal(page(null, "US").index, true);
  assert.equal(page(null, "US").title, "Esports Commons | Esports Tournaments in United States: Upcoming Brackets and Results");
  assert.equal(page("Rocket League", null).index, false, "nothing upcoming");
  assert.equal(page("Overwatch", "US").index, false, "combinations stay out of the index");
  assert.equal(page("Overwatch", "US").canonical, "/tournaments/?game=overwatch&region=us");
  assert.equal(page(null, "GLOBAL").index, false, "GLOBAL is not a place");
  const unmatched = page(null, null, true);
  assert.equal(unmatched.index, false);
  assert.equal(unmatched.canonical, null);
});

test("region codes read as places, FACEIT regions winning the NA/SA collisions", () => {
  assert.equal(seo.regionLabel("US"), "United States");
  assert.equal(seo.regionLabel("FR"), "France");
  assert.equal(seo.regionLabel("EU"), "Europe");
  assert.equal(seo.regionLabel("NA"), "North America");
  assert.equal(seo.regionLabel("SA"), "South America");
  assert.equal(seo.regionLabel("ZZZ"), "ZZZ");
  assert.equal(seo.isCountryCode("US"), true);
  assert.equal(seo.isCountryCode("EU"), false);
});

test("region groups: one table places every stored value, and one rule says what is indexed", () => {
  const regions = load("@/lib/regions-shared");
  const read = (country, source) => plain(regions.readRegion(country, source));
  assert.deepEqual(read("US", "startgg"), { group: "north-america", code: "US" });
  assert.deepEqual(read("NA", "faceit"), { group: "north-america", code: null });
  assert.deepEqual(read("Oceania", "faceit"), { group: "oceania", code: null });
  assert.deepEqual(read("EUW", "faceit"), { group: "europe", code: "EUW" });
  assert.deepEqual(read("SA", "startgg"), { group: "middle-east-and-africa", code: null }, "Saudi Arabia");
  assert.deepEqual(read("SA", "faceit"), { group: "south-america", code: null });
  assert.deepEqual(read("EMEA", "faceit"), { group: null, code: "EMEA" });
  assert.deepEqual(read("GLOBAL", "faceit"), { group: null, code: "GLOBAL" });
  assert.deepEqual(read(null, "leagueos"), { group: null, code: null });
  assert.equal(regions.storedRegionLabel("SA", "startgg"), "Saudi Arabia");
  assert.equal(regions.canonicalRegionKey("NA"), "north-america");
  assert.equal(regions.regionName("middle-east-and-africa"), "Middle East and Africa");

  const listed = [
    { game: "Overwatch", country: "US", source: "startgg", status: "registration" },
    { game: "Overwatch", country: "NA", source: "faceit", status: "active" },
    { game: "Overwatch", country: "CA", source: "startgg", status: "completed" },
    { game: "Rocket League", country: "FR", source: "startgg", status: "registration" },
    { game: "VALORANT", country: "GLOBAL", source: "faceit", status: "registration" },
  ];
  // The group's slug, the old FACEIT address and a country all resolve.
  const preset = (params) => plain(seo.resolveListPreset(params, listed));
  assert.equal(preset({ region: "north-america" }).region, "north-america");
  assert.equal(preset({ region: "na" }).region, "north-america");
  assert.equal(preset({ region: "us" }).region, "US");
  assert.equal(preset({ region: "asia" }).unmatched, true);
  // A group counts every member; a game inside a GROUP is indexable, inside a country not.
  const page = (game, region) => seo.listPageSeo({ game, region, unmatched: false }, listed);
  assert.match(page(null, "north-america").description, /2 upcoming now\.$/);
  assert.equal(page("Overwatch", "north-america").index, true);
  assert.equal(page("Overwatch", "north-america").canonical, "/tournaments/?game=overwatch&region=north-america");
  assert.equal(page("Overwatch", "US").index, false);
  assert.equal(page("Rocket League", "north-america").index, false, "nothing upcoming there");
  // The sitemap's views are exactly the indexable ones.
  const views = seo.openListViews(listed);
  const paths = Array.from(views, (v) => seo.tournamentListPath(v)).sort();
  assert.deepEqual(paths, [
    "/tournaments/?game=overwatch",
    "/tournaments/?game=overwatch&region=north-america",
    "/tournaments/?game=rocket-league",
    "/tournaments/?game=rocket-league&region=europe",
    "/tournaments/?game=valorant",
    "/tournaments/?region=europe",
    "/tournaments/?region=fr",
    "/tournaments/?region=north-america",
    "/tournaments/?region=us",
  ]);
  for (const v of views) assert.equal(page(v.game, v.region).index, true, seo.tournamentListPath(v));
  // The filter matches a group's members and counts them under it.
  const d = load("@/lib/discovery-shared");
  const inGroup = (t) => d.matchesDiscovery({ id: "x", name: "x", startsAt: null, featured: false, ...t }, { ...d.EMPTY_FILTERS, countries: ["north-america"] }, [], 0);
  assert.equal(inGroup(listed[0]), true);
  assert.equal(inGroup(listed[1]), true);
  assert.equal(inGroup(listed[3]), false);
  assert.deepEqual(plain(d.asDiscoveryFilters({ countries: ["NA", "US"] }).countries), ["north-america", "US"]);
});

test("tournament titles and descriptions use only structured facts", () => {
  assert.equal(seo.tournamentTitle("Winter Clash", "Overwatch"), "Esports Commons | Overwatch – Winter Clash Results and Bracket");
  assert.equal(seo.tournamentTitle("ECG Summerfest - Overwatch", "Overwatch"), "Esports Commons | ECG Summerfest - Overwatch Results and Bracket");
  assert.equal(seo.tournamentTitle("Open Queue", null), "Esports Commons | Open Queue Results and Bracket");

  const venue = (source, city, country, state) => plain(seo.tournamentVenue({ source, city, country, state }));
  assert.deepEqual(venue("startgg", "Pessac", "FR"), { kind: "in-person", city: "Pessac", state: null, country: "FR" });
  // The state is the platform's own text, kept beside the city: there is a
  // Troy in Missouri, Michigan, Ohio, New York and Alabama.
  assert.deepEqual(venue("startgg", "Troy", "US", " MO "), { kind: "in-person", city: "Troy", state: "MO", country: "US" });
  assert.equal(seo.placeText("Troy", "MO"), "Troy, MO");
  assert.equal(seo.placeText("Troy", null), "Troy");
  assert.equal(seo.placeText("Troy", "  "), "Troy");
  // A city-state written twice by the platform is said once.
  assert.equal(seo.placeText("Singapore", "Singapore"), "Singapore");
  assert.equal(
    seo.tournamentDescription({
      game: "Super Smash Bros. Ultimate",
      startAt: new Date("2026-12-20T23:00:00Z"),
      venue: { kind: "in-person", city: "Troy", state: "MO", country: "US" },
      organizer: null,
      platform: "start.gg",
      entrants: 0,
    }).includes("in Troy, MO, United States."),
    true,
  );
  assert.deepEqual(venue("faceit", null, "EU"), { kind: "online" });
  assert.deepEqual(venue("startgg", null, "BR"), { kind: "country", country: "BR" });
  assert.deepEqual(venue("startgg", null, null), { kind: "online" });

  assert.equal(
    seo.tournamentDescription({
      game: "Overwatch",
      startAt: new Date("2026-12-20T23:00:00Z"),
      venue: { kind: "in-person", city: "Pessac", state: null, country: "FR" },
      organizer: "ECG",
      platform: "start.gg",
      entrants: 6,
    }),
    "Overwatch tournament on Dec 20, 2026, in Pessac, France. Hosted by ECG on start.gg. 6 entrants. See the bracket, standings and results.",
  );
  assert.equal(
    seo.tournamentDescription({
      game: null,
      startAt: null,
      venue: { kind: "online" },
      organizer: null,
      platform: "FACEIT",
      entrants: 0,
    }),
    "Esports tournament, online. Hosted on FACEIT. See the bracket, standings and results.",
  );
});

test("a tournament's breadcrumb puts the region before the game", () => {
  const trail = (t) => plain(seo.tournamentCrumbs({ name: "Winter Clash", path: "/tournaments/winter-clash/", ...t }));
  assert.deepEqual(trail({ game: "Overwatch", region: "US" }), [
    { name: "Esports Commons", path: "/" },
    { name: "Tournaments", path: "/tournaments/" },
    { name: "North America", path: "/tournaments/?region=north-america" },
    { name: "Overwatch", path: "/tournaments/?game=overwatch&region=north-america" },
    { name: "Winter Clash", path: "/tournaments/winter-clash/" },
  ]);
  // A FACEIT server region that is a whole group is that group.
  assert.deepEqual(
    trail({ game: "Overwatch", region: "EU", source: "faceit" })[2],
    { name: "Europe", path: "/tournaments/?region=europe" },
  );
  // NA is FACEIT's North America, and Namibia from a source that writes countries.
  assert.equal(trail({ game: null, region: "NA", source: "faceit" })[2].name, "North America");
  assert.equal(trail({ game: null, region: "NA", source: "startgg" })[2].name, "Middle East and Africa");
  // A region spanning groups is its own step, and the game step is the game's own list.
  assert.deepEqual(trail({ game: "Overwatch", region: "EMEA", source: "faceit" }).slice(2, 4), [
    { name: "Europe, the Middle East and Africa", path: "/tournaments/?region=emea" },
    { name: "Overwatch", path: "/tournaments/?game=overwatch" },
  ]);
});

test("the region step is left out when the data names no place", () => {
  const names = (t) =>
    Array.from(
      seo.tournamentCrumbs({ name: "Winter Clash", path: "/t/123456/", ...t }),
      (step) => step.name,
    );
  // No region stored (LeagueOS, our own tournaments, many online events).
  assert.deepEqual(names({ game: "Overwatch", region: null }), [
    "Esports Commons", "Tournaments", "Overwatch", "Winter Clash",
  ]);
  assert.deepEqual(names({ game: "Overwatch", region: "  " }), [
    "Esports Commons", "Tournaments", "Overwatch", "Winter Clash",
  ]);
  // GLOBAL is "anywhere", not a place.
  assert.deepEqual(names({ game: "Overwatch", region: "GLOBAL" }), [
    "Esports Commons", "Tournaments", "Overwatch", "Winter Clash",
  ]);
  // Neither a region nor a game.
  assert.deepEqual(names({ game: null, region: null }), [
    "Esports Commons", "Tournaments", "Winter Clash",
  ]);
});

test("the list's breadcrumb names the filter it shows, region first", () => {
  const trail = (filter) => plain(seo.listCrumbs(filter)).map(({ name, path }) => ({ name, path }));
  assert.deepEqual(trail(), [
    { name: "Esports Commons", path: "/" },
    { name: "Tournaments", path: "/tournaments/" },
  ]);
  assert.deepEqual(trail({ game: "Overwatch", region: null }).slice(2), [
    { name: "Overwatch", path: "/tournaments/?game=overwatch" },
  ]);
  // A country sits beneath its region group.
  assert.deepEqual(trail({ game: null, region: "CA" }).slice(2), [
    { name: "North America", path: "/tournaments/?region=north-america" },
    { name: "Canada", path: "/tournaments/?region=ca" },
  ]);
  assert.deepEqual(trail({ game: "Overwatch", region: "europe" }).slice(2), [
    { name: "Europe", path: "/tournaments/?region=europe" },
    { name: "Overwatch", path: "/tournaments/?game=overwatch&region=europe" },
  ]);
  // Each step of the list's trail carries the view it is, for an in-page click.
  assert.deepEqual(plain(seo.listCrumbs({ region: "CA" })[2].filter), { game: null, region: "north-america" });
  // Both: the region's own view, then the page itself.
  assert.deepEqual(trail({ game: "Overwatch", region: "CA" }).slice(2), [
    { name: "North America", path: "/tournaments/?region=north-america" },
    { name: "Canada", path: "/tournaments/?region=ca" },
    { name: "Overwatch", path: "/tournaments/?game=overwatch&region=ca" },
  ]);
  // On its own filter page GLOBAL is the page, so it is named.
  assert.deepEqual(trail({ region: "GLOBAL" }).slice(2), [
    { name: "Global", path: "/tournaments/?region=global" },
  ]);
  assert.deepEqual(plain(seo.pageCrumbs("Weekly Roundup", "/weekly/")), [
    { name: "Esports Commons", path: "/" },
    { name: "Weekly Roundup", path: "/weekly/" },
  ]);
});

test("the structured breadcrumb is the trail the page shows", () => {
  const { externalTournamentSeo, breadcrumbJsonLd } = load("@/lib/seo");
  const page = externalTournamentSeo({
    id: "startgg:956899:g44087",
    source: "startgg",
    name: "Winter Clash",
    game: "Overwatch",
    city: "Pessac",
    country: "FR",
    status: "registration",
    startAt: new Date("2026-12-20T23:00:00Z"),
    endAt: null,
    organizer: "ECG",
    organizerUrl: "https://www.start.gg/user/abc",
    url: "https://www.start.gg/tournament/winter-clash",
    bannerUrl: null,
    numAttendees: 6,
  });
  assert.deepEqual(
    Array.from(page.crumbs, (step) => step.name),
    ["Esports Commons", "Tournaments", "Europe", "Overwatch", "Winter Clash"],
  );
  const list = page.jsonLd.find((item) => item["@type"] === "BreadcrumbList");
  assert.deepEqual(plain(list), plain(breadcrumbJsonLd(page.crumbs)));
  assert.deepEqual(
    plain(list.itemListElement.map((item) => [item.position, item.name, item.item])),
    [
      [1, "Esports Commons", "https://commons.fault.foundation/"],
      [2, "Tournaments", "https://commons.fault.foundation/tournaments/"],
      [3, "Europe", "https://commons.fault.foundation/tournaments/?region=europe"],
      [4, "Overwatch", "https://commons.fault.foundation/tournaments/?game=overwatch&region=europe"],
      [5, "Winter Clash", "https://commons.fault.foundation/tournaments/winter-clash-overwatch-startgg_956899_g44087/"],
    ],
  );
  // The organizer in the Event is the stored one, and absent when none is.
  const event = page.jsonLd.find((item) => item["@type"] === "Event");
  assert.deepEqual(plain(event.organizer), {
    "@type": "Organization",
    name: "ECG",
    url: "https://www.start.gg/user/abc",
  });
});

// ---------------------------------------------------------------------------
// The list page's first view (lib/tournament-list-shared.ts)
// ---------------------------------------------------------------------------

const list = load("@/lib/tournament-list-shared");
const { EMPTY_FILTERS } = load("@/lib/discovery-shared");

const DAY = 86_400_000;
// Noon UTC on a fixed day; "today" starts at that day's Eastern midnight.
const NOW = Date.UTC(2026, 11, 14, 17, 0, 0);
const TODAY = list.startOfDayIn("America/New_York", NOW);
/** A list entry with just the fields the list reads. */
function entry(id, { status = "registration", startsIn = 1, game = "Overwatch", country = "US", ...rest } = {}) {
  return {
    id,
    name: `Tournament ${id}`,
    format: "single_elim",
    status,
    entrantCount: 0,
    maxParticipants: null,
    startsAt: startsIn == null ? null : TODAY + startsIn * DAY + 3_600_000,
    bannerUrl: null,
    featured: false,
    game,
    country,
    source: "startgg",
    ...rest,
  };
}
const derive = (tournaments, state = {}, layout = "modern") =>
  list.deriveListView({
    tournaments,
    query: { ...list.DEFAULT_LIST_STATE, ...state },
    layout,
    follows: [],
    now: NOW,
    today: TODAY,
  });
// Array.from, not .map: an array built inside the loaded module belongs to its
// own realm, and so would the array .map returns.
const ids = (entries) => Array.from(entries, (t) => t.id);

test("the start of the organization's day is Eastern midnight, not UTC's", () => {
  // 17:00 UTC on Dec 14 is noon Eastern (UTC-5): midnight was 05:00 UTC.
  assert.equal(TODAY, Date.UTC(2026, 11, 14, 5, 0, 0));
  // 02:00 UTC on Dec 15 is still Dec 14 in New York.
  assert.equal(list.startOfDayIn("America/New_York", Date.UTC(2026, 11, 15, 2, 0, 0)), TODAY);
  // Summer time (UTC-4).
  assert.equal(
    list.startOfDayIn("America/New_York", Date.UTC(2026, 6, 4, 12, 30, 15, 250)),
    Date.UTC(2026, 6, 4, 4, 0, 0),
  );
});

test("the active view: a hero, upcoming soonest first, ongoing kept apart", () => {
  const tournaments = [
    entry("late", { startsIn: 9 }),
    entry("soon", { startsIn: 1 }),
    entry("undated", { startsIn: null }),
    entry("running", { status: "active", startsIn: -3 }),
    entry("older", { status: "active", startsIn: -10 }),
    entry("done", { status: "completed", startsIn: -20 }),
    entry("off", { status: "cancelled", startsIn: 2 }),
  ];
  const view = derive(tournaments);
  // An active tournament outscores one still taking sign-ups; the soonest
  // start breaks the tie between the two that are running.
  assert.equal(view.featured.id, "older");
  assert.deepEqual(ids(view.pageItems), ["soon", "late", "undated"]);
  assert.deepEqual(ids(view.ongoing), ["running"]);
  assert.equal(view.ongoingTotal, 1);
  assert.deepEqual(plain(view.viewCounts), { all: 7, active: 5, concluded: 2 });
  assert.equal(view.matching, 5, "hero + upcoming + ongoing");
  assert.equal(view.total, 3);
  assert.equal(view.totalPages, 1);

  // The compact table has no separate ongoing section: they follow upcoming.
  const compact = derive(tournaments, {}, "compact");
  assert.deepEqual(ids(compact.pageItems), ["soon", "late", "undated", "running"]);
  assert.deepEqual(plain(compact.ongoing), []);
  assert.equal(compact.matching, 5);
});

test("the phone list has no hero: that tournament keeps its place, and the count is of the catalog", () => {
  const tournaments = [
    entry("late", { startsIn: 9 }),
    entry("soon", { startsIn: 1 }),
    entry("running", { status: "active", startsIn: -3 }),
    entry("older", { status: "active", startsIn: -10 }),
    entry("done", { status: "completed", startsIn: -20 }),
  ];
  const phone = (state = {}) =>
    list.deriveListView({
      tournaments,
      query: { ...list.DEFAULT_LIST_STATE, ...state },
      layout: "modern",
      follows: [],
      now: NOW,
      today: TODAY,
      hero: false,
    });
  const view = phone();
  assert.equal(view.featured, null);
  // "older" is the hero everywhere else; here it is one of the ongoing tiles.
  assert.deepEqual(ids(view.pageItems), ["soon", "late"]);
  assert.deepEqual(ids(view.ongoing), ["running", "older"]);
  assert.equal(view.matching, derive(tournaments).matching, "the same tournaments, hero or not");
  // "4 of 5 tournaments": the second number ignores the view and the filters.
  assert.equal(view.catalog, 5);
  assert.equal(phone({ view: "concluded" }).catalog, 5);
  // A search's one result is the hero on a wide screen. Hidden with the
  // featured card, it would have left a phone showing nothing.
  const found = phone({ filters: { ...list.DEFAULT_LIST_STATE.filters, query: "Tournament late" } });
  assert.deepEqual(ids(found.pageItems), ["late"]);
  assert.equal(found.matching, 1);
  assert.equal(found.catalog, 5);
  // The timeline keeps it too.
  assert.equal(phone({ view: "all" }).total, 5);
});

test("concluded is the archive, newest first, with no hero; all is one timeline", () => {
  const tournaments = [
    entry("soon", { startsIn: 1 }),
    entry("done-old", { status: "completed", startsIn: -30 }),
    entry("done-new", { status: "completed", startsIn: -2 }),
    entry("off", { status: "cancelled", startsIn: 5 }),
  ];
  const concluded = derive(tournaments, { view: "concluded" });
  assert.equal(concluded.featured, null);
  assert.deepEqual(ids(concluded.pageItems), ["off", "done-new", "done-old"]);
  assert.equal(concluded.matching, 3);

  const all = derive(tournaments, { view: "all" });
  assert.equal(all.featured.id, "soon");
  // Upcoming first (soonest to latest), then past (newest to oldest).
  assert.deepEqual(ids(all.pageItems), ["off", "done-new", "done-old"]);
  assert.equal(all.matching, 4);
});

test("paging: a page of the main list, and a page past the end is clamped", () => {
  const tournaments = Array.from({ length: 30 }, (_, i) => entry(`t${i}`, { startsIn: i + 1 }));
  const first = derive(tournaments);
  // t0 is the hero (every score ties; the soonest start wins), so 29 paginate.
  assert.equal(first.featured.id, "t0");
  assert.equal(first.pageItems.length, 12);
  assert.equal(first.pageItems[0].id, "t1");
  assert.equal(first.total, 29);
  assert.equal(first.totalPages, 3);
  assert.equal(first.page, 1);

  const last = derive(tournaments, { page: 3 });
  assert.equal(last.pageItems.length, 5);
  const beyond = derive(tournaments, { page: 99 });
  assert.equal(beyond.page, 3);
  assert.deepEqual(ids(beyond.pageItems), ids(last.pageItems));

  const everything = derive(tournaments, { pageSize: 0 });
  assert.equal(everything.pageItems.length, 29);
  assert.equal(everything.totalPages, 1);
});

test("the URL's filter is the state the server renders, and only its facets", () => {
  assert.equal(list.fallbackListState(null), list.DEFAULT_LIST_STATE);
  const preset = { games: ["Overwatch"], countries: ["US"] };
  const state = list.fallbackListState(preset);
  assert.deepEqual(plain(state.games), ["Overwatch"]);
  assert.deepEqual(plain(state.filters.countries), ["US"]);
  assert.equal(state.view, "active");
  assert.equal(state.page, 1);

  const tournaments = [
    entry("ow-us", { startsIn: 1 }),
    entry("ow-fr", { startsIn: 2, country: "FR" }),
    entry("rl-us", { startsIn: 3, game: "Rocket League" }),
  ];
  const view = list.deriveListView({
    tournaments,
    query: state,
    layout: "modern",
    follows: [],
    now: NOW,
    today: TODAY,
  });
  assert.equal(view.featured.id, "ow-us");
  assert.equal(view.matching, 1);
  assert.deepEqual(plain(view.viewCounts), { all: 1, active: 1, concluded: 0 });

  // A remembered venue survives a game link; the page does not.
  const remembered = {
    ...list.DEFAULT_LIST_STATE,
    page: 4,
    filters: { ...EMPTY_FILTERS, venue: "online" },
  };
  const merged = list.withPreset(remembered, preset);
  assert.equal(merged.filters.venue, "online");
  assert.equal(merged.page, 1);
});

test("the same query is recognised, a different one never is", () => {
  const base = list.DEFAULT_LIST_STATE;
  assert.equal(list.sameListQuery(base, { ...base, filters: { ...EMPTY_FILTERS }, games: [] }), true);
  // The archive toggle only folds a section that is rendered either way.
  assert.equal(list.sameListQuery(base, { ...base, showPast: false }), true);
  // Order inside a multi-choice facet doesn't matter.
  assert.equal(
    list.sameListQuery(
      { ...base, games: ["A", "B"], filters: { ...EMPTY_FILTERS, countries: ["US", "FR"] } },
      { ...base, games: ["B", "A"], filters: { ...EMPTY_FILTERS, countries: ["FR", "US"] } },
    ),
    true,
  );
  for (const other of [
    { view: "all" },
    { page: 2 },
    { pageSize: 24 },
    { games: ["Overwatch"] },
    { filters: { ...EMPTY_FILTERS, query: "cup" } },
    { filters: { ...EMPTY_FILTERS, venue: "online" } },
    { filters: { ...EMPTY_FILTERS, countries: ["US"] } },
    { filters: { ...EMPTY_FILTERS, following: true } },
  ]) {
    assert.equal(list.sameListQuery(base, { ...base, ...other }), false, JSON.stringify(other));
  }
});

test("the page's first view carries a capped ongoing section and its real total", () => {
  const tournaments = [
    entry("soon", { startsIn: 1 }),
    ...Array.from({ length: list.FIRST_PAINT_ONGOING + 25 }, (_, i) =>
      entry(`run${i}`, { status: "active", startsIn: -(i + 1) }),
    ),
  ];
  const view = derive(tournaments);
  // One running tournament is the hero; the rest are ongoing.
  assert.equal(view.ongoing.length, list.FIRST_PAINT_ONGOING + 24);
  const sent = list.firstPaintView(view);
  assert.equal(sent.ongoing.length, list.FIRST_PAINT_ONGOING);
  assert.equal(sent.ongoingTotal, list.FIRST_PAINT_ONGOING + 24, "the toggle still names them all");
  assert.equal(sent.matching, view.matching);
  assert.deepEqual(ids(sent.ongoing), ids(view.ongoing).slice(0, list.FIRST_PAINT_ONGOING));
  // Under the cap nothing is copied or cut.
  const small = derive([entry("soon"), entry("run", { status: "active", startsIn: -1 })]);
  assert.equal(list.firstPaintView(small), small);
});

test("a stored list state is validated field by field", () => {
  assert.equal(list.reviveListState(null), undefined);
  assert.equal(list.reviveListState("active"), undefined);
  const revived = list.reviveListState({
    view: "gone",
    filters: { venue: "online", nonsense: 1 },
    games: ["Overwatch", 7],
    pageSize: 13,
    page: -2,
  });
  assert.equal(revived.view, "active");
  assert.equal(revived.filters.venue, "online");
  assert.deepEqual(plain(revived.games), ["Overwatch"]);
  assert.equal(revived.pageSize, 12);
  assert.equal(revived.page, 1);
  assert.equal(revived.showPast, true);
});

// ---------------------------------------------------------------------------
// What a crawler is answered (lib/crawlers.ts, lib/seo.ts)
// ---------------------------------------------------------------------------

const crawlers = load("@/lib/crawlers");

test("crawlers are recognised; browsers are not", () => {
  for (const agent of [
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Googlebot-Image/1.0",
    "Mozilla/5.0 (compatible; GoogleOther)",
    "Mozilla/5.0 (compatible; Google-InspectionTool/1.0)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
    "SomeCrawler/1.0",
  ]) {
    assert.equal(crawlers.isHeadFirstClient(agent), true, agent);
  }
  for (const agent of [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    "",
    null,
    undefined,
  ]) {
    assert.equal(crawlers.isHeadFirstClient(agent), false, String(agent));
  }
});

test("our crawler list still holds everything on Next's own", () => {
  // Setting `htmlLimitedBots` REPLACES Next's default list, so ours has to
  // carry it. If a Next upgrade adds a client, this names it.
  const next = require("next/dist/shared/lib/router/utils/html-bots.js").HTML_LIMITED_BOT_UA_RE;
  const ours = new Set(crawlers.HEAD_FIRST_CLIENTS.source.split("|"));
  const missing = next.source.split("|").filter((alternative) => !ours.has(alternative));
  assert.deepEqual(missing, []);
  assert.equal(crawlers.HEAD_FIRST_CLIENTS.flags, "i");
});

test("only a single tournament page's path names a tournament", () => {
  const param = shared.tournamentParamFromPath;
  assert.equal(param("/tournaments/winter-clash-overwatch-startgg_956899_g44087/"), "winter-clash-overwatch-startgg_956899_g44087");
  assert.equal(param("/tournaments/123456"), "123456", "no trailing slash (a dotted path skips the redirect)");
  assert.equal(param("/tournaments/"), null);
  assert.equal(param("/tournaments"), null);
  assert.equal(param("/tournaments/discovery/"), null);
  assert.equal(param("/tournaments/discovery/series:abc/"), null);
  assert.equal(param("/tournaments/123456/extra/"), null);
  assert.equal(param("/admin/tournaments/123456/"), null);
  assert.equal(param("/t/123456/"), null);
  assert.equal(param(null), null);
  assert.equal(param(undefined), null);
});

test("a tournament page is missing only when the database says so", async () => {
  const { tournamentPageIsMissing } = load("@/lib/seo");
  const asked = [];
  reads.external = async (id) => {
    asked.push(id);
    return "missing";
  };
  reads.internal = async (id) => {
    asked.push(id);
    return null;
  };

  // The provider deleted it, or it never existed.
  assert.equal(await tournamentPageIsMissing("/tournaments/old-name-startgg_1_g2/"), true);
  assert.equal(await tournamentPageIsMissing("/tournaments/123456/"), true);
  // The id is read out of the slug the same way the page reads it.
  assert.deepEqual(asked, ["startgg:1:g2", "123456"]);

  // The database couldn't answer: never a 404.
  reads.external = async () => "unavailable";
  assert.equal(await tournamentPageIsMissing("/tournaments/old-name-startgg_1_g2/"), false);
  reads.external = async () => {
    throw new Error("cen-sql is down");
  };
  assert.equal(await tournamentPageIsMissing("/tournaments/old-name-startgg_1_g2/"), false);
  reads.internal = async () => {
    throw new Error("website-sql is down");
  };
  assert.equal(await tournamentPageIsMissing("/tournaments/123456/"), false);

  // It exists.
  reads.external = async () => ({ id: "startgg:1:g2", name: "Winter Clash" });
  assert.equal(await tournamentPageIsMissing("/tournaments/old-name-startgg_1_g2/"), false);
  reads.internal = async () => ({ id: "123456", status: "active" });
  assert.equal(await tournamentPageIsMissing("/tournaments/123456/"), false);
  // A draft is staff-only: the page answers "not found" for it too.
  reads.internal = async () => ({ id: "123456", status: "draft" });
  assert.equal(await tournamentPageIsMissing("/tournaments/123456/"), true);

  // Not a tournament page: nothing is read at all.
  asked.length = 0;
  reads.external = reads.internal = async (id) => {
    asked.push(id);
    return null;
  };
  for (const path of ["/tournaments/", "/tournaments/discovery/x/", "/weekly/", "/home/", null]) {
    assert.equal(await tournamentPageIsMissing(path), false, String(path));
  }
  assert.deepEqual(asked, []);
});
