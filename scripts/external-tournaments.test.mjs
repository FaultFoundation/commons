import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { drizzle } from "drizzle-orm/d1";

// What the Commons reads off the scraper's projection since its migration
// 0019, and the refresh every visitor's page open now starts:
//   - a forfeit, whichever generation of row carries it (a negative score, or
//     the forfeit flag beside the real score), printed as "FF";
//   - a loser's feed, which is stored but never drawn as an advancement line;
//   - the tournament detail read against a cen-sql WITHOUT the new columns
//     (the Commons can ship before the scraper's migration), both the way D1
//     answers that and the way a strict SQLite does, and then with them;
//   - the refresh route with no session: same-origin only, no crawlers, and
//     the scraper's `busy` answer as "not refreshed".
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");

function loader(mocks = {}, globals = {}) {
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
    runInNewContext(
      code,
      { exports, require: load, Date, URL, Request, Response, AbortController, setTimeout, clearTimeout, console: { ...console, error() {} }, ...globals },
      { filename: path },
    );
    return exports;
  }
  return load;
}
// Modules run in their own realm, so compare what they return as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, ...message) => assert.deepEqual(plain(actual), plain(expected), ...message);

// ---------------------------------------------------------------------------
// Forfeits and loser feeds (pure)
// ---------------------------------------------------------------------------

const view = loader()("@/components/dashboard/tournaments/tournament-view-shared");
const scored = (entrant1Score, entrant2Score, winner, forfeit) => ({
  entrant1Score,
  entrant2Score,
  winner,
  ...(forfeit === undefined ? {} : { forfeit }),
});

test("a forfeit is the flag or a negative score, and prints as FF", () => {
  const { forfeitBits, externalScoreLabels } = view;
  // Rows from before the flag: the forfeiting side is a negative score.
  assert.equal(forfeitBits(scored(-1, 0, 2)), 1);
  assert.equal(forfeitBits(scored(3, -1, 1)), 2);
  assert.equal(forfeitBits(scored(-1, -1, null)), 3);
  eq(externalScoreLabels(scored(3, -1, 1)), ["3", "FF"], 'never "3" beside a second dash');
  eq(externalScoreLabels(scored(-1, 0, 2)), ["FF", "0"], "start.gg DQ: the other score is as sent");
  eq(externalScoreLabels(scored(-1, -1, null)), ["FF", "FF"]);
  // Rows since: the real map score, and a flag saying who forfeited.
  assert.equal(forfeitBits(scored(1, 2, 2, 1)), 1);
  assert.equal(forfeitBits(scored(null, null, 1, 2)), 2);
  assert.equal(forfeitBits(scored(0, 0, null, 3)), 3);
  eq(externalScoreLabels(scored(1, 2, 2, 1)), ["FF", "2"], "the flag wins over the number beside it");
  eq(externalScoreLabels(scored(0, 0, null, 3)), ["FF", "FF"]);
  // No maps at all: the side that won by the forfeit reads W, not a dash.
  eq(externalScoreLabels(scored(null, null, 1, 2)), ["W", "FF"]);
  eq(externalScoreLabels(scored(-1, null, 2)), ["FF", "W"]);
  eq(externalScoreLabels(scored(null, null, null, 1)), ["FF", "–"], "no winner recorded: nothing is claimed");
  // No forfeit: numbers and dashes, exactly as before.
  for (const none of [undefined, null, 0]) {
    assert.equal(forfeitBits(scored(2, 1, 1, none)), 0);
    eq(externalScoreLabels(scored(2, 1, 1, none)), ["2", "1"]);
  }
  eq(externalScoreLabels(scored(null, null, null)), ["–", "–"]);
  eq(externalScoreLabels(scored(null, 2, 2)), ["–", "2"]);
  // Junk in the flag is not a forfeit; only its two low bits mean anything.
  assert.equal(forfeitBits(scored(2, 1, 1, "1")), 0);
  assert.equal(forfeitBits(scored(2, 1, 1, Number.NaN)), 0);
  assert.equal(forfeitBits(scored(2, 1, 1, 6)), 2);
});

test("a loser's feed is never an advancement connector", () => {
  const { advancementEdges } = view;
  const { bracketConnectorEdges } = loader()("@/lib/bracket-connectors");
  const m = (sourceMatchId, entrant1Name, entrant2Name, extra = {}) => ({
    sourceMatchId,
    entrant1Name,
    entrant2Name,
    prereq1Id: null,
    prereq2Id: null,
    orderKey: null,
    ...extra,
  });
  // Semifinals → final, plus a third-place match fed by both semifinal losers.
  const semis = [m("s1", "A", "B"), m("s2", "C", "D")];
  const final = m("f", "A", "C", { prereq1Id: "s1", prereq2Id: "s2" });
  const third = m("t", "B", "D", { prereq1Id: "s1", prereq2Id: "s2", prereqLosers: 3 });
  const columns = [{ matches: semis }, { matches: [final, third] }];
  const all = columns.flatMap((c) => c.matches);
  const drawn = (matches, cols = columns) =>
    advancementEdges(bracketConnectorEdges(cols, true), matches).map((e) => e.join(">")).sort();

  eq(drawn(all), ["s1>f", "s2>f"], "the third-place match gets no line");
  // Its entrants DID play in the semifinals; the fallback that pairs matches
  // by entrant must not put the lines back.
  assert.equal(bracketConnectorEdges(columns, true).length, 4, "stored, so the fallback leaves it alone");

  // Before the flag existed the same feeds read as advancement (unchanged).
  const unflagged = all.map((x) => (x.sourceMatchId === "t" ? { ...x, prereqLosers: null } : x));
  eq(drawn(unflagged, [{ matches: semis }, { matches: unflagged.slice(2) }]), ["s1>f", "s1>t", "s2>f", "s2>t"]);

  // One slot fed by a loser, the other by a winner: only the winner's line.
  const mixed = m("x", null, null, { prereq1Id: "s1", prereq2Id: "s2", prereqLosers: 1 });
  eq(drawn([...semis, mixed], [{ matches: semis }, { matches: [mixed] }]), ["s2>x"]);
  // The same match feeding both slots, once as winner: still an advancement.
  const both = m("y", null, null, { prereq1Id: "s1", prereq2Id: "s1", prereqLosers: 2 });
  eq(drawn([...semis, both], [{ matches: semis }, { matches: [both] }]), ["s1>y"]);
  // An edge the target does not name (recovered from entrants) is left alone.
  eq(advancementEdges([["s1", "t"], ["q", "t"]], [third]).map((e) => e.join(">")), ["q>t"]);
});

// ---------------------------------------------------------------------------
// The detail read, before and after the scraper's migration
// ---------------------------------------------------------------------------

/** drizzle-cen/ applied in order; `through` stops after that file's prefix.
    `lenient` is D1's reading of a double-quoted name that is no column: a
    string, not an error. */
function cenSqlite(through, lenient = false) {
  const sqlite = new DatabaseSync(":memory:", { enableDoubleQuotedStringLiterals: lenient });
  const dir = resolve(root, "drizzle-cen");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const statement of readFileSync(resolve(dir, file), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) sqlite.exec(statement);
    }
    if (through && file.startsWith(through)) break;
  }
  return sqlite;
}

function cenFixture(sqlite) {
  let batches = 0;
  const client = {
    // Like D1, nothing is checked until a statement runs: a column the
    // database lacks fails the batch, not the prepare.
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
    async batch(statements) {
      batches += 1;
      return Promise.all(statements.map((s) => s.all()));
    },
  };
  const db = drizzle(client);
  const load = loader({
    react: { cache: (f) => f },
    "@/lib/cen-db": { getCenDb: () => db },
    "@/lib/public-schedule-cache": { cachedPublicSchedule: async (build) => build() },
    "@/lib/discord-tournaments": { discordSupplement: async () => ({ notes: "", data: null }) },
  });
  return { ...load("@/lib/external-tournaments"), batches: () => batches };
}

const columnsOf = (sqlite, table) => sqlite.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((r) => r.name);

function seed(sqlite) {
  sqlite.exec(`
    INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at)
      VALUES ('leagueos:l:e', 'leagueos', 'e', 'Spring Split', 'Overwatch', 1000, 2000);
    INSERT INTO ext_events (id, tournament_id, source_event_id, name, state)
      VALUES ('leagueos:l:e:s', 'leagueos:l:e', 's', 'Playoffs', 'completed');
    INSERT INTO ext_matches (id, event_id, source_match_id, round, round_order, entrant_1_name, entrant_2_name, entrant_1_score, entrant_2_score, winner, prereq_1_id, prereq_2_id)
      VALUES ('leagueos:l:e:s:3', 'leagueos:l:e:s', '3', 'Third-place match', 2, 'Blue', 'Gold', -1, 2, 2, '1', '2');
    INSERT INTO ext_standings (id, event_id, entrant_name, placement)
      VALUES ('leagueos:l:e:s:blue', 'leagueos:l:e:s', 'Blue', 4),
             ('leagueos:l:e:s:gold', 'leagueos:l:e:s', 'Gold', 3);
  `);
}

// Checked against production D1 and local workerd (2026-12): Drizzle
// double-quotes identifiers, and D1 answers a double-quoted name it has no
// column for with the name itself, as text. So before the scraper's migration
// the read does not fail there: it comes back with "forfeit", "wins" and
// "refreshed_at" as VALUES, and none of that may be believed.
test("on D1 a missing 0019 column reads as its own name, which is nobody's forfeit", async () => {
  const sqlite = cenSqlite("0016", true);
  try {
    seed(sqlite);
    eq(sqlite.prepare('SELECT "forfeit" AS forfeit, "wins" AS wins FROM ext_matches').get(), { forfeit: "forfeit", wins: "wins" });
    const f = cenFixture(sqlite);
    const detail = await f.readExternalTournament("leagueos:l:e");
    assert.equal(f.batches(), 1, "the query succeeds: no second attempt");
    assert.equal(detail.name, "Spring Split");
    assert.equal(detail.refreshedAt, null, 'not new Date("refreshed_at")');
    // The 0020 columns too: "entry_requirement" is not an entry requirement.
    eq(sqlite.prepare('SELECT "entry_requirement" AS a, "forfeits" AS b FROM ext_tournaments').get(), { a: "entry_requirement", b: "forfeits" });
    eq([detail.entryRequirement, detail.forfeits], [null, null]);
    const match = detail.events[0].matches[0];
    eq([match.forfeit, match.prereqLosers], [null, null]);
    eq([match.entrant1Score, match.entrant2Score, match.winner], [-1, 2, 2], "the real columns are untouched");
    eq(detail.events[0].standings.map((s) => [s.entrantName, s.placement, s.record]), [["Gold", 3, null], ["Blue", 4, null]]);
    eq(view.externalScoreLabels(match), ["FF", "2"]);
    eq(view.advancementEdges([["1", "3"], ["2", "3"]], [match]), [["1", "3"], ["2", "3"]], "no flag: the feeds stay");
  } finally {
    sqlite.close();
  }
});

test("on a strict SQLite the read retries without the 0019 columns, and reads them once there", async () => {
  // The mirror as it stood before this change: no forfeit, prereq_losers,
  // record or refresh columns.
  const sqlite = cenSqlite("0016");
  try {
    assert.ok(!columnsOf(sqlite, "ext_matches").includes("forfeit"));
    assert.ok(!columnsOf(sqlite, "ext_standings").includes("wins"));
    assert.ok(!columnsOf(sqlite, "ext_tournaments").includes("refreshed_at"));
    seed(sqlite);

    const before = cenFixture(sqlite);
    const old = await before.readExternalTournament("leagueos:l:e");
    assert.equal(typeof old, "object", "a missing column must not empty the tournament");
    assert.equal(before.batches(), 2, "one failed read of every column, then one without the new ones");
    assert.equal(old.name, "Spring Split");
    assert.equal(old.refreshedAt, null);
    const oldMatch = old.events[0].matches[0];
    eq([oldMatch.entrant1Score, oldMatch.entrant2Score, oldMatch.winner], [-1, 2, 2]);
    eq([oldMatch.forfeit, oldMatch.prereqLosers], [null, null]);
    eq([oldMatch.prereq1Id, oldMatch.prereq2Id], ["1", "2"]);
    eq(old.events[0].standings.map((s) => [s.entrantName, s.placement, s.record]), [["Gold", 3, null], ["Blue", 4, null]]);
    // The old row still reads as a forfeit through its negative score.
    eq(view.externalScoreLabels(oldMatch), ["FF", "2"]);
    assert.equal(await before.readExternalTournament("leagueos:nope"), "missing", "still a definite answer");

    // The scraper's migration lands (here: the mirror's own copy of its columns).
    const next = readdirSync(resolve(root, "drizzle-cen")).filter((f) => f.endsWith(".sql")).sort().filter((f) => f > "0016_z");
    assert.ok(next.length > 0, "a drizzle-cen migration adds the new columns");
    for (const file of next) {
      for (const statement of readFileSync(resolve(root, "drizzle-cen", file), "utf8").split("--> statement-breakpoint")) {
        if (statement.trim()) sqlite.exec(statement);
      }
    }
    for (const [table, added] of [
      ["ext_tournaments", ["refreshed_at", "refresh_attempted_at", "entry_requirement", "forfeits"]],
      ["ext_matches", ["forfeit", "prereq_losers"]],
      ["ext_standings", ["wins", "losses", "draws", "game_wins", "game_losses", "forfeits", "forfeit_wins", "no_shows", "byes"]],
    ]) {
      for (const column of added) assert.ok(columnsOf(sqlite, table).includes(column), `${table}.${column}`);
    }

    // Rows written before the migration: the new columns are NULL.
    const after = cenFixture(sqlite);
    const untouched = await after.readExternalTournament("leagueos:l:e");
    assert.equal(after.batches(), 1, "one batch once the columns exist");
    eq([untouched.refreshedAt, untouched.events[0].matches[0].forfeit, untouched.events[0].standings[0].record], [null, null, null]);
    eq([untouched.entryRequirement, untouched.forfeits], [null, null], "unknown stays unknown: never free, never no forfeits");

    // The scraper rewrites the tournament: real score + flags + records.
    sqlite.exec(`
      UPDATE ext_tournaments SET refreshed_at = 1798761600000, refresh_attempted_at = 1798761600000;
      UPDATE ext_matches SET entrant_1_score = 1, forfeit = 1, prereq_losers = 3;
      UPDATE ext_standings SET wins = 2, losses = 1, draws = 0, game_wins = 5, game_losses = 3,
        forfeits = 1, forfeit_wins = 0, no_shows = 0, byes = 0 WHERE entrant_name = 'Gold';
      UPDATE ext_standings SET wins = 1, losses = 2 WHERE entrant_name = 'Blue';
    `);
    const fresh = await after.readExternalTournament("leagueos:l:e");
    assert.equal(fresh.refreshedAt.getTime(), 1798761600000);
    // A provider whose API has no forfeit flag and names no entry requirement
    // (FACEIT): both read "site only", and a named pass reads as its name.
    sqlite.exec("UPDATE ext_tournaments SET entry_requirement = 'site only', forfeits = ' site only '");
    const siteOnly = await after.readExternalTournament("leagueos:l:e");
    eq([siteOnly.entryRequirement, siteOnly.forfeits], ["site only", "site only"]);
    sqlite.exec("UPDATE ext_tournaments SET entry_requirement = 'premium', forfeits = NULL");
    eq([(await after.readExternalTournament("leagueos:l:e")).entryRequirement], ["premium"]);
    const match = fresh.events[0].matches[0];
    eq([match.entrant1Score, match.entrant2Score, match.forfeit, match.prereqLosers], [1, 2, 1, 3]);
    eq(view.externalScoreLabels(match), ["FF", "2"], "the same line as the old row");
    eq(fresh.events[0].standings.map((s) => [s.entrantName, s.record]), [
      ["Gold", { wins: 2, losses: 1, draws: 0, gameWins: 5, gameLosses: 3, forfeits: 1, forfeitWins: 0, noShows: 0, byes: 0 }],
      // A provider that gave only part of a record: the rest stays unknown.
      ["Blue", { wins: 1, losses: 2, draws: null, gameWins: null, gameLosses: null, forfeits: null, forfeitWins: null, noShows: null, byes: null }],
    ]);

    // D1 is dynamically typed: junk in a flag column is "unknown", not a forfeit.
    sqlite.exec("UPDATE ext_matches SET forfeit = 'forfeit', prereq_losers = -1; UPDATE ext_tournaments SET refreshed_at = 'refreshed_at', entry_requirement = 'entry_requirement', forfeits = '  '");
    const junk = await after.readExternalTournament("leagueos:l:e");
    eq([junk.refreshedAt, junk.events[0].matches[0].forfeit, junk.events[0].matches[0].prereqLosers], [null, null, null]);
    eq([junk.entryRequirement, junk.forfeits], [null, null]);
  } finally {
    sqlite.close();
  }
});

// The scraper moves a start.gg row stored under its old id (`startgg:<id>`) to
// its per-game id (`startgg:<id>:g<videogameId>`) the next time it writes it,
// and the refresh pass now reaches every one of them. The old address is
// indexed, so it has to go on opening the same tournament.
test("a start.gg tournament that moved to its per-game id still opens at the old one", async () => {
  const sqlite = cenSqlite();
  try {
    const insert = (id, sourceId, game, name) =>
      sqlite
        .prepare("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at) VALUES (?, 'startgg', ?, ?, ?, 1000, 2000)")
        .run(id, sourceId, name, game);
    insert("startgg:500:g44087", "500", "Overwatch", "Winter Clash");
    insert("startgg:600:g44087", "600", "Overwatch", "Two Games");
    insert("startgg:600:g1386", "600", "Super Smash Bros. Ultimate", "Two Games");
    insert("startgg:700", "700", "Overwatch", "Not moved yet");
    const f = cenFixture(sqlite);

    const moved = await f.readExternalTournament("startgg:500");
    assert.equal(moved.id, "startgg:500:g44087", "the page then names the new address as canonical");
    assert.equal(moved.name, "Winter Clash");
    // Two games' rows share the provider id: which one the old address meant
    // is not knowable, so it is not guessed.
    assert.equal(await f.readExternalTournament("startgg:600"), "missing");
    assert.equal(await f.readExternalTournament("startgg:999"), "missing");
    // A row still at its old id is read as it is.
    assert.equal((await f.readExternalTournament("startgg:700")).id, "startgg:700");
    // Only start.gg ids ever had the shorter form.
    assert.equal(await f.readExternalTournament("faceit:500"), "missing");
    assert.equal(await f.readExternalTournament("startgg:500:g1"), "missing");
  } finally {
    sqlite.close();
  }
});

// ---------------------------------------------------------------------------
// The refresh route, with no session behind it
// ---------------------------------------------------------------------------

function refreshFixture({ env = { CEN_SCRAPER_URL: "scraper.test", CEN_REFRESH_SECRET: "test-secret" }, answer = { status: "refreshed", refreshed: true } } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), authorization: init.headers.Authorization, body: JSON.parse(init.body) });
    if (answer instanceof Error) throw answer;
    return typeof answer === "number" ? new Response("no", { status: answer }) : Response.json(answer);
  };
  const load = loader({ "@opennextjs/cloudflare": { getCloudflareContext: () => ({ env }) } }, { fetch });
  const { POST } = load("@/app/api/tournaments/external/[id]/refresh/route");
  const post = (id, headers = { origin: "https://commons.test" }) =>
    POST(new Request(`https://commons.test/api/tournaments/external/${encodeURIComponent(id)}/refresh`, { method: "POST", headers }), {
      params: Promise.resolve({ id: encodeURIComponent(id) }),
    });
  return { post, calls, check: load("@/lib/external-refresh").refreshRequestCheck };
}

test("a LeagueOS tournament links back to its league, unless it is alone in it", async () => {
  const sqlite = cenSqlite();
  try {
    const insert = (id, source, sourceId, game, name, organizer = null) =>
      sqlite
        .prepare("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, organizer, start_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1000, 2000)")
        .run(id, source, sourceId, name, game, organizer);
    insert("leagueos:abc:e1", "leagueos", "abc:e1", "Overwatch", "2026-27 | Overwatch | Varsity", "Indiana League");
    insert("leagueos:abc:e2", "leagueos", "abc:e2", "Overwatch", "No organizer stored");
    // One tournament is not a league: neither of these is linked to one.
    insert("leagueos:solo:e1", "leagueos", "solo:e1", "Overwatch", "The only tournament", "Solo League");
    insert("leagueos:abcd:e1", "leagueos", "abcd:e1", "Overwatch", "A longer league id", "Other League");
    insert("startgg:500:g1", "startgg", "500", "Rocket League", "Week 1", "Somebody");
    insert("startgg:500:g2", "startgg", "500", "Overwatch", "Week 1", "Somebody");
    const f = cenFixture(sqlite);
    const league = async (id) => { const d = await f.readExternalTournament(id); return d.league ? { ...d.league } : null; };
    eq(await league("leagueos:abc:e1"), { profileId: "series:leagueos:abc", name: "Indiana League" });
    eq(await league("leagueos:abc:e2"), null, "no stored name, and none is made up");
    // Alone in its league: no League row. "abcd:…" is another league, not a
    // second tournament of "abc".
    eq(await league("leagueos:solo:e1"), null);
    eq(await league("leagueos:abcd:e1"), null);
    // start.gg's own League records are not read: most are circuits that list
    // other organizers' events, and one must not stand in as a tournament's
    // league. With nothing stored for it, a start.gg tournament has no league.
    eq(await league("startgg:500:g1"), null);

    // Its league is the one the scraper STORED for it (migration 0021): a
    // shown league or series, linked at Corroborated or better.
    for (const n of [501, 502, 503, 504, 505]) insert(`startgg:${n}`, "startgg", String(n), "Overwatch", `Week ${n}`, "Somebody");
    insert("faceit:77", "faceit", "77", "Overwatch", "Cup 7", "Program");
    sqlite.exec(`
      INSERT INTO leagues (id, tag, name, status, merged_into) VALUES
        ('lg_week', 'series', 'Week Night Fights', 'shown', NULL),
        ('lg_cup', 'league', 'Program Cup', 'shown', NULL),
        ('lg_held', 'series', 'Held For Review', 'review', NULL),
        ('lg_tour', 'circuit', 'World Tour', 'shown', NULL),
        ('lg_old', 'series', 'Merged Away', 'shown', 'lg_week');
      INSERT INTO league_tournaments (source, source_tournament_id, league_id, flag) VALUES
        ('startgg', '500', 'lg_week', 'corroborated'),
        ('faceit', '77', 'lg_cup', 'confirmed'),
        ('startgg', '501', 'lg_week', 'probable'),
        ('startgg', '502', 'lg_held', 'confirmed'),
        ('startgg', '503', 'lg_tour', 'confirmed'),
        ('startgg', '504', 'lg_old', 'confirmed'),
        ('startgg', '505', NULL, 'confirmed');
    `);
    // Every game's row of the tournament, since the link is the tournament's.
    eq(await league("startgg:500:g1"), { profileId: "league:lg_week", name: "Week Night Fights" });
    eq(await league("startgg:500:g2"), { profileId: "league:lg_week", name: "Week Night Fights" });
    eq(await league("faceit:77"), { profileId: "league:lg_cup", name: "Program Cup" });
    eq(await league("startgg:501"), null, "a probable link is held for a person to review");
    eq(await league("startgg:502"), null, "so is a league that is not shown");
    eq(await league("startgg:503"), null, "a circuit is never a tournament's league");
    eq(await league("startgg:504"), null, "nor a league merged into another");
    eq(await league("startgg:505"), null, "a person placed it in no league");
    // LeagueOS is unchanged by any of it.
    eq(await league("leagueos:abc:e1"), { profileId: "series:leagueos:abc", name: "Indiana League" });
  } finally {
    sqlite.close();
  }
});

test("the list carries the state and the online flag a card's place is read from", async () => {
  const insert = (sqlite, id, city, state, online) => sqlite
    .prepare("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, city, country, addr_state, is_online, start_at, updated_at) VALUES (?, 'startgg', ?, 'T', 'Overwatch', ?, 'US', ?, ?, 1000, 2000)")
    .run(id, id, city, state, online);
  const sqlite = cenSqlite();
  try {
    insert(sqlite, "startgg:1", "Akron", " OH ", 0);
    insert(sqlite, "startgg:2", "Phoenix", "AZ", 1);
    insert(sqlite, "startgg:3", "Troy", null, null);
    // What D1 answers for a column a cen-sql does not have: its own name.
    insert(sqlite, "startgg:4", "Dayton", "addr_state", null);
    const list = new Map((await cenFixture(sqlite).listExternalTournaments()).map((t) => [t.id, [t.city, t.state, t.online]]));
    eq([...list].sort(([a], [b]) => a.localeCompare(b)), [
      ["startgg:1", ["Akron", "OH", false]],
      ["startgg:2", ["Phoenix", "AZ", true]],
      ["startgg:3", ["Troy", null, false]],
      ["startgg:4", ["Dayton", null, false]],
    ]);
  } finally {
    sqlite.close();
  }
});

test("the page facts are what the provider states, and an unknown fee is never free", async () => {
  const sqlite = cenSqlite();
  try {
    sqlite.exec(`
      INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at, is_online, venue_name, venue_address, entrant_cap, registration_opens_at)
        VALUES ('startgg:1', 'startgg', '1', 'Paid', 'Overwatch', 1000, 2000, 0, 'Arena', '1 Main St', 64, 5000),
               ('startgg:2', 'startgg', '2', 'Unknown', 'Overwatch', 1000, 2000, NULL, NULL, NULL, NULL, NULL),
               ('leagueos:x:3', 'leagueos', 'x:3', 'Zero', 'Overwatch', 1000, 2000, 1, NULL, NULL, NULL, NULL),
               ('leagueos:x:4', 'leagueos', 'x:4', 'Amount', 'Overwatch', 1000, 2000, 1, NULL, NULL, NULL, NULL),
               ('startgg:5', 'startgg', '5', 'Free', 'Overwatch', 1000, 2000, NULL, NULL, NULL, NULL, NULL);
      UPDATE ext_tournaments SET entry_fee = 0 WHERE id IN ('leagueos:x:3', 'startgg:5');
      UPDATE ext_tournaments SET entry_fee = 25, currency = 'USD' WHERE id = 'leagueos:x:4';
      INSERT INTO ext_events (id, tournament_id, source_event_id, name, entry_fee, team_size_min, team_size_max)
        VALUES ('startgg:1:a', 'startgg:1', 'a', 'Singles', 0, 1, 1), ('startgg:1:b', 'startgg:1', 'b', 'Teams', 10, 5, 5),
               ('startgg:2:a', 'startgg:2', 'a', 'Main', NULL, NULL, NULL);
    `);
    sqlite.prepare("UPDATE ext_events SET prizes_json = ? WHERE id = 'startgg:1:b'").run(JSON.stringify([
      { placement: 2, amount: null, percent: 30, unit: "CAD" }, { placement: 1, amount: 35, percent: 60, unit: "CAD" }, { placement: 0, amount: 5 }, { placement: 3 },
    ]));
    const f = cenFixture(sqlite);
    const facts = async (id) => plain((await f.readExternalTournament(id)).facts);
    eq(await facts("startgg:1"), {
      online: false, venue: "Arena, 1 Main St", venueName: "Arena", venueAddress: "1 Main St", fee: { min: 10, max: 10, currency: null }, feeOtherEventsNotListed: true, costNotListed: false, teamSize: { min: 1, max: 5 },
      entrantCap: 64, registrationOpensAt: new Date(5000).toISOString(), checkinStartsAt: null,
      prizes: [{ event: "Teams", places: [{ placement: 1, amount: 35, percent: 60, unit: "CAD" }, { placement: 2, amount: null, percent: 30, unit: "CAD" }] }],
    });
    // Nothing stated: nothing known. Not free, not online, and the page says
    // "Cost not listed".
    eq(await facts("startgg:2"), { online: null, venue: null, venueName: null, venueAddress: null, fee: null, feeOtherEventsNotListed: false, costNotListed: true, teamSize: null, entrantCap: null, registrationOpensAt: null, checkinStartsAt: null, prizes: [] });
    // A stored 0 is no fee at all on LeagueOS or start.gg: LeagueOS answers 0
    // for every season, the ones that charge included, and start.gg's 0 is
    // what an organizer who collects at the door leaves in place. The page
    // says "Cost not listed", never "Free". An amount above 0 is an amount,
    // and a 0 beside it (startgg:1, above) is left out of the range.
    // The 0 event beside it is flagged (startgg:1: "other events not listed");
    // a fee for the whole tournament (leagueos:x:4) covers every event.
    eq((await facts("leagueos:x:4")).feeOtherEventsNotListed, false);
    const fee = async (id) => { const { fee, costNotListed } = await facts(id); return { fee, costNotListed }; };
    eq(await fee("leagueos:x:3"), { fee: null, costNotListed: true });
    eq(await fee("leagueos:x:4"), { fee: { min: 25, max: 25, currency: "USD" }, costNotListed: false });
    eq(await fee("startgg:5"), { fee: null, costNotListed: true });
  } finally {
    sqlite.close();
  }
});

test("before the scraper's league tables exist a start.gg tournament still opens, with no League row", async () => {
  const sqlite = cenSqlite("0019");
  try {
    assert.ok(!sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'league_tournaments'").get());
    sqlite
      .prepare("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, organizer, start_at, updated_at) VALUES ('startgg:500:g1', 'startgg', '500', 'Week 1', 'Overwatch', 'Somebody', 1000, 2000)")
      .run();
    const detail = await cenFixture(sqlite).readExternalTournament("startgg:500:g1");
    eq([detail.name, detail.league], ["Week 1", null]);
    // The page facts are not in this cen-sql either: all unknown.
    eq(detail.facts, { online: null, venue: null, venueName: null, venueAddress: null, fee: null, feeOtherEventsNotListed: false, costNotListed: true, teamSize: null, entrantCap: null, registrationOpensAt: null, checkinStartsAt: null, prizes: [] });
  } finally {
    sqlite.close();
  }
});

test("a public schedule entry names its tournament's Commons page beside the provider's", async () => {
  const sqlite = cenSqlite();
  try {
    const day = 86_400_000;
    const soon = Date.now() + 3 * day;
    sqlite.prepare(`
      INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, end_at, updated_at, url, listed_only)
        VALUES ('startgg:1:g2', 'startgg', '1', 'Winter Clash', 'Overwatch', ?, ?, ?, 'https://www.start.gg/tournament/winter-clash', NULL),
               ('startgg:3:g2', 'startgg', '3', 'Bracket Night', 'Overwatch', ?, ?, ?, 'https://www.start.gg/tournament/bracket-night', NULL),
               ('startgg:5:g2', 'startgg', '5', 'Old Tile', 'Overwatch', ?, ?, ?, 'https://www.start.gg/tournament/old-tile', 1)
    `).run(soon, soon + day, soon, soon, soon + day, soon, soon, soon + day, soon);
    sqlite.exec(`
      INSERT INTO ext_events (id, tournament_id, source_event_id, name, state)
        VALUES ('startgg:3:g2:e', 'startgg:3:g2', 'e', 'Main', 'CREATED'), ('startgg:5:g2:e', 'startgg:5:g2', 'e', 'Main', 'CREATED');
    `);
    sqlite.prepare(`
      INSERT INTO ext_matches (id, event_id, source_match_id, scheduled_at, state, round, entrant_1_name, entrant_2_name, url)
        VALUES ('startgg:3:g2:e:m', 'startgg:3:g2:e', 'm', ?, '1', 'Round 1', 'Blue', 'Gold', 'https://www.start.gg/tournament/bracket-night/set/9'),
               ('startgg:5:g2:e:m', 'startgg:5:g2:e', 'm', ?, '1', 'Round 1', 'Red', 'Teal', NULL)
    `).run(soon, soon);
    const f = cenFixture(sqlite);
    const entries = await f.listUpcomingExternalScheduleEntries();
    const byId = Object.fromEntries(entries.map((e) => [e.id, plain({ url: e.url, href: e.href, tournamentHref: e.tournamentHref })]));
    eq(byId, {
      // No match yet: the tournament's start date, with both of its pages.
      "public:startgg:1:g2": {
        url: "https://www.start.gg/tournament/winter-clash",
        href: null,
        tournamentHref: "/tournaments/winter-clash-overwatch-startgg_1_g2/",
      },
      // A match keeps its own provider link and gains its tournament's page.
      "public:startgg:3:g2:e:m": {
        url: "https://www.start.gg/tournament/bracket-night/set/9",
        href: null,
        tournamentHref: "/tournaments/bracket-night-overwatch-startgg_3_g2/",
      },
      // A tournament kept off the list (an organizer's history tile) is not linked from here.
      "public:startgg:5:g2:e:m": {
        url: "https://www.start.gg/tournament/old-tile",
        href: null,
        tournamentHref: null,
      },
    });
  } finally {
    sqlite.close();
  }
});

test("the refresh route takes a same-origin request from anyone but a crawler", async () => {
  const f = refreshFixture();
  // No session is involved anywhere: the module that reads one is never loaded
  // (the loader would throw on "@/lib/session", which is not mocked here).
  const ok = await f.post("startgg:1:g2");
  assert.equal(ok.status, 200);
  eq(await ok.json(), { refreshed: true });
  assert.equal(ok.headers.get("cache-control"), "private, no-store");
  eq(f.calls, [{ url: "https://scraper.test/refresh", authorization: "Bearer test-secret", body: { id: "startgg:1:g2" } }]);

  const refused = async (headers, error) => {
    const before = f.calls.length;
    const res = await f.post("startgg:1:g2", headers);
    assert.equal(res.status, 403);
    eq(await res.json(), { error });
    assert.equal(f.calls.length, before, "the scraper is not asked");
  };
  await refused({}, "invalid_origin"); // curl, a server, a prefetch: no Origin
  await refused({ origin: "https://elsewhere.test" }, "invalid_origin");
  await refused({ origin: "https://commons.test", "sec-fetch-site": "cross-site" }, "invalid_origin");
  await refused({ origin: "https://commons.test", "sec-fetch-site": "same-site" }, "invalid_origin");
  for (const agent of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0) Chrome/116.0 Safari/537.36",
    "Twitterbot/1.0",
    "SomeCrawler/1.0",
  ]) {
    await refused({ origin: "https://commons.test", "user-agent": agent }, "crawler");
  }
  const browser = await f.post("faceit:abc", {
    origin: "https://commons.test",
    "sec-fetch-site": "same-origin",
    "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  });
  assert.equal(browser.status, 200);
  assert.equal(f.calls.at(-1).body.id, "faceit:abc");

  assert.equal(f.check(new Request("https://commons.test/x", { method: "POST", headers: { origin: "https://commons.test" } })), "ok");
});

test("anything but a real refresh leaves the cached view: busy, a lease, an outage, no config", async () => {
  const outcome = async (options, id = "leagueos:l:e") => {
    const f = refreshFixture(options);
    const res = await f.post(id);
    assert.equal(res.status, 200);
    return { ...(await res.json()), calls: f.calls.length };
  };
  // The scraper's hourly cap on on-open reads: HTTP 200, nothing refreshed.
  eq(await outcome({ answer: { status: "busy", refreshed: false } }), { refreshed: false, skipped: "busy", calls: 1 });
  eq(await outcome({ answer: { status: "fresh", refreshed: false, updatedAt: 1 } }), { refreshed: false, calls: 1 });
  eq(await outcome({ answer: { status: "failed", refreshed: false } }), { refreshed: false, calls: 1 });
  eq(await outcome({ answer: 502 }), { refreshed: false, skipped: "status_502", calls: 1 });
  eq(await outcome({ answer: new Error("offline") }), { refreshed: false, skipped: "error", calls: 1 });
  eq(await outcome({ env: {} }), { refreshed: false, skipped: "not_configured", calls: 0 });
  // Not an id the scraper holds: never forwarded.
  eq(await outcome({}, "123456"), { refreshed: false, skipped: "not_configured", calls: 0 });
  eq(await outcome({}, "discord:1"), { refreshed: false, skipped: "forward_updates", calls: 0 });
});

// ---------------------------------------------------------------------------
// Entrants per game, and rules text (pure)
// ---------------------------------------------------------------------------

const pureLib = loader({
  react: { cache: (f) => f },
  "@/lib/cen-db": { getCenDb: () => null },
  "@/lib/public-schedule-cache": { cachedPublicSchedule: async (build) => build() },
  "@/lib/discord-tournaments": { discordSupplement: async () => ({ notes: "", data: null }) },
})("@/lib/external-tournaments");

test("a start.gg game row counts its own events' entrants, not the whole tournament's attendance", () => {
  // Midwest Battleground 2027: 71 registered, none of them in Rocket League.
  assert.equal(pureLib.rowEntrants("startgg:956899:g14", 71, [0, 0]), 0);
  assert.equal(pureLib.rowEntrants("startgg:956899:g1386", 71, [67, 1, 0, null]), 68);
  // No event states a count: no number, never the tournament's.
  assert.equal(pureLib.rowEntrants("startgg:956899:g14", 71, []), null);
  assert.equal(pureLib.rowEntrants("startgg:956899:g14", 71, [null, "num_entrants"]), null);
  // A row that is the whole tournament keeps the provider's count.
  assert.equal(pureLib.rowEntrants("startgg:950129", 40, [12]), 40);
  assert.equal(pureLib.rowEntrants("faceit:abc", 32, [16]), 32);
});

test("rules are the tournament's own text, then each event's that differs, then match rules", () => {
  eq(pureLib.tournamentRules("Be kind.", [{ name: "Singles", rules: "Be kind." }, { name: "Doubles", rules: "Teams of two." }, { name: "Crews", rules: null }]), [
    { kind: "tournament", title: null, text: "Be kind." },
    { kind: "event", title: "Doubles", text: "Teams of two." },
  ]);
  eq(pureLib.tournamentRules(null, []), []);
  // Match rules come after every event's own. An organizer who pasted one
  // text into two fields gets it once, under the first name it had.
  eq(
    pureLib.tournamentRules("Be kind.", [
      { name: "Singles", rules: "Best of 3.", matchRules: "Lobby: private." },
      { name: "Doubles", rules: null, matchRules: " Best of 3. " },
      { name: " ", rules: null, matchRules: "Stage list: all." },
    ]),
    [
      { kind: "tournament", title: null, text: "Be kind." },
      { kind: "event", title: "Singles", text: "Best of 3." },
      { kind: "match", title: "Singles", text: "Lobby: private." },
      { kind: "match", title: null, text: "Stage list: all." },
    ],
  );
});

test("an event's match rules are read from its details, and from nothing else", () => {
  const { eventMatchRules } = pureLib;
  assert.equal(eventMatchRules(JSON.stringify({ slug: "x", matchRulesMarkdown: "## Game Settings\n* 3v3 " })), "## Game Settings\n* 3v3");
  assert.equal(eventMatchRules(JSON.stringify({ slug: "x" })), null);
  assert.equal(eventMatchRules(JSON.stringify({ matchRulesMarkdown: "  " })), null);
  assert.equal(eventMatchRules(JSON.stringify({ matchRulesMarkdown: 5 })), null);
  // D1 answers a column the database lacks with the column's own name.
  assert.equal(eventMatchRules("details_json"), null);
  for (const value of [null, undefined, "", "not json", "[1]", "{broken", 7]) assert.equal(eventMatchRules(value), null);
});

test("the Rules tab reads rules, match rules and the rulebook a tournament points at", async () => {
  const sqlite = cenSqlite();
  try {
    sqlite.exec(`
      INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at, rules)
        VALUES ('startgg:7:g14', 'startgg', '7', 'Rocket Rush', 'Rocket League', 1000, 2000, 'Be on time.'),
               ('leagueos:l:s', 'leagueos', 'l:s', 'Canyon Conference', 'Rocket League', 1000, 2000, NULL),
               ('leagueos:l:t', 'leagueos', 'l:t', 'Mesa Conference', 'Rocket League', 1000, 2000, NULL);
      INSERT INTO ext_events (id, tournament_id, source_event_id, name, rules)
        VALUES ('startgg:7:g14:a', 'startgg:7:g14', 'a', '3v3', 'Rosters lock at check-in.');
      INSERT INTO ext_rulebooks (id, name, body) VALUES ('leagueos:book', 'Fall 2026 Rulebook', '# HD80 Rulebook'), ('leagueos:empty', 'Draft', '  ');
      INSERT INTO ext_tournament_rulebooks (id, tournament_id, rulebook_id)
        VALUES ('1', 'leagueos:l:s', 'leagueos:book'), ('2', 'leagueos:l:t', 'leagueos:empty');
    `);
    sqlite.prepare("UPDATE ext_events SET details_json = ? WHERE id = 'startgg:7:g14:a'").run(JSON.stringify({ type: 5, matchRulesMarkdown: "Arena: DFH Stadium" }));
    const f = cenFixture(sqlite);
    eq(plain((await f.readExternalTournament("startgg:7:g14")).rules), [
      { kind: "tournament", title: null, text: "Be on time." },
      { kind: "event", title: "3v3", text: "Rosters lock at check-in." },
      { kind: "match", title: "3v3", text: "Arena: DFH Stadium" },
    ]);
    eq(plain((await f.readExternalTournament("leagueos:l:s")).rules), [{ kind: "rulebook", title: "Fall 2026 Rulebook", text: "# HD80 Rulebook" }]);
    // A rulebook with nothing in it is not a set of rules.
    eq(plain((await f.readExternalTournament("leagueos:l:t")).rules), []);
  } finally {
    sqlite.close();
  }
});

test("a cen-sql from before the event details column still opens, with no match rules", async () => {
  // The mirror as it stood before drizzle-cen 0030 added ext_events.details_json.
  const strict = cenSqlite("0029");
  const lenient = cenSqlite("0029", true);
  try {
    for (const sqlite of [strict, lenient]) {
      assert.ok(!columnsOf(sqlite, "ext_events").includes("details_json"));
      sqlite.exec(`
        INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at, rules)
          VALUES ('startgg:7:g14', 'startgg', '7', 'Rocket Rush', 'Rocket League', 1000, 2000, 'Be on time.');
        INSERT INTO ext_events (id, tournament_id, source_event_id, name, rules)
          VALUES ('startgg:7:g14:a', 'startgg:7:g14', 'a', '3v3', 'Rosters lock at check-in.');
      `);
    }
    // D1's reading (the column's name comes back as its value): the rules the
    // database does hold are shown, and "details_json" is nobody's match rules.
    eq(plain((await cenFixture(lenient).readExternalTournament("startgg:7:g14")).rules), [
      { kind: "tournament", title: null, text: "Be on time." },
      { kind: "event", title: "3v3", text: "Rosters lock at check-in." },
    ]);
    // A strict SQLite fails the read of the newest columns and falls back to
    // the oldest selection, which has no rules at all; the page still opens.
    const detail = await cenFixture(strict).readExternalTournament("startgg:7:g14");
    eq([detail.name, plain(detail.rules)], ["Rocket Rush", []]);
  } finally {
    strict.close();
    lenient.close();
  }
});

test("a set of rules is headed by what it is, then whose", () => {
  const { ruleSectionTitle } = view;
  const own = { kind: "tournament", title: null, text: "a" };
  const singles = { kind: "event", title: "Singles", text: "b" };
  const unnamed = { kind: "event", title: null, text: "c" };
  const match = { kind: "match", title: "Singles", text: "d" };
  const match2 = { kind: "match", title: "Doubles", text: "e" };
  const book = { kind: "rulebook", title: "Fall 2026 Rulebook", text: "f" };
  const titles = (all) => all.map((section) => ruleSectionTitle(section, all));
  // One set on the tab: it is just the rules.
  eq(titles([own]), ["Rules"]);
  eq(titles([singles]), ["Rules"]);
  // Several: the kind first, so a name cut to two rows still tells them apart.
  eq(titles([own, singles, unnamed, match]), ["Tournament Rules", "Rules: Singles", "Event Rules", "Match Rules"]);
  eq(titles([singles, match, match2]), ["Rules: Singles", "Match Rules: Singles", "Match Rules: Doubles"]);
  eq(titles([match]), ["Match Rules"]);
  // A rulebook keeps the name its league gave it.
  eq(titles([book]), ["Fall 2026 Rulebook"]);
  eq(titles([{ ...book, title: null }]), ["Rules"]);
  eq(titles([own, { ...book, title: null }]), ["Tournament Rules", "Rulebook"]);
});

test("rules pictures from the page have their own title, and alone they are simply the rules", () => {
  const { ruleSectionTitle } = view;
  const own = { kind: "tournament", title: null, text: "a" };
  const page = { kind: "page", title: null, text: "b" };
  const titles = (all) => all.map((section) => ruleSectionTitle(section, all));
  eq(titles([page]), ["Rules"]);
  eq(titles([own, page]), ["Tournament Rules", "Rules Pictures"]);
  const typed = { ...page, parts: [{ heading: "Ruleset", text: "3 stocks", pictures: [] }] };
  eq(titles([typed]), ["Rules"]);
  eq(titles([own, typed]), ["Tournament Rules", "Rules on the Tournament Page"]);
});

test("rules links and rules pictures from the tournament's own page: through the outbound rules, a link the platform already gives left out, typed rules beside them", () => {
  const { pageRules } = pureLib;
  const layout = [
    {
      title: null,
      columns: [[
        { type: "md", content: "# Ruleset\n3 stock, 7 minutes, hazards off.\n\n![Stage List](https://i.imgur.com/stages.png)\n\n# Code of Conduct\nBe respectful to players and staff at all times." },
        { type: "md", content: "Full [rulebook](https://docs.google.com/document/d/1abc/edit) and a [phishing ruleset](https://verifyourfaceit.com/rules)." },
        { type: "img", url: "https://images.start.gg/images/x.png", caption: "Stage list for Melee", link: null },
        { type: "img", url: "https://images.start.gg/images/y.png", caption: "Our sponsors", link: null },
      ]],
    },
  ];
  const { sections, links } = pageRules(layout, null, []);
  // One bubble: the typed rules under their own headings, then the pictures
  // captioned as rules. The sponsors' picture is not one.
  const [page] = sections;
  assert.equal(sections.length, 1);
  assert.equal(page.kind, "page");
  const ruleset = page.parts.find((part) => part.heading === "Ruleset");
  assert.match(ruleset.text, /3 stock, 7 minutes, hazards off/);
  const pictures = page.parts.flatMap((part) => part.pictures.map((picture) => picture.url));
  eq([...pictures].sort(), ["https://i.imgur.com/stages.png", "https://images.start.gg/images/x.png"]);
  assert.match(page.text, /3 stock/);
  // A picture inside the typed rules is drawn once, under them.
  assert.doesNotMatch(ruleset.text, /!\[/);
  // Rules the platform's own field already holds are not shown a second time.
  const twice = pageRules(layout, null, [{ kind: "tournament", title: null, text: "Ruleset: 3 stock, 7 minutes, hazards off. Have fun." }]);
  assert.ok(!twice.sections[0].parts.some((part) => /3 stock/.test(part.text ?? "")));
  // Heading marks inside a list are not printed; a real heading keeps its own.
  const marked = pageRules([{ title: null, columns: [[{ type: "md", content: "# Ruleset\n3 stocks, 7 minutes\n\n## Starters\n- ### Battlefield\n1. ## Smashville\n> ### No items" }]] }], null, []);
  const markedText = marked.sections[0].text;
  assert.match(markedText, /^- Battlefield\n1\. Smashville$/m);
  // An uncaptioned picture under a rules title is not shown: it can be a banner.
  eq(pageRules([{ title: null, columns: [[{ type: "md", content: "# Ruleset" }, { type: "img", url: "https://images.start.gg/images/z.png", caption: null, link: null }]] }], null, []).sections, []);
  // The blocked site's link is not a card; the Google Doc is.
  eq(links, [{ url: "https://docs.google.com/document/d/1abc/edit", label: "rulebook", kind: "gdoc" }]);
  // The platform's rules field is that same document: not shown twice.
  eq(pageRules(layout, null, [{ kind: "tournament", title: null, text: "https://docs.google.com/document/d/1abc/edit?usp=sharing" }]).links, []);
  // Nothing on the page: nothing added.
  eq(pageRules([{ title: null, columns: [[{ type: "md", content: "See you Friday!\n\n# Venue\nDoors open at 5pm." }]] }], null, []), { sections: [], links: [] });
  // A FACEIT or LeagueOS description is the page.
  eq(pageRules([], "Rulebook: https://docs.google.com/document/d/1xyz/edit", []).links, [{ url: "https://docs.google.com/document/d/1xyz/edit", label: "Rulebook", kind: "gdoc" }]);
});

test("an empty Rules tab knows whether the platform was asked, and FACEIT is never asked", () => {
  const { rulesWereAsked } = pureLib;
  assert.equal(rulesWereAsked("startgg", true), true);
  assert.equal(rulesWereAsked("leagueos", true), true);
  assert.equal(rulesWereAsked("startgg", false), false);
  assert.equal(rulesWereAsked("faceit", true), false);
  assert.equal(rulesWereAsked("discord", true), false);
});

test("a new tournament's rules links and pictures show on its first read, follow an organizer's edit on the next, and each box's own title is kept", async () => {
  const sqlite = cenSqlite();
  try {
    const layout = (text) => JSON.stringify([{ title: null, columns: [[{ type: "md", content: text }]] }]);
    sqlite.exec(`
      INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, updated_at)
        VALUES ('startgg:9:g1', 'startgg', '9', 'Friday Fights', 'Super Smash Bros. Melee', 1000, 2000),
               ('startgg:10:g1', 'startgg', '10', 'Listed Only', 'Super Smash Bros. Melee', 1000, 2000),
               ('faceit:f', 'faceit', 'f', 'Cup', 'CS2', 1000, 2000);
    `);
    // The Commons mirror does not declare ext_tournaments.details_json (the
    // scraper's own migration adds it; live cen-sql has it).
    sqlite.exec("ALTER TABLE ext_tournaments ADD details_json TEXT");
    // A tournament stored from a listing: nothing asked yet, nothing on its page.
    const f = cenFixture(sqlite);
    let detail = await f.readExternalTournament("startgg:10:g1");
    eq([plain(detail.rules), plain(detail.ruleLinks), detail.rulesAsked], [[], [], false]);
    // First full read: the platform's record and the Details page are stored.
    sqlite.prepare("UPDATE ext_tournaments SET details_json = ?, about_layout = ? WHERE id = 'startgg:9:g1'").run(
      JSON.stringify({ slug: "tournament/friday-fights" }),
      layout("# Ruleset\n4 stocks, 8 minutes, items off.\n\n![Stagelist](https://i.imgur.com/week1.png)\n\n# Rules doc\n[Full ruleset](https://docs.google.com/document/d/1abc/edit)"),
    );
    detail = await f.readExternalTournament("startgg:9:g1");
    eq(detail.rules.map((section) => [section.kind, section.parts.map((part) => [part.heading, part.pictures.map((picture) => picture.url)])]), [["page", [["Ruleset", ["https://i.imgur.com/week1.png"]]]]]);
    eq(plain(detail.ruleLinks), [{ url: "https://docs.google.com/document/d/1abc/edit", label: "Full ruleset", kind: "gdoc" }]);
    assert.equal(detail.rulesAsked, true);
    // The organizer edits the page; the next refresh stores the new text and
    // the Rules tab follows it, with nothing kept from the old page.
    sqlite.prepare("UPDATE ext_tournaments SET about_layout = ? WHERE id = 'startgg:9:g1'").run(layout("# Ruleset\n3 stocks, 7 minutes this week.\n\n![Stagelist](https://i.imgur.com/week2.png)\n\n# Schedule\n6pm"));
    detail = await f.readExternalTournament("startgg:9:g1");
    eq(detail.rules.map((section) => section.parts.map((part) => part.pictures.map((picture) => picture.url))), [[["https://i.imgur.com/week2.png"]]]);
    eq(plain(detail.ruleLinks), []);
    // The organizer takes them away: asked, and nothing to show.
    sqlite.prepare("UPDATE ext_tournaments SET about_layout = ? WHERE id = 'startgg:9:g1'").run(layout("# Schedule\n6pm"));
    detail = await f.readExternalTournament("startgg:9:g1");
    eq([plain(detail.rules), detail.rulesAsked], [[], true]);
    // Rows scraped with every box's title: the title reaches the page, and a
    // picture box titled as rules is a rules picture.
    sqlite.prepare("UPDATE ext_tournaments SET about_layout = ? WHERE id = 'startgg:9:g1'").run(JSON.stringify([
      { title: "Welcome", titleFrom: "box", columns: [[{ type: "md", content: "Come play every Friday.", title: "Welcome" }, { type: "img", url: "https://images.start.gg/images/s.png", caption: null, link: null, title: "Ruleset" }]] },
    ]));
    detail = await f.readExternalTournament("startgg:9:g1");
    eq(plain(detail.aboutLayout), [{ title: "Welcome", titleFrom: "box", columns: [[{ type: "md", content: "Come play every Friday.", title: "Welcome" }, { type: "img", url: "https://images.start.gg/images/s.png", caption: null, link: null, title: "Ruleset" }]] }]);
    eq(detail.rules.map((section) => section.parts.map((part) => part.heading)), [["Ruleset"]]);
    // FACEIT: its description is read, only what is titled as rules, and it
    // is never "asked".
    sqlite.prepare("UPDATE ext_tournaments SET details_json = ?, description = ? WHERE id = 'faceit:f'").run(JSON.stringify({ id: "f" }), "**Format**\n\n* 32 teams\n\n**Rules**\n\n* Single Elimination, best of 3\n* Late teams are disqualified\n\n[Rulebook](https://docs.google.com/document/d/1fff/edit)");
    detail = await f.readExternalTournament("faceit:f");
    eq([detail.rules.map((section) => section.text), detail.ruleLinks.map((link) => link.label), detail.rulesAsked], [["Rules\n\n* Single Elimination, best of 3\n* Late teams are disqualified"], ["Rulebook"], false]);
  } finally {
    sqlite.close();
  }
});

test("rules open folded past about a screen of text, by length or by lines", () => {
  const { rulesTextIsLong, RULES_FOLD_CHARS, RULES_FOLD_LINES } = view;
  assert.equal(rulesTextIsLong("3 stock, 7 minutes."), false);
  assert.equal(rulesTextIsLong("x".repeat(RULES_FOLD_CHARS)), false);
  assert.equal(rulesTextIsLong("x".repeat(RULES_FOLD_CHARS + 1)), true);
  // A stage list is short in characters and long on the page.
  assert.equal(rulesTextIsLong(Array.from({ length: RULES_FOLD_LINES }, () => "- a").join("\n")), false);
  assert.equal(rulesTextIsLong(Array.from({ length: RULES_FOLD_LINES + 1 }, () => "- a").join("\n")), true);
});

test("what the platform says about sign-ups is read for the page and the list alike", async () => {
  // Every mirror migration, on D1's lenient quoting. The mirror has no
  // ext_tournaments.details_json; the scraper's own migration adds it.
  const sqlite = cenSqlite("9999", true);
  const hour = 3_600_000, now = Date.now(), start = now + 72 * hour;
  try {
    const add = sqlite.prepare(`INSERT INTO ext_tournaments
      (id, source, source_tournament_id, name, game, start_at, registration_opens_at, registration_closes_at, num_attendees, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const row = (id, { opens = null, closes = start - hour, entered = 0 } = {}) => {
      const [source, sid] = id.split(":");
      add.run(id, source, sid, id, id, start, opens, closes, entered, now);
    };
    row("startgg:1:g1"); row("startgg:2:g1", { entered: 13 }); row("startgg:2:g2", { entered: 13 });
    row("startgg:3:g1"); row("startgg:4:g1"); row("faceit:5", { opens: now - hour });
    row("faceit:6", { opens: now - hour }); row("leagueos:7", { opens: now + hour });

    // Before the column exists entrants and the dates still answer, and
    // nothing fails.
    const early = await cenFixture(sqlite).readExternalTournament("startgg:2:g1");
    eq([early.signUps, early.registrationClosesAt.getTime()], ["open", start - hour]);

    sqlite.exec("ALTER TABLE ext_tournaments ADD details_json TEXT");
    const say = (id, details) => sqlite.prepare("UPDATE ext_tournaments SET details_json = ? WHERE id = ?")
      .run(typeof details === "string" ? details : JSON.stringify(details), id);
    say("startgg:1:g1", { isRegistrationOpen: true, eventRegistrationClosesAt: Math.floor((now + hour) / 1000) });
    sqlite.prepare("INSERT INTO ext_events (id, tournament_id, source_event_id, name, state, details_json) VALUES ('startgg:1:e', 'startgg:1:g1', 'e', 'Singles', 'CREATED', ?)")
      .run(JSON.stringify({ isRegistrationOpen: true, registrationDeadline: Math.floor((now + 2 * hour) / 1000) }));
    for (const game of ["g1", "g2"]) say(`startgg:2:${game}`, { isRegistrationOpen: false });
    say("startgg:3:g1", { isRegistrationOpen: false });
    say("startgg:4:g1", "not json");
    // start.gg's own answer missing: entrants are the evidence.
    row("startgg:8:g1", { entered: 5 });
    // Due to have started two days ago, and read since with no bracket begun.
    row("startgg:9:g1", { entered: 5 });
    sqlite.prepare("UPDATE ext_tournaments SET start_at = ?, end_at = ?, refreshed_at = ? WHERE id = 'startgg:9:g1'")
      .run(now - 48 * hour, now + hour, now - hour);
    sqlite.prepare("INSERT INTO ext_events (id, tournament_id, source_event_id, name, state) VALUES ('startgg:9:e', 'startgg:9:g1', 'e', 'Singles', 'CREATED')").run();
    // Read in full, sign-ups switched on: one game has an event to enter, the
    // other has none; and one not read in full, where no event is no answer.
    for (const id of ["startgg:10:g1", "startgg:10:g2", "startgg:11:g1"]) {
      row(id, { entered: id === "startgg:11:g1" ? 0 : 7 });
      say(id, { isRegistrationOpen: true });
    }
    sqlite.prepare("UPDATE ext_tournaments SET refreshed_at = ? WHERE source_tournament_id = '10'").run(now);
    sqlite.prepare("INSERT INTO ext_events (id, tournament_id, source_event_id, name, state) VALUES ('startgg:10:e', 'startgg:10:g1', 'e', 'Singles', 'CREATED')").run();
    // start.gg's answer for each event, under a tournament that says open.
    const soon = Math.floor((now + 5 * hour) / 1000), past = Math.floor((now - hour) / 1000);
    const events = (id, entered, answers) => {
      row(id, { entered });
      say(id, { isRegistrationOpen: true });
      sqlite.prepare("UPDATE ext_tournaments SET refreshed_at = ? WHERE id = ?").run(now, id);
      answers.forEach((details, i) => sqlite.prepare("INSERT INTO ext_events (id, tournament_id, source_event_id, name, state, details_json) VALUES (?, ?, ?, 'Singles', 'CREATED', ?)")
        .run(`${id}:e${i}`, id, `e${i}`, details && JSON.stringify(details)));
    };
    const open = { isRegistrationOpen: true, registrationDeadline: soon }, shut = { isRegistrationOpen: false, registrationDeadline: soon };
    events("startgg:12:g1", 0, [shut, open]);
    events("startgg:13:g1", 0, [shut, shut]);
    events("startgg:14:g1", 7, [shut]);
    events("startgg:15:g1", 0, [{ isRegistrationOpen: false, registrationDeadline: past }]);
    // Not answered: someone entered is the evidence, and nobody entered is not.
    events("startgg:16:g1", 7, [{ slug: "x" }, null]);
    events("startgg:17:g1", 0, [shut, { slug: "x" }]);
    // The scraper's last answer was open, and its deadline has since passed.
    events("startgg:18:g1", 0, [{ isRegistrationOpen: true, registrationDeadline: past }]);
    // FACEIT: its own status says whether it takes entries. The lock does not.
    const faceit = (id, state, { entered, policy = "public", ...details } = {}) => {
      if (id > 6) row(`faceit:${id}`, { opens: now - hour, entered });
      say(`faceit:${id}`, { ...details, join_checks: { join_policy: policy } });
      if (state) sqlite.prepare("INSERT INTO ext_events (id, tournament_id, source_event_id, name, state) VALUES (?, ?, 'e', 'Cup', ?)")
        .run(`faceit:${id}:e`, `faceit:${id}`, state);
    };
    faceit(5, "join", { subscriptions_locked: true });
    faceit(6, null, { subscriptions_locked: true });
    faceit(20, "CHECKIN", { subscriptions_locked: true });
    faceit(21, "adjustment", { entered: 4, subscriptions_locked: false });
    faceit(22, "join", { entered: 4, full: true });
    faceit(23, "join", { policy: "invitedOnly" });

    const f = cenFixture(sqlite);
    const want = {
      "startgg:1:g1": "open", "startgg:2:g1": "closed", "startgg:2:g2": "closed", "startgg:3:g1": "unopened",
      "startgg:4:g1": "unopened", "startgg:8:g1": "open", "startgg:10:g1": "open", "startgg:10:g2": "unopened",
      "startgg:11:g1": "unopened", "startgg:12:g1": "open", "startgg:13:g1": "unopened", "startgg:14:g1": "closed",
      "startgg:15:g1": "unopened", "startgg:16:g1": "open", "startgg:17:g1": "unopened", "startgg:18:g1": "open",
      "faceit:5": "open", "faceit:6": null, "faceit:20": "open", "faceit:21": "closed", "faceit:22": "closed",
      "faceit:23": "unopened", "leagueos:7": null,
    };
    const list = new Map((await f.listExternalTournaments()).map((t) => [t.id, t]));
    for (const [id, answer] of Object.entries(want)) {
      assert.equal(list.get(id).signUps, answer, `list ${id}`);
      assert.equal((await f.readExternalTournament(id)).signUps, answer, `page ${id}`);
    }
    assert.equal(list.get("startgg:9:g1").status, "registration");
    assert.equal((await f.readExternalTournament("startgg:9:g1")).status, "registration");
    // start.gg closes entry to its events before the tournament's own time.
    assert.equal(list.get("startgg:1:g1").registrationClosesAt.getTime(), Math.floor((now + hour) / 1000) * 1000);
    // An event's own deadline: the last open one's, or when the last one closed.
    for (const [id, closes] of [["12", soon], ["13", null], ["15", past], ["18", past]]) {
      const { registrationClosesAt } = list.get(`startgg:${id}:g1`);
      assert.equal(registrationClosesAt.getTime(), closes == null ? start - hour : closes * 1000, `closing of ${id}`);
    }
    assert.equal(list.get("leagueos:7").registrationOpensAt.getTime(), now + hour);
  } finally {
    sqlite.close();
  }
});

// D1 refused these reads while it was overloaded, and the list was saved with
// deleted tournaments back as Concluded (2026-12-30).
test("the list reads only listed rows and says when one of its reads failed", async () => {
  const sqlite = cenSqlite(null, true);
  try {
    seed(sqlite);
    const statements = [];
    let refuse = null;
    const f = cenFixture({
      prepare(sql) {
        statements.push(sql);
        if (refuse?.test(sql)) throw new Error("D1 DB is overloaded");
        return sqlite.prepare(sql);
      },
    });
    let missing = 0;
    const list = () => f.listExternalTournaments(false, () => { missing++; });
    const rows = (await list()).length;
    assert.ok(rows > 0);
    assert.equal(missing, 0);
    for (const sql of statements) assert.match(sql, /listed_only|registration_opens_at/, sql);
    for (const read of [/first_seen_at/, /registration_opens_at/, /source_missing_count/, /"ext_matches"/]) {
      refuse = read;
      missing = 0;
      assert.equal((await list()).length, rows, String(read));
      assert.equal(missing, 1, String(read));
    }
    refuse = /./;
    missing = 0;
    assert.equal((await list()).length, 0);
    assert.equal(missing, 1);
  } finally {
    sqlite.close();
  }
});

// A tile once said Live over a page that said Concluded, because each read the
// matches its own way (2026-12-29).
test("the list, an organizer's tiles and the page give a tournament the same status", async () => {
  const sqlite = cenSqlite(null, true);
  try {
    const now = Date.now(), day = 86_400_000;
    const add = (id, { start, end = null, state = null, matches = [] }) => {
      const source = id.split(":")[0];
      sqlite.prepare("INSERT INTO ext_tournaments (id, source, source_tournament_id, name, game, start_at, end_at, updated_at, organizer_id, listed_only) VALUES (?, ?, ?, 'Cup', 'Overwatch', ?, ?, ?, 'org', 0)")
        .run(id, source, id.split(":")[1], start && now + start * day, end && now + end * day, now);
      sqlite.prepare("INSERT INTO ext_events (id, tournament_id, source_event_id, name, state) VALUES (?, ?, 'e', 'Cup', ?)").run(`${id}:e`, id, state);
      matches.forEach(([at, winner, matchState = null], i) => sqlite.prepare("INSERT INTO ext_matches (id, event_id, source_match_id, scheduled_at, winner, state) VALUES (?, ?, ?, ?, ?, ?)")
        .run(`${id}:e:${i}`, `${id}:e`, String(i), now + at * day, winner, matchState));
    };
    // Last played 40 days ago; what nobody played is still dated months ahead.
    add("faceit:left", { start: -90, state: "started", matches: [[-40, 1], [60, null, "SCHEDULED"]] });
    add("faceit:going", { start: -90, state: "started", matches: [[-29, 2], [60, null]] });
    // A match closed without a winner was played; one never closed was not.
    add("leagueos:tie", { start: -90, matches: [[-60, 1], [-5, null, "finished"]] });
    add("leagueos:unplayed", { start: -90, matches: [[-60, 1], [-5, null, "scheduled"]] });
    // Nothing played yet: the first match counts, not the season's start.
    add("leagueos:late", { start: -45, matches: [[3, null]] });
    add("leagueos:silent", { start: -45 });
    add("startgg:dated", { start: -90, end: 5, matches: [[-60, 1]] });
    // Deleted by their platform (scraper migration 0038).
    add("startgg:gone", { start: 5, end: 6, matches: [[5, null]] });
    add("startgg:gone-past", { start: -6, end: -5, state: "CREATED" });
    add("startgg:gone-played", { start: -6, end: -5, matches: [[-5, 1]] });
    add("startgg:missed-twice", { start: 5, end: 6 });
    const want = {
      "faceit:left": "completed", "faceit:going": "active", "leagueos:tie": "active", "leagueos:unplayed": "completed",
      "leagueos:late": "active", "leagueos:silent": "completed", "startgg:dated": "active",
      "startgg:gone": "registration", "startgg:gone-past": "completed", "startgg:gone-played": "completed",
      "startgg:missed-twice": "registration",
    };
    const check = async (when) => {
      const f = cenFixture(sqlite);
      const list = new Map((await f.listExternalTournaments()).map((t) => [t.id, t.status]));
      // The tiles are the rows kept off the main list, so the same rows again.
      sqlite.exec("UPDATE ext_tournaments SET listed_only = 1");
      const tiles = new Map((await Promise.all(["faceit", "leagueos", "startgg"].map((source) => f.listOrganizerHistory(source, "org"))))
        .flat().map((t) => [t.id, t.status]));
      sqlite.exec("UPDATE ext_tournaments SET listed_only = 0");
      for (const [id, status] of Object.entries(want)) {
        assert.equal(list.get(id), status, `list ${id}, ${when}`);
        assert.equal(tiles.get(id), status, `tile ${id}, ${when}`);
        assert.equal((await f.readExternalTournament(id)).status, status, `page ${id}, ${when}`);
      }
      // Off Google: deleted by the platform and not played (2026-12-30).
      const off = (await f.listExternalTournaments()).filter((t) => t.offSearch).map((t) => t.id).sort();
      assert.deepEqual(off, when === "deleted" ? ["startgg:gone", "startgg:gone-past"] : [], `off search, ${when}`);
      for (const id of Object.keys(want)) assert.equal((await f.readExternalTournament(id)).offSearch, off.includes(id), `page off search ${id}, ${when}`);
    };
    // D1 answers a column it lacks with its name, which is not a count.
    await check("before 0038");
    sqlite.exec("ALTER TABLE ext_tournaments ADD source_missing_count INTEGER");
    await check("nothing missed");
    const onCalendar = async () => (await cenFixture(sqlite).listUpcomingExternalScheduleEntries()).some((e) => e.id.startsWith("public:startgg:gone:"));
    assert.equal(await onCalendar(), true);
    sqlite.exec("UPDATE ext_tournaments SET source_missing_count = 3 WHERE id LIKE 'startgg:gone%'; UPDATE ext_tournaments SET source_missing_count = 2 WHERE id = 'startgg:missed-twice'");
    want["startgg:gone"] = want["startgg:gone-past"] = "cancelled";
    await check("deleted");
    assert.equal(await onCalendar(), false, "a cancelled tournament's matches leave the calendar");
  } finally {
    sqlite.close();
  }
});

test("entrant links survive a full tournament snapshot",async()=>{
  const db=cenSqlite();
  try {
    seed(db);
    db.exec("UPDATE ext_matches SET entrant_1_id='e:1', entrant_2_id='e:2'; UPDATE ext_standings SET entrant_id='e:1' WHERE entrant_name='Blue'");
    const [event]=(await cenFixture(db).readExternalTournament("leagueos:l:e")).events;
    assert.equal(event.matches[0].entrant1Id,'e:1');
    assert.equal(event.matches[0].entrant2Id,'e:2');
    assert.equal(event.standings.find(s=>s.entrantName==='Blue').entrantId,'e:1');
  } finally { db.close(); }
});
