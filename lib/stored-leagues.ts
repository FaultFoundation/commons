// Server-only: reads the scraper's stored leagues off cen-sql.
import { eq, inArray, isNotNull, and } from "drizzle-orm";

import { circuitStops, leagueAliases, leagues, leagueTournaments } from "@/db/cen-schema";
import { getCenDb } from "@/lib/cen-db";
import type { LeagueTag, StoredLeagues } from "@/lib/stored-leagues-shared";

const TAGS: ReadonlySet<string> = new Set(["league", "series", "circuit"]);
/** The link standings that are shown. A `probable` link is held for a person
    to review and a `possible` one is only stored. */
const SHOWN_FLAGS = ["confirmed", "corroborated"];

/**
 * Every shown league, series and circuit with its tournaments, for the list
 * build (lib/tournament-entries.ts): one batch, about 6,000 small rows, paid
 * once per cached list and never per request.
 *
 * Degrades like every cen-sql read, and that is what lets the Commons ship
 * before the scraper's migration 0021: no binding, no tables yet (the batch
 * throws), or tables the first pass has not filled all return null, and the
 * list keeps the grouping it had.
 *
 * Every value is checked before it is used. A column the database lacks does
 * not fail on D1: it reads as its own name (see "A column the Commons reads
 * may not exist yet" in CLAUDE.md), so a tag or status is compared against
 * the values it can really hold and a name must be real text.
 */
export async function readStoredLeagues(onMissing?: () => void): Promise<StoredLeagues | null> {
  const db = getCenDb();
  if (!db) return null;
  try {
    const [leagueRows, linkRows, stopRows] = await db.batch([
      db
        .select({ id: leagues.id, tag: leagues.tag, name: leagues.name, mergedInto: leagues.mergedInto })
        .from(leagues)
        .where(eq(leagues.status, "shown")),
      db
        .select({ source: leagueTournaments.source, sourceTournamentId: leagueTournaments.sourceTournamentId, leagueId: leagueTournaments.leagueId })
        .from(leagueTournaments)
        .where(and(isNotNull(leagueTournaments.leagueId), inArray(leagueTournaments.flag, SHOWN_FLAGS))),
      db.select().from(circuitStops),
    ]);
    const stored: StoredLeagues = { leagues: new Map(), tournaments: new Map(), stops: new Map() };
    for (const row of leagueRows) {
      const name = typeof row.name === "string" ? row.name.trim() : "";
      if (!name || !TAGS.has(row.tag) || row.mergedInto != null) continue;
      stored.leagues.set(row.id, { tag: row.tag as LeagueTag, name });
    }
    if (stored.leagues.size === 0) return null;
    for (const row of linkRows) {
      if (row.leagueId && stored.leagues.has(row.leagueId)) stored.tournaments.set(`${row.source}:${row.sourceTournamentId}`, row.leagueId);
    }
    for (const row of stopRows) {
      if (!stored.leagues.has(row.circuitId)) continue;
      const key = `${row.source}:${row.sourceTournamentId}`;
      const list = stored.stops.get(key);
      if (list) list.push(row.circuitId);
      else stored.stops.set(key, [row.circuitId]);
    }
    return stored;
  } catch (error) {
    // Expected until the scraper's migration 0021 is applied.
    console.error("readStoredLeagues unavailable:", error);
    onMissing?.();
    return null;
  }
}

/**
 * The league a stored id now belongs to, when it was merged into another
 * (an old link to the smaller of two leagues that turned out to be one).
 * Null when it is not an alias, or the read fails.
 */
export async function resolveLeagueAlias(leagueId: string): Promise<string | null> {
  const db = getCenDb();
  if (!db) return null;
  try {
    const [row] = await db
      .select({ leagueId: leagueAliases.leagueId })
      .from(leagueAliases)
      .where(eq(leagueAliases.alias, leagueId))
      .limit(1);
    return typeof row?.leagueId === "string" && row.leagueId !== leagueId ? row.leagueId : null;
  } catch {
    return null;
  }
}
