// The league page's own arithmetic: which seasons a league's tournaments fall
// into and the order its cards are shown in. Pure and client-safe (the page's
// view is a client component); the reads are in lib/league.ts.

/** What the season grouping and the card order read off a tournament. */
type LeagueTournament = {
  id: string;
  name: string;
  status: string;
  startsAt: number | null;
};

export type LeagueSeason<T> = {
  /** Stable across renders: the season's first year, "undated" or "all". */
  key: string;
  label: string;
  tournaments: T[];
};

/** Live first, then open for sign-ups, then upcoming, then finished, then
    called off: what a visitor to a league is most likely there for. */
const STATUS_RANK: Record<string, number> = {
  active: 0,
  seeding: 0,
  registration: 1,
  draft: 2,
  completed: 3,
  cancelled: 4,
};

/**
 * A league's cards in the order they are shown: by status (above), then
 * soonest first among what is still to come and newest first among what is
 * over, then by name so two tournaments starting together never swap places
 * between renders. Undated rows sort last within their status.
 */
export function orderLeagueCards<T extends LeagueTournament>(tournaments: T[]): T[] {
  const rank = (t: T) => STATUS_RANK[t.status] ?? 2;
  return [...tournaments].sort((a, b) => {
    const byStatus = rank(a) - rank(b);
    if (byStatus) return byStatus;
    const over = rank(a) >= 3;
    const at = a.startsAt ?? (over ? -Infinity : Infinity);
    const bt = b.startsAt ?? (over ? -Infinity : Infinity);
    if (at !== bt) return over ? bt - at : at - bt;
    return a.name.localeCompare(b.name);
  });
}

/** A school year starts in August (month index 7, UTC). */
const SEASON_STARTS_IN = 7;

/** The school year a start date falls in, as its first calendar year: 2026
    for anything from August 2026 through July 2027. */
function schoolYear(startsAt: number): number {
  const d = new Date(startsAt);
  return d.getUTCMonth() >= SEASON_STARTS_IN ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/**
 * A league's tournaments grouped into seasons, newest first, each in card
 * order. The league page shows one season at a time.
 *
 * `split` is for a profile that gathers YEARS of tournaments: a LeagueOS
 * league, or an organizer's whole catalogue. Their seasons are school years
 * by START DATE ("2026–27": August through July), because that is how those
 * leagues run and the one thing every tournament has. Titles were tried first
 * and do not work as the switch: on the first league checked, one running
 * season was titled "2026-27 | …", "Fall 2026 | …" and "2026 | …" by turns,
 * and a whole earlier season named no year at all, so the current season came
 * apart into three pills and twenty tournaments had no season. A tournament
 * with no start date goes with the newest season: an undated one is nearly
 * always one just created.
 *
 * Without `split` (a platform's own league, an inferred series: one season by
 * construction) there is one group and the page shows no switch. Cutting one
 * of those at August would split a real season in two.
 */
export function leagueSeasons<T extends LeagueTournament>(
  tournaments: T[],
  { split }: { split: boolean },
): LeagueSeason<T>[] {
  if (!split) {
    return tournaments.length
      ? [{ key: "all", label: "All", tournaments: orderLeagueCards(tournaments) }]
      : [];
  }
  const dated = tournaments.filter((t) => t.startsAt != null);
  const newest = dated.length
    ? Math.max(...dated.map((t) => schoolYear(t.startsAt as number)))
    : null;
  const groups = new Map<number | null, T[]>();
  for (const t of tournaments) {
    const year = t.startsAt != null ? schoolYear(t.startsAt) : newest;
    const group = groups.get(year) ?? [];
    group.push(t);
    groups.set(year, group);
  }
  return [...groups]
    .sort(([a], [b]) => (b ?? -Infinity) - (a ?? -Infinity))
    .map(([year, list]) => ({
      key: year == null ? "undated" : String(year),
      // "2026–27"; a league with no dated tournament at all has one group.
      label: year == null ? "All" : `${year}–${String((year + 1) % 100).padStart(2, "0")}`,
      tournaments: orderLeagueCards(list),
    }));
}

/** The season a league page opens on: the one holding `preferredId` (what is
    live or next: lib/series-profile.ts `preferredTournament`), else the first. */
export function defaultSeasonKey<T extends LeagueTournament>(
  seasons: LeagueSeason<T>[],
  preferredId: string | null,
): string | null {
  const holding = preferredId
    ? seasons.find((s) => s.tournaments.some((t) => t.id === preferredId))
    : null;
  return (holding ?? seasons[0])?.key ?? null;
}
