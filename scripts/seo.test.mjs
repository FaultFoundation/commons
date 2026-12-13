import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Readable tournament URLs, the /tournaments/ filter presets and their
// indexing rules (lib/tournaments-shared.ts, lib/seo-shared.ts). Pure modules,
// loaded the same way as statistics-formats.test.mjs.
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
  runInNewContext(code, { module, exports: module.exports, require: load, console, URL, Date });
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

test("tournament titles and descriptions use only structured facts", () => {
  assert.equal(seo.tournamentTitle("Winter Clash", "Overwatch"), "Esports Commons | Overwatch – Winter Clash Results and Bracket");
  assert.equal(seo.tournamentTitle("ECG Summerfest - Overwatch", "Overwatch"), "Esports Commons | ECG Summerfest - Overwatch Results and Bracket");
  assert.equal(seo.tournamentTitle("Open Queue", null), "Esports Commons | Open Queue Results and Bracket");

  const venue = (source, city, country) => plain(seo.tournamentVenue({ source, city, country }));
  assert.deepEqual(venue("startgg", "Pessac", "FR"), { kind: "in-person", city: "Pessac", country: "FR" });
  assert.deepEqual(venue("faceit", null, "EU"), { kind: "online" });
  assert.deepEqual(venue("startgg", null, "BR"), { kind: "country", country: "BR" });
  assert.deepEqual(venue("startgg", null, null), { kind: "online" });

  assert.equal(
    seo.tournamentDescription({
      game: "Overwatch",
      startAt: new Date("2026-12-20T23:00:00Z"),
      venue: { kind: "in-person", city: "Pessac", country: "FR" },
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
