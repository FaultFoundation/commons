import { evaluate } from "./validate-league-links.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { drizzle } from "drizzle-orm/d1";

// The scraper's stored leagues (its migration 0021), as the Commons reads
// them:
//   - what they do to the tournament list: a start.gg or FACEIT tournament
//     takes its series from the league stored for it, and none when it is in
//     no shown league; LeagueOS, reviewed and non-scraper rows keep theirs;
//   - the read itself, against a cen-sql with no league tables (the Commons
//     ships first), with empty ones, and with leagues in every standing;
//   - a league page's profile: an address from before stored leagues opens
//     the league its tournaments are in now, and a circuit lists its leagues.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");

function loader(mocks = {}) {
  const modules = new Map();
  function load(id) {
    if (id in mocks) return mocks[id];
    if (!id.startsWith("@/")) return require(id);
    if (modules.has(id)) return modules.get(id);
    const path = resolve(root, id.slice(2) + ".ts");
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    modules.set(id, exports);
    runInNewContext(code, { exports, require: load, Date, URL, console: { ...console, error() {} } }, { filename: path });
    return exports;
  }
  return load;
}
// Modules run in their own realm, so compare what they return as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, ...message) => assert.deepEqual(plain(actual), plain(expected), ...message);

// ---------------------------------------------------------------------------
// The list (pure)
// ---------------------------------------------------------------------------

const shared = loader()("@/lib/stored-leagues-shared");
const facts = (over = {}) => ({
  audience: "open", venue: "online", competition: "tournament", organizationId: "organization:x", seriesId: null,
  featured: false, reasons: ["inferred"], reviewed: false, ...over,
});
const entry = (id, source, sourceTournamentId, discovery = facts()) => ({ id, name: id, source, sourceTournamentId, discovery });
const stored = () => ({
  leagues: new Map([
    ["lg_bsb", { tag: "series", name: "Bay State Beatdown" }],
    ["lg_pro", { tag: "league", name: "Owner Pro League" }],
    ["lg_ien", { tag: "league", name: "Indiana Esports Network" }],
    ["lg_tour", { tag: "circuit", name: "World Tour 2026" }],
  ]),
  tournaments: new Map([
    ["startgg:1", "lg_bsb"], ["startgg:2", "lg_bsb"], ["faceit:9", "lg_pro"], ["leagueos:ien:1", "lg_ien"],
  ]),
  stops: new Map([["startgg:2", ["lg_tour"]], ["startgg:7", ["lg_tour", "lg_gone"]]]),
});

test("with nothing stored the list is exactly what it was", () => {
  const entries = [entry("a", "startgg", "1", facts({ seriesId: "series:old" }))];
  assert.equal(shared.applyStoredLeagues(entries, null), entries);
  assert.equal(shared.applyStoredLeagues(entries, { leagues: new Map(), tournaments: new Map(), stops: new Map() }), entries);
});

test("a start.gg or FACEIT tournament takes the league stored for it, and none otherwise", () => {
  const before = [
    // Both games' rows of one tournament, split by the old title inference.
    entry("startgg:1:g1", "startgg", "1", facts({ seriesId: "series:multigame:startgg:1", seriesName: "Bay State Beatdown 21" })),
    entry("startgg:1:g2", "startgg", "1", facts({ seriesId: "series:multigame:startgg:1", seriesName: "Bay State Beatdown 21" })),
    entry("startgg:2", "startgg", "2", facts({ seriesId: "series:old-b", seriesName: "Bay State Beatdown #22: Holiday Bash" })),
    entry("faceit:9", "faceit", "9"),
    // In no shown league: one tournament is not a league.
    entry("startgg:5", "startgg", "5", facts({ seriesId: "series:tournament:startgg:5", seriesName: "Summer League Finals" })),
  ];
  const after = shared.applyStoredLeagues(before, stored());
  eq(after.map((t) => [t.id, t.discovery.seriesId, t.discovery.seriesName ?? null, t.discovery.leagueTag ?? null, t.discovery.legacySeriesId ?? null]), [
    ["startgg:1:g1", "league:lg_bsb", "Bay State Beatdown", "series", "series:multigame:startgg:1"],
    ["startgg:1:g2", "league:lg_bsb", "Bay State Beatdown", "series", "series:multigame:startgg:1"],
    ["startgg:2", "league:lg_bsb", "Bay State Beatdown", "series", "series:old-b"],
    ["faceit:9", "league:lg_pro", "Owner Pro League", "league", null],
    ["startgg:5", null, null, null, "series:tournament:startgg:5"],
  ]);
  // The input is not changed in place: the cached list is shared.
  assert.equal(before[0].discovery.seriesId, "series:multigame:startgg:1");
  assert.equal(shared.storedLeagueId("league:lg_bsb"), "lg_bsb");
  assert.equal(shared.storedLeagueId("series:leagueos:ien"), null);
  assert.equal(shared.storedLeagueId("league:"), null);
});

test("LeagueOS, reviewed and non-scraper rows keep their grouping", () => {
  const leagueos = entry("leagueos:ien:1", "leagueos", "ien:1", facts({ seriesId: "series:competition:x", providerParentId: "series:leagueos:ien" }));
  const reviewed = entry("startgg:1", "startgg", "1", facts({ seriesId: "series:staff", reviewed: true }));
  const discord = entry("discord:3", "discord", "3", facts({ seriesId: "series:discord" }));
  const internal = { id: "123456", name: "Ours", discovery: facts({ seriesId: "series:ours" }) };
  const [a, b, c, d] = shared.applyStoredLeagues([leagueos, reviewed, discord, internal], stored());
  // Its group is the league's site, already in links and follows: only the tag is added.
  eq([a.discovery.seriesId, a.discovery.providerParentId, a.discovery.leagueTag], ["series:competition:x", "series:leagueos:ien", "league"]);
  eq([b.discovery.seriesId, b.discovery.leagueTag ?? null, b.discovery.legacySeriesId ?? null], ["series:staff", null, null]);
  assert.equal(c, discord);
  assert.equal(d, internal);
});

test("a circuit marks its stops and takes none of them out of their league", () => {
  const [stop, lone] = shared.applyStoredLeagues([entry("startgg:2", "startgg", "2"), entry("startgg:7", "startgg", "7")], stored());
  eq([stop.discovery.seriesId, stop.discovery.circuits], ["league:lg_bsb", [{ id: "league:lg_tour", name: "World Tour 2026" }]]);
  // A stop in no league is still a stop; a circuit that is not shown is not listed.
  eq([lone.discovery.seriesId, lone.discovery.circuits], [null, [{ id: "league:lg_tour", name: "World Tour 2026" }]]);
});

test("a follow made before stored leagues still counts for the league a tournament is in now", () => {
  const { matchesDiscovery, EMPTY_FILTERS } = loader()("@/lib/discovery-shared");
  const [t] = shared.applyStoredLeagues([entry("startgg:2", "startgg", "2", facts({ seriesId: "series:old-b" }))], stored());
  const following = { ...EMPTY_FILTERS, following: true };
  const row = { ...t, status: "active", startsAt: 1, featured: false, game: "Overwatch" };
  const now = 10, games = new Set();
  assert.equal(matchesDiscovery(row, following, ["series:old-b"], now, games), true, "the old id");
  assert.equal(matchesDiscovery(row, following, ["league:lg_bsb"], now, games), true, "the league's own id");
  assert.equal(matchesDiscovery(row, following, ["league:lg_tour"], now, games), true, "a circuit it is a stop of");
  assert.equal(matchesDiscovery(row, following, ["series:other"], now, games), false);
});

// ---------------------------------------------------------------------------
// The read
// ---------------------------------------------------------------------------

/** drizzle-cen/ applied in order; `through` stops after that file's prefix. */
function cenSqlite(through) {
  const sqlite = new DatabaseSync(":memory:");
  const dir = resolve(root, "drizzle-cen");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(resolve(dir, file), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) sqlite.exec(statement);
    }
    if (through && file.startsWith(through)) break;
  }
  return sqlite;
}

function cenDb(sqlite) {
  const client = {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async raw() { const stmt = sqlite.prepare(sql); stmt.setReturnArrays(true); return stmt.all(...params); },
            async all() { return { results: sqlite.prepare(sql).all(...params), meta: {} }; },
            async run() { return sqlite.prepare(sql).run(...params); },
          };
        },
      };
    },
    async batch(statements) { return Promise.all(statements.map((s) => s.all())); },
  };
  return drizzle(client);
}

const reader = (db) => loader({ "@/lib/cen-db": { getCenDb: () => db } })("@/lib/stored-leagues");

test("no binding, no tables yet, or tables nothing has filled: nothing stored", async () => {
  assert.equal(await reader(null).readStoredLeagues(), null);
  const before = cenSqlite("0019");
  const empty = cenSqlite();
  try {
    assert.ok(!before.prepare("SELECT name FROM sqlite_master WHERE name = 'leagues'").get(), "the mirror as it stood before the league tables");
    assert.equal(await reader(cenDb(before)).readStoredLeagues(), null);
    assert.equal(await reader(cenDb(before)).resolveLeagueAlias("lg_x"), null);
    assert.equal(await reader(cenDb(empty)).readStoredLeagues(), null);
    // Leagues, but none shown: still nothing to replace the old grouping with.
    empty.exec("INSERT INTO leagues (id, tag, name, status) VALUES ('lg_r', 'series', 'Held', 'review'), ('lg_s', 'series', 'One', 'single')");
    assert.equal(await reader(cenDb(empty)).readStoredLeagues(), null);
  } finally {
    before.close();
    empty.close();
  }
});

test("only shown leagues and shown links are read", async () => {
  const sqlite = cenSqlite();
  try {
    sqlite.exec(`
      INSERT INTO leagues (id, tag, name, status, merged_into) VALUES
        ('lg_bsb', 'series', ' Bay State Beatdown ', 'shown', NULL),
        ('lg_tour', 'circuit', 'World Tour 2026', 'shown', NULL),
        ('lg_held', 'series', 'Held For Review', 'review', NULL),
        ('lg_hidden', 'league', 'Taken Down', 'hidden', NULL),
        ('lg_old', 'series', 'Merged Away', 'shown', 'lg_bsb'),
        ('lg_noname', 'series', NULL, 'shown', NULL),
        ('lg_junk', 'tag', 'Not A Tag', 'shown', NULL);
      INSERT INTO league_tournaments (source, source_tournament_id, league_id, flag) VALUES
        ('startgg', '1', 'lg_bsb', 'confirmed'),
        ('startgg', '2', 'lg_bsb', 'corroborated'),
        ('startgg', '3', 'lg_bsb', 'probable'),
        ('startgg', '4', 'lg_held', 'confirmed'),
        ('startgg', '5', NULL, 'confirmed'),
        ('startgg', '6', 'lg_old', 'confirmed');
      INSERT INTO circuit_stops (circuit_id, source, source_tournament_id) VALUES
        ('lg_tour', 'startgg', '2'), ('lg_tour', 'startgg', '9'), ('lg_held', 'startgg', '2');
      INSERT INTO league_aliases (alias, league_id) VALUES ('lg_old', 'lg_bsb');
    `);
    const { readStoredLeagues, resolveLeagueAlias } = reader(cenDb(sqlite));
    const read = await readStoredLeagues();
    eq([...read.leagues], [["lg_bsb", { tag: "series", name: "Bay State Beatdown" }], ["lg_tour", { tag: "circuit", name: "World Tour 2026" }]]);
    eq([...read.tournaments], [["startgg:1", "lg_bsb"], ["startgg:2", "lg_bsb"]]);
    eq([...read.stops], [["startgg:2", ["lg_tour"]], ["startgg:9", ["lg_tour"]]]);
    assert.equal(await resolveLeagueAlias("lg_old"), "lg_bsb");
    assert.equal(await resolveLeagueAlias("lg_bsb"), null);
  } finally {
    sqlite.close();
  }
});

// ---------------------------------------------------------------------------
// The league page's profile
// ---------------------------------------------------------------------------

function profiles(entries, aliases = {}) {
  const load = loader({
    react: { cache: (f) => f },
    "@/lib/db": { getDb: () => ({ select: () => ({ from: () => ({}) }), batch: async () => [[], [], []] }) },
    "@/db/schema": {},
    "@/lib/tournament-entries": { loadTournamentEntries: async () => entries },
    "@/lib/stored-leagues": { resolveLeagueAlias: async (id) => aliases[id] ?? null },
  });
  return load("@/lib/series-profile").getSeriesProfile;
}

const listed = (id, source, sourceTournamentId, name, over = {}) => ({
  ...entry(id, source, sourceTournamentId, facts(over.discovery)),
  name, status: "completed", startsAt: over.startsAt ?? 1000, endsAt: 2000, featured: false, game: "Overwatch", organizer: "abc",
});

test("an address from before stored leagues opens the league its tournaments are in now", async () => {
  const entries = shared.applyStoredLeagues(
    [
      listed("startgg:1", "startgg", "1", "Bay State Beatdown 21", { discovery: { seriesId: "series:old-a", seriesName: "Bay State Beatdown" } }),
      listed("startgg:2", "startgg", "2", "Bay State Beatdown #22: Holiday Bash", { discovery: { seriesId: "series:old-b" } }),
      listed("startgg:5", "startgg", "5", "Summer League Finals", { discovery: { seriesId: "series:old-c" } }),
    ],
    stored(),
  );
  const getSeriesProfile = profiles(entries, { lg_merged: "lg_bsb" });
  const league = await getSeriesProfile("league:lg_bsb");
  eq([league.profile.id, league.profile.name, league.kindLabel, league.isLeague, league.tournaments.map((t) => t.id).sort()], [
    "league:lg_bsb", "Bay State Beatdown", "Series", false, ["startgg:1", "startgg:2"],
  ]);
  // Both of the groups the title inference had split it into.
  for (const old of ["series:old-a", "series:old-b", encodeURIComponent("series:old-b")]) {
    assert.equal((await getSeriesProfile(old)).profile.id, "league:lg_bsb", old);
  }
  // A league merged into another, by its stored id.
  assert.equal((await getSeriesProfile("league:lg_merged")).profile.id, "league:lg_bsb");
  // A group whose tournament is in no league now names nothing.
  assert.equal(await getSeriesProfile("series:old-c"), null);
  assert.equal(await getSeriesProfile("league:lg_nope"), null);
});

test("a circuit's page is its stops, with the leagues it holds; a league links back", async () => {
  const entries = shared.applyStoredLeagues(
    [
      listed("startgg:1", "startgg", "1", "Bay State Beatdown 21"),
      listed("startgg:2", "startgg", "2", "Bay State Beatdown 22"),
      listed("startgg:7", "startgg", "7", "Lone Major"),
      listed("faceit:9", "faceit", "9", "Owner Pro League Week 1"),
    ],
    { ...stored(), stops: new Map([["startgg:1", ["lg_tour"]], ["startgg:2", ["lg_tour"]], ["startgg:7", ["lg_tour"]]]) },
  );
  const getSeriesProfile = profiles(entries);
  const circuit = await getSeriesProfile("league:lg_tour");
  eq([circuit.profile.name, circuit.kindLabel, circuit.isLeague, circuit.tournaments.map((t) => t.id).sort()], [
    "World Tour 2026", "Circuit", false, ["startgg:1", "startgg:2", "startgg:7"],
  ]);
  eq(circuit.circuitLeagues, [{ id: "league:lg_bsb", name: "Bay State Beatdown", stops: 2 }]);
  eq(circuit.circuits, []);
  const league = await getSeriesProfile("league:lg_bsb");
  eq([league.kindLabel, league.circuits, league.circuitLeagues], ["Series", [{ id: "league:lg_tour", name: "World Tour 2026" }], []]);
  const pro = await getSeriesProfile("league:lg_pro");
  eq([pro.kindLabel, pro.isLeague, pro.circuits], ["League", true, []]);
});

test("a league's counts are in tournaments: one that runs several games counts once", () => {
  const { seriesStatus, tournamentCount } = loader()("@/lib/series-status");
  const row = (id, sid, status) => ({ id, source: "startgg", sourceTournamentId: sid, status, endsAt: null });
  const rows = [
    row("startgg:1:g1", "1", "completed"), row("startgg:1:g2", "1", "active"),
    row("startgg:2:g1", "2", "completed"), row("startgg:2:g2", "2", "completed"),
    { id: "123456", status: "completed" },
  ];
  assert.equal(tournamentCount(rows), 3);
  // Tournament 1 is over only when both of its games are.
  eq(seriesStatus(rows, 10), { done: 2, total: 3, concluded: false, status: "Live", statusLive: true });
  assert.equal(tournamentCount([row("startgg:1:g1", "1", "completed"), row("startgg:1:g2", "1", "completed")]), 1, "one tournament is not a league");
});

test("the main list shows one tile per stored league, with its counts, and a search lists tournaments one by one", () => {
  const list = loader()("@/lib/tournament-list-shared");
  const row = (id, source, sid, name, over = {}) => ({
    id, name, source, sourceTournamentId: sid, format: "", status: "registration", entrantCount: 8, maxParticipants: null,
    startsAt: 5000, bannerUrl: null, featured: false, game: "Rocket League", country: "US", discovery: facts(), ...over,
  });
  const entries = shared.applyStoredLeagues(
    [
      row("startgg:1:g1", "startgg", "1", "Club League Open Europe", { country: "GB", startsAt: 9000 }),
      row("startgg:1:g2", "startgg", "1", "Club League Open Europe", { country: "GB", startsAt: 9000, game: "Overwatch" }),
      row("startgg:2", "startgg", "2", "Club League Open Oceania", { country: "AU", startsAt: 7000, bannerUrl: "https://img.test/b.png" }),
      row("startgg:3", "startgg", "3", "Club League Open 2025", { status: "completed", startsAt: 100 }),
      row("startgg:5", "startgg", "5", "A One-Off"),
      row("faceit:9", "faceit", "9", "Owner Pro League Week 1"),
    ],
    { ...stored(), tournaments: new Map([["startgg:1", "lg_bsb"], ["startgg:2", "lg_bsb"], ["startgg:3", "lg_bsb"], ["faceit:9", "lg_pro"]]), stops: new Map() },
  );
  const tiles = list.collapseLeagues(entries);
  eq(tiles.map((t) => [t.id, t.name, t.league ?? null]), [
    // The league's current tournament (the soonest still running) carries the tile.
    // It counts the league's CURRENT tournaments: two still open (in two
    // regions and two games), not the one that is over.
    ["startgg:2", "Bay State Beatdown", { id: "league:lg_bsb", tournaments: 2, regions: 2, games: 2, organizers: 0 }],
    ["startgg:5", "A One-Off", null],
    // One listed tournament of a league stays that tournament's own tile.
    ["faceit:9", "Owner Pro League Week 1", null],
  ]);
  eq([tiles[0].bannerUrl, tiles[0].status, tiles[0].startsAt], ["https://img.test/b.png", "registration", 7000]);
  assert.equal(list.collapseLeagues(entries.slice(4)).length, 2, "nothing to fold: the list as it was");
  const view = (query) => list.deriveListView({
    tournaments: entries, layout: "cards", follows: [], now: 1, today: 0, hero: false,
    query: { ...list.fallbackListState(null), view: "all", filters: { ...list.fallbackListState(null).filters, query } },
  });
  assert.equal(view("").pageItems.length, 3);
  eq(view("club league").pageItems.map((t) => t.id).sort(), ["startgg:1:g1", "startgg:1:g2", "startgg:2", "startgg:3"]);
});

test("an organizer's page: a shared league is one tile with the whole league's counts, even for one tournament of it", () => {
  const list = loader()("@/lib/tournament-list-shared");
  const row = (id, sid, organizerUrl, over = {}) => ({
    id, name: `River Valley ${sid}`, source: "startgg", sourceTournamentId: sid, format: "", status: "registration", entrantCount: 8,
    maxParticipants: null, startsAt: 5000 + Number(sid), bannerUrl: null, featured: false, game: "Rocket League", country: "US",
    organizer: "x", organizerUrl, discovery: facts(), ...over,
  });
  const a = "https://www.start.gg/user/aaa", b = "https://www.start.gg/user/bbb";
  const whole = shared.applyStoredLeagues(
    [
      row("startgg:1", "1", a), row("startgg:2", "2", a, { game: "Overwatch" }),
      // The same account written with a trailing slash is one organizer.
      row("startgg:3", "3", `${b}/`), row("startgg:4", "4", b, { status: "completed" }),
      // No account stored: not counted as an organizer, never matched by name.
      row("startgg:5", "5", null, { organizer: "Somebody" }),
      row("startgg:9", "9", b, { name: "A One-Off" }),
    ],
    { ...stored(), tournaments: new Map(["1", "2", "3", "4", "5"].map((sid) => [`startgg:${sid}`, "lg_bsb"])), stops: new Map() },
  );
  const totals = list.leagueTotalsOf(whole);
  // Four tournaments still open (in two games), five in all, two organizer accounts.
  eq(totals, { "league:lg_bsb": { tournaments: 4, regions: 1, games: 2, organizers: 2, size: 5 } });

  // Organizer B's page lists only B's tournaments: one open one of the
  // league, one that is over, and a one-off.
  const mine = whole.filter((t) => ["startgg:3", "startgg:4", "startgg:9"].includes(t.id));
  const tiles = list.collapseLeagues(mine, mine, totals);
  eq(tiles.map((t) => [t.id, t.name, t.league ?? null]), [
    ["startgg:3", "Bay State Beatdown", { id: "league:lg_bsb", tournaments: 4, regions: 1, games: 2, organizers: 2 }],
    ["startgg:9", "A One-Off", null],
  ]);
  // One tournament of the league is enough there: the league itself has five.
  eq(list.collapseLeagues(mine.slice(0, 1), mine, totals).map((t) => t.league?.organizers ?? null), [2]);
  // Without the whole league's totals (the main list's rule) one listed
  // tournament stays its own tile.
  eq(list.collapseLeagues(mine.slice(0, 1)).map((t) => t.league ?? null), [null]);
  // A league that is one tournament in all is not folded anywhere.
  eq(list.collapseLeagues(mine.slice(0, 1), mine, { "league:lg_bsb": { ...totals["league:lg_bsb"], size: 1 } }).map((t) => t.league ?? null), [null]);
  // The view passes the totals through.
  const view = list.deriveListView({
    tournaments: mine, layout: "cards", follows: [], now: 1, today: 0, hero: false, leagueTotals: totals,
    query: { ...list.fallbackListState(null), view: "all" },
  });
  eq(view.pageItems.map((t) => t.league?.organizers ?? null).sort(), [2, null]);
});

test("a league's regions: the stored place, else the region its title names", () => {
  const { titleRegion, regionsOf } = loader()("@/lib/regions-shared");
  eq(["Club Championship - Middle East & North Africa Club League Open", "Club Championship - Sub-Saharan Africa Club League Open",
      "Club Championship - Asia-Pacific Club League Open", "Community Cup EU", "Weekly #4", "A Banana Cup", "Open na qualifier"].map(titleRegion),
    ["Middle East & North Africa", "Sub-Saharan Africa", "Asia-Pacific", "Europe", null, null, null]);
  const read = regionsOf([
    { name: "Cup - Europe", country: null, source: "startgg" },
    { name: "Cup - Oceania", country: null, source: "startgg" },
    // A stored place wins over the title.
    { name: "Cup - Europe", country: "US", source: "startgg" },
    { name: "Cup", country: null, source: "startgg" },
  ]);
  eq(read, { names: ["Europe", "North America", "Oceania"], fromTitles: true });
  eq(regionsOf([{ name: "Cup - Europe", country: "FR", source: "startgg" }]), { names: ["Europe"], fromTitles: false });
  // The Region filter: a stored place wins, else the title's region.
  const { regionKeys } = loader()("@/lib/regions-shared");
  eq(regionKeys({ name: "Cup - Asia-Pacific", country: null, source: "startgg" }), ["APAC"]);
  eq(regionKeys({ name: "Cup - Sub-Saharan Africa", country: null, source: "startgg" }), ["middle-east-and-africa"]);
  eq(regionKeys({ name: "Cup - Europe", country: "US", source: "startgg" }), ["north-america", "US"]);
  eq(regionKeys({ name: "Weekly #4", country: null, source: "startgg" }), []);
});

test("a league's cost and prizes say how much of the league they cover, and never add different units", async () => {
  const sqlite = cenSqlite();
  try {
    const insert = (id, sid, over = {}) => sqlite
      .prepare("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at, entry_fee, currency, prize_pool) VALUES (?, 'faceit', ?, 'T', ?, 1, 1, ?, ?, ?)")
      .run(id, sid, over.game ?? "Overwatch", over.fee ?? null, over.currency ?? null, over.prize ?? null);
    insert("a:g1", "a", { prize: "68,000 FACEIT Points" });
    insert("a:g2", "a", { game: "VALORANT", prize: "68,000 FACEIT Points" });
    insert("b", "b", { prize: "20,000 FACEIT Points", fee: 0 });
    insert("c", "c");
    sqlite.exec("INSERT INTO ext_events (id, tournament_id, source_event_id, entry_fee) VALUES ('c:1', 'c', '1', 5), ('c:2', 'c', '2', 10)");
    const load = loader({ react: { cache: (f) => f }, "@/lib/cen-db": { getCenDb: () => cenDb(sqlite) } });
    const { getLeagueMoney } = load("@/lib/league");
    // Tournament a is two rows and counts once; its prize is not doubled.
    eq(await getLeagueMoney(["a:g1", "a:g2", "b", "c"]), {
      tournaments: 3,
      fee: { min: 0, max: 10, stated: 2, currency: null },
      prize: { stated: 2, total: 88000, unit: "FACEIT Points", units: ["FACEIT Points"] },
    });
    insert("d", "d", { prize: "100 USD" });
    const mixed = await getLeagueMoney(["a:g1", "b", "d"]);
    eq(mixed.prize, { stated: 3, total: null, unit: null, units: ["FACEIT Points", "USD"] });
    eq(await getLeagueMoney(["nope"]), { tournaments: 0, fee: null, prize: null });
    // LeagueOS's 0 says nothing (zeroFeeUnstated): no fee, never "Free".
    sqlite.exec("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at, entry_fee) VALUES ('leagueos:x:1', 'leagueos', 'x:1', 'S', 'Overwatch', 1, 1, 0), ('leagueos:x:2', 'leagueos', 'x:2', 'S', 'Overwatch', 1, 1, 30)");
    eq(await getLeagueMoney(["leagueos:x:1"]), { tournaments: 1, fee: null, prize: null });
    eq((await getLeagueMoney(["leagueos:x:1", "leagueos:x:2"])).fee, { min: 30, max: 30, stated: 1, currency: null });
    // A start.gg tournament with a 0-fee event: its cheapest paid event is the
    // low end, as on the tournament's own page, and the 0 is not "Free".
    sqlite.exec("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at) VALUES ('startgg:9:g1', 'startgg', '9', 'T', 'Overwatch', 1, 1)");
    sqlite.exec("INSERT INTO ext_events (id, tournament_id, source_event_id, entry_fee) VALUES ('s:1', 'startgg:9:g1', '1', 0), ('s:2', 'startgg:9:g1', '2', 5), ('s:3', 'startgg:9:g1', '3', 10)");
    eq((await getLeagueMoney(["startgg:9:g1"])).fee, { min: 5, max: 10, stated: 1, currency: null });
    assert.equal(await getLeagueMoney([]), null);
  } finally {
    sqlite.close();
  }
});


test("review estimates separate declared and inferred links and report uncertainty",()=>{
  const row={source:"example",source_tournament_id:"1",league_id:5,flag:"confirmed",basis:"inferred",verdict:"correct"};
  const [g,d]=evaluate([row,{...row,source_tournament_id:"2",verdict:"incorrect"},
    {...row,source_tournament_id:"3",basis:"declared",verdict:"uncertain"}]);
  assert.equal(g.correctFraction,0.5);
  assert.ok(g.wilson95[0]<0.1 && g.wilson95[1]>0.9);
  assert.equal(d.correctFraction,null);
  assert.throws(()=>evaluate([row,row]),/Duplicate/);
});
