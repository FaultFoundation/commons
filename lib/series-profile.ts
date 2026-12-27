import { cache } from "react";

import type { TournamentListEntry } from "@/components/dashboard/tournaments/TournamentList";
import { discoveryCatalog } from "@/lib/discovery";
import { loadTournamentEntries } from "@/lib/tournament-entries";
import type { DiscoveryProfile } from "@/lib/discovery-shared";
import { seriesStatus } from "@/lib/series-status";
import { tournamentStage } from "@/lib/tournament-stage";
import { resolveLeagueAlias } from "@/lib/stored-leagues";
import { storedLeagueId, storedLeagueProfileId } from "@/lib/stored-leagues-shared";

/**
 * A league / series / organization profile and its tournaments, resolved ONCE
 * per request.
 *
 * The league page and its metadata both need the same answer ("which profile,
 * which tournaments"), and so does the redirect that old series-framed
 * tournament links land on. Next renders them in one request, so this is
 * React `cache`d exactly like `getSessionCached` / `loadTournamentEntries`:
 * the catalog pass over every entry is paid once.
 */
export type SeriesProfile = {
  profile: DiscoveryProfile;
  /** The profile's member tournaments, newest first. (The league page shows
      them in its own order: lib/league-shared.ts.) */
  tournaments: TournamentListEntry[];
  /** Lifecycle over the COMPLETE membership (see lib/series-status.ts). */
  lifecycle: ReturnType<typeof seriesStatus>;
  isLeague: boolean;
  /** "League" | "Series" | "Circuit" | "Organization": what the badge and
      copy call it. */
  kindLabel: string;
  /** A circuit's leagues, with how many of its stops each holds (most
      first). Empty for anything that is not a circuit. */
  circuitLeagues: { id: string; name: string; stops: number }[];
  /** The circuits this league's tournaments are stops of. */
  circuits: { id: string; name: string }[];
};

/** Decode a route param, tolerating a malformed sequence rather than throwing. */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * LeagueOS leagues and organization pages collect by provider/organization
 * identity; an inferred series collects by its series id. Kept in one place so nothing can disagree about membership.
 */
function isMember(entry: TournamentListEntry, id: string, profile: DiscoveryProfile): boolean {
  return id.startsWith("series:leagueos:") || profile.kind === "organization"
    ? entry.discovery?.organizationId === id ||
        entry.discovery?.providerParentId === id
    : entry.discovery?.seriesId === id ||
        // A circuit's members are its stops, which stay in their own series.
        (entry.discovery?.circuits?.some((circuit) => circuit.id === id) ?? false);
}

/**
 * The league an address from BEFORE stored leagues now means: the league
 * most of that old group's tournaments are in today, or, for a stored league
 * that was merged into another, the one it was merged into. Null when the
 * address names nothing that still exists.
 */
async function successorId(id: string, entries: TournamentListEntry[]): Promise<string | null> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const facts = entry.discovery;
    if (facts?.legacySeriesId === id && facts.seriesId) counts.set(facts.seriesId, (counts.get(facts.seriesId) ?? 0) + 1);
  }
  const best = [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0]?.[0];
  if (best) return best;
  const stored = storedLeagueId(id);
  const merged = stored ? await resolveLeagueAlias(stored) : null;
  return merged ? storedLeagueProfileId(merged) : null;
}

export const getSeriesProfile = cache(
  async (routeId: string): Promise<SeriesProfile | null> => {
    const id = safeDecode(routeId);
    const entries = await loadTournamentEntries();
    const profiles = await discoveryCatalog(entries);
    // Newest first. Undated rows sort last rather than jumping to the front
    // on a 0.
    const membersOf = (p: DiscoveryProfile) =>
      entries
        .filter((t) => isMember(t, p.id, p))
        .sort(
          (a, b) =>
            (b.startsAt ?? -Infinity) - (a.startsAt ?? -Infinity) ||
            a.name.localeCompare(b.name),
        );
    let profile =
      profiles.find((p) => p.id === routeId) ?? profiles.find((p) => p.id === id);
    let tournaments = profile ? membersOf(profile) : [];
    // An address from before the scraper stored leagues (or of a league since
    // merged into another) opens the league its tournaments are in now.
    if (tournaments.length === 0 && profile?.kind !== "organization") {
      const successor = await successorId(profile?.id ?? id, entries);
      const next = successor ? profiles.find((p) => p.id === successor) : undefined;
      if (next) {
        profile = next;
        tournaments = membersOf(next);
      }
    }
    if (!profile) return null;
    const found = profile;

    const isCircuit = tournaments.some((t) => t.discovery?.circuits?.some((circuit) => circuit.id === found.id));
    // A stored league says which it is; an inferred group is read from its
    // tournaments as before.
    const tag = tournaments.find((t) => t.discovery?.seriesId === found.id)?.discovery?.leagueTag;
    const isLeague =
      !isCircuit &&
      (profile.id.startsWith("series:leagueos:") ||
        (tag ? tag === "league" : tournaments.some((t) => t.discovery?.competition === "league")));

    const held = new Map<string, { id: string; name: string; stops: number }>();
    const partOf = new Map<string, { id: string; name: string }>();
    for (const t of tournaments) {
      const facts = t.discovery;
      if (isCircuit && facts?.seriesId && facts.seriesName) {
        const league = held.get(facts.seriesId) ?? { id: facts.seriesId, name: facts.seriesName, stops: 0 };
        league.stops += 1;
        held.set(facts.seriesId, league);
      }
      if (!isCircuit) for (const circuit of facts?.circuits ?? []) partOf.set(circuit.id, circuit);
    }

    return {
      profile,
      tournaments,
      lifecycle: seriesStatus(tournaments, Date.now()),
      isLeague,
      kindLabel: isCircuit
        ? "Circuit"
        : profile.kind === "organization" && !profile.id.startsWith("series:leagueos:")
          ? "Organization"
          : isLeague
            ? "League"
            : "Series",
      circuitLeagues: [...held.values()].sort((a, b) => b.stops - a.stops || a.name.localeCompare(b.name)),
      circuits: [...partOf.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
);

/**
 * The tournament a league is "on" right now: live first, then one taking
 * registrations, then the next upcoming, then the most recent past one. The
 * league page opens on the SEASON that holds it. Falls back to the first
 * member tournament so a profile with only undated rows still resolves.
 */
export function preferredTournament(
  tournaments: TournamentListEntry[],
): TournamentListEntry | null {
  if (tournaments.length === 0) return null;
  const now = Date.now();
  const live = tournaments.find((t) => t.status === "active");
  if (live) return live;
  const registering = tournaments.find((t) => tournamentStage(t, now) === "signup");
  if (registering) return registering;
  // `tournaments` is newest-first, so the LAST future row is the soonest one.
  const upcoming = tournaments.filter((t) => (t.startsAt ?? 0) > now);
  if (upcoming.length) return upcoming[upcoming.length - 1];
  const past = tournaments.find((t) => t.startsAt != null);
  return past ?? tournaments[0];
}
