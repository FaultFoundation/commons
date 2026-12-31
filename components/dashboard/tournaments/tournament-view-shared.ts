// Client-safe shared vocabulary for the tabbed tournament view. Both the
// internal (Challonge) page and the external (start.gg/FACEIT) view normalize
// their own data into these shapes and feed the same presentational pieces
// (TopFinishers, RecentResults, TournamentLinks, TournamentChrome), so the two
// look identical no matter where the data came from. No server-only imports —
// this is imported by client components.

/** A placement in the "Top finishers" / "Advancing" row. `place` is the podium
    rank (1/2/3, the trophy colour) — for a pool tournament it's the rank WITHIN
    the pool. `logoUrl` is the entrant's small favicon/logo (school favicon for
    external, team logo for internal). `poolLabel`, when set ("Pool A1"), marks
    this as one of a pool's advancing entrants rather than an overall podium. */
export type FinisherEntry = {
  place: number;
  name: string;
  logoUrl: string | null;
  poolLabel?: string | null;
};

/** One side of a completed (or in-progress) match, as the Recent Results list
    renders it: a name, its small logo, a display score, and whether it won. */
export type ResultSide = {
  name: string;
  logoUrl: string | null;
  /** Already display-formatted ("3", "–", "FF"); never a raw/negative number. */
  score: string;
  winner: boolean;
};

/** A single match/result row for the bracket-tab "Recent Results" sidebar. */
export type ResultRow = {
  id: string;
  /** Round label ("Grand Final", "Winners Round 1"); null when unknown. */
  round: string | null;
  /** Pre-formatted date + time ("Sep 4, 2026, @ 5:00 pm EST"); null when the
      match has no time. */
  dateLabel: string | null;
  a: ResultSide;
  b: ResultSide;
  /** Deep link to the provider match page; null for internal / no link. */
  url: string | null;
};

// ---------------------------------------------------------------------------
// Scraped scores as displayed, and which feeds are advancement.
//
// One place, because every external view prints scores (the bracket, the round
// robin matrix, rows and popup, Recent Results, the Swiss view) and they must
// agree on what a forfeit looks like.
// ---------------------------------------------------------------------------

/** What the score helpers read off a scraped match (ExternalTournamentMatch
    satisfies it). `forfeit` is absent on a hand-built or older object. */
export type ScoredMatch = {
  entrant1Score: number | null;
  entrant2Score: number | null;
  winner: number | null;
  forfeit?: number | null;
};

export const SCORE_NONE = "–";
export const SCORE_FORFEIT = "FF";
/** The side that won by the other's forfeit, with no maps played to count. */
export const SCORE_FORFEIT_WIN = "W";

const isForfeitScore = (score: number | null) =>
  typeof score === "number" && Number.isFinite(score) && score < 0;

/**
 * Which sides forfeited, as the projection's bitmask: 1 = side one, 2 = side
 * two, 3 = both, 0 = neither or unknown.
 *
 * The projection holds two generations of rows. Since scraper migration 0019 a
 * forfeit is the `forfeit` column and the score beside it is the real map
 * score. Before it, a forfeiting side was a NEGATIVE score: start.gg's own DQ
 * value (which it still sends), and what the scraper wrote over a LeagueOS
 * forfeit. Either mark counts, so a row reads the same whichever scrape wrote
 * it.
 */
export function forfeitBits(match: ScoredMatch): number {
  const flagged =
    typeof match.forfeit === "number" && Number.isFinite(match.forfeit)
      ? match.forfeit & 3
      : 0;
  return (
    flagged |
    (isForfeitScore(match.entrant1Score) ? 1 : 0) |
    (isForfeitScore(match.entrant2Score) ? 2 : 0)
  );
}

/**
 * Both sides' scores as every external view prints them: a forfeiting side is
 * "FF", whatever number sits beside the flag; a real score is itself; anything
 * else is a dash. Never a negative number, and never a blank.
 *
 * A side that won by forfeit and has no score of its own reads "W" rather than
 * a dash. A forfeit usually has no maps at all, and the views that join the
 * two sides into one line would otherwise print "––FF".
 */
export function externalScoreLabels(match: ScoredMatch): [string, string] {
  const bits = forfeitBits(match);
  const label = (score: number | null, side: 1 | 2): string => {
    if (bits & side) return SCORE_FORFEIT;
    if (typeof score === "number" && Number.isFinite(score)) return String(score);
    return bits !== 0 && match.winner === side ? SCORE_FORFEIT_WIN : SCORE_NONE;
  };
  return [label(match.entrant1Score, 1), label(match.entrant2Score, 2)];
}

/** What `advancementEdges` reads off a match (ExternalTournamentMatch fits). */
export type FedMatch = {
  sourceMatchId: string;
  prereq1Id: string | null;
  prereq2Id: string | null;
  prereqLosers?: number | null;
};

/**
 * The connector edges that are ADVANCEMENT: `edges` minus every feed the
 * projection marks as the loser's (`prereq_losers`, scraper migration 0019).
 *
 * A bracket's lines mean "the winner goes here". The loser of a semifinal
 * going to the third-place match, or a drop into the losers bracket, is a real
 * feed and the projection stores it, but drawn the same way it reads as a
 * second final. An edge the target does not name as a prerequisite (one
 * recovered from entrants or positions) is left alone, and so is an edge whose
 * match feeds one slot as winner and the other as loser.
 */
export function advancementEdges(
  edges: [string, string][],
  matches: FedMatch[],
): [string, string][] {
  const flagged = new Map<string, FedMatch>();
  for (const match of matches) {
    if ((match.prereqLosers ?? 0) & 3) flagged.set(match.sourceMatchId, match);
  }
  if (flagged.size === 0) return edges;
  return edges.filter(([from, to]) => {
    const target = flagged.get(to);
    if (!target) return true;
    const losers = (target.prereqLosers ?? 0) & 3;
    const first = target.prereq1Id === from;
    const second = target.prereq2Id === from;
    if (!first && !second) return true;
    return (first && !(losers & 1)) || (second && !(losers & 2));
  });
}

/** The four tabs every tournament view shows, in order. */
export type TournamentTabId = "overview" | "bracket" | "standings" | "rules";

export const TOURNAMENT_TAB_IDS: readonly TournamentTabId[] = [
  "overview",
  "bracket",
  "standings",
  "rules",
];

export function isTournamentTabId(value: string): value is TournamentTabId {
  return (TOURNAMENT_TAB_IDS as readonly string[]).includes(value);
}

/** Provider display names, shared by the tournament view's "Source" stat and
    its "View on <provider>" out-link, and by the league page's header. */
export const SOURCE_LABELS: Record<string, string> = {
  leagueos: "LeagueOS",
  discord: "Discord",
  startgg: "start.gg",
  faceit: "FACEIT",
  challonge: "Challonge",
  commons: "The Fault Foundation",
};

/** "Sep 4 – 6, 2026" / "Sep 4, 2026". Collapses a shared month or year, and
    tolerates only one end of the range being known. */
export function formatDateRange(
  start: Date | null,
  end: Date | null,
): string | null {
  if (!start && !end) return null;
  if (start && !end) {
    return start.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  if (!start && end) {
    return end.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  const s = start as Date;
  const e = end as Date;
  // A one-day tournament carries start == end; without this it read "Sep 11 – 11".
  if (s.toDateString() === e.toDateString()) {
    return s.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  const sameYear = s.getFullYear() === e.getFullYear();
  const sameMonth = sameYear && s.getMonth() === e.getMonth();
  const left = s.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const right = sameMonth
    ? `${e.getDate()}, ${e.getFullYear()}`
    : e.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
  return `${left} – ${right}`;
}

// --- The Rules tab -----------------------------------------------------------

/** One set of rules as the Rules tab draws it (`RuleSection`,
    lib/external-tournaments.ts): the tournament's own, one event's, one
    event's match rules, a rulebook the tournament points at, or a document
    its page links to. */
export type RuleSectionView = {
  kind: "tournament" | "event" | "match" | "rulebook" | "page" | "document";
  title: string | null;
  text: string;
  parts?: readonly { text?: string }[];
};

/**
 * The heading of one set of rules. A tab with a single set calls it what the
 * tab is called. With several, what kind it is comes FIRST and the event's
 * name after it: a long name is cut to two rows (the site's two-row rule),
 * and the cut must not take the word that tells two bubbles apart. A rulebook
 * keeps the name its league gave it.
 */
export function ruleSectionTitle(section: RuleSectionView, all: readonly RuleSectionView[]): string {
  // Rules the organizer wrote or pictured on the tournament's own page,
  // beside the platform's rules fields: alone they are simply the rules.
  if (section.kind === "page") {
    if (all.length === 1) return "Rules";
    return section.parts?.some((part) => part.text) ? "Rules on the Tournament Page" : "Rules Pictures";
  }
  // A linked document goes by the words of its link.
  if (section.kind === "document") return section.title ?? "Rules";
  if (section.kind === "rulebook") return section.title ?? (all.length === 1 ? "Rules" : "Rulebook");
  if (section.kind === "match") {
    const several = all.filter((other) => other.kind === "match").length > 1;
    return several && section.title ? `Match Rules: ${section.title}` : "Match Rules";
  }
  if (all.length === 1) return "Rules";
  if (section.kind === "tournament") return "Tournament Rules";
  return section.title ? `Rules: ${section.title}` : "Event Rules";
}

/** Rules text past either of these opens folded, with "Show all rules"
    under it: about a screen of text at the Rules tab's width. */
export const RULES_FOLD_CHARS = 1400;
export const RULES_FOLD_LINES = 22;

/**
 * Whether a set of rules is long enough to open folded. Worked out from the
 * text where it is rendered (the server), like the two-row rule, so the page
 * arrives folded and does not jump; RulesFold then drops the fold in the
 * browser if the text turns out to fit after all. Rulebooks run to 76,000
 * characters: shown whole, the first one would push every other set of rules
 * (and the page's footer) dozens of screens down.
 */
export function rulesTextIsLong(text: string): boolean {
  return text.length > RULES_FOLD_CHARS || text.split("\n").length > RULES_FOLD_LINES;
}
