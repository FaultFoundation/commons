import { and, eq, isNull, lt, or } from "drizzle-orm";
import { tournamentListCache } from "@/db/schema";
import { runAfterResponse } from "@/lib/after-response";
import { getDb } from "@/lib/db";
import type { ScheduleEntry } from "@/lib/schedule-shared";

const CACHE_ID = "public-schedule-v1";
const TTL_MS = 60_000;
const LEASE_MS = 30_000;
/** How old a copy may be and still be shown while a new one is built. */
const SHOWN_MS = 60 * 60 * 1000;

/** Public data only. Personal matches and reported times are still read live.
 * One stale reader rebuilds; concurrent readers retain the last good result.
 * That reader does not wait either: a build takes about 4 seconds, so it runs
 * after the response, as the tournament list's does. It waits only when there
 * is no copy, or the copy is over an hour old or from before UTC midnight.
 * A failed source read must throw so it cannot replace a good snapshot with [].
 */
export async function cachedPublicSchedule(build: () => Promise<ScheduleEntry[]>): Promise<ScheduleEntry[]> {
  const db = getDb();
  const now = Date.now();
  let cached: ScheduleEntry[] | null = null;
  let shown = false;
  try {
    const [row] = await db.select().from(tournamentListCache)
      .where(eq(tournamentListCache.id, CACHE_ID)).limit(1);
    if (row) {
      try {
        const parsed: unknown = JSON.parse(row.payload);
        if (Array.isArray(parsed) && parsed.every((entry) =>
          entry && typeof entry.id === "string" && typeof entry.status === "string")) {
          cached = parsed;
        }
      } catch { /* Bad payload is a miss. */ }
      // Rebuild at UTC midnight too: the builder's date cutoff has changed.
      const age = now - row.builtAt.getTime();
      const today = row.builtAt.toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10);
      if (cached && today && age < TTL_MS) return cached;
      shown = today && age < SHOWN_MS;
      const claimed = await db.update(tournamentListCache)
        .set({ leaseUntil: new Date(now + LEASE_MS) })
        .where(and(eq(tournamentListCache.id, CACHE_ID), or(
          isNull(tournamentListCache.leaseUntil), lt(tournamentListCache.leaseUntil, new Date(now)),
        ))).returning({ id: tournamentListCache.id });
      if (!claimed.length && cached) return cached;
    }
  } catch (error) {
    console.error("public schedule cache read failed", error);
    // Older deployments without the cache table still read the source.
    return build();
  }

  const rebuilt = rebuild(build, cached);
  if (cached && shown && runAfterResponse(rebuilt.catch(() => undefined))) return cached;
  return rebuilt;
}

/** Build the schedule and save it. A failed build answers with `cached`. */
async function rebuild(
  build: () => Promise<ScheduleEntry[]>,
  cached: ScheduleEntry[] | null,
): Promise<ScheduleEntry[]> {
  const db = getDb();
  let entries: ScheduleEntry[];
  try {
    entries = await build();
  } catch (error) {
    // Leave the lease in place for a short retry backoff during CEN outages.
    if (cached) {
      console.error("public schedule refresh failed; retaining snapshot", error);
      return cached;
    }
    throw error;
  }
  try {
    const payload = JSON.stringify(entries);
    await db.insert(tournamentListCache)
      .values({ id: CACHE_ID, payload, builtAt: new Date(), leaseUntil: null })
      .onConflictDoUpdate({ target: tournamentListCache.id,
        set: { payload, builtAt: new Date(), leaseUntil: null } });
  } catch (error) {
    console.error("public schedule cache write failed", error);
  }
  return entries;
}
