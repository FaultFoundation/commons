import type { RRGroup, RRMatch } from "@/lib/round-robin-shared";

// ---------------------------------------------------------------------------
// The Swiss stage view's model (components/dashboard/tournaments/SwissView.tsx).
//
// A Swiss stage reads best as a flow of RECORDS: every entrant starts 0–0, each
// round moves them one box right, up a win or down a loss, so the boxes after
// round N are the records anyone can hold after N rounds. This module turns one
// RRGroup (the shared shape lib/round-robin-shared.ts builds from either source)
// into that flow, then lays it out in pixels for a given open/selected state.
// Pure and client-safe, so scripts/swiss.test.mjs runs it as is.
//
// What the provider data means (cen-sql ext_matches, bracket_type swiss):
// - One side empty is a BYE, and a bye counts as a win. FACEIT writes its byes
//   as an opponent named "bye" (scored 1–0), so that name is an empty side too.
// - A FORFEIT is the provider's flag (ext_matches.forfeit) or, on a row from
//   before that column, a negative score; lib/round-robin-shared.ts folds both
//   into aForfeit/bForfeit, and a forfeiting side's score arrives as "FF". With
//   no winner recorded, the side that did not forfeit wins, and a match both
//   sides forfeited is a loss for both.
// - A finished match with level numeric scores and no winner is a draw; a
//   finished one with no score and no winner has no result and moves nobody.
// - Byes and forfeits are left out of the map differential: a bye has no maps,
//   and whatever maps a forfeited match shows were not all played.
// ---------------------------------------------------------------------------

export type SwissOutcome = "win" | "loss" | "draw" | "none";

export type SwissGame = {
  round: number;
  outcome: SwissOutcome;
  bye: boolean;
  forfeit: boolean;
  /** The opponent's entrant id; null for a bye or a round with no match. */
  oppId: string | null;
  /** Maps won and lost; null when the match carries no usable score. */
  us: number | null;
  them: number | null;
};

export type SwissPlayer = {
  id: string;
  name: string;
  logoUrl: string | null;
  initials: string;
  /** Stable per-group colour for the initials tile when there's no logo. */
  hue: number;
  /** One entry per round the player has moved through, in round order. */
  games: SwissGame[];
  w: number;
  l: number;
  d: number;
  mapsWon: number;
  mapsLost: number;
  diff: number;
  /** The provider's final placement, when the host passed one. */
  placement: number | null;
};

export type SwissBox = {
  key: string;
  column: number;
  w: number;
  l: number;
  d: number;
  /** Player ids, ordered by what happens to them next (wins on top). */
  players: string[];
};

export type SwissFlow = {
  /** The round numbers in play order; column c (c ≥ 1) is "after rounds[c-1]". */
  rounds: number[];
  columns: SwissBox[][];
  players: Map<string, SwissPlayer>;
  hasDraws: boolean;
  /** Every match with two entrants is finished. */
  complete: boolean;
};

const OUTCOME_RANK: Record<SwissOutcome, number> = { win: 0, draw: 1, none: 2, loss: 3 };

/** A short mark for an entrant: an acronym of its words, else its first few
    characters, ignoring punctuation. */
export function entrantInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 3).map((word) => [...word][0]).join("").toUpperCase();
  }
  return [...(words[0] ?? name.trim())].slice(0, 3).join("").toUpperCase();
}

/** A display score as a number; null for a dash, "FF" or "W". */
function scoreNumber(score: string): number | null {
  const n = Number(score);
  return score !== "" && Number.isFinite(n) && n >= 0 ? n : null;
}

type Decided = { a: SwissOutcome; b: SwissOutcome; forfeit: boolean };

/** What a two-sided match decided, or null while it is still to be played. */
function decide(m: RRMatch): Decided | null {
  const forfeit = Boolean(m.aForfeit || m.bForfeit);
  if (m.winner === "a") return { a: "win", b: "loss", forfeit };
  if (m.winner === "b") return { a: "loss", b: "win", forfeit };
  if (m.aForfeit && m.bForfeit) return { a: "loss", b: "loss", forfeit };
  if (m.aForfeit) return { a: "loss", b: "win", forfeit };
  if (m.bForfeit) return { a: "win", b: "loss", forfeit };
  if (m.state !== "done") return null;
  const a = scoreNumber(m.aScore);
  const b = scoreNumber(m.bScore);
  if (a != null && b != null && a === b) return { a: "draw", b: "draw", forfeit };
  return { a: "none", b: "none", forfeit };
}

type RoundEntry = { game: SwissGame } | { pending: string | null };

/** FACEIT's bye opponent: an entrant literally named "bye". */
const BYE_ID = "bye";
const side = (id: string) => (id && id !== BYE_ID ? id : null);

/** Build the record flow for one Swiss group. `placements` maps entrant ids to
    the provider's final placement; pass it only when it belongs to this stage. */
export function buildSwissFlow(
  group: RRGroup,
  placements?: Record<string, number> | null,
): SwissFlow {
  const rounds = [...new Set(group.matches.map((m) => m.round).filter((r) => r > 0))].sort(
    (a, b) => a - b,
  );
  const roundIndex = new Map(rounds.map((r, i) => [r, i]));

  // Each player's one result per round. A second match in the same round is a
  // data quirk; the first one in provider order stands.
  const perRound = new Map<string, Map<number, RoundEntry>>();
  const note = (id: string, round: number, entry: RoundEntry) => {
    let byRound = perRound.get(id);
    if (!byRound) perRound.set(id, (byRound = new Map()));
    if (!byRound.has(round)) byRound.set(round, entry);
  };
  for (const m of group.matches) {
    if (!roundIndex.has(m.round)) continue;
    const a = side(m.aId);
    const b = side(m.bId);
    if (!a && !b) continue;
    if (!a || !b) {
      note((a ?? b) as string, m.round, {
        game: { round: m.round, outcome: "win", bye: true, forfeit: false, oppId: null, us: null, them: null },
      });
      continue;
    }
    const result = decide(m);
    if (!result) {
      note(a, m.round, { pending: b });
      note(b, m.round, { pending: a });
      continue;
    }
    const as = result.forfeit ? null : scoreNumber(m.aScore);
    const bs = result.forfeit ? null : scoreNumber(m.bScore);
    const scored = as != null && bs != null;
    note(a, m.round, {
      game: { round: m.round, outcome: result.a, bye: false, forfeit: result.forfeit, oppId: b, us: scored ? as : null, them: scored ? bs : null },
    });
    note(b, m.round, {
      game: { round: m.round, outcome: result.b, bye: false, forfeit: result.forfeit, oppId: a, us: scored ? bs : null, them: scored ? as : null },
    });
  }

  const players = new Map<string, SwissPlayer>();
  group.entrants.filter((entrant) => entrant.id !== BYE_ID).forEach((entrant, index) => {
    const byRound = perRound.get(entrant.id) ?? new Map<number, RoundEntry>();
    // The last round in which this player has a decided result. A round with
    // no match, or an unplayed one, before it moves them nowhere ("none"); after
    // it, their path simply ends there.
    let lastDecided = -1;
    rounds.forEach((r, i) => {
      const entry = byRound.get(r);
      if (entry && "game" in entry) lastDecided = i;
    });
    const games: SwissGame[] = [];
    for (let i = 0; i <= lastDecided; i += 1) {
      const entry = byRound.get(rounds[i]);
      if (entry && "game" in entry) games.push(entry.game);
      else {
        games.push({
          round: rounds[i],
          outcome: "none",
          bye: false,
          forfeit: false,
          oppId: entry ? entry.pending : null,
          us: null,
          them: null,
        });
      }
    }
    const counted = games.filter((g) => !g.bye && !g.forfeit && g.us != null && g.them != null);
    const mapsWon = counted.reduce((sum, g) => sum + (g.us as number), 0);
    const mapsLost = counted.reduce((sum, g) => sum + (g.them as number), 0);
    players.set(entrant.id, {
      id: entrant.id,
      name: entrant.name,
      logoUrl: entrant.logoUrl,
      initials: entrantInitials(entrant.name),
      hue: Math.round((index * 137.5) % 360),
      games,
      w: games.filter((g) => g.outcome === "win").length,
      l: games.filter((g) => g.outcome === "loss").length,
      d: games.filter((g) => g.outcome === "draw").length,
      mapsWon,
      mapsLost,
      diff: mapsWon - mapsLost,
      placement: placements?.[entrant.id] ?? null,
    });
  });

  const all = [...players.values()];
  const columnCount = all.reduce((max, p) => Math.max(max, p.games.length), 0) + 1;
  const columns: SwissBox[][] = [];
  for (let c = 0; c < columnCount; c += 1) {
    const boxes = new Map<string, SwissBox>();
    for (const p of all) {
      if (p.games.length < c) continue;
      const upto = p.games.slice(0, c);
      const w = upto.filter((g) => g.outcome === "win").length;
      const l = upto.filter((g) => g.outcome === "loss").length;
      const d = upto.filter((g) => g.outcome === "draw").length;
      const key = `b${c}:${w}-${l}-${d}`;
      let box = boxes.get(key);
      if (!box) boxes.set(key, (box = { key, column: c, w, l, d, players: [] }));
      box.players.push(p.id);
    }
    const nextRank = (id: string) => {
      const next = players.get(id)?.games[c];
      return next ? OUTCOME_RANK[next.outcome] : 4;
    };
    const list = [...boxes.values()].sort(
      (a, b) => b.w - b.l - (a.w - a.l) || b.w - a.w || b.d - a.d,
    );
    for (const box of list) {
      box.players.sort((x, y) => {
        const px = players.get(x) as SwissPlayer;
        const py = players.get(y) as SwissPlayer;
        return (
          nextRank(x) - nextRank(y) ||
          (px.placement ?? Infinity) - (py.placement ?? Infinity) ||
          px.name.localeCompare(py.name)
        );
      });
    }
    columns.push(list);
  }

  return {
    rounds,
    columns,
    players,
    hasDraws: all.some((p) => p.d > 0),
    complete: group.matches.filter((m) => side(m.aId) && side(m.bId)).every((m) => m.state === "done"),
  };
}

/** A record as shown on a box: "2–1", or "2–1–1" when the stage has draws. */
export function recordLabel(w: number, l: number, d: number, hasDraws: boolean): string {
  return hasDraws ? `${w}–${l}–${d}` : `${w}–${l}`;
}

export function signedNumber(n: number): string {
  return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
}

export function ordinal(n: number): string {
  const ten = n % 10;
  const hundred = n % 100;
  const suffix =
    ten === 1 && hundred !== 11 ? "st" : ten === 2 && hundred !== 12 ? "nd" : ten === 3 && hundred !== 13 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** Players best map differential first (then placement, then name). */
export function swissDiffOrder(flow: SwissFlow): SwissPlayer[] {
  return [...flow.players.values()].sort(
    (a, b) =>
      b.diff - a.diff ||
      (a.placement ?? Infinity) - (b.placement ?? Infinity) ||
      a.name.localeCompare(b.name),
  );
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export const SWISS_GEOMETRY = {
  boxWidth: 174,
  gap: 62,
  row: 28,
  head: 50,
  collapsedHead: 52,
  padBottom: 6,
  boxGap: 22,
  labelHeight: 40,
} as const;

/** The Start box (everyone 0–0) stays open up to this many players. A larger
    field starts it collapsed like every other box, or one box would be
    thousands of pixels tall. */
export const SWISS_START_OPEN_MAX = 32;

export type SwissBoxLayout = {
  box: SwissBox;
  x: number;
  y: number;
  height: number;
  open: boolean;
  collapsible: boolean;
  /** Collapsed, but holding the selected player, whose row shows alone. */
  peek: string | null;
};

export type SwissPathStep = {
  game: SwissGame;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export type SwissLayout = {
  width: number;
  height: number;
  columns: { x: number; label: string }[];
  boxes: SwissBoxLayout[];
  ribbons: Record<"win" | "loss" | "other", string>;
  path: SwissPathStep[];
};

/** Whether a box can fold, and whether it's open with no click yet. */
export function swissBoxDefaults(box: SwissBox): { collapsible: boolean; open: boolean } {
  const many = box.players.length > 2;
  if (box.column === 0) {
    const large = box.players.length > SWISS_START_OPEN_MAX;
    return { collapsible: large, open: !large };
  }
  return { collapsible: many, open: !many };
}

function band(x1: number, y1a: number, y1b: number, x2: number, y2a: number, y2b: number): string {
  const m = (x1 + x2) / 2;
  return (
    `M${x1} ${y1a}C${m} ${y1a} ${m} ${y2a} ${x2} ${y2a}` +
    `L${x2} ${y2b}C${m} ${y2b} ${m} ${y1b} ${x1} ${y1b}Z`
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function layoutSwissFlow(
  flow: SwissFlow,
  openState: Record<string, boolean>,
  selected: string | null,
): SwissLayout {
  const G = SWISS_GEOMETRY;
  const pitch = G.boxWidth + G.gap;
  const columnBoxes = flow.columns.map((list) =>
    list.map((box) => {
      const defaults = swissBoxDefaults(box);
      const open = defaults.collapsible ? (openState[box.key] ?? defaults.open) : true;
      const peek = !open && selected && box.players.includes(selected) ? selected : null;
      const height = open
        ? G.head + box.players.length * G.row + G.padBottom
        : G.collapsedHead + (peek ? G.row + 4 : 0);
      return { box, open, collapsible: defaults.collapsible, peek, height, x: 0, y: 0 };
    }),
  );
  const stacks = columnBoxes.map(
    (list) => list.reduce((sum, b) => sum + b.height, 0) + G.boxGap * Math.max(0, list.length - 1),
  );
  const tallest = Math.max(0, ...stacks);

  // Where each player's row sits in each column, and where a box's flows
  // attach: its rows when open, its whole height when folded.
  const rowY = new Map<string, number>();
  const attach = new Map<string, { top: number; unit: number }>();
  columnBoxes.forEach((list, c) => {
    let y = G.labelHeight + (tallest - stacks[c]) / 2;
    for (const b of list) {
      b.x = c * pitch;
      b.y = y;
      const top = b.open ? y + G.head : y + 3;
      const unit = b.open ? G.row : (b.height - 6) / b.box.players.length;
      attach.set(b.box.key, { top, unit });
      b.box.players.forEach((id, i) => {
        rowY.set(
          `${c}:${id}`,
          b.open
            ? y + G.head + i * G.row + G.row / 2
            : b.peek === id
              ? y + G.collapsedHead + G.row / 2
              : y + b.height / 2,
        );
      });
      y += b.height + G.boxGap;
    }
  });

  const boxOf = new Map<string, string>();
  flow.columns.forEach((list, c) =>
    list.forEach((box) => box.players.forEach((id) => boxOf.set(`${c}:${id}`, box.key))),
  );

  const ribbons = { win: "", loss: "", other: "" };
  for (let c = 0; c + 1 < flow.columns.length; c += 1) {
    const sourceOrder = new Map(flow.columns[c].map((box, i) => [box.key, i]));
    const targetOrder = new Map(flow.columns[c + 1].map((box, i) => [box.key, i]));
    // One flow per (source box, outcome): every player in a box with the same
    // next result lands in the same target box.
    type Flow = { source: string; target: string; outcome: SwissOutcome; count: number; srcOff: number };
    const flows: Flow[] = [];
    for (const box of flow.columns[c]) {
      let offset = 0;
      let current: Flow | null = null;
      for (const id of box.players) {
        const game = flow.players.get(id)?.games[c];
        if (!game) break; // players with no next round sort last
        const target = boxOf.get(`${c + 1}:${id}`) as string;
        if (current && current.outcome === game.outcome && current.target === target) {
          current.count += 1;
        } else {
          current = { source: box.key, target, outcome: game.outcome, count: 1, srcOff: offset };
          flows.push(current);
        }
        offset += 1;
      }
    }
    const used = new Map<string, number>();
    flows
      .slice()
      .sort(
        (a, b) =>
          (targetOrder.get(a.target) ?? 0) - (targetOrder.get(b.target) ?? 0) ||
          (sourceOrder.get(a.source) ?? 0) - (sourceOrder.get(b.source) ?? 0) ||
          OUTCOME_RANK[a.outcome] - OUTCOME_RANK[b.outcome],
      )
      .forEach((f) => {
        const src = attach.get(f.source) as { top: number; unit: number };
        const tgt = attach.get(f.target) as { top: number; unit: number };
        const into = used.get(f.target) ?? 0;
        used.set(f.target, into + f.count);
        const d = band(
          c * pitch + G.boxWidth,
          round1(src.top + f.srcOff * src.unit),
          round1(src.top + (f.srcOff + f.count) * src.unit),
          (c + 1) * pitch,
          round1(tgt.top + into * tgt.unit),
          round1(tgt.top + (into + f.count) * tgt.unit),
        );
        if (f.outcome === "win") ribbons.win += d;
        else if (f.outcome === "loss") ribbons.loss += d;
        else ribbons.other += d;
      });
  }

  const path: SwissPathStep[] = [];
  const player = selected ? flow.players.get(selected) : undefined;
  if (player) {
    player.games.forEach((game, c) => {
      const x1 = c * pitch + G.boxWidth;
      const x2 = (c + 1) * pitch;
      const y1 = rowY.get(`${c}:${player.id}`) ?? 0;
      const y2 = rowY.get(`${c + 1}:${player.id}`) ?? 0;
      const m = (x1 + x2) / 2;
      path.push({ game, x1, y1, x2, y2, d: `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}` });
    });
  }

  const last = flow.columns.length - 1;
  return {
    width: Math.max(G.boxWidth, flow.columns.length * pitch - G.gap),
    height: G.labelHeight + tallest + 8,
    columns: flow.columns.map((_, c) => ({
      x: c * pitch,
      label:
        c === 0
          ? "Start"
          : c === last && flow.complete
            ? "Final"
            : `After round ${flow.rounds[c - 1]}`,
    })),
    boxes: columnBoxes.flat().map(({ box, x, y, height, open, collapsible, peek }) => ({
      box,
      x,
      y,
      height,
      open,
      collapsible,
      peek,
    })),
    ribbons,
    path,
  };
}
