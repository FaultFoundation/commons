import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The Swiss stage view's model (lib/swiss-shared.ts): records per round, what
// byes, forfeits, draws and unplayed matches do to them, the map differential,
// and the record-flow layout. Pure module, loaded the same way as seo.test.mjs.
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
  runInNewContext(code, { module, exports: module.exports, require: load, console, Map, Set });
  return module.exports;
}
const swiss = load("@/lib/swiss-shared");
// The module runs in its own realm, so compare its arrays as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, ...message) => assert.deepEqual(plain(actual), plain(expected), ...message);

let seq = 0;
function match(round, aId, bId, aScore, bScore, extra = {}) {
  const winner =
    extra.winner !== undefined
      ? extra.winner
      : aScore != null && bScore != null && aScore !== bScore
        ? aScore > bScore ? "a" : "b"
        : null;
  return {
    id: `m${(seq += 1)}`,
    round,
    aId: aId ?? "",
    bId: bId ?? "",
    aScore: aScore == null ? "–" : String(aScore),
    bScore: bScore == null ? "–" : String(bScore),
    winner,
    state: "done",
    timeLabel: null,
    url: null,
    ...extra,
  };
}
const entrant = (id) => ({ id, name: id, logoUrl: null });

// A real five-round Smash Swiss (19 players, one bye a round).
const smash = (() => {
  const raw = [[1,"p16",null,2,0],[1,"p10","p17",2,1],[1,"p9","p4",2,0],[1,"p12","p13",2,0],[1,"p19","p11",0,2],[1,"p14","p3",1,2],[1,"p18","p6",1,2],[1,"p7","p5",0,2],[1,"p1","p8",2,1],[1,"p2","p15",2,0],[2,"p15",null,2,0],[2,"p12","p9",0,2],[2,"p5","p11",2,0],[2,"p2","p10",2,0],[2,"p6","p3",0,2],[2,"p16","p1",0,2],[2,"p14","p17",2,0],[2,"p8","p18",2,0],[2,"p4","p13",2,1],[2,"p7","p19",2,1],[3,"p18",null,2,0],[3,"p5","p9",1,2],[3,"p2","p3",1,2],[3,"p1","p14",2,1],[3,"p12","p8",0,2],[3,"p10","p11",2,0],[3,"p4","p6",2,1],[3,"p15","p7",1,2],[3,"p17","p16",2,0],[3,"p13","p19",2,0],[4,"p19",null,2,0],[4,"p3","p9",2,0],[4,"p1","p5",2,1],[4,"p2","p8",2,0],[4,"p4","p10",2,0],[4,"p14","p7",1,2],[4,"p17","p13",2,0],[4,"p12","p6",0,2],[4,"p11","p18",2,0],[4,"p16","p15",2,0],[5,"p15",null,null,null],[5,"p1","p3",2,1],[5,"p9","p2",0,2],[5,"p4","p7",2,1],[5,"p17","p5",0,2],[5,"p8","p11",2,0],[5,"p6","p10",2,0],[5,"p14","p16",2,0],[5,"p13","p18",2,0],[5,"p19","p12",0,2]];
  return {
    id: "g",
    label: "",
    entrants: Array.from({ length: 19 }, (_, i) => entrant(`p${i + 1}`)),
    matches: raw.map(([round, a, b, as, bs]) => match(round, a, b, as, bs)),
  };
})();

test("a finished Swiss moves every player one box per round", () => {
  const flow = swiss.buildSwissFlow(smash, { p1: 1, p2: 2 });
  eq(flow.rounds, [1, 2, 3, 4, 5]);
  assert.equal(flow.columns.length, 6);
  assert.equal(flow.complete, true);
  assert.equal(flow.hasDraws, false);
  for (const column of flow.columns) {
    assert.equal(column.reduce((n, box) => n + box.players.length, 0), 19);
  }
  // The winner went 5–0, and the boxes run best record first.
  const sleepy = flow.players.get("p1");
  eq([sleepy.w, sleepy.l, sleepy.diff, sleepy.placement], [5, 0, 6, 1]);
  eq(flow.columns[5].map((b) => `${b.w}-${b.l}`), ["5-0", "4-1", "3-2", "2-3", "1-4"]);
  eq(flow.columns[5][0].players, ["p1"]);
  // A bye is a win with no maps: p15 had two, and lost 0–2 and 1–2 and 0–2.
  const p15 = flow.players.get("p15");
  eq([p15.w, p15.l, p15.mapsWon, p15.mapsLost], [2, 3, 1, 6]);
  assert.equal(p15.games.filter((g) => g.bye).length, 2);
  // Inside a box, the players who win next sit on top.
  const after1 = flow.columns[1].find((b) => b.w === 1 && b.l === 0);
  const nextWins = after1.players.map((id) => flow.players.get(id).games[1].outcome);
  eq(nextWins, [...nextWins].sort((a, b) => (a === "win" ? -1 : b === "win" ? 1 : 0)));
});

test("byes, forfeits, draws, no results and unplayed matches", () => {
  const group = {
    id: "g",
    label: "",
    entrants: ["A", "B", "C", "D", "E", "F", "G", "H"].map(entrant),
    matches: [
      match(1, "A", "B", 2, 0),
      match(1, "C", null, null, null), // bye
      match(1, "D", "E", null, null, { aForfeit: true, bForfeit: true }), // both forfeited
      match(2, "A", "C", 1, 1), // level, no winner: a draw
      match(2, "B", "D", null, null, { bForfeit: true }), // D forfeited, no winner recorded
      match(3, "B", "C", null, null), // finished with no result
      match(3, "A", "G", null, null, { state: "upcoming" }),
      match(3, "E", "F", 1, 2), // E sat out round 2; F joins in round 3
      match(3, "D", "H", 0, 2),
    ],
  };
  const flow = swiss.buildSwissFlow(group);
  const get = (id) => flow.players.get(id);
  const outcomes = (id) => get(id).games.map((g) => (g.bye ? "bye" : g.outcome));

  eq(outcomes("A"), ["win", "draw"]); // round 3 not played: path ends
  eq(outcomes("B"), ["loss", "win", "none"]);
  eq(outcomes("C"), ["bye", "draw", "none"]);
  eq(outcomes("D"), ["loss", "loss", "loss"]);
  eq(outcomes("E"), ["loss", "none", "loss"]);
  eq(outcomes("F"), ["none", "none", "win"]);
  eq(outcomes("G"), []);
  assert.equal(get("B").games[1].forfeit, true);

  // Forfeits, byes and no-result matches carry no maps.
  eq([get("A").mapsWon, get("A").mapsLost, get("A").diff], [3, 1, 2]);
  eq([get("B").diff, get("C").diff, get("D").diff, get("E").diff], [-2, 0, -2, -1]);

  assert.equal(flow.hasDraws, true);
  assert.equal(flow.complete, false);
  assert.equal(flow.columns.length, 4);
  eq(
    flow.columns[3].flatMap((b) => b.players).sort(),
    ["B", "C", "D", "E", "F", "H"],
  );
  assert.equal(swiss.recordLabel(1, 0, 1, flow.hasDraws), "1–0–1");

  const layout = swiss.layoutSwissFlow(flow, {}, null);
  eq(layout.columns.map((c) => c.label), ["Start", "After round 1", "After round 2", "After round 3"]);
  assert.ok(layout.ribbons.other.length > 0, "draws and no-results flow grey");
});

test("FACEIT's bye opponent is a bye, not a player", () => {
  const group = {
    id: "g",
    label: "",
    entrants: ["A", "B", "C", "bye"].map(entrant),
    matches: [match(1, "A", "bye", 1, 0), match(1, "B", "C", 2, 1), match(2, "bye", "B", 0, 1), match(2, "A", "C", 2, 0)],
  };
  const flow = swiss.buildSwissFlow(group);
  eq([...flow.players.keys()].sort(), ["A", "B", "C"]);
  eq(flow.players.get("A").games.map((g) => g.bye), [true, false]);
  eq([flow.players.get("A").mapsWon, flow.players.get("A").mapsLost], [2, 0]);
  eq(flow.players.get("B").games.map((g) => g.bye), [false, true]);
});

test("layout: boxes fold, the start box stays open, a pick traces its path", () => {
  const flow = swiss.buildSwissFlow(smash);
  const G = swiss.SWISS_GEOMETRY;
  const closed = swiss.layoutSwissFlow(flow, {}, null);
  assert.equal(closed.width, 6 * (G.boxWidth + G.gap) - G.gap);
  assert.equal(closed.columns.at(-1).label, "Final");
  const start = closed.boxes.find((b) => b.box.column === 0);
  assert.equal(start.open, true);
  assert.equal(start.collapsible, false);
  for (const b of closed.boxes.filter((b) => b.box.column > 0)) {
    assert.equal(b.collapsible, b.box.players.length > 2);
    assert.equal(b.open, b.box.players.length <= 2);
  }
  assert.ok(closed.ribbons.win.length > 0 && closed.ribbons.loss.length > 0);
  assert.equal(closed.ribbons.other, "");
  assert.equal(closed.path.length, 0);

  // Opening one box makes it taller; picking a player in a folded box peeks it.
  const box = closed.boxes.find((b) => b.collapsible);
  const opened = swiss.layoutSwissFlow(flow, { [box.box.key]: true }, null);
  assert.ok(opened.boxes.find((b) => b.box.key === box.box.key).height > box.height);
  const someone = box.box.players[0];
  const picked = swiss.layoutSwissFlow(flow, {}, someone);
  assert.equal(picked.boxes.find((b) => b.box.key === box.box.key).peek, someone);
  assert.equal(picked.path.length, flow.players.get(someone).games.length);
  for (const step of picked.path) {
    assert.ok(step.x2 - step.x1 === G.gap && Number.isFinite(step.y1) && Number.isFinite(step.y2));
  }

  // A field too big to list keeps even the start box folded.
  const big = {
    id: "g",
    label: "",
    entrants: Array.from({ length: swiss.SWISS_START_OPEN_MAX + 2 }, (_, i) => entrant(`x${i}`)),
    matches: [match(1, "x0", "x1", 2, 0)],
  };
  const bigStart = swiss
    .layoutSwissFlow(swiss.buildSwissFlow(big), {}, null)
    .boxes.find((b) => b.box.column === 0);
  eq([bigStart.collapsible, bigStart.open], [true, false]);
});

// The projection holds two generations of forfeit: before scraper migration
// 0019 a forfeiting side was a negative score (the scraper wrote -1 over a
// LeagueOS forfeit; start.gg still sends -1 for a DQ); since then the score is
// the real map count and `forfeit` is a bitmask (1 = side one, 2 = side two).
// The same stage written either way has to come out as the same record flow.
test("a forfeit reads the same as a negative score or as the forfeit flag", () => {
  const { rrGroupsFromExternal } = load("@/lib/round-robin-shared");
  const row = (id, round, a, b, s1, s2, winner, forfeit) => ({
    id,
    sourceMatchId: id,
    scheduledAt: null,
    state: "finished",
    round: `Round ${round}`,
    roundOrder: round,
    orderKey: null,
    entrant1Name: a,
    entrant2Name: b,
    entrant1LogoUrl: null,
    entrant2LogoUrl: null,
    entrant1School: null,
    entrant2School: null,
    entrant1Score: s1,
    entrant2Score: s2,
    winner,
    ...(forfeit === undefined ? {} : { forfeit }),
    prereq1Id: null,
    prereq2Id: null,
    phaseId: null,
    phaseName: null,
    phaseOrder: null,
    phaseGroupId: null,
    phaseGroupName: null,
    phaseGroupOrder: null,
    bracketType: "SWISS",
    url: null,
  });
  const stage = (matches) =>
    rrGroupsFromExternal([{ id: "e", name: "Swiss", state: null, numEntrants: 6, standings: [], matches }], false)[0];

  // Round 1: A beats B 2–1; C forfeits to D with no maps; E and F both forfeit.
  // Round 2: A forfeits to D after winning a map (the provider records no
  // winner); B beats C 2–0.
  const old = stage([
    row("1", 1, "A", "B", 2, 1, 1),
    row("2", 1, "C", "D", -1, null, 2),
    row("3", 1, "E", "F", -1, -1, null),
    row("4", 2, "A", "D", -1, 0, null),
    row("5", 2, "B", "C", 2, 0, 1),
  ]);
  const current = stage([
    row("1", 1, "A", "B", 2, 1, 1, 0),
    row("2", 1, "C", "D", null, null, 2, 1),
    row("3", 1, "E", "F", null, null, null, 3),
    row("4", 2, "A", "D", 1, 0, null, 1),
    row("5", 2, "B", "C", 2, 0, 1, null),
  ]);

  const scores = (group) => group.matches.map((m) => `${m.aScore}/${m.bScore}`);
  const expected = ["2/1", "FF/W", "FF/FF", "FF/0", "2/0"];
  eq(scores(old), expected);
  eq(scores(current), expected, "the real map score never shows beside a forfeit flag");
  for (const group of [old, current]) {
    eq(group.matches.map((m) => [Boolean(m.aForfeit), Boolean(m.bForfeit)]), [
      [false, false],
      [true, false],
      [true, true],
      [true, false],
      [false, false],
    ]);
  }

  const summary = (group) => {
    const flow = swiss.buildSwissFlow(group);
    return [...flow.players.values()].map((p) => ({
      id: p.id,
      games: p.games.map((g) => `${g.outcome}${g.forfeit ? ":ff" : ""}:${g.us ?? "-"}-${g.them ?? "-"}`),
      record: [p.w, p.l, p.d],
      maps: [p.mapsWon, p.mapsLost],
    }));
  };
  eq(summary(current), summary(old));
  eq(summary(current), [
    { id: "a", games: ["win:2-1", "loss:ff:---"], record: [1, 1, 0], maps: [2, 1] },
    { id: "b", games: ["loss:1-2", "win:2-0"], record: [1, 1, 0], maps: [3, 2] },
    { id: "c", games: ["loss:ff:---", "loss:0-2"], record: [0, 2, 0], maps: [0, 2] },
    // D won both by forfeit: two wins, and no maps from either.
    { id: "d", games: ["win:ff:---", "win:ff:---"], record: [2, 0, 0], maps: [0, 0] },
    // A match both sides forfeited is a loss for both.
    { id: "e", games: ["loss:ff:---"], record: [0, 1, 0], maps: [0, 0] },
    { id: "f", games: ["loss:ff:---"], record: [0, 1, 0], maps: [0, 0] },
  ]);
});

test("helpers", () => {
  assert.equal(swiss.entrantInitials("SEMS7b (Adahir)"), "SA");
  assert.equal(swiss.entrantInitials("Elite: Zeke"), "EZ");
  assert.equal(swiss.entrantInitials("Dabloons"), "DAB");
  assert.equal(swiss.signedNumber(3), "+3");
  assert.equal(swiss.signedNumber(-2), "−2");
  assert.equal(swiss.signedNumber(0), "0");
  eq([1, 2, 3, 4, 11, 12, 13, 21, 22].map(swiss.ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
});
