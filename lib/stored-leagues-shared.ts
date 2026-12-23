// Stored leagues, applied to the tournament list. Pure: importable from the
// client and from tests (no D1, no cloudflare context).
//
// The scraper's league pass decides which tournaments belong to which league,
// series or circuit and keeps it (cen-sql `leagues` and the tables around it,
// its migration 0021). Before that the Commons inferred a series from each
// title on every list build, which split one league wherever its titles
// differed. Where stored leagues exist they REPLACE that inference for the
// platforms the scraper matches; everything else on the list is untouched.

import type { DiscoveryMetadata } from "@/lib/discovery-shared";

export type LeagueTag = "league" | "series" | "circuit";

/** What the list build read from cen-sql (lib/stored-leagues.ts). */
export type StoredLeagues = {
  /** Shown leagues, series and circuits by their stored id (`lg_…`). */
  leagues: Map<string, { tag: LeagueTag; name: string }>;
  /** `${source}:${sourceTournamentId}` → the league it is shown in. */
  tournaments: Map<string, string>;
  /** `${source}:${sourceTournamentId}` → the circuits it is a stop of. */
  stops: Map<string, string[]>;
};

/** The platforms the scraper matches. Our own tournaments and the ones read
    from Discord are not in its tables and keep the grouping they had. */
const MATCHED_SOURCES: ReadonlySet<string> = new Set(["startgg", "faceit", "leagueos"]);

const LEAGUE_PREFIX = "league:";

/** The profile id of a stored league: what its page and its follow are keyed
    by. One id space for all three tags; the tag is data, not part of the id. */
export const storedLeagueProfileId = (leagueId: string) => `${LEAGUE_PREFIX}${leagueId}`;

/** The stored id inside a profile id, or null for any other kind of profile. */
export function storedLeagueId(profileId: string): string | null {
  return profileId.startsWith(LEAGUE_PREFIX) && profileId.length > LEAGUE_PREFIX.length
    ? profileId.slice(LEAGUE_PREFIX.length)
    : null;
}

type Entry = {
  source?: string | null;
  sourceTournamentId?: string | null;
  discovery?: DiscoveryMetadata;
};

/**
 * Put the stored leagues on the list's entries.
 *
 * - A start.gg or FACEIT tournament takes its series from the stored league
 *   it is shown in, and NONE when it is in no shown league: one tournament is
 *   not a league, and the title inference is what split leagues apart. The id
 *   it was grouped under before stays on the entry (`legacySeriesId`) so an
 *   old link or follow still finds it.
 * - A LeagueOS tournament keeps its group: the stored league and the group
 *   the Commons already made are the same thing (the league's site), under an
 *   id that is already in links and follows. It only gains the tag.
 * - A classification a person reviewed is left exactly as reviewed.
 * - A circuit takes no tournament out of its league. Its stops are marked
 *   (`circuits`) and still belong to their own series.
 *
 * With nothing stored (`null`: the tables are missing, empty or unreadable)
 * the entries come back as they were, so the Commons works before the
 * scraper's migration and its first pass.
 */
export function applyStoredLeagues<T extends Entry>(entries: T[], stored: StoredLeagues | null): T[] {
  if (!stored || stored.leagues.size === 0) return entries;
  return entries.map((entry) => {
    const facts = entry.discovery;
    if (!facts || !entry.source || !entry.sourceTournamentId || !MATCHED_SOURCES.has(entry.source)) return entry;
    const key = `${entry.source}:${entry.sourceTournamentId}`;
    const next: DiscoveryMetadata = { ...facts };

    const circuits = (stored.stops.get(key) ?? []).flatMap((id) => {
      const circuit = stored.leagues.get(id);
      return circuit?.tag === "circuit" ? [{ id: storedLeagueProfileId(id), name: circuit.name }] : [];
    });
    if (circuits.length > 0) next.circuits = circuits;

    const leagueId = stored.tournaments.get(key);
    const league = leagueId ? stored.leagues.get(leagueId) : undefined;
    if (entry.source === "leagueos") {
      if (league && league.tag !== "circuit") next.leagueTag = league.tag;
    } else if (!facts.reviewed) {
      if (facts.seriesId) next.legacySeriesId = facts.seriesId;
      if (league && leagueId && league.tag !== "circuit") {
        next.seriesId = storedLeagueProfileId(leagueId);
        next.seriesName = league.name;
        next.leagueTag = league.tag;
        next.reasons = [...facts.reasons, "League stored by the scraper from scored evidence"];
      } else {
        next.seriesId = null;
        next.seriesName = undefined;
      }
    }
    return { ...entry, discovery: next };
  });
}
