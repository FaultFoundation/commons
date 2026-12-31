// Server-only (it reads D1 through listTournaments / the cen-sql projection).
import { Buffer } from "node:buffer";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { cache } from "react";
import { packTournamentEntries, unpackTournamentEntries, type PackedTournamentEntries } from "@/lib/tournament-wire";
import { and, eq, isNull, like, lt, or } from "drizzle-orm";

import type { TournamentListEntry } from "@/components/dashboard/tournaments/TournamentList";
import { tournamentListCache } from "@/db/schema";
import { runAfterResponse } from "@/lib/after-response";
import { getDb } from "@/lib/db";
import { listExternalTournaments, listOrganizerHelped, listOrganizerHistory, type ExternalTournamentListItem } from "@/lib/external-tournaments";
import { enrichDiscovery } from "@/lib/discovery";
import { readStoredLeagues } from "@/lib/stored-leagues";
import { applyStoredLeagues } from "@/lib/stored-leagues-shared";
import { listTournaments } from "@/lib/tournaments";

/** The tournament snapshot key; the schedule uses a separate row. */
const LIST_CACHE_ID = "default";
/** How long a built list is served before a reader rebuilds it. The scraper's
 *  cron is hourly, so ten minutes is far inside its write cadence; the cost of
 *  being wrong is a list up to ten minutes behind, and opening a tournament
 *  always reads that tournament's own row live. */
const LIST_CACHE_TTL_MS = 10 * 60 * 1000;
/** How long one reader owns a rebuild before another may retry it. Comfortably
 *  longer than a build (~0.5s of D1 + classification), short enough that a
 *  Worker killed mid-build doesn't freeze the cache. */
const LIST_CACHE_LEASE_MS = 60 * 1000;
/** How old a whole copy may get while every rebuild is losing a read. */
const LIST_CACHE_KEEP_MS = 60 * 60 * 1000;

/** An external (scraped) tournament as the entry a list card renders. */
function externalEntry(t: ExternalTournamentListItem): TournamentListEntry {
  return {
    id: t.id,
    name: t.name,
    format: "",
    status: t.status,
    entrantCount: t.numAttendees ?? 0,
    maxParticipants: null,
    // Prefer the first round's scheduled time when the projection has match
    // times; fall back to the tournament-level start. Drives both the displayed
    // date+time and the list sort.
    startsAt: (t.firstMatchAt ?? t.startAt)?.getTime() ?? null,
    bannerUrl: t.bannerUrl,
    featured: false,
    endsAt: t.endAt?.getTime() ?? null,
    sourceStartsAt: t.startAt?.getTime() ?? null,
    description: t.description,
    organizer: t.organizer,
    organizerUrl: t.organizerUrl,
    country: t.country,
    city: t.city,
    // Only where there is something to say: thousands of rows have neither.
    state: t.state ?? undefined,
    online: (t.online && Boolean(t.city)) || undefined,
    registrationClosesAt: t.registrationClosesAt?.getTime() ?? null,
    // Only where the platform gave one: most rows have neither.
    registrationOpensAt: t.registrationOpensAt?.getTime(),
    signUps: t.signUps ?? undefined,
    prizePool: t.prizePool,
    source: t.source,
    sourceTournamentId: t.sourceTournamentId,
    externalUrl: t.url,
    game: t.game,
    gameLogoUrl: null,
    addedAt: t.addedAt?.getTime() ?? null,
    offSearch: t.offSearch || undefined,
  };
}

/**
 * The entries for one organizer account's history tiles (cen-sql rows the
 * scraper stored from the account's list of owned tournaments, which the
 * main list leaves out: `listOrganizerHistory`). Classified like any entry,
 * so the organizer page's filters count them. Read per page view, for one
 * account, and never cached with the main list.
 */
export async function loadOrganizerHistoryEntries(
  source: string,
  organizerId: string,
): Promise<TournamentListEntry[]> {
  const rows = await listOrganizerHistory(source, organizerId);
  if (rows.length === 0) return [];
  const entries = await enrichDiscovery(rows.map(externalEntry));
  return entries.map(({ description: _description, ...entry }) => entry);
}

/**
 * The entries for the tournaments an organizer's accounts HELP run (the
 * scraper's `tournament_helpers`: `listOrganizerHelped`), for the "Helped
 * run" list on the organizer's page. Read per page view, never cached with
 * the main list.
 */
export async function loadOrganizerHelpedEntries(accountIds: string[]): Promise<TournamentListEntry[]> {
  const rows = await listOrganizerHelped(accountIds);
  if (rows.length === 0) return [];
  const entries = await enrichDiscovery(rows.map(externalEntry));
  return entries.map(({ description: _description, ...entry }) => entry);
}

/**
 * Build the unified tournament list from source: internal (Challonge-backed,
 * website-sql) plus external (the cen-sql projection), mapped into the one
 * shape the list card renders. External reads degrade to [] when cen-sql isn't
 * bound, so the list still shows the internal tournaments.
 *
 * This is the EXPENSIVE path — see `tournament_list_cache` in db/schema.ts for
 * what it costs and why almost every caller should be going through
 * `loadTournamentEntries()` instead. `onMissing` is told when one of the
 * cen-sql reads failed, so the list lacks its answers.
 */
async function buildTournamentEntries(onMissing?: () => void): Promise<TournamentListEntry[]> {
  const [internal, external, storedLeagues] = await Promise.all([
    listTournaments({ excludeDraft: true }),
    listExternalTournaments(false, onMissing),
    // Which league each tournament belongs to, as the scraper stored it. Null
    // until its tables exist and hold something: the list then groups the
    // way it always did.
    readStoredLeagues(onMissing),
  ]);

  const internalEntries: TournamentListEntry[] = internal.map((t) => ({
    id: t.id,
    externalUrl: t.externalUrl,
    name: t.name,
    format: t.format,
    status: t.status,
    entrantCount: t.entrantCount,
    maxParticipants: t.maxParticipants,
    startsAt: t.startsAt ? t.startsAt.getTime() : null,
    bannerUrl: t.bannerUrl,
    featured: t.featured,
    endsAt: t.endsAt?.getTime() ?? null,
    description: t.description,
    registrationClosesAt: t.registrationClosesAt?.getTime() ?? null,
    registrationOpensAt: t.registrationOpensAt?.getTime(),
    // Staff open sign-ups by moving the tournament to this status.
    signUps: t.status === "registration" ? "open" : undefined,
    academicVerificationRequired: t.academicVerificationRequired,
    game: t.gameName,
    gameLogoUrl: t.gameLogoUrl,
    addedAt: t.createdAt.getTime(),
  }));

  const externalEntries: TournamentListEntry[] = external.map(externalEntry);

  const entries = applyStoredLeagues(
    await enrichDiscovery([...internalEntries, ...externalEntries]),
    storedLeagues,
  );
  // Classification uses source prose on the server; cards do not need a copy
  // of every full description in their serialized client payload.
  return entries.map(({ description: _description, ...entry }) => entry);
}

/** Which shape of list a stored payload holds; any other is rebuilt. */
const LIST_CACHE_VERSION = 13;

/**
 * The list as it is stored: brotli, then base64 (the column is text). D1 keeps
 * at most 2 MB in a value by its published limit. The plain JSON reached
 * 8.5 MB on 2026-12-30, D1 stopped taking it, and the site served an old list
 * for hours. Packed, that list is 1.3 MB, and unpacking takes about 15 ms.
 */
function storedPayload(entries: TournamentListEntry[], partial: boolean): string {
  const json = JSON.stringify(packTournamentEntries(entries));
  const packed = brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });
  return JSON.stringify({ version: LIST_CACHE_VERSION, partial, brotli: packed.toString("base64") });
}

/** Parse a cached payload, treating anything malformed as a cache miss rather
 *  than letting it reach the pages as a broken list. */
function parseCached(payload: string): { entries: TournamentListEntry[]; partial: boolean } | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    // Earlier snapshots predate broader audience matching, test-name and template exclusion,
    // the external "cancelled" status, upload dates (`addedAt`) and stored
    // leagues, what the platform says about sign-ups, and `offSearch`;
    // rebuild them.
    if (parsed && typeof parsed === "object" && "version" in parsed && (parsed.version === LIST_CACHE_VERSION || parsed.version === 12) && "brotli" in parsed) {
      const json = brotliDecompressSync(Buffer.from(String(parsed.brotli), "base64")).toString("utf8");
      return {
        entries: unpackTournamentEntries(JSON.parse(json) as PackedTournamentEntries),
        // Version 12 did not say whether it was whole: usable, not kept.
        partial: !("partial" in parsed) || parsed.partial === true,
      };
    }
    return null;
  } catch {
    return null;
  }
}

// storedPayload is ASCII (base64 and punctuation). Each row remains well
// below D1's per-value limit. One SELECT sees a consistent generation and
// one atomic batch replaces every part, including cleanup after shrinking.
const PART_SIZE = 1_500_000;
const PART_PREFIX = LIST_CACHE_ID + ":part:";
const partRows = () => like(tournamentListCache.id, PART_PREFIX + "%");

function readParts(head: string, rows: { id: string; payload: string }[]) {
  if (!head.startsWith("parts:")) return parseCached(head);
  const [, sizeText] = head.split(":");
  const size = Number(sizeText);
  const parts = new Map(rows.map(r => [r.id, r.payload]));
  if (!Number.isSafeInteger(size) || size <= PART_SIZE || Math.ceil(size / PART_SIZE) !== parts.size - 1) return null;
  const chunks: string[] = [];
  for (let i = 0; i < parts.size - 1; i++) {
    const part = parts.get(PART_PREFIX + i);
    if (!part || part.length !== Math.min(PART_SIZE, size - i * PART_SIZE)) return null;
    chunks.push(part);
  }
  return parseCached(chunks.join(""));
}

async function saveList(payload: string, builtAt: Date) {
  const db = getDb();
  const parts = [];
  if (payload.length > PART_SIZE) {
    for (let i = 0; i < payload.length; i += PART_SIZE) {
      parts.push(db.insert(tournamentListCache).values({
        id: PART_PREFIX + parts.length, payload: payload.slice(i, i + PART_SIZE), builtAt,
      }));
    }
  }
  const head = parts.length ? "parts:" + payload.length : payload;
  await db.batch([
    db.delete(tournamentListCache).where(partRows()),
    ...parts,
    db.insert(tournamentListCache)
      .values({ id: LIST_CACHE_ID, payload: head, builtAt, leaseUntil: null })
      .onConflictDoUpdate({
        target: tournamentListCache.id,
        set: { payload: head, builtAt, leaseUntil: null },
      }),
  ]);
}

/** Take the rebuild lease, or report that someone else already holds it. One
 *  atomic UPDATE elects a single builder across Worker isolates — the claimSync
 *  idiom in lib/schedule.ts. */
async function claimRebuild(now: number): Promise<boolean> {
  const claimed = await getDb()
    .update(tournamentListCache)
    .set({ leaseUntil: new Date(now + LIST_CACHE_LEASE_MS) })
    .where(
      and(
        eq(tournamentListCache.id, LIST_CACHE_ID),
        or(
          isNull(tournamentListCache.leaseUntil),
          lt(tournamentListCache.leaseUntil, new Date(now)),
        ),
      ),
    )
    .returning({ id: tournamentListCache.id });
  return claimed.length > 0;
}

/** The list plus which build of it this is. */
export type TournamentListSnapshot = {
  entries: TournamentListEntry[];
  /**
   * When this copy was built (epoch ms): the cache row's `built_at`, or now
   * for a copy built live. The /tournaments/ page hands it to the browser,
   * which fetches the whole list separately (`/api/tournaments/list`) and
   * keeps it while the version it holds is at least this one.
   *
   * 0 means "can't say": a stale copy served after a staff edit reset the
   * row's `built_at`. The browser never reuses a list for version 0.
   */
  version: number;
};

/**
 * The unified tournament list, served from `tournament_list_cache` and rebuilt
 * lazily once the row is older than the TTL.
 *
 * The reader who finds it stale does not wait for the rebuild: it gets the
 * saved copy and the new one is built after its response. A build takes 7 to
 * 11 seconds when cen-sql is cold. It waits only when the saved copy should
 * not be shown: there is none, a staff edit reset it, or it is over an hour
 * old (a quiet night, or rebuilds that keep failing).
 *
 * Every failure degrades to building live: no cache row yet (cold start), a
 * malformed payload, or a D1 error on the cache table all fall through to
 * `buildTournamentEntries()`. So the pages behave exactly as they did before
 * the cache existed — just slower — and never 500 because of it.
 *
 * Lives here rather than in the Tournaments page because the Home board can pin
 * the Tournaments bubble — both hosts must build entries identically, or a
 * pinned list would quietly disagree with the tab it came from.
 */
export const loadTournamentList = cache(
  async function loadTournamentList(): Promise<TournamentListSnapshot> {
    const now = Date.now();

    let cached: ReturnType<typeof parseCached> = null;
    let row:
      | { payload: string; builtAt: Date; leaseUntil: Date | null }
      | undefined;
    try {
      const rows = await getDb()
        .select({
          id: tournamentListCache.id,
          payload: tournamentListCache.payload,
          builtAt: tournamentListCache.builtAt,
          leaseUntil: tournamentListCache.leaseUntil,
        })
        .from(tournamentListCache)
        .where(or(eq(tournamentListCache.id, LIST_CACHE_ID), partRows()));
      row = rows.find(r => r.id === LIST_CACHE_ID);
      if (row) cached = readParts(row.payload, rows);
    } catch (error) {
      // Table not migrated yet — build live rather than take the pages down.
      console.error("tournament list cache unavailable", error);
      return { entries: await buildTournamentEntries(), version: now };
    }

    // `invalidateTournamentEntries` resets built_at to the epoch, so a stale
    // copy served after it has version 0 (see `TournamentListSnapshot`).
    const cachedVersion = row ? row.builtAt.getTime() : 0;
    // One built while a read was failing is tried again as soon as it may be.
    const lifetime = cached?.partial ? LIST_CACHE_LEASE_MS : LIST_CACHE_TTL_MS;
    if (cached && row && now - cachedVersion < lifetime) {
      return { entries: cached.entries, version: cachedVersion };
    }

    // Stale (or unparseable). Exactly one reader rebuilds; the rest keep serving
    // the stale copy, which is far better than every concurrent visitor
    // replaying the whole build against cen-sql.
    if (row) {
      let mine = false;
      try {
        mine = await claimRebuild(now);
      } catch (error) {
        console.error("tournament list cache lease failed", error);
      }
      if (!mine && cached) return { entries: cached.entries, version: cachedVersion };
    }

    const rebuilt = rebuildTournamentList(cached, cachedVersion, now);
    if (cached && cachedVersion > 0 && now - cachedVersion < LIST_CACHE_KEEP_MS) {
      const saved = { entries: cached.entries, version: cachedVersion };
      const background = rebuilt.catch((error) => {
        console.error("tournament list background rebuild failed", error);
        return saved;
      });
      return runAfterResponse(background) ? saved : background;
    }
    return rebuilt;
  },
);

/** Build the list, save it, and return what a reader should be shown. */
async function rebuildTournamentList(
  cached: { entries: TournamentListEntry[]; partial: boolean } | null,
  cachedVersion: number,
  now: number,
): Promise<TournamentListSnapshot> {
  let partial = false;
  const entries = await buildTournamentEntries(() => {
    partial = true;
  });
  // A build that lost a read (D1 overloaded, usually) has wrong tags, so a
  // whole copy is kept over it, for up to an hour. The lease is left to run
  // out: that spaces the next try. After a staff edit (version 0) the copy
  // is known to be wrong, so the new build is used.
  if (partial && cached && !cached.partial && cachedVersion > 0 && now - cachedVersion < LIST_CACHE_KEEP_MS) {
    console.error("tournament list build lost a read; keeping the saved copy");
    return { entries: cached.entries, version: cachedVersion };
  }
  // One timestamp for the row and the version this request reports, so the
  // next reader of the row names the same build.
  const builtAt = new Date();

  // Best-effort write-back: a cache we failed to store is a slow next request,
  // never a failed one.
  try {
    const payload = storedPayload(entries, partial);
    await saveList(payload, builtAt);
  } catch (error) {
    // The reason only: the driver's own message repeats the whole payload,
    // which is past the size a log line may have, so nothing was logged.
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    console.error("tournament list cache write failed", String(cause).slice(0, 500));
  }

  return { entries, version: builtAt.getTime() };
}

/**
 * Just the entries: what every caller but the /tournaments/ page and the list
 * API wants. Same per-request `cache`, so mixing the two in one render is
 * still one read.
 */
export const loadTournamentEntries = cache(
  async function loadTournamentEntries(): Promise<TournamentListEntry[]> {
    return (await loadTournamentList()).entries;
  },
);

/**
 * Drop the cached list so the next read rebuilds it. Called by the admin
 * tournament actions: a staff edit must show up on /tournaments/ and the Home
 * board immediately, not after the TTL lapses. Never throws — invalidation
 * failing must not fail the mutation it accompanies (the enqueueBotJob rule).
 */
export async function invalidateTournamentEntries(): Promise<void> {
  try {
    await getDb()
      .update(tournamentListCache)
      .set({ builtAt: new Date(0), leaseUntil: null })
      .where(eq(tournamentListCache.id, LIST_CACHE_ID));
  } catch (error) {
    console.error("tournament list cache invalidation failed", error);
  }
}
