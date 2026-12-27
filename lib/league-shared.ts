// The league page's own arithmetic: which view each of a league's tournaments
// is in (Active, Concluded, All) and the order its cards are shown in. Pure
// and client-safe (the page's view is a client component); the reads are in
// lib/league.ts.

import { organizerIdentity } from "@/lib/discovery-shared";
import { eventConcluded } from "@/lib/series-status";
import { tournamentStage, type StageFacts } from "@/lib/tournament-stage";

/** One organizer ACCOUNT among a league's tournaments. */
export type LeagueOrganizerAccount = {
  /** The account's page address with its platform: the key an organizer's
      page is found by (lib/discovery-shared.ts `organizerIdentity`). */
  key: string;
  /** The name its tournaments carry (the one most of them use). */
  name: string;
  source: string;
  organizerUrl: string;
  /** One of its tournaments in the league, the newest: where its stored
      profile (logo, number) is read from. */
  tournamentId: string;
  /** How many of the league's tournaments it created. */
  tournaments: number;
};

/**
 * Everyone who runs a league: the organizer accounts its tournaments name,
 * the one that runs the most of it first.
 *
 * Accounts, never names: two tournaments are the same organizer's when they
 * carry the same account page on the same platform, and a tournament that
 * names no account is not counted (nothing is matched by name). People who
 * run tournaments together are shown through the leagues they share, and
 * only that way: there are no group pages (owner, 2026-12-26).
 */
export function leagueOrganizers(
  tournaments: {
    id: string;
    source?: string | null;
    sourceTournamentId?: string | null;
    organizer?: string | null;
    organizerUrl?: string | null;
    startsAt: number | null;
  }[],
): LeagueOrganizerAccount[] {
  const accounts = new Map<
    string,
    { source: string; organizerUrl: string; names: Map<string, number>; newest: { id: string; at: number }; held: Set<string> }
  >();
  for (const t of tournaments) {
    const name = t.organizer?.trim();
    if (!name || !t.source || !t.organizerUrl) continue;
    const key = organizerIdentity({ source: t.source, organizerUrl: t.organizerUrl } as Parameters<typeof organizerIdentity>[0]);
    if (!key) continue;
    const at = t.startsAt ?? -Infinity;
    const account =
      accounts.get(key) ??
      { source: t.source, organizerUrl: t.organizerUrl, names: new Map(), newest: { id: t.id, at }, held: new Set<string>() };
    account.names.set(name, (account.names.get(name) ?? 0) + 1);
    if (at > account.newest.at) account.newest = { id: t.id, at };
    // A tournament that runs several games is several rows and one tournament.
    account.held.add(`${t.source}:${t.sourceTournamentId ?? t.id}`);
    accounts.set(key, account);
  }
  return [...accounts.entries()]
    .map(([key, account]) => ({
      key,
      name: [...account.names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      source: account.source,
      organizerUrl: account.organizerUrl,
      tournamentId: account.newest.id,
      tournaments: account.held.size,
    }))
    .sort((a, b) => b.tournaments - a.tournaments || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** What the season grouping and the card order read off a tournament. */
type LeagueTournament = StageFacts & {
  id: string;
  name: string;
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

/** Live first, then open for sign-ups, then the rest of what is to come (only
    announced, or sign-ups closed), then finished, then called off: what a
    visitor to a league is most likely there for. */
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
    const known = STATUS_RANK[t.status] ?? 2;
    const stored = known === 1 && now != null && tournamentStage(t, now) !== "signup" ? 2 : known;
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
