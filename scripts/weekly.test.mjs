import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The Weekly Roundup's bucketing (lib/weekly-shared.ts): each week card holds
// the tournaments UPLOADED that week (Friday → Thursday, Eastern days), plus
// what was already running when it began — and the public-path change that
// lets /weekly/ render signed out. Pure modules, loaded the same way as
// seo.test.mjs.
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
  runInNewContext(code, { module, exports: module.exports, require: load, console, URL, Date, Intl });
  return module.exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const weekly = load("@/lib/weekly-shared");
const paths = load("@/lib/public-paths");
const analytics = load("@/lib/analytics-shared");

// Sunday Dec 13, 2026, 6pm Eastern (EST, UTC-5): the week of Friday Dec 11.
const NOW = Date.UTC(2026, 11, 13, 23, 0);
/** A wall-clock Eastern time in Nov/Dec 2026 (EST, UTC-5). */
const et = (month, day, hour = 12) => Date.UTC(2026, month - 1, day, hour + 5);

let seq = 0;
/** A tournament uploaded at `addedAt` that starts at `startsAt`. */
function upload(game, addedAt, startsAt, extra = {}) {
  seq += 1;
  return {
    id: `startgg:${seq}:g1`,
    name: `Event ${seq}`,
    status: "registration",
    game,
    addedAt,
    startsAt,
    endsAt: null,
    registrationClosesAt: null,
    entrantCount: 0,
    ...extra,
  };
}
const byKey = (week, key) => week.games.find((g) => g.key === key);
const names = (game) => plain(game.items.map((t) => t.name));

test("weeks run Friday to Thursday on Eastern days, newest first", () => {
  const weeks = weekly.buildWeeklyRoundup([], NOW);
  assert.deepEqual(
    plain(weeks.map((w) => w.id)),
    ["2026-w50", "2026-w49", "2026-w48", "2026-w47", "2026-w46"],
  );
  assert.equal(weeks[0].dateLabel, "Dec 11, 2026");
  assert.equal(weeks[0].weekLabel, "Week 50");
  assert.equal(weeks[0].spanLabel, "Dec 11 – 17");
  assert.equal(weeks[2].spanLabel, "Nov 27 – Dec 3", "a week across a month names both");
  assert.deepEqual(
    plain(weeks[0].games.map((g) => g.name)),
    ["Overwatch", "League of Legends", "Rocket League", "Smash"],
  );
  // On the Friday itself the new week has begun; on Thursday it hasn't.
  assert.equal(weekly.buildWeeklyRoundup([], et(12, 18, 0))[0].id, "2026-w51");
  assert.equal(weekly.buildWeeklyRoundup([], et(12, 17, 23))[0].id, "2026-w50");
});

test("a card holds what was UPLOADED that week, whenever it starts", () => {
  const rows = [
    // Uploaded this week, starts in three weeks: new this week.
    upload("Overwatch", et(12, 12), et(12, 30), { name: "Far Ahead" }),
    // Uploaded last week, starts this week: last week's news, not this week's.
    upload("Overwatch", et(12, 7), et(12, 13), { name: "Old News" }),
  ];
  const [current, previous] = weekly.buildWeeklyRoundup(rows, NOW);
  assert.deepEqual(names(byKey(current, "overwatch")), ["Far Ahead"]);
  assert.deepEqual(names(byKey(previous, "overwatch")), ["Old News"]);
});

test("a Thursday-evening Eastern upload stays in that week, though it is Friday in UTC", () => {
  // 10pm Thursday Dec 10 Eastern = 03:00 Friday Dec 11 UTC.
  const late = upload("Overwatch", Date.UTC(2026, 11, 11, 3), et(12, 19), {
    name: "Late Night Cup",
    entrantCount: 10,
  });
  const [current, previous] = weekly.buildWeeklyRoundup([late], NOW);
  assert.equal(byKey(current, "overwatch").count, 0);
  assert.deepEqual(plain(byKey(previous, "overwatch").items), [
    {
      id: late.id,
      name: "Late Night Cup",
      href: `/tournaments/late-night-cup-overwatch-startgg_${late.id.split(":")[1]}_g1/`,
      meta: "Starts Sat, Dec 19 · 10 entrants",
      tags: [],
      game: "Overwatch",
      organizer: null,
    },
  ]);
});

test("never new: no upload date, or already started when it was added", () => {
  const [week] = weekly.buildWeeklyRoundup(
    [
      // A row that predates the scraper's upload-date columns.
      upload("Overwatch", null, et(12, 19), { name: "Pre-tracking" }),
      // History the scraper backfilled this week: it ran in November.
      upload("Overwatch", et(12, 12), et(11, 20), { name: "Backfilled", status: "completed" }),
      // First met by the scrape an hour after it started.
      upload("Overwatch", et(12, 12, 13), et(12, 12, 12), { name: "Met Late", status: "active" }),
      upload("Overwatch", et(12, 12), et(12, 19), { name: "Genuinely New" }),
    ],
    NOW,
  );
  assert.deepEqual(names(byKey(week, "overwatch")), ["Genuinely New"]);
});

test("items run soonest start first; past the cap, the ones with the most entrants are listed", () => {
  const rl = Array.from({ length: 13 }, (_, i) =>
    upload("Rocket League", et(12, 11 + (i % 3)), et(12, 31 - i), { name: `RL ${i}` }),
  );
  // The later a Smash tournament starts here, the more entrants it has, so
  // "soonest" and "biggest" pick opposite ends of the week.
  const smash = Array.from({ length: 20 }, (_, i) =>
    upload(i % 2 ? "Super Smash Bros. Melee" : "Project+", et(12, 12), et(12, 14) + i * 3_600_000, {
      name: `Smash ${i}`,
      entrantCount: 10 + i,
    }),
  );
  const [week] = weekly.buildWeeklyRoundup([...rl, ...smash], NOW);

  const rocket = byKey(week, "rl");
  assert.equal(rocket.count, 13);
  assert.equal(rocket.more, 0, "13 is under the cap: every one is listed");
  assert.deepEqual(
    names(rocket),
    rl.slice().sort((a, b) => a.startsAt - b.startsAt).map((t) => t.name),
    "soonest start first",
  );

  const smashGame = byKey(week, "smash");
  assert.equal(smashGame.count, 20);
  assert.equal(smashGame.items.length, weekly.OVERFLOW_LISTED);
  assert.equal(smashGame.more, 20 - weekly.OVERFLOW_LISTED);
  assert.deepEqual(
    names(smashGame),
    smash.slice().reverse().slice(0, weekly.OVERFLOW_LISTED).map((t) => t.name),
    "the eight biggest, biggest first",
  );
  assert.deepEqual(new Set(smashGame.items.flatMap((t) => [...t.tags])), new Set(["Melee", "Project+"]));
  assert.equal(smashGame.moreHref, "/tournaments/", "a family has no single ?game=");
});

test("past the cap, equal entrant counts fall back to the soonest start", () => {
  // Fresh uploads often have nobody signed up yet.
  const empty = Array.from({ length: 18 }, (_, i) =>
    upload("Super Smash Bros. Ultimate", et(12, 12), et(12, 30) - i * 3_600_000, { name: `Local ${i}` }),
  );
  // Two with entrants, starting last of all, still lead the card.
  const signedUp = [
    upload("Super Smash Bros. Ultimate", et(12, 12), et(12, 31, 12), { name: "Major", entrantCount: 300 }),
    upload("Super Smash Bros. Ultimate", et(12, 12), et(12, 31, 18), { name: "Regional", entrantCount: 40 }),
  ];
  const [week] = weekly.buildWeeklyRoundup([...empty, ...signedUp], NOW);
  const smashGame = byKey(week, "smash");
  assert.equal(smashGame.count, 20);
  assert.deepEqual(names(smashGame), [
    "Major",
    "Regional",
    ...empty.slice().sort((a, b) => a.startsAt - b.startsAt).slice(0, 6).map((t) => t.name),
  ]);
});

test("'more' links to the game's filtered list when the overflow is one title", () => {
  const many = Array.from({ length: 16 }, () => upload("Super Smash Bros. Ultimate", et(12, 12), et(12, 19)));
  const [week] = weekly.buildWeeklyRoundup(many, NOW);
  assert.equal(byKey(week, "smash").moreHref, "/tournaments/?game=super-smash-bros-ultimate");
});

test("the meta line names when sign-ups close, unless that's simply the start day", () => {
  const [week] = weekly.buildWeeklyRoundup(
    [
      upload("Overwatch", et(12, 12), et(12, 19, 15), { name: "A", registrationClosesAt: et(12, 18, 23) }),
      upload("Overwatch", et(12, 12), et(12, 20, 15), { name: "B", registrationClosesAt: et(12, 20, 10), entrantCount: 1 }),
    ],
    NOW,
  );
  assert.deepEqual(plain(byKey(week, "overwatch").items.map((t) => t.meta)), [
    "Starts Sat, Dec 19 · Sign-ups close Dec 18",
    "Starts Sun, Dec 20 · 1 entrant",
  ]);
});

test("Smash titles and mods carry the labels players use", () => {
  const tag = weekly.ROUNDUP_GAMES.find((g) => g.key === "smash").tag;
  for (const [game, label] of [
    ["Super Smash Bros. Melee", "Melee"],
    ["Super Smash Bros. Ultimate", "Ultimate"],
    ["Super Smash Bros. Brawl", "Brawl"],
    ["Super Smash Bros. for Wii U", "Smash 4"],
    ["Super Smash Bros.", "Smash 64"],
    ["Project+", "Project+"],
    ["HewDraw Remix", "HDR"],
    ["Smash Remix", "Remix"],
    ["Super Smash Bros. Crusade", "Crusade"],
  ]) {
    assert.equal(tag(game), label, game);
  }
});

test("ongoing counts what was still running when each week began", () => {
  const roundup = weekly.buildWeeklyRoundup(
    [
      // Ran Dec 1 → Dec 20: underway at the start of w49 and w50. No upload
      // date — "ongoing" never needs one.
      upload("Overwatch", null, et(12, 1), { endsAt: et(12, 20), status: "active" }),
      // Open, no end date: running since Nov 30, capped at 30 days.
      upload("Overwatch", null, et(11, 30), { status: "active" }),
      // Finished with no end date: a one-day event, never carried over.
      upload("Overwatch", null, et(11, 20), { status: "completed" }),
      // Cancelled: neither new nor ongoing.
      upload("Overwatch", et(11, 28), et(12, 1), { endsAt: et(12, 20), status: "cancelled" }),
    ],
    NOW,
  );
  assert.deepEqual(plain(roundup.map((w) => byKey(w, "overwatch").ongoing)), [2, 2, 0, 0, 0]);
  assert.equal(roundup[0].ongoingTotal, 2);
  assert.equal(roundup.reduce((n, w) => n + w.total, 0), 0, "nothing here is a new upload");
});

test("unknown games, undated, cancelled and next week's uploads are left out", () => {
  const [week] = weekly.buildWeeklyRoundup(
    [
      upload("VALORANT", et(12, 12), et(12, 19)),
      upload("Overwatch", et(12, 12), null),
      upload("Overwatch", et(12, 12), et(12, 19), { status: "cancelled" }),
      upload("Overwatch", et(12, 18), et(12, 26)),
      upload("Overwatch 2", et(12, 12), et(12, 19), { name: "Counted" }),
    ],
    NOW,
  );
  assert.equal(week.total, 1);
  assert.deepEqual(names(byKey(week, "overwatch")), ["Counted"]);
});

test("week ids follow the ISO week of the Friday, across a year boundary", () => {
  const day = (y, m, d) => Date.UTC(y, m - 1, d) / 86_400_000;
  assert.equal(weekly.weekId(day(2026, 1, 2)), "2026-w01");
  assert.equal(weekly.weekId(day(2027, 1, 1)), "2026-w53");
  assert.equal(weekly.weekStartDay(day(2026, 12, 17)), day(2026, 12, 11), "Thursday → its Friday");
  assert.equal(weekly.weekStartDay(day(2026, 12, 11)), day(2026, 12, 11));
});

test("game cards pack shortest-first into columns no taller than eight rows or the tallest card", () => {
  const card = (key, rows) => ({ key, items: Array.from({ length: rows }) });
  const keys = (cols) => plain(cols.map((c) => c.map((g) => g.key)));
  // An empty card still takes a row (its "No new … tournaments" line), so
  // Overwatch and League tie and keep their order.
  assert.deepEqual(
    keys(weekly.packGameColumns([card("ow", 1), card("lol", 0), card("rl", 7), card("smash", 8)])),
    [["ow", "lol"], ["rl"], ["smash"]],
  );
  // A 13-row card is its own column; the eight-row cap still stacks the rest.
  assert.deepEqual(
    keys(weekly.packGameColumns([card("ow", 2), card("lol", 0), card("rl", 13), card("smash", 8)])),
    [["lol", "ow"], ["smash"], ["rl"]],
  );
  // A quiet week spreads across the grid instead of one full-width stack.
  assert.deepEqual(
    keys(weekly.packGameColumns([card("ow", 0), card("lol", 0), card("rl", 0), card("smash", 0)])),
    [["ow"], ["lol"], ["rl"], ["smash"]],
  );
  assert.deepEqual(
    keys(weekly.packGameColumns([card("ow", 2), card("lol", 0), card("rl", 1), card("smash", 0)])),
    [["lol", "rl"], ["smash"], ["ow"]],
  );
});

test("/weekly/ is public and measured; nothing else new is", () => {
  for (const path of ["/weekly/", "/weekly"]) {
    assert.equal(paths.isPublicPortalPath(path), true, path);
  }
  for (const path of ["/weeklyx/", "/weekly/2026-w50/", "/admin/weekly/"]) {
    assert.equal(paths.isPublicPortalPath(path), false, path);
  }
  assert.equal(paths.isPublicPortalPath("/tournaments/x/"), true, "tournaments unchanged");
  assert.equal(analytics.isTrackedPath("/weekly/"), true);
  assert.equal(analytics.analyticsPageTitle("/weekly/"), "Weekly Roundup");
});

test("a listed tournament carries what its click reports; a share link is tagged", () => {
  const [week] = weekly.buildWeeklyRoundup(
    [upload("Rocket League", et(12, 12), et(12, 19), { name: "Winter Clash", organizer: "  Clash Org " })],
    NOW,
  );
  const [item] = byKey(week, "rl").items;
  assert.equal(item.game, "Rocket League");
  assert.equal(item.organizer, "Clash Org");
  assert.deepEqual(
    plain(analytics.eventParams(analytics.tournamentParams(item))),
    {
      tournament_id: item.id,
      tournament_name: "Winter Clash",
      game: "Rocket League",
      organizer: "Clash Org",
      platform: "startgg",
    },
  );

  // The Share button hands out a short link (lib/short-links.ts). What it
  // redirects to still names the week, with the tags before the fragment, and
  // reads back as a shared link.
  const url = weekly.weeklyShareUrl("https://commons.fault.foundation", week.id);
  assert.equal(url, "https://commons.fault.foundation/go/share/2026-w50");
  const target = load("@/lib/short-links").shortLinkTarget(new URL(url).pathname);
  assert.equal(
    target,
    "/weekly/?utm_source=share&utm_medium=referral&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50",
  );
  const parsed = new URL(target, "https://commons.fault.foundation");
  assert.equal(analytics.isTrackedPath(parsed.pathname), true);
  assert.equal(analytics.weekIdFromHash(parsed.hash), week.id);
});

test("the share text and description are built from counts and dates", () => {
  const [week] = weekly.buildWeeklyRoundup([upload("Overwatch", et(12, 12), et(12, 19))], NOW);
  assert.equal(
    weekly.weeklyShareText(week),
    "1 new tournament added the week of Dec 11, 2026. See the roundup at The Fault Foundation 🎮",
  );
  assert.equal(
    weekly.weeklyDescription(week),
    "1 new Overwatch, League of Legends, Rocket League and Smash tournament uploaded the week of Dec 11, 2026, plus 0 already underway.",
  );
});

test("a tournament running several titles of one game is one tournament in that card", () => {
  // A start.gg major projects one row per game (startgg:<id>:g<videogame>).
  const major = (game, videogame, entrantCount) => ({
    ...upload(game, et(12, 12), et(12, 19), { entrantCount, name: "Winter Major" }),
    id: `startgg:777:g${videogame}`,
    source: "startgg",
    sourceTournamentId: "777",
  });
  const rows = [
    major("Super Smash Bros. Melee", 1, 120),
    major("Super Smash Bros. Ultimate", 1386, 300),
    major("Overwatch", 44087, 40),
    upload("Super Smash Bros. Ultimate", et(12, 13), et(12, 20), { name: "Local Weekly" }),
  ];
  const [week] = weekly.buildWeeklyRoundup(rows, NOW);
  const smash = byKey(week, "smash");
  assert.equal(smash.count, 2, "the major once, plus the weekly");
  const winter = smash.items.find((t) => t.name === "Winter Major");
  assert.equal(winter.id, "startgg:777:g1386", "the biggest event stands for it");
  assert.deepEqual(plain(winter.tags), ["Ultimate", "Melee"], "biggest event first");
  assert.match(winter.meta, /300 entrants/);
  // It also runs Overwatch: new in that scene too.
  assert.equal(byKey(week, "overwatch").count, 1);
  assert.equal(week.total, 3);

  // Still running a week later: ongoing once, not once per title.
  const later = weekly.buildWeeklyRoundup(
    rows.filter((r) => r.sourceTournamentId === "777").map((r) => ({ ...r, endsAt: et(12, 27) })),
    et(12, 26),
  )[0];
  assert.equal(byKey(later, "smash").ongoing, 1);
});

test("a malformed timestamp is skipped, not a crash", () => {
  const rows = [
    upload("Overwatch", et(12, 12), Number.NaN),
    upload("Overwatch", Number.NaN, et(12, 19), { name: "Bad Upload" }),
    upload("Overwatch", et(12, 12), et(12, 19), { endsAt: Number.NaN, name: "Bad End" }),
    upload("Overwatch", et(12, 12), et(12, 19), { registrationClosesAt: Number.NaN, name: "Bad Close" }),
    upload("Overwatch", et(12, 12), et(12, 19), { name: "Fine" }),
  ];
  const [week] = weekly.buildWeeklyRoundup(rows, NOW);
  assert.deepEqual(names(byKey(week, "overwatch")).sort(), ["Bad Close", "Bad End", "Fine"]);
});

test("rows far outside the window never reach the day lookup", () => {
  // Years-old and far-future rows are dropped by the millisecond pre-filter;
  // the result must be identical to the exact day comparison.
  const rows = [
    upload("Overwatch", Date.UTC(2019, 0, 1), Date.UTC(2019, 0, 5), { endsAt: Date.UTC(2019, 0, 6) }),
    upload("Overwatch", Date.UTC(2030, 0, 1), Date.UTC(2030, 0, 5)),
    upload("Overwatch", null, et(10, 1), { status: "active" }), // open, no end: 30-day cap ends Oct 31
    upload("Overwatch", null, et(11, 1), { status: "active" }), // cap ends Dec 1: ongoing at w48/w47/w46 start
  ];
  const roundup = weekly.buildWeeklyRoundup(rows, NOW);
  assert.deepEqual(plain(roundup.map((w) => byKey(w, "overwatch").ongoing)), [0, 0, 1, 1, 1]);
  assert.equal(roundup.reduce((n, w) => n + w.total, 0), 0);
});
