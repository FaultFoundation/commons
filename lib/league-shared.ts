// The league page's own arithmetic: which view each of a league's tournaments
// is in (Active, Concluded, All) and the order its cards are shown in. Pure
// and client-safe (the page's view is a client component); the reads are in
// lib/league.ts.

import { eventConcluded } from "@/lib/series-status";

/** What the season grouping and the card order read off a tournament. */
type LeagueTournament = {
  id: string;
  name: string;
  status: string;
  startsAt: number | null;
  source?: string | null;
  sourceTournamentId?: string | null;
  endsAt?: number | null;
};

export type LeagueViewKey = "all" | "active" | "concluded";

export type LeagueViewGroup<T> = {
  key: LeagueViewKey;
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
export function orderLeagueCards<T extends LeagueTournament>(tournaments: T[], now?: number): T[] {
  // A scraped row still marked running whose end date has passed is over
  // (`eventConcluded`), and is ordered with what is over.
  const rank = (t: T) => {
    const stored = STATUS_RANK[t.status] ?? 2;
    return stored < 3 && now != null && eventConcluded(t, now) ? 3 : stored;
  };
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

/**
 * A league's tournaments in the page's three views, each in card order: All,
 * Active and Concluded, the tournament list's own three (owner, 2026-12-25:
 * "3 buttons instead of by year for leagues, the same as for tournaments").
 *
 * Until then a league that gathers years of tournaments was shown a season
 * at a time, a school year by start date, as a row of year pills. A visitor
 * comes for what is running, and a year says nothing about that.
 *
 * A tournament is over by the one reading the Series tab uses
 * (`eventConcluded`, lib/series-status.ts: its status says so, or it is a
 * scraped tournament whose end date has passed); everything else is Active,
 * a tournament still to come included. The page works these out on the
 * server and hands them to the view, so "now" is read once.
 */
export function leagueViews<T extends LeagueTournament>(
  tournaments: T[],
  now: number,
): LeagueViewGroup<T>[] {
  const ordered = orderLeagueCards(tournaments, now);
  const over = (t: T) => eventConcluded(t, now);
  return [
    { key: "all", label: "All", tournaments: ordered },
    { key: "active", label: "Active", tournaments: ordered.filter((t) => !over(t)) },
    { key: "concluded", label: "Concluded", tournaments: ordered.filter(over) },
  ];
}

/** The view a league page opens on: Active while anything is running or
    still to come, else All (a finished league opens on everything it held).
    The choice is not remembered between visits. */
export function defaultLeagueView<T>(views: LeagueViewGroup<T>[]): LeagueViewKey {
  return views.find((view) => view.key === "active")?.tournaments.length ? "active" : "all";
}
