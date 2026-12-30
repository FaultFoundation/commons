import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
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

test("a list page's description leads with live counts", () => {
  const now = Date.UTC(2026, 11, 27);
  const hour = 3_600_000;
  const smash = "Super Smash Bros. Ultimate";
  const row = (over = {}) => ({ game: smash, country: "US", status: "registration", source: "startgg", city: "Akron", registrationClosesAt: now + hour, ...over });
  const listed = [
    row(), row(), row({ city: null }),
    // Registration closed, still upcoming: not counted as open for sign-ups.
    row({ registrationClosesAt: now - hour }),
    row({ status: "completed" }),
    row({ game: "Rocket League", source: "faceit", city: null, country: "EU" }),
    row({ game: "VALORANT", source: "leagueos", city: null, status: "active", registrationClosesAt: null }),
    row({ game: "Chess", source: null, status: "completed" }),
  ];
  const said = (game, region) => seo.listPageSeo({ game, region, page: 1, unmatched: false }, listed, undefined, now);
  assert.equal(
    said(smash, null).description,
    "3 Super Smash Bros. Ultimate tournaments open for sign-ups, 2 in person. Dates, brackets and links to register on start.gg. Updated daily.",
  );
  assert.equal(
    said(null, null).description,
    "4 esports tournaments open for sign-ups, 2 in person. Dates, brackets and links to register on start.gg and FACEIT. Updated daily.",
  );
  assert.equal(
    said(null, "US").description,
    "3 esports tournaments open for sign-ups in United States, 2 in person. Dates, brackets and links to register on start.gg. Updated daily.",
  );
  // None open for sign-ups: what is upcoming. None upcoming: no count at all.
  assert.equal(said("VALORANT", null).description, "1 upcoming VALORANT tournament. Dates, brackets and results from LeagueOS. Updated daily.");
  assert.match(said("Chess", null).description, /^Chess tournaments in one list.* Past brackets and results\.$/);
  // "Open for sign-ups" is the stage tags' rule (lib/tournament-stage.ts): the
  // platform's "closed" or "not open yet" beats a closing time still ahead, an
  // opening time ahead is not open yet, and nothing known is never open.
  const staged = [
    row(),
    row({ signUps: "closed" }),
    row({ signUps: "unopened" }),
    row({ registrationOpensAt: now + hour }),
    row({ registrationClosesAt: null }),
    row({ registrationClosesAt: null, signUps: "open" }),
  ];
  assert.equal(
    seo.listPageSeo({ game: smash, region: null, page: 1, unmatched: false }, staged, undefined, now).description,
    "2 Super Smash Bros. Ultimate tournaments open for sign-ups. Dates, brackets and links to register on start.gg. Updated daily.",
  );
  // Titles are untouched.
  assert.equal(said(smash, null).title, "Super Smash Bros. Ultimate Tournaments: Upcoming Brackets and Results | Esports Commons");
});

test("filter slugs resolve against what is listed", () => {
  assert.deepEqual(plain(seo.resolveListPreset({}, entries)), { game: null, region: null, page: 1, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "overwatch" }, entries)), { game: "Overwatch", region: null, page: 1, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: ["Rocket-League", "x"], region: "ca" }, entries)), { game: "Rocket League", region: "CA", page: 1, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "chess" }, entries)), { game: null, region: null, page: 1, unmatched: true });
  // "+" is spelled out; the slug it had before still resolves (its canonical
  // is then the new one, built from the game name).
  const plus = [{ game: "Project+" }, { game: "Project M" }];
  assert.equal(seo.gameSlug("Project+"), "project-plus");
  assert.equal(seo.tournamentListPath({ game: "Project+" }), "/tournaments/?game=project-plus");
  assert.deepEqual(plain(seo.resolveListPreset({ game: "project-plus" }, plus)), { game: "Project+", region: null, page: 1, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "project" }, plus)), { game: "Project+", region: null, page: 1, unmatched: false });
  assert.deepEqual(plain(seo.resolveListPreset({ game: "project-m" }, plus)), { game: "Project M", region: null, page: 1, unmatched: false });
  assert.equal(seo.tournamentListPath({ game: "Rocket League", region: "CA" }), "/tournaments/?game=rocket-league&region=ca");
  assert.equal(seo.tournamentListPath({ game: "Super Smash Bros. Ultimate" }), "/tournaments/?game=super-smash-bros-ultimate");
  assert.equal(seo.tournamentListPath(), "/tournaments/");
});

test("one filter with something upcoming is indexable; everything else is not", () => {
  const page = (game, region, unmatched = false) => seo.listPageSeo({ game, region, page: 1, unmatched }, entries);
  const bare = page(null, null);
  assert.equal(bare.index, true);
  assert.equal(bare.canonical, "/tournaments/");

  const game = page("Overwatch", null);
  assert.equal(game.index, true);
  assert.equal(game.canonical, "/tournaments/?game=overwatch");
  assert.equal(game.title, "Overwatch Tournaments: Upcoming Brackets and Results | Esports Commons");
  // Nothing in these rows says sign-ups are open (no closing time, no answer
  // from the platform), so the description counts what is upcoming.
  assert.match(game.description, /^2 upcoming Overwatch tournaments\. /);

  assert.equal(page(null, "US").index, true);
  assert.equal(page(null, "US").title, "Esports Tournaments in United States: Upcoming Brackets and Results | Esports Commons");
  assert.equal(page("Rocket League", null).index, false, "nothing upcoming");
  assert.equal(page("Overwatch", "US").index, false, "combinations stay out of the index");
  assert.equal(page("Overwatch", "US").canonical, "/tournaments/?game=overwatch&region=us");
  assert.equal(page(null, "GLOBAL").index, false, "GLOBAL is not a place");
  const unmatched = page(null, null, true);
  assert.equal(unmatched.index, false);
  assert.equal(unmatched.canonical, null);
});

test("each page of a view has its own address, and is that view again", () => {
  // Page 1 is the view's own address; the order is game, region, page.
  assert.equal(seo.tournamentListPath({ page: 1 }), "/tournaments/");
  assert.equal(seo.tournamentListPath({ page: 2 }), "/tournaments/?page=2");
  assert.equal(seo.tournamentListPath({ game: "Overwatch", page: 3 }), "/tournaments/?game=overwatch&page=3");
  assert.equal(
    seo.tournamentListPath({ game: "Overwatch", region: "north-america", page: 12 }),
    "/tournaments/?game=overwatch&region=north-america&page=12",
  );
  assert.equal(seo.tournamentListPath({ game: "Overwatch", page: 0 }), "/tournaments/?game=overwatch");
  assert.equal(seo.tournamentListPath({ game: "Overwatch", page: null }), "/tournaments/?game=overwatch");

  // `?page=` is read with the filter. Anything that is not a page number
  // names nothing, like a slug that matches no game.
  const preset = (params) => plain(seo.resolveListPreset(params, entries));
  assert.deepEqual(preset({ page: "2" }), { game: null, region: null, page: 2, unmatched: false });
  assert.deepEqual(preset({ page: "1" }), { game: null, region: null, page: 1, unmatched: false });
  assert.deepEqual(preset({ game: "overwatch", page: ["3", "9"] }), { game: "Overwatch", region: null, page: 3, unmatched: false });
  for (const junk of ["0", "-1", "2.5", "two", "1e3", "02", "99999"]) {
    assert.deepEqual(preset({ page: junk }), { game: null, region: null, page: 1, unmatched: true }, junk);
    assert.equal(preset({ game: "overwatch", page: junk }).unmatched, true, junk);
  }

  // A page is canonical to itself, never to page 1, with the view's own
  // title and description, and indexed exactly when its view is.
  const seoOf = (game, region, page, totalPages) =>
    seo.listPageSeo({ game, region, page, unmatched: false }, entries, totalPages);
  const first = seoOf("Overwatch", null, 1, 4);
  const third = seoOf("Overwatch", null, 3, 4);
  assert.equal(first.canonical, "/tournaments/?game=overwatch");
  assert.equal(third.canonical, "/tournaments/?game=overwatch&page=3");
  assert.equal(third.index, true);
  assert.equal(third.title, first.title);
  assert.equal(third.description, first.description);
  assert.equal(seoOf(null, null, 2, 2).canonical, "/tournaments/?page=2");
  assert.equal(seoOf(null, null, 2, 2).index, true);
  // A view that is not indexed has no indexed pages either.
  assert.equal(seoOf("Overwatch", "US", 2, 5).index, false);
  assert.equal(seoOf("Overwatch", "US", 2, 5).canonical, "/tournaments/?game=overwatch&region=us&page=2");
  assert.equal(seoOf("Rocket League", null, 2, 5).index, false, "nothing upcoming");
  // A page past the last one names nothing: noindex, and no canonical.
  const beyond = seoOf("Overwatch", null, 5, 4);
  assert.equal(beyond.index, false);
  assert.equal(beyond.canonical, null);
  // An empty view still has its page 1.
  assert.equal(seoOf(null, null, 1, 0).canonical, "/tournaments/");
  assert.equal(seoOf(null, null, 1, 0).index, true);
  // Not told how many pages there are, the page is taken to exist.
  assert.equal(seo.listPageSeo({ game: null, region: null, page: 7, unmatched: false }, entries).canonical, "/tournaments/?page=7");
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
  const page = (game, region) => seo.listPageSeo({ game, region, page: 1, unmatched: false }, listed);
  assert.match(page(null, "north-america").description, /^2 upcoming esports tournaments in North America\. /);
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

test("a page title says what the page is about first and the site's name last", () => {
  assert.equal(seo.pageTitle("Weekly Tournament Roundup"), "Weekly Tournament Roundup | Esports Commons");
  // The home page is the one title that leads with the name.
  assert.equal(seo.HOME_TITLE, "Esports Commons: Every Tournament in One Place");
  const list = (game, region) => seo.listPageSeo({ game, region, page: 1, unmatched: false }, entries).title;
  for (const title of [list(null, null), list("Overwatch", null), list(null, "US"), list("Overwatch", "north-america")]) {
    assert.match(title, / \| Esports Commons$/);
    assert.doesNotMatch(title, /^Esports Commons/);
  }
  assert.equal(list(null, null), "Esports Tournaments: Upcoming Brackets and Results | Esports Commons");
  assert.equal(list("Overwatch", "north-america"), "Overwatch Tournaments in North America | Esports Commons");
});

test("a card's place: city and state in the US, city and country abroad, nothing guessed", () => {
  const { cardPlace } = seo;
  assert.equal(cardPlace({ city: "Akron", state: "OH", country: "US" }), "Akron, OH");
  assert.equal(cardPlace({ city: "Niagara Falls", state: "ON", country: "CA" }), "Niagara Falls, Canada");
  assert.equal(cardPlace({ city: "Wilhelmshaven", state: "NDS", country: "DE" }), "Wilhelmshaven, Germany");
  // SA is Saudi Arabia in an address, not FACEIT's South America.
  assert.equal(cardPlace({ city: "Riyadh", country: "SA" }), "Riyadh, Saudi Arabia");
  // A state that was never stored is not worked out, and a bare "US" says nothing.
  assert.equal(cardPlace({ city: "Rancho Cordova", state: null, country: "US" }), "Rancho Cordova");
  assert.equal(cardPlace({ city: "Singapore", state: "Singapore", country: "SG" }), "Singapore");
  // No city is no place: a country, or FACEIT's server region, is not one.
  for (const t of [{}, { city: null, country: "US" }, { city: "  ", country: "US" }, { country: "NA" }]) assert.equal(cardPlace(t), null);
  // Played online: the address on file is not where it happens.
  assert.equal(cardPlace({ city: "Phoenix", state: "AZ", country: "US", online: true }), null);
});

test("tournament titles and descriptions use only structured facts", () => {
  assert.equal(seo.tournamentTitle("Winter Clash", "Overwatch"), "Overwatch – Winter Clash Results and Bracket | Esports Commons");
  assert.equal(seo.tournamentTitle("ECG Summerfest - Overwatch", "Overwatch"), "ECG Summerfest - Overwatch Results and Bracket | Esports Commons");
  assert.equal(seo.tournamentTitle("Open Queue", null), "Open Queue Results and Bracket | Esports Commons");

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

test("a venue's stored address is cut only where it repeats the stored city and state", () => {
  const { venueAddressParts } = load("@/lib/seo");
  const parts = (line, city, state) => plain(venueAddressParts(line, city, state));
  assert.deepEqual(parts("6210 200th St SW, Lynnwood, WA 98036, USA", "Lynnwood", "WA"), {
    street: "6210 200th St SW", postalCode: "98036", whole: false,
  });
  // A suite number has its own comma; a Canadian code has a space in it.
  assert.deepEqual(parts("5251 Timberhill Dr, Ste 104, San Antonio, TX 78238, USA", "San Antonio", "TX"), {
    street: "5251 Timberhill Dr, Ste 104", postalCode: "78238", whole: false,
  });
  assert.deepEqual(parts("100 Queen St W, Toronto, ON M5H 2N2, Canada", "toronto", "ON"), {
    street: "100 Queen St W", postalCode: "M5H 2N2", whole: false,
  });
  // No street in the line, or no code after the state: only what is there.
  assert.deepEqual(parts("Logansport, IN 46947, USA", "Logansport", "IN"), {
    street: null, postalCode: "46947", whole: false,
  });
  assert.deepEqual(parts("Kichijōji, Musashino, Tokyo, Japan", "Musashino", "Tokyo"), {
    street: "Kichijōji", postalCode: null, whole: false,
  });
  assert.deepEqual(parts("Springfield, MO, USA", "Springfield", "MO"), {
    street: null, postalCode: null, whole: false,
  });
  // A state that only starts the same way is not the state, and words after
  // it are not a code.
  assert.equal(parts("1 Main St, Troy, MOX 1234, USA", "Troy", "MO").postalCode, null);
  assert.equal(parts("1 Main St, Troy, MO Fairgrounds, USA", "Troy", "MO").postalCode, null);
  // The city written another way, or the code before the city: not cut.
  for (const [line, city, state] of [
    ["1935 County Road B2 W #340, St Paul, MN 55113, USA", "Saint Paul", "MN"],
    ["19 Rue du Château, 44000 Nantes, France", "Nantes", "Pays de la Loire"],
    ["12736 Grant Rd, Cypress, TX 77429, USA", "Houston", "TX"],
  ]) {
    assert.deepEqual(parts(line, city, state), { street: null, postalCode: null, whole: true }, line);
  }
});

test("an in-person tournament's Event gives the venue's address and where to sign up", () => {
  const { externalTournamentSeo } = load("@/lib/seo");
  const SOON = Date.now() + 5 * 86_400_000;
  const base = {
    id: "startgg:982426:g1386",
    source: "startgg",
    name: "Best Of XII",
    game: "Super Smash Bros. Ultimate",
    city: "Lynnwood",
    state: "WA",
    country: "US",
    status: "registration",
    startAt: new Date(SOON),
    endAt: null,
    organizer: "ECG",
    organizerUrl: "https://www.start.gg/user/abc",
    url: "https://www.start.gg/tournament/best-of-xii",
    bannerUrl: null,
    numAttendees: 12,
    registrationClosesAt: new Date(SOON - 3_600_000),
    facts: {
      venueName: "The Laboratory",
      venueAddress: "6210 200th St SW, Lynnwood, WA 98036, USA",
      fee: { min: 5, max: 10, currency: "USD" },
      registrationOpensAt: null,
    },
  };
  const eventOf = (over = {}) =>
    plain(
      externalTournamentSeo({ ...base, ...over, facts: { ...base.facts, ...over.facts } }).jsonLd.find(
        (item) => item["@type"] === "Event",
      ),
    );

  const event = eventOf();
  assert.deepEqual(event.location, {
    "@type": "Place",
    name: "The Laboratory",
    address: {
      "@type": "PostalAddress",
      streetAddress: "6210 200th St SW",
      postalCode: "98036",
      addressLocality: "Lynnwood",
      addressRegion: "WA",
      addressCountry: "US",
    },
  });
  assert.equal(event.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
  // Registration is open: the provider's page, the lowest stated fee.
  assert.deepEqual(event.offers, {
    "@type": "Offer",
    url: "https://www.start.gg/tournament/best-of-xii",
    availability: "https://schema.org/InStock",
    price: 5,
    priceCurrency: "USD",
  });

  // No venue name stored: the place, as before. No address stored: the city,
  // state and country alone, as before.
  assert.equal(eventOf({ facts: { venueName: null } }).location.name, "Lynnwood, WA");
  assert.deepEqual(eventOf({ facts: { venueName: null, venueAddress: null } }).location, {
    "@type": "Place",
    name: "Lynnwood, WA",
    address: { "@type": "PostalAddress", addressLocality: "Lynnwood", addressRegion: "WA", addressCountry: "US" },
  });
  // An address that cannot be cut exactly is given whole, never split by guess.
  const whole = eventOf({ city: "Houston", state: "TX", facts: { venueAddress: "12736 Grant Rd, Cypress, TX 77429, USA" } });
  assert.deepEqual(whole.location.address, {
    "@type": "PostalAddress",
    streetAddress: "12736 Grant Rd, Cypress, TX 77429, USA",
    addressLocality: "Houston",
    addressRegion: "TX",
    addressCountry: "US",
  });

  // A fee with no currency, or no fee: the link, and no price. Never 0.
  assert.equal("price" in eventOf({ facts: { fee: { min: 5, max: 5, currency: null } } }).offers, false);
  assert.equal("price" in eventOf({ facts: { fee: null } }).offers, false);
  // The provider SAYS free: 0 is a stored fact.
  assert.equal(eventOf({ facts: { fee: { min: 0, max: 0, currency: "USD" } } }).offers.price, 0);
  // Registration not open yet.
  const later = new Date(Date.now() + 86_400_000);
  const pre = eventOf({ facts: { registrationOpensAt: later } }).offers;
  assert.equal(pre.availability, "https://schema.org/PreOrder");
  assert.equal(pre.validFrom, later.toISOString());
  // No closing time stored but the platform says sign-ups are open: the link,
  // with no claim about availability. With neither known, nothing is offered:
  // an unknown is not "open". Once under way there is nothing to offer.
  assert.deepEqual(eventOf({ registrationClosesAt: null, signUps: "open", facts: { fee: null } }).offers, {
    "@type": "Offer",
    url: "https://www.start.gg/tournament/best-of-xii",
  });
  assert.equal("offers" in eventOf({ registrationClosesAt: null, facts: { fee: null } }), false);
  // The platform says sign-ups are shut, whatever the closing time says.
  assert.equal("offers" in eventOf({ signUps: "closed" }), false);
  assert.equal("offers" in eventOf({ registrationClosesAt: null, status: "active" }), false);
  // Registration closed, the tournament over or called off, or no provider
  // page we link: no offer.
  assert.equal("offers" in eventOf({ registrationClosesAt: new Date(Date.now() - 1000) }), false);
  assert.equal("offers" in eventOf({ status: "completed" }), false);
  assert.equal("offers" in eventOf({ status: "cancelled" }), false);
  assert.equal("offers" in eventOf({ url: null }), false);
  assert.equal("offers" in eventOf({ url: "https://verifyourfaceit.com/x" }), false);
  // Online: no street address to give, and the offer follows the same rule.
  const online = eventOf({ source: "faceit", city: null, state: null, country: "EU", url: "https://www.faceit.com/en/championship/abc" });
  assert.deepEqual(online.location, { "@type": "VirtualLocation", url: "https://www.faceit.com/en/championship/abc" });
  assert.equal(online.offers.url, "https://www.faceit.com/en/championship/abc");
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

test("the URL's page is the page the server renders, over whatever was remembered", () => {
  // No page in the URL: nothing changes, and the default is still the default.
  assert.equal(list.fallbackListState(null, 1), list.DEFAULT_LIST_STATE);
  assert.equal(list.fallbackListState(null, 3).page, 3);
  assert.deepEqual(plain(list.fallbackListState(null, 3).games), []);
  const preset = { games: ["Overwatch"], countries: [] };
  const paged = list.fallbackListState(preset, 2);
  assert.deepEqual(plain(paged.games), ["Overwatch"]);
  assert.equal(paged.page, 2);

  const remembered = {
    ...list.DEFAULT_LIST_STATE,
    page: 4,
    games: ["Rocket League", "VALORANT"],
    filters: { ...EMPTY_FILTERS, venue: "online" },
  };
  // A bare page link keeps every remembered filter and moves only the page.
  const moved = list.withUrlState(remembered, null, 2);
  assert.deepEqual(plain(moved.games), ["Rocket League", "VALORANT"]);
  assert.equal(moved.filters.venue, "online");
  assert.equal(moved.page, 2);
  // The bare list says nothing about the page: it stays where it was left.
  assert.equal(list.withUrlState(remembered, null, 1), remembered);
  // A filter link with no page still starts at page 1; with one, at that page.
  assert.equal(list.withUrlState(remembered, preset, 1).page, 1);
  assert.equal(list.withUrlState(remembered, preset, 3).page, 3);
  assert.deepEqual(plain(list.withUrlState(remembered, preset, 3).games), ["Overwatch"]);

  // What the server renders for ?page=2 is page 2 of the default view, and
  // the pages between them hold every upcoming tournament exactly once.
  const tournaments = Array.from({ length: 30 }, (_, i) => entry(`t${i}`, { startsIn: i + 1 }));
  const pageOf = (page) =>
    list.deriveListView({
      tournaments,
      query: list.fallbackListState(null, page),
      layout: "modern",
      follows: [],
      now: NOW,
      today: TODAY,
    });
  const second = pageOf(2);
  assert.equal(second.page, 2);
  assert.equal(second.totalPages, 3);
  assert.equal(second.pageItems[0].id, "t13");
  const linked = [1, 2, 3].flatMap((page) => ids(pageOf(page).pageItems));
  assert.equal(new Set(linked).size, 29);
  assert.deepEqual([pageOf(1).featured.id, ...linked].sort(), ids(tournaments).sort());
  // A page past the end is the last page, and says which page it is.
  assert.equal(pageOf(9).page, 3);
});

/** The list component itself, rendered to HTML as the server renders it: a
    loader for .tsx, like leagueos.test.mjs's, for the one test below. */
function renderList(props) {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const modules = new Map();
  const loadTsx = (name, parent = root) => {
    if (name === "next/navigation") {
      return { useRouter: () => ({ refresh() {} }), usePathname: () => "/tournaments/", useSearchParams: () => new URLSearchParams() };
    }
    if (!name.startsWith("@/") && !name.startsWith(".")) return require(name);
    const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(parent, name);
    const path = [".ts", ".tsx"].map((ext) => base + ext).find(existsSync);
    if (!path) throw new Error(`Missing test module: ${base}`);
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    runInNewContext(code, { module, exports: module.exports, require: (n) => loadTsx(n, dirname(path)), console, URL, URLSearchParams, Date, Intl, setTimeout, clearTimeout });
    return module.exports;
  };
  const { TournamentList } = loadTsx("@/components/dashboard/tournaments/TournamentList");
  return renderToStaticMarkup(React.createElement(TournamentList, { initialLayout: "cards", signedIn: false, ...props }));
}

test("the page numbers are links on the page that owns the URL, and buttons anywhere else", () => {
  // Enough for several pages at any layout's page size.
  const tournaments = Array.from({ length: 80 }, (_, i) => ({
    ...entry(`startgg:${i + 1}:g2`, { startsIn: i + 1 }),
    name: `Cup ${i + 1}`,
    startsAt: Date.now() + (i + 1) * 86_400_000,
  }));
  /** Each pager control as `tag href label-or-state`. */
  const pager = (html) =>
    Array.from(html.matchAll(/<(a|span|button)\b([^>]*)class="ff-pager__btn[^"]*"([^>]*)>/g), (m) => {
      const attrs = m[2] + m[3];
      const pick = (name) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1];
      return [m[1], pick("href")?.replaceAll("&amp;", "&") ?? "", pick("aria-label") ?? (pick("aria-current") ? "current" : "")].join(" ").trim();
    });
  const preset = { games: ["Overwatch"], countries: [] };
  const base = "/tournaments/?game=overwatch";
  const address = /^a \/tournaments\/\?game=overwatch(&page=([2-9]|[1-9]\d+))?( |$)/;

  // /tournaments/?game=overwatch: every other page is an <a href> a crawler
  // can follow, and page 1 is the view's own address, with no page in it.
  const first = pager(renderList({ tournaments, syncUrl: true, preset }));
  assert.deepEqual(first.slice(0, 3), ["span  Previous page", `a ${base} current`, `a ${base}&page=2`]);
  assert.equal(first.at(-1), `a ${base}&page=2 Next page`);
  assert.ok(first.slice(1).every((control) => address.test(control)), first.join(" | "));
  assert.equal(first.some((control) => control.startsWith("button")), false);

  // The server renders the URL's page, and its links are that page's.
  const second = pager(renderList({ tournaments, syncUrl: true, preset, urlPage: 2 }));
  assert.deepEqual(second.slice(0, 4), [
    `a ${base} Previous page`,
    `a ${base}`,
    `a ${base}&page=2 current`,
    `a ${base}&page=3`,
  ]);
  assert.equal(second.at(-1), `a ${base}&page=3 Next page`);
  assert.ok(second.every((control) => address.test(control)), second.join(" | "));

  // A list that does not own the URL (an organizer's page, the Home tile)
  // keeps buttons: its page 2 has no address of its own.
  const elsewhere = pager(renderList({ tournaments, stateKey: null }));
  assert.ok(elsewhere.length >= 4);
  assert.ok(elsewhere.every((control) => control.startsWith("button")), elsewhere.join(" | "));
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

test("an open tournament's title and description say Sign Up, and go back when registration closes", () => {
  const { externalTournamentSeo } = load("@/lib/seo");
  const venue = { kind: "in-person", city: "Akron", state: "OH", country: "US" };
  const start = new Date("2027-01-16T23:00:00Z");
  assert.equal(
    seo.openTournamentTitle("Rootown Rumble 6", "Super Smash Bros. Melee", venue, start),
    "Super Smash Bros. Melee – Rootown Rumble 6 Sign Up, Akron, OH, Jan 16 | Esports Commons",
  );
  // The game is said once, the place only for a venue with a city, the day only when known.
  assert.equal(seo.openTournamentTitle("Melee Monday", "melee", { kind: "online" }, null), "Melee Monday Sign Up | Esports Commons");
  assert.equal(seo.openTournamentTitle("Open Cup", null, { kind: "country", country: "BR" }, start), "Open Cup Sign Up, Jan 16 | Esports Commons");
  const said = (registration) =>
    seo.tournamentDescription({ game: "Overwatch", startAt: start, venue, organizer: "ECG", platform: "start.gg", entrants: 6, registration });
  assert.equal(
    said({ closesAt: new Date("2027-01-15T23:00:00Z") }),
    "Registration is open until Jan 15, 2027. Overwatch tournament on Jan 16, 2027, in Akron, OH, United States. Hosted by ECG on start.gg. 6 entrants. Sign up, or see who has entered.",
  );
  assert.match(said({ closesAt: null }), /^Registration is open\. Overwatch tournament /);
  assert.match(said(null), /^Overwatch tournament .* See the bracket, standings and results\.$/);

  // On the page: the one rule that decides the Event's offer decides the title.
  const soon = Date.now() + 5 * 86_400_000;
  const page = (over) =>
    externalTournamentSeo({
      id: "startgg:1:g2", source: "startgg", name: "Rootown Rumble 6", game: "Super Smash Bros. Melee",
      city: "Akron", state: "OH", country: "US", status: "registration", startAt: new Date(soon), endAt: null,
      organizer: null, organizerUrl: null, url: "https://www.start.gg/tournament/rootown-rumble-6", bannerUrl: null,
      numAttendees: 0, registrationClosesAt: new Date(soon - 3_600_000), facts: null, ...over,
    }).metadata;
  const open = page({});
  assert.match(open.title.absolute, /^Super Smash Bros\. Melee – Rootown Rumble 6 Sign Up, Akron, OH, .* \| Esports Commons$/);
  assert.match(open.description, /^Registration is open until /);
  assert.equal(open.robots, undefined);
  for (const closed of [page({ registrationClosesAt: new Date(Date.now() - 1000) }), page({ signUps: "closed" }), page({ facts: { registrationOpensAt: new Date(soon - 7_200_000) } }), page({ status: "completed" }), page({ status: "active", registrationClosesAt: null })]) {
    assert.equal(closed.title.absolute, "Super Smash Bros. Melee – Rootown Rumble 6 Results and Bracket | Esports Commons");
    assert.doesNotMatch(closed.description, /Registration|Sign up/);
  }
  // A history-only tile is out of the index, whatever its state; its links are still followed.
  assert.deepEqual(plain(page({ listedOnly: true }).robots), { index: false });
  assert.deepEqual(plain(page({ listedOnly: true, status: "completed" }).robots), { index: false });
  // A cancelled tournament on the list stays indexed (2026-12-18).
  assert.equal(page({ status: "cancelled" }).robots, undefined);
  // One its platform has deleted does not (2026-12-30).
  assert.deepEqual(plain(page({ status: "cancelled", offSearch: true }).robots), { index: false });
});

test("a league page is indexable only while it is a stored league of two or more with registration open", () => {
  const list = load("@/lib/tournament-list-shared");
  const now = Date.UTC(2026, 11, 27);
  const hour = 3_600_000;
  const row = (id, over = {}, facts = {}) => ({
    id, name: id, status: "registration", source: "startgg", sourceTournamentId: id.split(":")[1], game: "Overwatch",
    registrationClosesAt: now + hour,
    discovery: { leagueTag: "series", seriesId: "league:lg_a", seriesName: "Alpha Series", ...facts },
    ...over,
  });
  const all = [
    // Two tournaments, one still open: indexable.
    row("startgg:1"), row("startgg:2", { status: "completed" }),
    // One tournament in two games is one tournament: not a league yet.
    row("startgg:3:g1", { sourceTournamentId: "3" }, { seriesId: "league:lg_b", seriesName: "Beta" }),
    row("startgg:3:g2", { sourceTournamentId: "3", game: "VALORANT" }, { seriesId: "league:lg_b", seriesName: "Beta" }),
    // Two tournaments, registration closed on both.
    row("startgg:4", { registrationClosesAt: now - hour }, { seriesId: "league:lg_c", seriesName: "Gamma" }),
    row("startgg:5", { status: "active", registrationClosesAt: null }, { seriesId: "league:lg_c", seriesName: "Gamma" }),
    // Inferred from titles (no leagueTag): never.
    row("startgg:6", {}, { leagueTag: undefined, seriesId: "series:guess", seriesName: "Guess" }),
    row("startgg:7", {}, { leagueTag: undefined, seriesId: "series:guess", seriesName: "Guess" }),
    // A LeagueOS league is its provider parent.
    row("leagueos:x:1", { source: "leagueos", sourceTournamentId: "x:1", game: "Rocket League" }, { leagueTag: "league", providerParentId: "series:leagueos:x", providerParentName: "X League", seriesId: null }),
    row("leagueos:x:2", { source: "leagueos", sourceTournamentId: "x:2", game: "Rocket League" }, { leagueTag: "league", providerParentId: "series:leagueos:x", providerParentName: "X League", seriesId: null }),
    row("leagueos:x:3", { source: "leagueos", sourceTournamentId: "x:3", game: "VALORANT" }, { leagueTag: "league", providerParentId: "series:leagueos:x", providerParentName: "X League", seriesId: null }),
  ];
  assert.deepEqual(plain(list.openLeagues(all, now)), [
    { id: "league:lg_a", name: "Alpha Series", open: 1, size: 2, games: ["Overwatch"] },
    { id: "series:leagueos:x", name: "X League", open: 3, size: 3, games: ["Rocket League", "VALORANT"] },
  ]);
  assert.equal(list.openLeague("league:lg_a", all, now).open, 1);
  for (const id of ["league:lg_b", "league:lg_c", "series:guess", "nope"]) assert.equal(list.openLeague(id, all, now), null, id);
  // Later, with every registration closed, nothing is.
  assert.deepEqual(plain(list.openLeagues(all, now + 2 * hour)), []);

  assert.equal(
    seo.leagueDescription({ name: "Alpha Series", kind: "series", open: 1, size: 2, games: ["Overwatch"] }),
    "Alpha Series is an Overwatch series with 1 tournament open for registration, 2 in all. See the dates, sign up, and follow the brackets and results.",
  );
  assert.equal(
    seo.leagueDescription({ name: "X League", kind: "league", open: 3, size: 3, games: ["Rocket League", "VALORANT"] }),
    "X League is a multi-game league with 3 tournaments open for registration. See the dates, sign up, and follow the brackets and results.",
  );
  assert.match(seo.leagueDescription({ name: "Y", kind: "league", open: 2, size: 5, games: [] }), /^Y is an esports league with 2 tournaments open for registration, 5 in all\./);
});

test("the sitemap is three files, and a tournament is in exactly one of them", () => {
  const seo = load("@/lib/seo-shared");
  const now = Date.UTC(2026, 11, 26);
  const hour = 3_600_000;
  assert.deepEqual([...seo.SITEMAP_FILES], ["pages", "open", "closed"]);
  assert.equal(seo.sitemapFilePath("open"), "/sitemap/open.xml");
  // Only the three names are files; anything else is not found.
  assert.equal(seo.sitemapFileNamed("open.xml"), "open");
  assert.equal(seo.sitemapFileNamed("pages.xml"), "pages");
  for (const junk of ["open", "nope.xml", ".xml", "open.xml.xml", "OPEN.xml"]) {
    assert.equal(seo.sitemapFileNamed(junk), null, junk);
  }
  // Open while its stored closing time is ahead, whatever else it says.
  assert.equal(seo.sitemapFileOf({ status: "registration", registrationClosesAt: now + hour }, now), "open");
  assert.equal(seo.sitemapFileOf({ status: "active", registrationClosesAt: now + hour }, now), "open");
  assert.equal(seo.sitemapFileOf({ status: "registration", registrationClosesAt: now - hour }, now), "closed");
  // No closing time stored: open only where the platform says so.
  assert.equal(seo.sitemapFileOf({ status: "registration", signUps: "open" }, now), "open");
  assert.equal(seo.sitemapFileOf({ status: "registration", registrationClosesAt: null }, now), "closed");
  assert.equal(seo.sitemapFileOf({ status: "registration" }, now), "closed");
  // The platform says sign-ups are shut: closed, whatever the closing time.
  assert.equal(seo.sitemapFileOf({ status: "registration", registrationClosesAt: now + hour, signUps: "closed" }, now), "closed");
  assert.equal(seo.sitemapFileOf({ status: "active", registrationClosesAt: now + hour, signUps: "closed" }, now), "closed");
  assert.equal(seo.sitemapFileOf({ status: "active", registrationClosesAt: null }, now), "closed");
  // Over or called off is closed even with a closing time still ahead.
  assert.equal(seo.sitemapFileOf({ status: "completed", registrationClosesAt: now + hour }, now), "closed");
  assert.equal(seo.sitemapFileOf({ status: "cancelled", registrationClosesAt: now + hour }, now), "closed");
});

test("a sitemap file is XML: a URL with two parameters is escaped", () => {
  const seo = load("@/lib/seo-shared");
  const view = `${seo.SITE_ORIGIN}${seo.tournamentListPath({ game: "Overwatch", region: "north-america" })}`;
  assert.ok(view.includes("&"), "the view this is about has two parameters");
  const xml = seo.sitemapXml([
    { url: `${seo.SITE_ORIGIN}/` },
    { url: view },
    { url: `${seo.SITE_ORIGIN}/t/1/`, lastModified: new Date(Date.UTC(2026, 11, 1)) },
  ]);
  assert.equal(
    xml,
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `<url><loc>https://commons.fault.foundation/</loc></url>\n` +
      `<url><loc>https://commons.fault.foundation/tournaments/?game=overwatch&amp;region=north-america</loc></url>\n` +
      `<url><loc>https://commons.fault.foundation/t/1/</loc><lastmod>2026-12-01T00:00:00.000Z</lastmod></url>\n` +
      `</urlset>\n`,
  );
  // No "&" is left that does not start an entity.
  assert.equal(/&(?!amp;|lt;|gt;|quot;|apos;)/.test(xml), false);
  assert.equal(seo.xmlText(`a&b<c>d"e'f`), "a&amp;b&lt;c&gt;d&quot;e&apos;f");
  assert.equal(seo.sitemapXml([]), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n`);
  // The index names the three files, in order.
  const index = seo.sitemapIndexXml(seo.SITEMAP_FILES.map((file) => `${seo.SITE_ORIGIN}${seo.sitemapFilePath(file)}`));
  assert.deepEqual(
    Array.from(index.matchAll(/<sitemap><loc>([^<]+)<\/loc><\/sitemap>/g), (m) => m[1]),
    [
      "https://commons.fault.foundation/sitemap/pages.xml",
      "https://commons.fault.foundation/sitemap/open.xml",
      "https://commons.fault.foundation/sitemap/closed.xml",
    ],
  );
  assert.match(index, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<sitemapindex xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">\n/);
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
