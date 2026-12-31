import { cache } from "react";
import { cachedPublicSchedule } from "@/lib/public-schedule-cache";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gte,
  lt,
  ne,
  inArray,
  isNull,
  max,
  min,
  or,
  sql, sum,
  type SQL,
} from "drizzle-orm";

import {
  extEvents,
  extMatches,
  extStandings,
  extOrganizers,
  extTournaments,
  leagues,
  leagueTournaments,
  extRulebooks,
  extTournamentRulebooks,
  tournamentHelpers,
} from "@/db/cen-schema";
import { getCenDb } from "@/lib/cen-db";
import { discoveryId, leagueosParent, organizerIdentity, organizerUsersPath, profilePath } from "@/lib/discovery-shared";
import { organizerNumberOf } from "@/lib/organizers";
import { storedLeagueProfileId } from "@/lib/stored-leagues-shared";
import {
  outboundImage,
  outboundLink,
} from "@/lib/outbound-links";
import { discordSupplement } from "@/lib/discord-tournaments";
import { plainWords, rulesFromAbout } from "@/lib/rules-from-about";
import { rulebooksVersion, savedRulebooks } from "@/lib/rulebooks/store";
import { ruleDocuments, withSavedRules, type RuleDocument } from "@/lib/rulebooks/tournament-rules";
import { documentAddress, ruleLinksFromAbout } from "@/lib/rules-links";
import {
  isScheduleProvider,
  type ScheduleEntry,
} from "@/lib/schedule-shared";
import type { SignUpAnswer } from "@/lib/tournament-stage";
import { canonicalTournamentPath, zeroFeeUnstated } from "@/lib/tournaments-shared";

// ---------------------------------------------------------------------------
// The Commons' read view over cen-sql (the external-tournaments projection).
// Server-only. Every read degrades: no CEN binding, an empty table, or a
// query failure returns "nothing" rather than throwing, so the unified
// Tournaments tab renders with just the internal (Challonge) tournaments when
// the projection isn't there yet. cen-sql is never written from here.
// ---------------------------------------------------------------------------

export type ExternalTournamentListItem = {
  id: string;
  /** 'startgg' | 'faceit' — the native site this was scraped from. */
  source: string;
  /** The provider tournament id, SHARED by every game a start.gg tournament runs
      (each game is its own row keyed `${source}:${sourceTournamentId}:g<game>`).
      `${source}:${sourceTournamentId}` is the key the Commons uses to regroup a
      multi-game tournament's per-game cards into one series. */
  sourceTournamentId: string;
  name: string;
  description: string | null;
  organizer: string | null;
  organizerUrl: string | null;
  city: string | null;
  /** The state or province as the platform writes it ("MO"). Null when it gave
      none, or the row was last read before the scraper kept it. */
  state: string | null;
  country: string | null;
  /** The platform says it is played online: its city is then an address on
      file, not where the tournament is. False when it does not say. */
  online: boolean;
  registrationClosesAt: Date | null;
  registrationOpensAt: Date | null;
  /** The platform's own answer to "can people sign up?" (`readSignUps`). */
  signUps: SignUpAnswer | null;
  prizePool: string | null;
  game: string | null;
  /** Derived from start/end vs now: registration | active | completed. */
  status: string;
  startAt: Date | null;
  endAt: Date | null;
  /** Earliest scheduled match (round 1), when the projection has match times —
      a more precise "starts" than the tournament-level startAt. Null otherwise. */
  firstMatchAt: Date | null;
  numAttendees: number | null;
  /** Deep link to the tournament on its native site. */
  url: string | null;
  /** Cover/banner artwork (FACEIT cover_image, start.gg banner); null if none. */
  bannerUrl: string | null;
  /** When the tournament was uploaded: the provider's own creation date
      (start.gg), else when the scraper first saw it. Null for rows that
      predate the scraper's upload-date columns — unknown, so never "new". */
  addedAt: Date | null;
  /** Its platform has deleted it, and it was not played (`offSearch`). */
  offSearch: boolean;
};

/**
 * A tournament-level status derived from its window, mapped onto the same
 * vocabulary the internal tournaments use so the unified list can filter and
 * label both the same way. The scraper has no single tournament "state"; the
 * dates are the reliable signal.
 *
 * The one exception is a called-off tournament: when EVERY known event state
 * is cancelled (FACEIT writes `championship.status` into `ext_events.state`,
 * and a cancelled cup says so), the tournament is "cancelled" — the Cancelled
 * tag, the Concluded view, `EventCancelled` in its JSON-LD, and out of the
 * calendar and the Weekly Roundup. A mix of cancelled and finished events is a
 * tournament that happened, so it stays "completed".
 *
 * start.gg also says when play begins: an event stays CREATED until its bracket
 * is started. `startggReadAt` is when a start.gg tournament was last read, and
 * once that is an hour past the start time with every event still CREATED, the
 * tournament has not begun, whatever the clock says. Until it has been read
 * that late the start time decides: rows are re-read hours apart, and waiting
 * for a result would keep a one-evening event from ever being "active".
 *
 * A tournament with no end date is over 30 days after it was last played, on
 * every platform (owner, 2026-12-29). `playedAt` says when that was. A match
 * still on the schedule does not keep it going: FACEIT organizers leave
 * matches nobody will play dated months ahead.
 */
const NOT_STARTED_GRACE_MS = 60 * 60 * 1000;
const STALE_TOURNAMENT_DAYS = 30;
const STALE_TOURNAMENT_MS = STALE_TOURNAMENT_DAYS * 24 * 60 * 60 * 1000;
const CANCELLED_EVENT_STATES = new Set(["cancelled", "canceled"]);
const TERMINAL_EVENT_STATES = new Set([
  ...CANCELLED_EVENT_STATES,
  "complete",
  "completed",
  "finalized",
  "finished",
]);

export function deriveStatus(
  startAt: Date | null,
  endAt: Date | null,
  eventStates: (string | null)[] = [],
  lastObservedAt: Date | null = null,
  playedAt: Date | null = null,
  startggReadAt: Date | null = null,
): string {
  const now = Date.now();
  const knownStates = eventStates
    .map((state) => state?.trim().toLowerCase())
    .filter((state): state is string => Boolean(state));
  if (
    knownStates.length > 0 &&
    knownStates.every((state) => CANCELLED_EVENT_STATES.has(state))
  ) {
    return "cancelled";
  }
  if (
    knownStates.length > 0 &&
    knownStates.every((state) => TERMINAL_EVENT_STATES.has(state))
  ) {
    return "completed";
  }
  const underway =
    startAt != null &&
    startAt.getTime() <= now &&
    !(
      startggReadAt != null &&
      startggReadAt.getTime() >= startAt.getTime() + NOT_STARTED_GRACE_MS &&
      knownStates.length > 0 &&
      knownStates.every((state) => state === "created")
    );
  if (endAt && endAt.getTime() < now) return "completed";
  // Some providers omit an end date and leave their event state stale. The
  // month runs from the last match played, or from the start while none has
  // been.
  const lastSign = Math.max(startAt?.getTime() ?? -Infinity, playedAt?.getTime() ?? -Infinity);
  if (!endAt && Number.isFinite(lastSign) && lastSign < now - STALE_TOURNAMENT_MS) {
    return "completed";
  }
  if (
    !startAt &&
    !playedAt &&
    !endAt &&
    lastObservedAt &&
    lastObservedAt.getTime() < now - STALE_TOURNAMENT_MS
  ) {
    return "completed";
  }
  return underway ? "active" : "registration";
}

/** What the stored matches say about when a tournament has been played. */
type Play = {
  /** Earliest match on the schedule. */
  firstMatchAt: Date | null;
  /** When it was last played, or is first due to be while nothing has been:
      what `deriveStatus` counts its 30 days from. */
  playedAt: Date | null;
  /** Whether any match has a winner. */
  decided: boolean;
};

/**
 * When each tournament `where` picks was played, by id. The one reading of it
 * for the list, an organizer's tiles and the tournament's own page: they once
 * read it differently, and a tile said Live over a page that said Concluded.
 *
 * Played means a winner, or a finished state (LeagueOS closes some matches
 * without one), at a time that has passed. Throws like any read; a caller
 * decides what a failure costs.
 */
async function readPlay(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  where?: SQL,
): Promise<Map<string, Play>> {
  const rows = await db
    .select({
      tournamentId: extEvents.tournamentId,
      firstMatchAt: min(extMatches.scheduledAt),
      lastPlayedAt: sql<unknown>`MAX(CASE WHEN ${extMatches.scheduledAt} <= ${Date.now()} AND (${extMatches.winner} IS NOT NULL OR LOWER(${extMatches.state}) IN ('finished', 'completed', 'complete')) THEN ${extMatches.scheduledAt} END)`,
      winners: count(extMatches.winner),
    })
    .from(extMatches)
    .innerJoin(extEvents, eq(extEvents.id, extMatches.eventId))
    .where(where)
    .groupBy(extEvents.tournamentId);
  return new Map(
    rows.map((row) => [
      row.tournamentId,
      {
        firstMatchAt: row.firstMatchAt,
        playedAt: toDate(row.lastPlayedAt) ?? row.firstMatchAt,
        decided: row.winners > 0,
      },
    ]),
  );
}

/** Reads in a row that must answer "no such tournament" before it counts as
    deleted: the scraper's own rule (its `SOURCE_MISSING_AFTER`). */
const DELETED_AFTER_MISSES = 3;

/**
 * The tournaments their platform has deleted, by id (scraper migration 0038).
 * They stay on the site (owner, 2026-12-29); `listedStatus` says how.
 *
 * The type is tested because on a cen-sql without the column D1 answers its
 * name as text, and text compares above any number.
 */
async function readDeleted(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  where?: SQL,
  onMissing?: () => void,
): Promise<Set<string>> {
  try {
    const rows = await db
      .select({ id: extTournaments.id })
      .from(extTournaments)
      .where(
        and(
          where,
          sql`typeof("source_missing_count") = 'integer' AND "source_missing_count" >= ${DELETED_AFTER_MISSES}`,
        ),
      );
    return new Set(rows.map((row) => row.id));
  } catch (error) {
    console.error("readDeleted: deleted tournaments unavailable", error);
    onMissing?.();
    return new Set();
  }
}

/** A tournament's status, given whether its platform has deleted it: a deleted
    one is cancelled (owner, 2026-12-29), unless it was played and is over. */
function listedStatus(status: string, deleted: boolean, eventStates: (string | null)[] = [], play?: Play): string {
  if (!deleted) return status;
  const happened =
    play?.decided ||
    eventStates.some((state) => {
      const known = state?.trim().toLowerCase() ?? "";
      return TERMINAL_EVENT_STATES.has(known) && !CANCELLED_EVENT_STATES.has(known);
    });
  return status === "completed" && happened ? status : "cancelled";
}

/** Whether a tournament is kept out of search engines because its platform has
    deleted it (owner, 2026-12-30). One that was played and is over stays in:
    its page holds real results. So this is every deleted one that reads
    Cancelled. */
function offSearch(status: string, deleted: boolean): boolean {
  return deleted && status === "cancelled";
}

/**
 * When a tournament was uploaded: the provider's own creation date when it
 * has one (start.gg), else when the scraper first saw it (FACEIT, LeagueOS;
 * the hourly upload sweep makes that within the hour). Null when neither is
 * known — a row from before the scraper tracked uploads.
 */
export function uploadedAt(row: {
  sourceCreatedAt: Date | null;
  firstSeenAt: Date | null;
}): Date | null {
  return row.sourceCreatedAt ?? row.firstSeenAt ?? null;
}

/**
 * How many entrants a tournament row has.
 *
 * start.gg's `numAttendees` counts everyone registered for the whole
 * tournament. A start.gg tournament is stored as one row PER GAME, so on a
 * multi-game event every game's tile printed the same number (Midwest
 * Battleground 2027: 71 on each of five games, 67 of them in a sixth). A
 * per-game row therefore counts its own events' entrants, and has no count
 * when none of its events states one. Every other row (one row is the whole
 * tournament) keeps the provider's tournament count.
 */
export function rowEntrants(
  id: string,
  numAttendees: number | null,
  eventEntrants: readonly unknown[],
): number | null {
  if (!/^startgg:[^:]+:g[^:]+$/.test(id)) return numAttendees;
  let total: number | null = null;
  for (const value of eventEntrants) {
    if (typeof value === "number" && Number.isFinite(value)) total = (total ?? 0) + value;
  }
  return total;
}

/** What the platform says about a tournament's sign-ups beyond the stored
    closing time. */
type SignUps = {
  answer: SignUpAnswer | null;
  opensAt: Date | null;
  /** When entering the tournament's EVENTS closes, where start.gg has it apart
      from the tournament's own closing time (which can be later: venue and
      spectator passes): its one time for all events, or the last open event's
      own, whichever is first. */
  eventsCloseAt: Date | null;
  /** When a start.gg tournament was last read in full (`deriveStatus`). */
  startggReadAt: Date | null;
  /** Whether the platform's own record of the tournament is stored: the read
      that asks for its rules fields has happened. */
  detailsStored: boolean;
};

const NO_SIGN_UPS: SignUps = { answer: null, opensAt: null, eventsCloseAt: null, startggReadAt: null, detailsStored: false };

/** The FACEIT championship statuses in which it takes entries. */
const FACEIT_ENTRY_STATUSES = new Set(["join", "checkin"]);

/** One provider value kept in `details_json`, by its key. */
const detail = (key: string) =>
  sql<unknown>`CASE WHEN json_valid("details_json") THEN json_extract("details_json", ${`$.${key}`}) END`;

/**
 * What a start.gg game's events say about their own sign-ups, from
 * `[isRegistrationOpen, registrationDeadline]` for each (the deadline in
 * seconds; null for what the scraper has not read).
 *
 * `open`: true when any event is open, false when none is, null when that is
 * not known. A tournament read in full with no event has nothing to enter
 * (`none`): whoever is entered is in another of its games.
 * `closeAt`: when the last open event closes; with none open, when the last
 * one closed, if all of them have.
 */
function eventSignUps(
  stored: unknown,
  readInFull: boolean,
): { open: boolean | null; closeAt: Date | null; none?: boolean } {
  if (typeof stored !== "string") return { open: null, closeAt: null };
  const events = (JSON.parse(stored) as [number | null, number | null][]).map(([open, deadline]) => ({
    open,
    closes: deadline ? deadline * 1000 : null,
  }));
  if (events.length === 0) return { open: readInFull ? false : null, closeAt: null, none: readInFull };
  const openOnes = events.filter((event) => event.open === 1);
  const last = (of: typeof events) =>
    of.some((event) => event.closes == null) ? null : Math.max(...of.map((event) => event.closes ?? 0));
  if (openOnes.length > 0) {
    const closes = last(openOnes);
    return { open: true, closeAt: closes == null ? null : new Date(closes) };
  }
  if (events.some((event) => event.open == null)) return { open: null, closeAt: null };
  const closed = last(events);
  return { open: false, closeAt: closed != null && closed <= Date.now() ? new Date(closed) : null };
}

/**
 * The platform's sign-up answers for the rows `where` picks, by row id.
 *
 * - start.gg says it twice: for the tournament (`isRegistrationOpen`), and for
 *   each event, which an organizer can close, or never open, on its own. "No"
 *   for the tournament is no. "Yes" needs an event of this game that is open
 *   too, so a game with no event has nothing to enter (`eventSignUps`). Where
 *   the events' own answer has not been read, entrants are the evidence:
 *   someone entered means sign-ups are open, nobody entered means the
 *   tournament is only announced.
 * - FACEIT says it with the championship's own status: it takes entries while
 *   that is "join" or "checkin", unless it is full or by invitation only. A
 *   status not stored is no answer, and the dates decide. Never read its
 *   `subscriptions_locked` as closed: tournaments gain entrants with the lock
 *   on (13 of 187 within hours, 2026-12-29).
 * - LeagueOS gives only dates.
 *
 * "Not open" is split by whether anyone is entered in the TOURNAMENT
 * (`num_attendees`), not in this row's game, so the games of one start.gg
 * tournament always say the same thing.
 *
 * Read apart from the tournament itself, so a cen-sql without these columns
 * (or a failed read) costs the answers and never the tournaments; the stage
 * is then read from the stored dates alone.
 */
async function readSignUps(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  where: SQL | undefined,
  onMissing?: () => void,
): Promise<Map<string, SignUps>> {
  const byId = new Map<string, SignUps>();
  try {
    const rows = await db
      .select({
        id: extTournaments.id,
        source: extTournaments.source,
        opensAt: sql<unknown>`${extTournaments.registrationOpensAt}`,
        isOpen: detail("isRegistrationOpen"),
        eventsClose: detail("eventRegistrationClosesAt"),
        entered: extTournaments.numAttendees,
        full: detail("full"),
        faceitStatus: sql<unknown>`CASE WHEN "source" = 'faceit' THEN (SELECT LOWER(e."state") FROM "ext_events" e WHERE e."tournament_id" = "ext_tournaments"."id" LIMIT 1) END`,
        joinPolicy: detail("join_checks.join_policy"),
        readAt: sql<unknown>`${extTournaments.refreshedAt}`,
        stored: sql<unknown>`CASE WHEN json_valid("details_json") THEN 1 END`,
        // Only where the tournament says yes, which few past ones still do, so
        // the list does not read every stored event. Spelled out: Drizzle drops
        // the table from a column in a one-table select, and both have an `id`.
        events: sql<unknown>`CASE WHEN "source" = 'startgg' AND json_valid("details_json") AND json_extract("details_json", '$.isRegistrationOpen') = 1 THEN (SELECT json_group_array(json_array(json_extract(e."details_json", '$.isRegistrationOpen'), json_extract(e."details_json", '$.registrationDeadline'))) FROM "ext_events" e WHERE e."tournament_id" = "ext_tournaments"."id") END`,
      })
      .from(extTournaments)
      .where(where);
    for (const row of rows) {
      const flag = toNum(row.isOpen);
      const entered = (row.entered ?? 0) > 0;
      const startggReadAt = row.source === "startgg" ? toDate(row.readAt) : null;
      const events = eventSignUps(row.events, startggReadAt != null);
      const open =
        row.source === "startgg"
          ? flag === 0
            ? false
            : (events.open ?? entered)
          : row.source === "faceit" && typeof row.faceitStatus === "string"
            ? FACEIT_ENTRY_STATUSES.has(row.faceitStatus) &&
              toNum(row.full) !== 1 &&
              row.joinPolicy !== "invitedOnly"
            : null;
      const eventsClose = toNum(row.eventsClose);
      byId.set(row.id, {
        answer: open == null ? null : open ? "open" : entered && !events.none ? "closed" : "unopened",
        opensAt: toDate(row.opensAt),
        // start.gg's own timestamp: seconds.
        eventsCloseAt: signUpsCloseAt(
          row.source === "startgg" && eventsClose ? new Date(eventsClose * 1000) : null,
          events.closeAt,
        ),
        startggReadAt,
        detailsStored: toNum(row.stored) === 1,
      });
    }
  } catch (error) {
    console.error("readSignUps: sign-up answers unavailable", error);
    onMissing?.();
  }
  return byId;
}

/** When a player can no longer enter: the earlier of the two closing times. */
function signUpsCloseAt(closesAt: Date | null, eventsCloseAt: Date | null): Date | null {
  if (!closesAt || !eventsCloseAt) return closesAt ?? eventsCloseAt;
  return eventsCloseAt < closesAt ? eventsCloseAt : closesAt;
}

/** The sign-up fields of a tournament, from its stored closing time and what
    `readSignUps` found for it. */
function signUpFields(closesAt: Date | null, { answer, opensAt, eventsCloseAt }: SignUps = NO_SIGN_UPS) {
  return {
    registrationOpensAt: opensAt,
    registrationClosesAt: signUpsCloseAt(closesAt, eventsCloseAt),
    signUps: answer,
  };
}

/** A list row with its `offSearch` answer, from the ids `readDeleted` found. */
function withOffSearch<T extends { id: string; status: string }>(deleted: Set<string>, row: T): T & { offSearch: boolean } {
  return { ...row, offSearch: offSearch(row.status, deleted.has(row.id)) };
}

/**
 * Every external tournament, newest first — for the unified Tournaments list.
 *
 * A read that fails costs only its own answers, and `onMissing` is told. The
 * reads are heavy, and D1 refuses them when it is overloaded, so the shared
 * list must know it was built without some (`loadTournamentList`).
 */
export const listExternalTournaments = cache(async function listExternalTournaments(
  strict = false,
  onMissing?: () => void,
): Promise<ExternalTournamentListItem[]> {
  const db = getCenDb();
  if (!db) {
    if (strict) throw new Error("CEN binding unavailable");
    return [];
  }
  try {
    const listed = sql`"listed_only" IS NOT 1`;
    // The other reads take only these rows too: the stored histories are
    // three times as many, and their answers would be thrown away.
    const ofListed = inArray(
      extEvents.tournamentId,
      db.select({ id: extTournaments.id }).from(extTournaments).where(listed),
    );
    const rows = await db
      .select({
        id: extTournaments.id,
        source: extTournaments.source,
        sourceTournamentId: extTournaments.sourceTournamentId,
        name: extTournaments.name,
        description: extTournaments.description,
        organizer: extTournaments.organizer,
        organizerUrl: extTournaments.organizerUrl,
        city: extTournaments.city,
        country: extTournaments.country,
        registrationClosesAt: extTournaments.registrationClosesAt,
        prizePool: extTournaments.prizePool,
        game: extTournaments.game,
        startAt: extTournaments.startAt,
        endAt: extTournaments.endAt,
        updatedAt: extTournaments.updatedAt,
        numAttendees: extTournaments.numAttendees,
        url: extTournaments.url,
        bannerUrl: extTournaments.bannerUrl,
      })
      .from(extTournaments)
      // Not the tiles the scraper stored from organizers' histories (its
      // migration 0032): this list is sent whole to the browser, and those
      // are tens of thousands of old tournaments. They are on the
      // organizer's page (`listOrganizerHistory`). Written so a cen-sql
      // without the column keeps every row: D1 answers a double-quoted name
      // it has no column for as that text, and text is not 1.
      .where(listed)
      .orderBy(desc(extTournaments.startAt));
    // Before the heavy reads below: without it a deleted tournament reads
    // Concluded and goes back into the sitemap.
    const deleted = rows.length ? await readDeleted(db, listed, onMissing) : new Set<string>();
    const eventRows = rows.length
      ? await db
          .select({
            tournamentId: extEvents.tournamentId,
            state: extEvents.state,
            entrants: sum(extEvents.numEntrants).mapWith(Number),
          })
          .from(extEvents)
          .where(ofListed)
          .groupBy(extEvents.tournamentId, extEvents.state)
      : [];
    const statesByTournament = new Map<string, (string | null)[]>();
    const entrantsByTournament = new Map<string, unknown[]>();
    for (const event of eventRows) {
      const states = statesByTournament.get(event.tournamentId) ?? [];
      states.push(event.state);
      statesByTournament.set(event.tournamentId, states);
      const counts = entrantsByTournament.get(event.tournamentId) ?? [];
      counts.push(event.entrants);
      entrantsByTournament.set(event.tournamentId, counts);
    }
    let playByTournament = new Map<string, Play>();
    try {
      if (rows.length) playByTournament = await readPlay(db, ofListed);
    } catch (error) {
      if (strict) throw error;
      onMissing?.();
      // Older cen-sql schema: start/end and event-state derivation still works.
    }
    // Upload dates (scraper migration 0018), read on their own so a cen-sql
    // that hasn't been migrated yet costs only the Weekly Roundup's "new" list,
    // never the tournament list itself — even under `strict`, since nothing
    // strict callers do depends on them. The state and the online flag (0020)
    // ride along for the same reason: without them a card names the city alone.
    const addedByTournament = new Map<string, Date | null>();
    const placeByTournament = new Map<string, { state: string | null; online: boolean }>();
    try {
      const uploadRows = rows.length
        ? await db
            .select({
              id: extTournaments.id,
              firstSeenAt: extTournaments.firstSeenAt,
              sourceCreatedAt: extTournaments.sourceCreatedAt,
              addrState: extTournaments.addrState,
              isOnline: extTournaments.isOnline,
            })
            .from(extTournaments)
            .where(listed)
        : [];
      for (const upload of uploadRows) {
        addedByTournament.set(upload.id, uploadedAt(upload));
        placeByTournament.set(upload.id, placeFields(upload));
      }
    } catch (error) {
      console.error("listExternalTournaments: upload dates unavailable", error);
      onMissing?.();
    }
    // Only rows where it can still matter: not started, undated, taking late
    // sign-ups, or due to have started and not over.
    const soon = new Date();
    const signUps = rows.length
      ? await readSignUps(
          db,
          or(
            gte(extTournaments.startAt, soon),
            isNull(extTournaments.startAt),
            gte(extTournaments.registrationClosesAt, soon),
            and(
              gte(extTournaments.startAt, new Date(soon.getTime() - STALE_TOURNAMENT_MS)),
              isNull(extTournaments.endAt),
            ),
            gte(extTournaments.endAt, soon),
          ),
          onMissing,
        )
      : new Map<string, SignUps>();
    return rows.map(({ updatedAt, ...r }) => withOffSearch(deleted, {
      ...r,
      ...signUpFields(r.registrationClosesAt, signUps.get(r.id)),
      numAttendees: rowEntrants(r.id, r.numAttendees, entrantsByTournament.get(r.id) ?? []),
      // Every address that leaves the site goes through
      // lib/outbound-links.ts here at the read, so nothing downstream (a
      // card, the calendar, the JSON-LD) can link a blocked one.
      url: outboundLink(r.url),
      organizerUrl: outboundLink(r.organizerUrl),
      firstMatchAt: playByTournament.get(r.id)?.firstMatchAt ?? null,
      addedAt: addedByTournament.get(r.id) ?? null,
      ...(placeByTournament.get(r.id) ?? { state: null, online: false }),
      status: listedStatus(
        deriveStatus(
          r.startAt,
          r.endAt,
          statesByTournament.get(r.id),
          updatedAt,
          playByTournament.get(r.id)?.playedAt,
          signUps.get(r.id)?.startggReadAt,
        ),
        deleted.has(r.id),
        statesByTournament.get(r.id),
        playByTournament.get(r.id),
      ),
    }));
  } catch (error) {
    if (strict) throw error;
    console.error("listExternalTournaments failed:", error);
    onMissing?.();
    return [];
  }
});

/** The two place columns scraper migration 0020 added, each through the
    coercion a new column needs. */
function placeFields(row: { addrState: unknown; isOnline: unknown }): { state: string | null; online: boolean } {
  return { state: addedText(row.addrState, "addr_state"), online: toNum(row.isOnline) === 1 };
}

/** The most history tiles one organizer page loads, newest first. The page
    renders its list on the server, so its size has to be bounded. */
export const ORGANIZER_HISTORY_MAX = 600;

/**
 * The tournaments the scraper stored from one organizer account's history
 * (`listed_only`, its migration 0032): everything the account owns on its
 * platform that had ended when it was listed, as tile data. They are not on
 * the main list, so the organizer's page reads them here, by the account id
 * the rows carry (indexed), newest first.
 *
 * Degrades to none: no binding, a cen-sql without the column (D1 then
 * compares the column's name to 1, which matches nothing), or a failed read.
 */
export async function listOrganizerHistory(
  source: string,
  organizerId: string,
): Promise<ExternalTournamentListItem[]> {
  return readTiles(
    and(
      eq(extTournaments.source, source),
      eq(extTournaments.organizerId, organizerId),
      sql`"listed_only" = 1`,
    ),
    "listOrganizerHistory",
  );
}

/**
 * The tournaments an organizer's accounts HELP run: ones another account
 * created, where the platform lists this account as staff (the scraper's
 * `tournament_helpers`, its migration 0034, filled when the organizer's page
 * is opened). Every game row of each such tournament, stored on the main
 * list or only as a tile, newest first.
 *
 * `accountIds` are `ext_organizers` ids. None on a cen-sql without the table
 * (the read fails and is caught).
 */
export async function listOrganizerHelped(
  accountIds: string[],
): Promise<ExternalTournamentListItem[]> {
  if (accountIds.length === 0) return [];
  return readTiles(
    sql`"tournament_id" IN (SELECT ${tournamentHelpers.tournamentId} FROM ${tournamentHelpers} WHERE ${inArray(tournamentHelpers.organizerId, accountIds.slice(0, 20))})`,
    "listOrganizerHelped",
  );
}

/** Tournament rows read straight from cen-sql for one organizer's page, in
    the shape the list's entries are made from, newest first and at most
    ORGANIZER_HISTORY_MAX. */
async function readTiles(
  where: SQL | undefined,
  label: string,
): Promise<ExternalTournamentListItem[]> {
  const db = getCenDb();
  if (!db || !where) return [];
  try {
    const rows = await db
      .select({
        id: extTournaments.id,
        source: extTournaments.source,
        sourceTournamentId: extTournaments.sourceTournamentId,
        name: extTournaments.name,
        description: extTournaments.description,
        organizer: extTournaments.organizer,
        organizerUrl: extTournaments.organizerUrl,
        city: extTournaments.city,
        country: extTournaments.country,
        registrationClosesAt: extTournaments.registrationClosesAt,
        prizePool: extTournaments.prizePool,
        game: extTournaments.game,
        startAt: extTournaments.startAt,
        endAt: extTournaments.endAt,
        updatedAt: extTournaments.updatedAt,
        numAttendees: extTournaments.numAttendees,
        url: extTournaments.url,
        bannerUrl: extTournaments.bannerUrl,
        sourceCreatedAt: extTournaments.sourceCreatedAt,
        addrState: extTournaments.addrState,
        isOnline: extTournaments.isOnline,
      })
      .from(extTournaments)
      .where(where)
      .orderBy(desc(extTournaments.startAt))
      .limit(ORGANIZER_HISTORY_MAX);
    if (rows.length === 0) return [];
    const eventRows = await db
      .select({ tournamentId: extEvents.tournamentId, state: extEvents.state, entrants: extEvents.numEntrants })
      .from(extEvents)
      .where(sql`${extEvents.tournamentId} IN (SELECT ${extTournaments.id} FROM ${extTournaments} WHERE ${where})`);
    const states = new Map<string, (string | null)[]>();
    const entrants = new Map<string, unknown[]>();
    for (const event of eventRows) {
      states.set(event.tournamentId, [...(states.get(event.tournamentId) ?? []), event.state]);
      entrants.set(event.tournamentId, [...(entrants.get(event.tournamentId) ?? []), toNum(event.entrants)]);
    }
    const [play, deleted] = await Promise.all([
      readPlay(
        db,
        sql`${extEvents.tournamentId} IN (SELECT ${extTournaments.id} FROM ${extTournaments} WHERE ${where})`,
      ),
      readDeleted(db, where),
    ]);
    const soon = new Date();
    const signUps = await readSignUps(
      db,
      and(
        where,
        or(
          gte(extTournaments.startAt, new Date(soon.getTime() - STALE_TOURNAMENT_MS)),
          gte(extTournaments.registrationClosesAt, soon),
          gte(extTournaments.endAt, soon),
        ),
      ),
    );
    return rows.map(({ updatedAt, sourceCreatedAt, addrState, isOnline, ...r }) => withOffSearch(deleted, {
      ...r,
      ...placeFields({ addrState, isOnline }),
      ...signUpFields(r.registrationClosesAt, signUps.get(r.id)),
      numAttendees: rowEntrants(r.id, r.numAttendees, entrants.get(r.id) ?? []),
      url: outboundLink(r.url),
      organizerUrl: outboundLink(r.organizerUrl),
      firstMatchAt: null,
      // When the platform says it was created; the scraper's own first
      // sighting of an old tournament says nothing about when it was posted.
      addedAt: sourceCreatedAt ?? null,
      status: listedStatus(
        deriveStatus(r.startAt, r.endAt, states.get(r.id), updatedAt, play.get(r.id)?.playedAt, signUps.get(r.id)?.startggReadAt),
        deleted.has(r.id),
        states.get(r.id),
        play.get(r.id),
      ),
    }));
  } catch (error) {
    console.error(`${label} failed:`, error);
    return [];
  }
}

export type ExternalTournamentMatch = {
  id: string;
  /** The provider's own match/set id — the node the feed graph references. */
  sourceMatchId: string;
  scheduledAt: Date | null;
  state: string | null;
  /** Display round name ("Winners Round 1", "Grand Final", "Round 3"). */
  round: string | null;
  /** Signed round number: +winners / −losers; |value| is the column position. */
  roundOrder: number | null;
  /** Bracket position within the round (top-to-bottom), for column + connectors. */
  orderKey: string | null;
  entrant1Id?: string | null;
  entrant2Id?: string | null;
  entrant1Name: string | null;
  entrant2Name: string | null;
  entrant1LogoUrl: string | null;
  entrant2LogoUrl: string | null;
  entrant1School: ExternalSchool | null;
  entrant2School: ExternalSchool | null;
  entrant1Score: number | null;
  entrant2Score: number | null;
  /** 1 = entrant1 won, 2 = entrant2 won, null = undecided. */
  winner: 1 | 2 | null;
  /** Who forfeited, a bitmask: 1 = entrant1, 2 = entrant2, 3 = both. Null on a
      row written before the column existed, where a forfeit is a negative
      score instead. Read both through `forfeitBits`
      (components/dashboard/tournaments/tournament-view-shared.ts). */
  forfeit?: number | null;
  /** sourceMatchId of the set feeding each slot — the true feed graph the view
      draws connectors from. Null for a seeded slot / a provider without one. */
  prereq1Id: string | null;
  prereq2Id: string | null;
  /** Which of those feeds carry the LOSER of the named match, a bitmask: 1 =
      slot one, 2 = slot two. Null/0 = the winner feeds. A loser feed is never
      drawn as an advancement connector. */
  prereqLosers?: number | null;
  /** The phase (independent bracket) this match belongs to. A start.gg event can
      hold several — the view groups by `phaseId` (ordered by `phaseOrder`, titled
      `phaseName`) so each renders as its own bracket. Null → one bracket. */
  phaseId: string | null;
  phaseName: string | null;
  phaseOrder: number | null;
  /** The phase GROUP (pool) this match belongs to, one level below the phase. A
      single phase can hold several independent pool brackets (e.g. "A1".."A4"),
      all sharing one `phaseId` and identical round names; the view splits them
      into separate sub-brackets by `phaseGroupId` (labelled `phaseGroupName`,
      ordered by `phaseGroupOrder`) so their rounds don't mash into shared
      columns. Null for a single-pool phase and for FACEIT — the view then infers
      pools from the feed graph. */
  phaseGroupId: string | null;
  phaseGroupName: string | null;
  phaseGroupOrder: number | null;
  bracketType?: string | null;
  url: string | null;
};

export type ExternalSchool = {
  name: string;
  domain: string;
};

/** An entrant's record in an event as the provider publishes it: match wins,
    losses and draws, map ("game") wins and losses, and how it came about. Each
    null when the provider gives none. Never counted from the matches here. */
export type ExternalStandingRecord = {
  wins: number | null;
  losses: number | null;
  draws: number | null;
  gameWins: number | null;
  gameLosses: number | null;
  forfeits: number | null;
  forfeitWins: number | null;
  noShows: number | null;
  byes: number | null;
};

/** One content widget in the start.gg About layout (mirrors the scraper). */
export type AboutWidget =
  /** `title` (on any box) is the title start.gg shows over that box, kept
      for rows scraped since the scraper stored every box's title. */
  | { type: "md"; content: string; title?: string | null }
  /** `url` is the picture; `link` is where the organizer made it click
      through to, when they set one (rows scraped since December 2026). */
  | { type: "img"; url: string; caption: string | null; link?: string | null; title?: string | null }
  | { type: "vid"; url: string; title?: string | null };
/** One row of the About layout, preserving start.gg's column split. `title` is
    the section header start.gg shows above the row (its `widgetTitle`, e.g.
    "Format" / "Prizing"); null when the row has none. */
export type AboutRow = {
  title: string | null;
  /** Whose title that is: the row's own, or its first titled box's (which
      carries it too). Absent on rows stored before each box kept its title. */
  titleFrom?: "row" | "box" | null;
  columns: AboutWidget[][];
};

export type ExternalTournamentDetail = {
  id: string;
  source: string;
  name: string;
  /** True for a tile the scraper stored from an organizer's history
      (`listed_only`): shown on the organizer's page, kept off the main list
      and the sitemap, and out of search engines (lib/seo.ts). Read as exactly
      1, so a cen-sql without the column says false. */
  listedOnly?: boolean;
  /** Its platform has deleted it, and it was not played (`offSearch`): kept
      out of search engines and the sitemap. */
  offSearch?: boolean;
  slug: string | null;
  game: string | null;
  status: string;
  startAt: Date | null;
  endAt: Date | null;
  numAttendees: number | null;
  city: string | null;
  /** The venue's state or province as the platform writes it ("MO"), so a
      location reads "Troy, MO" and not just "Troy". Null where the platform
      gave none, and on a tournament not read whole since 2026-12-23. */
  state?: string | null;
  country: string | null;
  url: string | null;
  /** Cover/banner artwork (FACEIT cover_image, start.gg banner); null if none. */
  bannerUrl: string | null;
  /** Provider-authored blurb — start.gg's About widgets or FACEIT description. */
  description: string | null;
  /** Organizer contact (a Discord/email/URL) + its type; null when unset. */
  contact: string | null;
  contactType: string | null;
  /** A "watch" link when the tournament has a live stream; null otherwise. */
  streamUrl: string | null;
  /** When sign-ups close; null when the provider omits it. For start.gg, the
      earlier of its tournament and event closing times (`signUpsCloseAt`). */
  registrationClosesAt: Date | null;
  /** The platform's own answer to "can people sign up?" (`readSignUps`); null
      when it gives none. Read through `tournamentStage`, never alone. */
  signUps?: SignUpAnswer | null;
  /** Prize pool as a display string; null when there's no structured prize. */
  prizePool: string | null;
  /** A promo/VOD video link (distinct from a live stream); null when none. */
  videoUrl: string | null;
  /** The organizer's display name + a link to them; null when unavailable. */
  organizer: string | null;
  organizerUrl: string | null;
  /** The organizer bubble in the banner: the organizer's stored logo (null
      when the platform gave none; never a stand-in) and how many stored
      tournaments and games carry this organizer. Null with no organizer. */
  organizerCard?: { logoUrl: string | null; number?: number | null } | null;
  /** The organizer's page on THIS site (a path), keyed on the organizer's
      account on the platform, never its name. Null when the tournament
      stores no organizer account: the bubble is then not a link, as before. */
  organizerPage?: string | null;
  /** Social/external links (Facebook, Discord, org site…); empty when none. */
  links: { label: string; url: string }[];
  /** Extra graphics beyond the hero banner (schedules, sponsors); empty=none. */
  images: { url: string; caption: string | null }[];
  /** start.gg's About-tab layout (rows/columns of markdown+image+video widgets),
      so the view mimics the source. Empty for FACEIT / no widget content. */
  aboutLayout: AboutRow[];
  /** The league this tournament belongs to, for the link back to its league
      page (`profilePath(profileId)`): a LeagueOS tournament's league when it
      holds another stored tournament, or the league or series the scraper
      stored for a start.gg or FACEIT tournament. Null otherwise. */
  league: { profileId: string; name: string } | null;
  /** What entering takes beyond signing up, as the provider names it (a paid
      pass or membership), or `SITE_ONLY` when the provider shows that on its
      website and its API does not return it. Null = not known to be anything:
      never to be shown as "free". */
  entryRequirement?: string | null;
  /** The rules as the provider's rules fields hold them (markdown): the
      tournament's own, then each event's that has some, then each event's
      match rules, then the rulebooks it points at. Empty when the provider
      gave none; the Rules tab then links to the provider's page. */
  rules?: RuleSection[];
  /** Links the tournament's own page gives to its rules, for cards. */
  ruleLinks?: RuleLink[];
  /** The rules documents this tournament links to: their ids, and the version
      of the saved copies this page was drawn from. The page asks for them to
      be checked again when it opens. Null when it links none. */
  rulebooks?: { ids: string[]; version: string } | null;
  /** True when the platform has been asked for this tournament's rules (so
      an empty Rules tab means its rules fields are empty, not that nobody
      looked). Never true for FACEIT, whose keyed API has no rules to ask
      for. */
  rulesAsked?: boolean;
  /** More of what the provider's page says, for the Details panel. Every one
      is null when the provider gave nothing: an unknown fee is never "free". */
  facts?: {
    /** true online, false in person, null not said. */
    online: boolean | null;
    /** The venue as the page shows it: its name, then its address. */
    venue: string | null;
    /** The same two apart, each as the provider wrote it, for the Event
        markup (lib/seo.ts), which names a place and gives its address. */
    venueName?: string | null;
    venueAddress?: string | null;
    /** The entry fees the provider states above 0, lowest and highest (a
        start.gg tournament charges per event). A 0 is left out: it says
        nothing on start.gg or LeagueOS (`zeroFeeUnstated`). */
    fee: { min: number; max: number; currency: string | null } | null;
    /** A fee is stated for some of the events and not for the rest (a
        start.gg 0 or no fee beside a paid event): the page adds that the
        other events' cost is not listed, so one event's price is not read as
        every event's. */
    feeOtherEventsNotListed: boolean;
    /** The platform states no fee above 0, on a platform that stores a fee
        (start.gg, LeagueOS): the page says "Cost not listed", never "Free".
        FACEIT stores no fee and keeps its own "Check on FACEIT" lines. */
    costNotListed: boolean;
    /** Players a side, as the events state it. */
    teamSize: { min: number; max: number } | null;
    /** The most entrants accepted. */
    entrantCap: number | null;
    registrationOpensAt: Date | null;
    checkinStartsAt: Date | null;
    /** The payout by place each event states, in the provider's own unit.
        `amount` is null where it gives only the share of the pot. */
    prizes: { event: string | null; places: { placement: number; amount: number | null; percent: number | null; unit: string | null }[] }[];
  };
  /** `SITE_ONLY` when the provider shows this tournament's forfeits on its
      website and its API does not return them, so no match here carries a
      forfeit flag and none may be read as "no forfeits". Null = forfeits come
      with the matches. */
  forfeits?: string | null;
  /** When the scraper last read this tournament COMPLETELY and wrote it. Null
      when it never has under that bookkeeping (an upload-sweep row, or one
      from before scraper migration 0019), or when cen-sql has no such column
      yet. */
  refreshedAt?: Date | null;
  events: {
    phases?: { id: string; name: string | null; bracketType: string | null }[];
    id: string;
    name: string | null;
    state: string | null;
    numEntrants: number | null;
    standings: {
      entrantId?: string | null;
      entrantName: string;
      entrantLogoUrl: string | null;
      entrantSchool: ExternalSchool | null;
      isTeam: boolean;
      placement: number | null;
      /** Null when the provider published no record for this entrant. */
      record?: ExternalStandingRecord | null;
    }[];
    /** Bracket progression — the sets/matches, scheduled-soonest first. */
    matches: ExternalTournamentMatch[];
  }[];
};

/**
 * Upcoming public events for the schedule's All Matches calendar.
 *
 * Two layers, MERGED (not either/or): the granular scheduled matches from
 * `ext_matches`, PLUS a single start-date entry for every upcoming tournament
 * that has no dated upcoming match yet. Without the second layer, a future
 * tournament (its bracket not generated, or its match times not set) vanished
 * from the calendar entirely the moment any *other* tournament had matches —
 * which is why the Tournaments tab could list events the Schedule never showed.
 * A tournament with dated matches shows those; one without shows on its start
 * date, so nothing on the Tournaments tab is missing here.
 */
export const listUpcomingExternalScheduleEntries = cache(async function (): Promise<ScheduleEntry[]> {
  try {
    return await cachedPublicSchedule(buildUpcomingExternalScheduleEntries);
  } catch (error) {
    console.error("public schedule unavailable", error);
    return [];
  }
});

async function buildUpcomingExternalScheduleEntries(): Promise<ScheduleEntry[]> {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const staleCutoff = new Date(Date.now() - STALE_TOURNAMENT_MS);

  const matchEntries: ScheduleEntry[] = [];
  // Which tournament each match entry belongs to, to give it that
  // tournament's Commons page once the list is read below.
  const tournamentOfEntry = new Map<string, string>();
  // Tournaments that already have a match on the calendar — they don't also get a
  // start-date window entry (that would double them).
  const tournamentsWithMatch = new Set<string>();

  const db = getCenDb();
  if (db) {
    const rows = await db
      .select({
        id: extMatches.id,
        state: extMatches.state,
        scheduledAt: extMatches.scheduledAt,
        round: extMatches.round,
        entrant1Name: extMatches.entrant1Name,
        entrant2Name: extMatches.entrant2Name,
        matchUrl: extMatches.url,
        eventName: extEvents.name,
        source: extTournaments.source,
        tournamentId: extTournaments.id,
        tournamentName: extTournaments.name,
        tournamentStartAt: extTournaments.startAt,
        tournamentUrl: extTournaments.url,
      })
      .from(extMatches)
      .innerJoin(extEvents, eq(extEvents.id, extMatches.eventId))
      .innerJoin(
        extTournaments,
        eq(extTournaments.id, extEvents.tournamentId),
      )
      .where(
        and(
          or(
            isNull(extMatches.scheduledAt),
            gte(extMatches.scheduledAt, today),
          ),
          or(
            gte(extTournaments.endAt, today),
            and(
              isNull(extTournaments.endAt),
              or(
                gte(extTournaments.startAt, staleCutoff),
                and(
                  isNull(extTournaments.startAt),
                  gte(extTournaments.updatedAt, staleCutoff),
                ),
              ),
            ),
          ),
        ),
      )
      .orderBy(
        sql`${extMatches.scheduledAt} is null`,
        asc(extMatches.scheduledAt),
      )
      .limit(1000);

    for (const row of rows) {
      // Schedule providers only. Discord-sourced tournaments used to be let
      // through here explicitly; they are now Series-tab only, so they fall
      // out with every other non-schedule source.
      if (!isScheduleProvider(row.source)) continue;
      const state = externalMatchStatus(row.state);
      if (state === "finished" || state === "cancelled") continue;
      const matchup = [row.entrant1Name, row.entrant2Name]
        .filter(Boolean)
        .join(" vs ");
      const matchTime = row.scheduledAt?.getTime() ?? null;
      // Every match lands on the calendar: on its own time when it has one,
      // otherwise on its tournament's start day (a bracket set with no
      // scheduled time). `scheduledAt` still displays "Time TBD" for the
      // latter — only the calendar POSITION falls back.
      const dayAt = matchTime ?? row.tournamentStartAt?.getTime() ?? null;
      matchEntries.push({
        id: `public:${row.id}`,
        provider: row.source,
        title: matchup || row.tournamentName,
        opponent: null,
        round: [row.tournamentName, row.eventName, row.round]
          .filter(Boolean)
          .join(" · "),
        status: state,
        scheduledAt: matchTime,
        dayAt,
        url: outboundLink(row.matchUrl) ?? outboundLink(row.tournamentUrl),
        href: null,
        // Collapse every match of one tournament into a single calendar chip
        // (a bracket day otherwise floods the cell); the popup expands them.
        groupKey: `${row.source}:${row.tournamentName}`,
        groupTitle: row.tournamentName,
      });
      tournamentOfEntry.set(`public:${row.id}`, row.tournamentId);
      tournamentsWithMatch.add(row.tournamentId);
    }
  }

  // Start-date entry ONLY for upcoming tournaments that have no match at all yet
  // (bracket not generated / not scraped), so the calendar still mirrors the
  // Tournaments tab. Tournaments with matches show those matches instead.
  const tournaments = await listExternalTournaments(true);
  // Every entry also carries its tournament's own page on the Commons, at the
  // address that page calls canonical. The provider's link stays as `url`.
  // Only for a tournament the list shows: a match of one kept off the list
  // (an organizer's history tile) keeps just its provider link.
  const pageOf = new Map(
    tournaments.map((t) => [t.id, canonicalTournamentPath(t.id, t.name, t.game)]),
  );
  for (const entry of matchEntries) {
    entry.tournamentHref = pageOf.get(tournamentOfEntry.get(entry.id) ?? "") ?? null;
  }
  const windowEntries = tournaments.flatMap((tournament): ScheduleEntry[] => {
    // Same rule as the match layer above: no Discord on the calendar.
    if (!isScheduleProvider(tournament.source)) return [];
    // Finished or called off: nothing left to put on the calendar.
    if (tournament.status === "completed" || tournament.status === "cancelled") return [];
    if (tournamentsWithMatch.has(tournament.id)) return [];
    const start = tournament.firstMatchAt ?? tournament.startAt;
    if (!start || start.getTime() < today.getTime()) return [];
    return [
      {
        id: `public:${tournament.id}`,
        provider: tournament.source,
        title: tournament.name,
        opponent: null,
        round: tournament.game,
        status: tournament.status === "active" ? "live" : "scheduled",
        scheduledAt: start.getTime(),
        dayAt: start.getTime(),
        url: tournament.url,
        href: null,
        tournamentHref: pageOf.get(tournament.id) ?? null,
        groupKey: `${tournament.source}:${tournament.name}`,
        groupTitle: tournament.name,
      },
    ];
  });

  // A cancelled tournament's matches are off too, whatever each still says.
  const cancelled = new Set(tournaments.filter((t) => t.status === "cancelled").map((t) => t.id));
  const matches = matchEntries.filter((entry) => !cancelled.has(tournamentOfEntry.get(entry.id) ?? ""));
  return [...matches, ...windowEntries].sort(
    (a, b) =>
      (a.dayAt ?? a.scheduledAt ?? Infinity) -
      (b.dayAt ?? b.scheduledAt ?? Infinity),
  );
}

function externalMatchStatus(state: string | null): ScheduleEntry["status"] {
  switch (state?.trim().toLowerCase()) {
    case "cancelled":
    case "canceled":
      return "cancelled";
    case "complete":
    case "completed":
    case "finished":
    case "3": // start.gg SetState.COMPLETED
      return "finished";
    case "active":
    case "ongoing":
    case "ready":
    case "2": // start.gg SetState.ACTIVE
      return "live";
    default:
      return "scheduled";
  }
}

/** Coerce a projection value that *should* be a number to one, or null. D1
    columns are dynamically typed and the projection can be (re)loaded by tools
    other than the scraper — a CSV/export round-trip can leave a numeric column
    holding a string, or even the column NAME from a header row. Reading those
    verbatim leaked "entrant_1_score" into the bracket and broke round grouping
    (`Math.abs("round_order")` → NaN), so every numeric field is funneled through
    here: real ints pass, numeric strings parse, anything else becomes null. */
function toNum(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  return /^https?:\/\//i.test(url) ? url : null;
}

function schoolIdentity(
  nameValue: unknown,
  domainValue: unknown,
): ExternalSchool | null {
  if (typeof nameValue !== "string" || typeof domainValue !== "string") {
    return null;
  }
  const name = nameValue.trim();
  const domain = domainValue.trim().toLowerCase();
  if (!name || !/^[a-z0-9.-]+$/i.test(domain)) return null;
  return { name, domain };
}

/** Parse an `about_layout` column into `AboutRow[]`, tolerating null/junk. Each
    row keeps only well-formed content widgets whose addresses are not blocked
    (lib/outbound-links.ts): a picture or video on a blocked site is dropped,
    and so is a picture's click-through link to one. Empty columns/rows are
    dropped. Returns [] on anything malformed. */
function parseAboutLayout(value: unknown): AboutRow[] {
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    const rows: AboutRow[] = [];
    for (const row of parsed) {
      const rawColumns = Array.isArray(row?.columns) ? row.columns : [];
      const columns: AboutWidget[][] = [];
      for (const rawCell of rawColumns) {
        if (!Array.isArray(rawCell)) continue;
        const cell: AboutWidget[] = [];
        for (const w of rawCell) {
          const own = typeof w?.title === "string" && w.title.trim() ? { title: w.title.trim() as string } : {};
          if (w?.type === "md" && typeof w.content === "string" && w.content) {
            cell.push({ type: "md", content: w.content, ...own });
          } else if (w?.type === "img" && typeof w.url === "string") {
            const url = outboundImage(w.url);
            if (!url) continue;
            cell.push({
              type: "img",
              url,
              caption: typeof w.caption === "string" ? w.caption : null,
              link: typeof w.link === "string" ? outboundLink(w.link) : null,
              ...own,
            });
          } else if (w?.type === "vid" && typeof w.url === "string") {
            const url = outboundLink(w.url);
            if (url) cell.push({ type: "vid", url, ...own });
          }
        }
        if (cell.length) columns.push(cell);
      }
      const title =
        typeof row?.title === "string" && row.title.trim()
          ? row.title.trim()
          : null;
      const titleFrom = row?.titleFrom === "row" || row?.titleFrom === "box" ? (row.titleFrom as "row" | "box") : null;
      if (columns.length) rows.push(titleFrom && title ? { title, titleFrom, columns } : { title, columns });
    }
    return rows;
  } catch {
    return [];
  }
}

/** Parse a `links_json` column into `{label,url}[]`, tolerating null/junk (D1 is
    dynamically typed and the projection can be reloaded by other tools). Only
    entries with a label and an address that may be linked survive
    (lib/outbound-links.ts): an organizer's "website" can be anything they
    typed, so a blocked one is dropped and an unlisted one carries the
    warning when it is clicked. */
function parseLinkList(value: unknown): { label: string; url: string }[] {
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry): { label: string; url: string }[] => {
      const label = typeof entry?.label === "string" ? entry.label.trim() : "";
      const url = typeof entry?.url === "string" ? entry.url.trim() : "";
      if (!label || !outboundLink(url)) return [];
      return [{ label, url }];
    });
  } catch {
    return [];
  }
}

/** Parse an `images_json` column into `{url,caption}[]`, tolerating null/junk;
    only entries with a safe http(s) image URL survive. */
function parseImageList(value: unknown): { url: string; caption: string | null }[] {
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry): { url: string; caption: string | null }[] => {
      const url = typeof entry?.url === "string" ? entry.url.trim() : "";
      if (!outboundImage(url)) return [];
      const caption =
        typeof entry?.caption === "string" && entry.caption.trim()
          ? entry.caption.trim()
          : null;
      return [{ url, caption }];
    });
  } catch {
    return [];
  }
}

/** Natural order for start.gg set identifiers ("A".."Z".."AA".."AB"): shorter
    first, then lexical, so "B" sorts before "AA". */
function compareOrderKeys(a: string | null, b: string | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a.length !== b.length) return a.length - b.length;
  return a.localeCompare(b);
}

/** Deterministic bracket order: column (|roundOrder|), then top-to-bottom
    position (orderKey), then scheduled time and id as tie-breakers. */
function compareMatches(
  a: ExternalTournamentMatch,
  b: ExternalTournamentMatch,
): number {
  const ao = a.roundOrder == null ? Infinity : Math.abs(a.roundOrder);
  const bo = b.roundOrder == null ? Infinity : Math.abs(b.roundOrder);
  if (ao !== bo) return ao - bo;
  const byKey = compareOrderKeys(a.orderKey, b.orderKey);
  if (byKey !== 0) return byKey;
  const at = a.scheduledAt?.getTime() ?? Infinity;
  const bt = b.scheduledAt?.getTime() ?? Infinity;
  if (at !== bt) return at - bt;
  return a.id.localeCompare(b.id);
}

/** A copy of a table's columns without the named ones. */
function withoutColumns<T extends Record<string, unknown>, K extends keyof T>(
  columns: T,
  ...names: K[]
): Omit<T, K> {
  const rest: Record<string, unknown> = { ...columns };
  for (const name of names) delete rest[name as string];
  return rest as Omit<T, K>;
}

// The columns scraper migration 0019 added: refresh bookkeeping, forfeit and
// loser-feed flags, and the standings record. `select()` names every column in
// the Drizzle schema, and the Commons can be deployed before the scraper has
// migrated cen-sql. What a database does with a name it lacks differs:
//
// - D1 (checked on production and on local workerd, 2026-12) accepts it.
//   Drizzle double-quotes identifiers, and SQLite reads a double-quoted name
//   that is no column as a STRING: the query succeeds and every row carries
//   the column's own name ("forfeit", "wins", "refreshed_at") as its value.
//   That is why each of these columns goes through `toNum` / `toBits` /
//   the date check below before it is believed: text is "unknown", never a
//   flag or a count.
// - A SQLite with that leniency off (node:sqlite in the tests; D1, should it
//   ever tighten) fails with "no such column", and the whole tournament would
//   read as unavailable. These are the same selections without the new
//   columns, for the second attempt in `readTournamentSnapshot`.
const PRE_0019_TOURNAMENT_COLUMNS = withoutColumns(
  getTableColumns(extTournaments),
  "refreshedAt",
  "refreshAttemptedAt",
  // Scraper migration 0020: the same rule, so the same fallback selection.
  "entryRequirement",
  "forfeits",
  "organizerId",
  "isOnline",
  "venueName",
  "venueAddress",
  "addrState",
  "registrationOpensAt",
  "checkinStartsAt",
  "entrantCap",
  "entryFee",
  "currency",
  "rules",
  "listedOnly",
  "tournamentId",
);
const PRE_0019_EVENT_COLUMNS = withoutColumns(
  getTableColumns(extEvents),
  "entryFee",
  "teamSizeMin",
  "teamSizeMax",
  "prizes",
  "rules",
  "details",
);
const PRE_0019_MATCH_COLUMNS = withoutColumns(
  getTableColumns(extMatches),
  "entrant1Id",
  "entrant2Id",
  "forfeit",
  "prereqLosers",
);
const PRE_0019_STANDING_COLUMNS = withoutColumns(
  getTableColumns(extStandings),
  "entrantId",
  "wins",
  "losses",
  "draws",
  "gameWins",
  "gameLosses",
  "forfeits",
  "forfeitWins",
  "noShows",
  "byes",
);

type TournamentRow = typeof extTournaments.$inferSelect;
type MatchRow = typeof extMatches.$inferSelect;
type StandingRow = typeof extStandings.$inferSelect;
/** A row whose 0019 columns may be missing (read from an older cen-sql). */
type Pre0019<Row, Added extends keyof Row> = Omit<Row, Added> &
  Partial<Pick<Row, Added>>;

type TournamentSnapshot = {
  tournaments: Pre0019<
    TournamentRow,
    "refreshedAt" | "refreshAttemptedAt" | "entryRequirement" | "forfeits" | "organizerId" | "isOnline" | "venueName" | "venueAddress" | "addrState" | "registrationOpensAt" | "checkinStartsAt" | "entrantCap" | "entryFee" | "currency" | "rules" | "listedOnly" | "tournamentId"
  >[];
  events: Pre0019<typeof extEvents.$inferSelect, "entryFee" | "teamSizeMin" | "teamSizeMax" | "prizes" | "rules" | "details">[];
  standings: Pre0019<
    StandingRow,
    | "entrantId"
    | "wins"
    | "losses"
    | "draws"
    | "gameWins"
    | "gameLosses"
    | "forfeits"
    | "forfeitWins"
    | "noShows"
    | "byes"
  >[];
  matches: Pre0019<MatchRow, "entrant1Id" | "entrant2Id" | "forfeit" | "prereqLosers">[];
};

/**
 * The tournament and all its children in ONE db.batch, so the branded view
 * always renders a single consistent snapshot — even if the scraper rewrites
 * this tournament (an atomic replaceTournament batch) between the reads.
 * Children are keyed off a tournament-id subquery rather than an eventIds
 * `IN (...)` list, which also keeps this off D1's bind limit.
 *
 * `current` reads every column; without it, the columns from before scraper
 * migration 0019 only. Two whole batches rather than one batch plus a separate
 * read of the new columns: a second read could come from a different scrape
 * than the first, and pair a new forfeit flag with an old score.
 */
async function readTournamentSnapshot(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  id: string,
  current: boolean,
): Promise<TournamentSnapshot> {
  const childEventIds = db
    .select({ id: extEvents.id })
    .from(extEvents)
    .where(eq(extEvents.tournamentId, id));
  const eventsQuery = db
    .select()
    .from(extEvents)
    .where(eq(extEvents.tournamentId, id));
  if (current) {
    const [tournaments, events, standings, matches] = await db.batch([
      db
        .select()
        .from(extTournaments)
        .where(eq(extTournaments.id, id))
        .limit(1),
      eventsQuery,
      db
        .select()
        .from(extStandings)
        .where(inArray(extStandings.eventId, childEventIds)),
      db
        .select()
        .from(extMatches)
        .where(inArray(extMatches.eventId, childEventIds)),
    ]);
    return { tournaments, events, standings, matches };
  }
  const [tournaments, events, standings, matches] = await db.batch([
    db
      .select(PRE_0019_TOURNAMENT_COLUMNS)
      .from(extTournaments)
      .where(eq(extTournaments.id, id))
      .limit(1),
    db.select(PRE_0019_EVENT_COLUMNS).from(extEvents).where(eq(extEvents.tournamentId, id)),
    db
      .select(PRE_0019_STANDING_COLUMNS)
      .from(extStandings)
      .where(inArray(extStandings.eventId, childEventIds)),
    db
      .select(PRE_0019_MATCH_COLUMNS)
      .from(extMatches)
      .where(inArray(extMatches.eventId, childEventIds)),
  ]);
  return { tournaments, events, standings, matches };
}

/** The standings record columns as one object, or null when none is set. */
function standingRecord(
  row: TournamentSnapshot["standings"][number],
): ExternalStandingRecord | null {
  const record: ExternalStandingRecord = {
    wins: toNum(row.wins),
    losses: toNum(row.losses),
    draws: toNum(row.draws),
    gameWins: toNum(row.gameWins),
    gameLosses: toNum(row.gameLosses),
    forfeits: toNum(row.forfeits),
    forfeitWins: toNum(row.forfeitWins),
    noShows: toNum(row.noShows),
    byes: toNum(row.byes),
  };
  return Object.values(record).some((value) => value != null) ? record : null;
}

/** A bitmask column (`forfeit`, `prereq_losers`): its two low bits, or null. */
/**
 * A text column the scraper added after this mirror first read the table. On a
 * cen-sql that does not have it yet, D1 answers the column's own name as the
 * value (see PRE_0019_TOURNAMENT_COLUMNS), so that exact text is "no such
 * column", not a value; so is anything that is not text.
 */
function addedText(value: unknown, column: string): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text !== column ? text : null;
}

/**
 * One set of rules on a tournament's Rules tab, and whose it is: the
 * tournament's own text, one event's, one event's match rules, or a rulebook
 * the tournament points at, or a document its page links to (`document`).
 * `title` is the event's or the rulebook's own
 * name (null for the tournament's own, and where the provider gave none).
 */
export type RuleSection = {
  kind: "tournament" | "event" | "match" | "rulebook" | "page" | "document";
  title: string | null;
  text: string;
  /** Set when `text` is a linked document's (lib/rulebooks/): where the
      document is, how many of its pictures are not here, and, only when the
      last check could not read it, when the text last matched it. */
  document?: { url: string; pictures: number; lastMatched: number | null };
  /** For `page`: the rules the organizer wrote on the tournament's own page
      and the pictures captioned as rules there, each under its heading.
      `text` is then the headings and texts together (for search). */
  parts?: RulePart[];
};

/** One passage of typed rules, or one captioned rules picture, from the
    tournament's own page. */
export type RulePart = {
  heading: string | null;
  /** The passage as the organizer wrote it (markdown). */
  text?: string;
  pictures: { url: string; link: string | null }[];
};

/** A link the tournament's page gives to its rules. `kind` says what is at
    the other end: a Google Doc, a PDF, a Drive file or another page. */
export type RuleLink = { url: string; label: string; kind: "gdoc" | "pdf" | "drive" | "page" };

/** Heading marks inside a list item or a quote ("- ### Battlefield"): the
    renderer has no headings there, so the marks would show as typed. */
const NESTED_HEADING_MARKS = /^([ \t]*(?:>[ \t]*)*(?:(?:[-*+•]|\d+[.)])[ \t]+)?)(?<=[>\-*+•.)][ \t]*)#{1,6}[ \t]+(?=\S)/gm;

/** A picture written inside a passage, linked or not. */
const INLINE_PICTURE = /\[?!\[[^\]]*\]\([^)]*\)(?:\]\([^)]*\))?|<img\b[^>]*>/gi;

/**
 * The typed rules, rules links and rules pictures an organizer put on the
 * tournament's own page (start.gg's Details page, a FACEIT or LeagueOS
 * description), beside what the platform's rules fields hold: read from the
 * stored page text by `rulesFromAbout` (text) and `ruleLinksFromAbout`
 * (links and pictures), with no request to anyone. Text and pictures become
 * one `page` section, each under its own heading; links come back apart, for
 * cards.
 *
 * - Typed rules are shown only from a section the organizer titled as rules,
 *   and that section is copied whole, with what follows it in the same box.
 * - Typed rules the platform's rules fields already hold are left out.
 * - A picture is shown only when its own caption names rules, whatever
 *   heading it sits under.
 *
 * - A link the platform's rules field already is (a rules field that is only
 *   that address) is left out.
 * - Every picture and link has been through the outbound rules: a blocked
 *   address is dropped, here as everywhere.
 * - Worked out when the page is drawn, from the About text the scraper
 *   refreshes, so an organizer's edit shows on the next read and nothing
 *   here can go stale by itself.
 */
export function pageRules(
  layout: readonly AboutRow[],
  description: string | null,
  platform: readonly RuleSection[],
): { sections: RuleSection[]; links: RuleLink[] } {
  const found = ruleLinksFromAbout(layout, description);
  const heldAddresses = new Set(platform.filter((section) => /^https?:\/\/\S+$/.test(section.text.trim())).map((section) => documentAddress(section.text.trim())));
  const shown = platform.map((section) => plainWords(section.text));
  const parts: RulePart[] = [];
  const partOf = new Map<string, RulePart>();
  for (const passage of rulesFromAbout(layout, description).sections) {
    // Only what the organizer titled as rules (lib/rules-from-about.ts).
    if (!passage.titled) continue;
    // Pictures inside the passage follow the same rule as the rest: only a
    // captioned one is shown, under the passage and once.
    const text = passage.text.replace(INLINE_PICTURE, "").replace(NESTED_HEADING_MARKS, "$1").replace(/\n{3,}/g, "\n\n").trim();
    const words = plainWords(text);
    if (!words || shown.some((held) => held.includes(words))) continue;
    const part: RulePart = { heading: passage.heading || null, text, pictures: [] };
    parts.push(part);
    for (const picture of found.pictures) if (passage.text.includes(picture.url)) partOf.set(picture.url, part);
    for (const picture of passage.pictures) partOf.set(picture.url, part);
  }
  for (const picture of found.pictures) {
    const url = outboundImage(picture.url);
    if (!url) continue;
    const part = partOf.get(picture.url);
    if (part) part.pictures.push({ url, link: picture.link ? outboundLink(picture.link) : null });
    else parts.push({ heading: picture.label || null, pictures: [{ url, link: picture.link ? outboundLink(picture.link) : null }] });
  }
  const links: RuleLink[] = [];
  for (const link of found.links) {
    const url = outboundLink(link.url);
    if (!url || heldAddresses.has(documentAddress(url))) continue;
    links.push({ url, label: link.label, kind: link.kind });
  }
  const sections: RuleSection[] = parts.length
    ? [{ kind: "page", title: null, text: parts.flatMap((part) => [part.heading, part.text]).filter(Boolean).join("\n\n"), parts }]
    : [];
  return { sections, links };
}

/**
 * The rules a tournament's page shows: the tournament's own rules text, then
 * each event's own, then each event's match rules (start.gg lets an organizer
 * write rules on the tournament, on each event, and for an event's matches;
 * many paste one text into two or all three). A text that has been shown is
 * not shown again under another name.
 */
export function tournamentRules(
  own: string | null,
  events: { name: string | null; rules: string | null; matchRules?: string | null }[],
): RuleSection[] {
  const out: RuleSection[] = [];
  const seen = new Set<string>();
  const add = (kind: RuleSection["kind"], title: string | null, text: string | null | undefined) => {
    const body = text?.trim();
    if (!body || seen.has(body)) return;
    seen.add(body);
    out.push({ kind, title: title?.trim() || null, text: body });
  };
  add("tournament", null, own);
  for (const event of events) add("event", event.name, event.rules);
  for (const event of events) add("match", event.name, event.matchRules);
  return out;
}

/**
 * Whether the platform was asked for this tournament's rules. start.gg and
 * LeagueOS hand over their rules fields in the same read that stores the
 * platform's record of the tournament (`details_json`), so a row with that
 * record has been asked; a row without it has only ever been listed. Asked
 * and empty is still NOT "none posted": the organizer may have written the
 * rules out on the page, which this site does not read as rules. FACEIT's
 * keyed API has no rules text at all (2026-12-25), so FACEIT is never
 * "asked" and its tab keeps saying "Check on FACEIT".
 */
export function rulesWereAsked(source: string, detailsStored: boolean): boolean {
  return detailsStored && (source === "startgg" || source === "leagueos");
}

/** An event's match rules: start.gg's `matchRulesMarkdown`, which the scraper
    keeps in the event's `details_json`. Null for anything else, including a
    cen-sql without the column (D1 then answers the column's own name). */
export function eventMatchRules(details: unknown): string | null {
  const json = addedText(details, "details_json");
  if (!json || json[0] !== "{") return null;
  try {
    const value = (JSON.parse(json) as { matchRulesMarkdown?: unknown }).matchRulesMarkdown;
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

/** The id of the FACEIT rules document a championship uses. Its own read, for
    FACEIT only; null when the record does not say. */
async function faceitRulesId(db: NonNullable<ReturnType<typeof getCenDb>>, id: string): Promise<unknown> {
  try {
    const [row] = await db.select({ rulesId: detail("rules_id") }).from(extTournaments).where(eq(extTournaments.id, id)).limit(1);
    return row?.rulesId ?? null;
  } catch {
    return null;
  }
}

/** A tournament's rules from the platform's fields, as Rules tab sections. */
function platformRulesOf(
  own: unknown,
  events: readonly { name: string | null; rules?: unknown; details?: unknown }[],
  rulebooks: readonly RuleSection[],
): RuleSection[] {
  return [
    ...tournamentRules(
      addedText(own, "rules"),
      events.map((e) => ({ name: e.name, rules: addedText(e.rules, "rules"), matchRules: eventMatchRules(e.details) })),
    ),
    ...rulebooks,
  ];
}

/**
 * The rules documents one stored tournament links to, for the check that runs
 * when its page opens. Only the columns that can hold a link are read, not
 * the bracket. Empty for a tournament that is not stored, so the check can
 * only ever be pointed at documents a tournament already names.
 */
export async function tournamentRuleDocuments(id: string): Promise<RuleDocument[]> {
  const db = getCenDb();
  if (!db) return [];
  try {
    const [[t], events, rulebooks] = await Promise.all([
      db
        .select({ source: extTournaments.source, url: extTournaments.url, rules: extTournaments.rules, description: extTournaments.description, aboutLayout: extTournaments.aboutLayout })
        .from(extTournaments)
        .where(eq(extTournaments.id, id))
        .limit(1),
      db.select({ name: extEvents.name, rules: extEvents.rules, details: extEvents.details }).from(extEvents).where(eq(extEvents.tournamentId, id)),
      tournamentRulebooks(db, id),
    ]);
    if (!t) return [];
    const platform = platformRulesOf(t.rules, events, rulebooks);
    const layout = parseAboutLayout(t.aboutLayout);
    const page = pageRules(layout, layout.length ? null : t.description, platform);
    return ruleDocuments(platform, page.links, t.source === "faceit" ? { rulesId: await faceitRulesId(db, id), url: outboundLink(t.url) } : null);
  } catch (error) {
    console.error("tournamentRuleDocuments failed:", error);
    return [];
  }
}

/** A stored instant in milliseconds as a date, or null for anything else. */
function toDate(value: unknown): Date | null {
  const ms = toNum(value);
  return ms != null && ms > 0 ? new Date(ms) : null;
}

/**
 * The page facts scraper migration 0020 stores, each through the coercion a
 * new column needs (on a cen-sql without it, D1 answers the column's name).
 * A fee is only what the provider states above 0: its tournament fee, else
 * the fees of its events. A start.gg or LeagueOS 0 is not a stated fee
 * (`zeroFeeUnstated`). Where the platform states none, the page says "Cost
 * not listed" (`costNotListed`).
 */
function tournamentFacts(
  t: TournamentSnapshot["tournaments"][number],
  events: TournamentSnapshot["events"],
): NonNullable<ExternalTournamentDetail["facts"]> {
  const online = toNum(t.isOnline);
  const stored = [toNum(t.entryFee), ...events.map((event) => toNum(event.entryFee))].filter(
    (fee): fee is number => fee != null && fee >= 0,
  );
  const fees = zeroFeeUnstated(t.source) ? stored.filter((fee) => fee > 0) : stored;
  const sizes = events.flatMap((event) => {
    const min = toNum(event.teamSizeMin), max = toNum(event.teamSizeMax);
    const low = min ?? max, high = max ?? min;
    return low != null && high != null && low > 0 ? [{ min: low, max: high }] : [];
  });
  const cap = toNum(t.entrantCap);
  const venueName = addedText(t.venueName, "venue_name");
  const venueAddress = addedText(t.venueAddress, "venue_address");
  return {
    online: online === 1 ? true : online === 0 ? false : null,
    venue: [venueName, venueAddress].filter(Boolean).join(", ") || null,
    venueName,
    venueAddress,
    fee: fees.length ? { min: Math.min(...fees), max: Math.max(...fees), currency: addedText(t.currency, "currency") } : null,
    // A fee for the whole tournament covers every event; otherwise each
    // event must state its own.
    feeOtherEventsNotListed:
      fees.length > 0 && zeroFeeUnstated(t.source) && !((toNum(t.entryFee) ?? 0) > 0) && events.some((event) => !((toNum(event.entryFee) ?? 0) > 0)),
    costNotListed: fees.length === 0 && zeroFeeUnstated(t.source),
    teamSize: sizes.length ? { min: Math.min(...sizes.map((s) => s.min)), max: Math.max(...sizes.map((s) => s.max)) } : null,
    entrantCap: cap != null && cap > 0 ? cap : null,
    registrationOpensAt: toDate(t.registrationOpensAt),
    checkinStartsAt: toDate(t.checkinStartsAt),
    prizes: events.flatMap((event) => {
      const places = parsePrizes(addedText(event.prizes, "prizes_json"));
      return places.length ? [{ event: event.name?.trim() || null, places }] : [];
    }),
  };
}

/** `prizes_json`, defensively: only a place with a real position and either
    an amount or a share survives. */
function parsePrizes(raw: string | null): NonNullable<ExternalTournamentDetail["facts"]>["prizes"][number]["places"] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .flatMap((entry) => {
        const row = entry as { placement?: unknown; amount?: unknown; percent?: unknown; unit?: unknown };
        const placement = toNum(row?.placement), amount = toNum(row?.amount), percent = toNum(row?.percent);
        if (placement == null || placement < 1 || (amount == null && percent == null)) return [];
        return [{ placement, amount, percent, unit: typeof row.unit === "string" && row.unit.trim() ? row.unit.trim() : null }];
      })
      .sort((a, b) => a.placement - b.placement)
      .slice(0, 16);
  } catch {
    return [];
  }
}

function toBits(value: unknown): number | null {
  const n = toNum(value);
  return n == null || !Number.isInteger(n) || n < 0 ? null : n & 3;
}

/**
 * One external tournament with its events and final standings — the data the
 * branded external tournament view renders (results, not a live bracket, since
 * that's all the scraper collects). Null when absent or unavailable.
 *
 * React-`cache`d per request: the tournament page's `generateMetadata` and the
 * page body both read it, and that must stay ONE cen-sql batch. The key is the
 * decoded id string, so callers must decode the route param identically.
 */
/**
 * The league one tournament belongs to, for the tournament page's link back
 * to it.
 *
 * - A LeagueOS tournament's league is in its own id (the league's site).
 * - A start.gg or FACEIT tournament's is the one the scraper STORED for it
 *   (cen-sql `league_tournaments`, its migration 0021): a shown league or
 *   series, linked at Corroborated or better. Until those tables exist the
 *   read fails and there is no row, exactly as before.
 *
 * start.gg's own League records (`ext_leagues`) are still not read here or
 * anywhere in the Commons, on purpose. Most of them are circuits: lists of
 * other organizers' events (SWT Ultimate 2022 lists 968 tournaments from many
 * organizers), so treating one as "the tournament's league" would pull a
 * FragFest out of FragFest. The scraper's matching is what tells a circuit
 * from a league, and a circuit is never a tournament's league.
 *
 * One tournament is not a league (owner, 2026-12-22): a LeagueOS league that
 * holds no other stored tournament is not linked, and the scraper shows a
 * league only once two of its tournaments are linked. Its own read, outside
 * the detail batch.
 */
/**
 * The organizer's page on this site, for a tournament's organizer bubble and
 * its "Organized by" line.
 *
 * The page is keyed on the organizer's ACCOUNT on the platform (the address
 * of its page there, the same key the list's organizer grouping uses:
 * `organizerIdentity`), never on its name, so two organizers with one name
 * are two pages. On LeagueOS the organizer is the league, so the link is the
 * league's page. With no account stored there is no page to link.
 */
export function organizerPagePath(
  source: string,
  organizerUrl: string | null,
  leagueProfileId: string | null,
): string | null {
  if (source === "leagueos") return leagueProfileId ? profilePath(leagueProfileId) : null;
  const identity = organizerIdentity({ source, organizerUrl } as Parameters<typeof organizerIdentity>[0]);
  return identity ? profilePath(discoveryId("organization", identity)) : null;
}

/** The rulebooks a tournament points at (a LeagueOS season's rulebook), as
    Rules tab sections titled with the rulebook's own name. Its own read:
    none on a cen-sql without the scraper's migration 0033. */
async function tournamentRulebooks(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  tournamentId: string,
): Promise<RuleSection[]> {
  try {
    const rows = await db
      .select({ name: extRulebooks.name, body: extRulebooks.body })
      .from(extTournamentRulebooks)
      .innerJoin(extRulebooks, eq(extRulebooks.id, extTournamentRulebooks.rulebookId))
      .where(eq(extTournamentRulebooks.tournamentId, tournamentId));
    return rows.flatMap((row) => {
      const text = typeof row.body === "string" ? row.body.trim() : "";
      return text ? [{ kind: "rulebook" as const, title: typeof row.name === "string" && row.name.trim() ? row.name.trim() : null, text }] : [];
    });
  } catch {
    // Expected until the scraper's migration 0033 is applied.
    return [];
  }
}

async function tournamentLeague(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  t: { id: string; source: string; sourceTournamentId: string; organizer: string | null },
): Promise<{ profileId: string; name: string } | null> {
  if (t.source !== "leagueos") return storedTournamentLeague(db, t);
  const parent = leagueosParent({
    source: t.source,
    sourceTournamentId: t.sourceTournamentId,
  });
  // On LeagueOS the organizer is the league, so its name is the league's.
  // With none stored there is no name to link, and none is made up.
  const name = t.organizer?.trim();
  if (!parent || !name) return null;
  try {
    // The league's id is the part of the tournament's before the colon. A
    // range, not LIKE: SQLite answers a range from the index.
    const prefix = `${t.sourceTournamentId.split(":")[0]}:`;
    const [other] = await db
      .select({ id: extTournaments.id })
      .from(extTournaments)
      .where(
        and(
          eq(extTournaments.source, t.source),
          gte(extTournaments.sourceTournamentId, prefix),
          lt(extTournaments.sourceTournamentId, `${prefix.slice(0, -1)};`),
          ne(extTournaments.id, t.id),
        ),
      )
      .limit(1);
    return other ? { profileId: parent.id, name } : null;
  } catch {
    return null;
  }
}

/**
 * The banner's organizer bubble: the organizer account's own logo and how
 * much of the stored catalog is theirs. Its own read, outside the detail
 * batch, and it degrades to no logo and no counts.
 *
 * - The logo is the platform's upload on the organizer's profile
 *   (`ext_organizers.logo_url`), an https address or nothing. An organizer
 *   with none gets the name-only bubble; nothing stands in for a logo.
 * - The counts are of stored TOURNAMENTS (one that runs several games counts
 *   once) and their games, for the same organizer on the same platform: the
 *   LeagueOS league's site, else the organizer's own address, else its name.
 */
async function tournamentOrganizer(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  t: { source: string; sourceTournamentId: string; organizer: string | null; organizerUrl: string | null; organizerId?: unknown },
): Promise<ExternalTournamentDetail["organizerCard"]> {
  const name = t.organizer?.trim();
  if (!name) return null;
  try {
    const site = t.source === "leagueos" ? t.sourceTournamentId.split(":")[0] : null;
    const organizerId = site ?? addedText(t.organizerId, "organizer_id");
    let profile = organizerId
      ? await db.select({ id: extOrganizers.id, logoUrl: extOrganizers.logoUrl, number: extOrganizers.number }).from(extOrganizers).where(eq(extOrganizers.id, `${t.source}:${organizerId}`)).limit(1)
      : [];
    // A row not read since the scraper began storing the account id still
    // carries the address of the account's page: the same account, found by
    // its own address, never by name.
    const accountUrl = typeof t.organizerUrl === "string" ? t.organizerUrl.trim() : "";
    if (!profile.length && !site && accountUrl) {
      profile = await db.select({ id: extOrganizers.id, logoUrl: extOrganizers.logoUrl, number: extOrganizers.number }).from(extOrganizers).where(and(eq(extOrganizers.source, t.source), eq(extOrganizers.url, accountUrl))).limit(1);
    }
    const logo = profile[0]?.logoUrl;
    return {
      logoUrl: typeof logo === "string" && /^https:\/\//i.test(logo.trim()) ? logo.trim() : null,
      // The organizer the account belongs to (lib/organizers.ts): its number
      // is the page's address.
      number: profile[0] ? await organizerNumberOf(profile[0].id, profile[0].number) : null,
    };
  } catch {
    return { logoUrl: null, number: null };
  }
}

/** The stored league of a start.gg or FACEIT tournament, or null. Every value
    is checked against what it can really hold: on D1 a column the database
    lacks reads as its own name, not as an error. */
async function storedTournamentLeague(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  t: { source: string; sourceTournamentId: string },
): Promise<{ profileId: string; name: string } | null> {
  if (t.source !== "startgg" && t.source !== "faceit") return null;
  try {
    const [row] = await db
      .select({ id: leagues.id, name: leagues.name, tag: leagues.tag, status: leagues.status, mergedInto: leagues.mergedInto, flag: leagueTournaments.flag })
      .from(leagueTournaments)
      .innerJoin(leagues, eq(leagues.id, leagueTournaments.leagueId))
      .where(and(eq(leagueTournaments.source, t.source), eq(leagueTournaments.sourceTournamentId, t.sourceTournamentId)))
      .limit(1);
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    if (!row || !name || row.status !== "shown" || row.mergedInto != null) return null;
    if (row.tag !== "league" && row.tag !== "series") return null;
    if (row.flag !== "confirmed" && row.flag !== "corroborated") return null;
    return { profileId: storedLeagueProfileId(row.id), name };
  } catch {
    // Expected until the scraper's migration 0021 is applied.
    return null;
  }
}

export const getExternalTournament = cache(async function getExternalTournament(
  id: string,
): Promise<ExternalTournamentDetail | null> {
  const read = await readExternalTournament(id);
  return typeof read === "string" ? null : read;
});

/**
 * Where a start.gg tournament stored under its OLD id now lives, or null.
 *
 * Until the scraper gave start.gg rows one id per game
 * (`startgg:<id>:g<videogameId>`), a tournament was a single `startgg:<id>`
 * row. About 1,200 such rows were still stored in December 2026, each with an
 * indexed page at its old address. The scraper moves a row to its per-game id
 * whenever it next writes it (dropping the old row in the same batch), and the
 * refresh pass now reaches all of them, so without this every one of those
 * addresses would turn into a 404 as its tournament was refreshed.
 *
 * Only when the answer is unambiguous: exactly one row shares the provider's
 * tournament id. A tournament that now has several games' rows is not guessed
 * at. This is the same tournament at its new id, read from the same table,
 * not a stand-in for it; the page it renders names the new address as its
 * canonical, so a search engine follows the move.
 */
async function movedStartggId(
  db: NonNullable<ReturnType<typeof getCenDb>>,
  id: string,
): Promise<string | null> {
  const sourceTournamentId = /^startgg:([^:]+)$/.exec(id)?.[1];
  if (!sourceTournamentId) return null;
  const rows = await db
    .select({ id: extTournaments.id })
    .from(extTournaments)
    .where(
      and(
        eq(extTournaments.source, "startgg"),
        eq(extTournaments.sourceTournamentId, sourceTournamentId),
      ),
    )
    .limit(2);
  return rows.length === 1 && rows[0].id !== id ? rows[0].id : null;
}

/**
 * `getExternalTournament`, without folding its two kinds of nothing together:
 * `"missing"` is cen-sql answering that no such tournament exists,
 * `"unavailable"` is cen-sql not answering (no binding, a failed query). A
 * page renders the same "not found" for both, but only the first may ever
 * become a 404 status (lib/seo.ts `tournamentPageIsMissing`): answering a
 * crawler 404 for a real tournament during a database hiccup is how a page
 * gets dropped from the index.
 *
 * The same per-request `cache`, and `getExternalTournament` reads through it,
 * so calling both in one request is still one batch.
 */
export const readExternalTournament = cache(async function readExternalTournament(
  id: string,
): Promise<ExternalTournamentDetail | "missing" | "unavailable"> {
  const db = getCenDb();
  if (!db) return "unavailable";
  try {
    // Every column first. If that fails, one possible cause is a cen-sql
    // without the scraper's 0019 columns on a database strict about names (see
    // PRE_0019_TOURNAMENT_COLUMNS), so read again without them: the tournament
    // renders as it did before, minus the new facts. Any error gets the second
    // attempt, not only "no such column", because the message is the driver's
    // to word; a real outage fails both and is reported once, below.
    let snapshot: TournamentSnapshot;
    try {
      snapshot = await readTournamentSnapshot(db, id, true);
    } catch {
      snapshot = await readTournamentSnapshot(db, id, false);
    }
    const { events, standings, matches } = snapshot;
    const t = snapshot.tournaments[0];
    if (!t) {
      const moved = await movedStartggId(db, id);
      return moved ? readExternalTournament(moved) : "missing";
    }

    const byEvent = new Map<string, ExternalTournamentDetail["events"][number]["standings"]>();
    for (const s of standings) {
      const list = byEvent.get(s.eventId) ?? [];
      list.push({
        entrantId: addedText(s.entrantId, "entrant_id"),
        entrantName: s.entrantName,
        entrantLogoUrl: safeImageUrl(s.entrantLogoUrl),
        entrantSchool: schoolIdentity(
          s.entrantSchoolName,
          s.entrantSchoolDomain,
        ),
        isTeam: s.isTeam,
        placement: s.placement,
        record: standingRecord(s),
      });
      byEvent.set(s.eventId, list);
    }
    // Best placement first within each event.
    for (const list of byEvent.values()) {
      list.sort((a, b) => (a.placement ?? 9999) - (b.placement ?? 9999));
    }

    // The bracket/sets, grouped per event. Ordered by column (|roundOrder|) then
    // top-to-bottom bracket position (orderKey), so the branded view lays out
    // proper columns and can draw feed-forward connectors; scheduledAt/id break
    // ties for providers that give no ordering keys. D1 returns rows unordered,
    // so this base sort must be deterministic.
    const matchesByEvent = new Map<string, ExternalTournamentMatch[]>();
    for (const m of matches) {
      const list = matchesByEvent.get(m.eventId) ?? [];
      list.push({
        id: m.id,
        sourceMatchId: m.sourceMatchId,
        scheduledAt: m.scheduledAt,
        state: m.state,
        round: m.round,
        roundOrder: toNum(m.roundOrder),
        orderKey: m.orderKey,
        entrant1Id: addedText(m.entrant1Id, "entrant_1_id"),
        entrant2Id: addedText(m.entrant2Id, "entrant_2_id"),
        entrant1Name: m.entrant1Name,
        entrant2Name: m.entrant2Name,
        entrant1LogoUrl: safeImageUrl(m.entrant1LogoUrl),
        entrant2LogoUrl: safeImageUrl(m.entrant2LogoUrl),
        entrant1School: schoolIdentity(
          m.entrant1SchoolName,
          m.entrant1SchoolDomain,
        ),
        entrant2School: schoolIdentity(
          m.entrant2SchoolName,
          m.entrant2SchoolDomain,
        ),
        entrant1Score: toNum(m.entrant1Score),
        entrant2Score: toNum(m.entrant2Score),
        winner: (toNum(m.winner) === 1 ? 1 : toNum(m.winner) === 2 ? 2 : null),
        forfeit: toBits(m.forfeit),
        prereq1Id: m.prereq1Id,
        prereq2Id: m.prereq2Id,
        prereqLosers: toBits(m.prereqLosers),
        phaseId: m.phaseId,
        phaseName: m.phaseName,
        phaseOrder: toNum(m.phaseOrder),
        phaseGroupId: m.phaseGroupId,
        phaseGroupName: m.phaseGroupName,
        phaseGroupOrder: toNum(m.phaseGroupOrder),
        bracketType: m.bracketType,
        url: outboundLink(m.url),
      });
      matchesByEvent.set(m.eventId, list);
    }
    for (const list of matchesByEvent.values()) list.sort(compareMatches);

    const [supplement, league, organizerCard, rulebooks, signUps, play, deleted, faceitRules] = await Promise.all([
      t.source === "discord" ? {notes:"",data:null} : discordSupplement(id),
      tournamentLeague(db, t),
      tournamentOrganizer(db, t),
      tournamentRulebooks(db, t.id),
      readSignUps(db, eq(extTournaments.id, t.id)),
      readPlay(db, eq(extEvents.tournamentId, t.id)).then(
        (byId) => byId.get(t.id),
        (error) => void console.error("getExternalTournament: match times unavailable", error),
      ),
      readDeleted(db, eq(extTournaments.id, t.id)),
      t.source === "faceit" ? faceitRulesId(db, t.id) : null,
    ]);
    const eventStates = events.map((event) => event.state);
    const status = listedStatus(
      deriveStatus(t.startAt, t.endAt, eventStates, t.updatedAt, play?.playedAt, signUps.get(t.id)?.startggReadAt),
      deleted.has(t.id),
      eventStates,
      play,
    );
    const signUp = signUpFields(t.registrationClosesAt, signUps.get(t.id));
    const extra = supplement.data;
    const layout = parseAboutLayout(t.aboutLayout);
    const platformRules = platformRulesOf(t.rules, events, rulebooks);
    // Read before the Discord notes are added below: they are ours, not the
    // organizer's page.
    const ownPage = pageRules(layout, layout.length ? null : t.description, platformRules);
    // The linked documents' saved text goes where their links were.
    const documents = ruleDocuments(platformRules, ownPage.links, faceitRules === null ? null : { rulesId: faceitRules, url: outboundLink(t.url) });
    const documentIds = documents.map((document) => document.id);
    const saved = await savedRulebooks(documentIds);
    const shownRules = withSavedRules(platformRules, ownPage, documents, saved);
    if (supplement.notes) {
      if (!layout.length && t.description) layout.push({title:null,columns:[[{type:"md",content:t.description}]]});
      layout.push({title:"Discord updates",columns:[[{type:"md",content:supplement.notes}]]});
    }
    const extraLinks = [["Register",extra?.registrationUrl],["Contact",extra?.contactUrl],["Rules",extra?.rulesUrl],["Watch",extra?.streamUrl]].filter(([,url]) => typeof url === "string" && /^https:\/\//.test(url) && outboundLink(url) != null).map(([label,url]) => ({label:label!,url:url!}));
    // A contact is an email, a handle or an address; only an address is a
    // link, and only an allowed one is kept.
    const contact = t.contact && /^https?:\/\//i.test(t.contact.trim()) ? outboundLink(t.contact) : t.contact;
    return {
      id: t.id,
      source: t.source,
      name: t.name,
      listedOnly: t.listedOnly === 1,
      offSearch: offSearch(status, deleted.has(t.id)),
      slug: t.slug,
      game: t.game,
      status,
      startAt: t.startAt,
      endAt: t.endAt,
      numAttendees: rowEntrants(t.id, t.numAttendees, events.map((e) => toNum(e.numEntrants))),
      city: t.city,
      state: addedText(t.addrState, "addr_state"),
      country: t.country,
      url: outboundLink(t.url),
      bannerUrl: t.bannerUrl,
      description: t.description,
      contact,
      contactType: t.contactType,
      streamUrl: outboundLink(t.streamUrl) ?? outboundLink(extra?.streamUrl),
      signUps: signUp.signUps,
      registrationClosesAt: signUp.registrationClosesAt ?? (extra?.registrationClosesAt ? new Date(extra.registrationClosesAt) : null),
      prizePool: t.prizePool ?? extra?.prizePool ?? null,
      videoUrl: outboundLink(t.videoUrl),
      // The provider's organizer only. A Discord post never stands in for it:
      // a name read from an announcement is not the organizer the provider
      // records, and one tournament would then name different organizers on
      // different pages.
      organizer: t.organizer,
      organizerUrl: outboundLink(t.organizerUrl),
      // /users/<our number>/ once the scraper has numbered the account; the
      // address built from the platform's page until then (it redirects).
      organizerPage:
        t.source !== "leagueos" && organizerCard?.number != null
          ? organizerUsersPath(organizerCard.number)
          : organizerPagePath(t.source, outboundLink(t.organizerUrl), league?.profileId ?? null),
      organizerCard,
      league,
      links: [...parseLinkList(t.links), ...extraLinks],
      images: parseImageList(t.images),
      aboutLayout: layout,
      entryRequirement: addedText(t.entryRequirement, "entry_requirement"),
      rules: shownRules.rules,
      ruleLinks: shownRules.links,
      rulebooks: documents.length ? { ids: documentIds, version: rulebooksVersion(documentIds, saved) } : null,
      rulesAsked: rulesWereAsked(t.source, signUps.get(t.id)?.detailsStored ?? false),
      facts: tournamentFacts(t, events),
      forfeits: addedText(t.forfeits, "forfeits"),
      // Text in the column (a cen-sql without it: see PRE_0019_TOURNAMENT_COLUMNS)
      // parses to an invalid Date; treat it as unknown.
      refreshedAt:
        t.refreshedAt && Number.isFinite(t.refreshedAt.getTime())
          ? t.refreshedAt
          : null,
      events: events.map((e) => ({
        id: e.id,
        name: e.name,
        state: e.state,
        numEntrants: e.numEntrants,
        phases: parsePhases(e.phases),
        standings: byEvent.get(e.id) ?? [],
        matches: matchesByEvent.get(e.id) ?? [],
      })),
    };
  } catch (error) {
    console.error("getExternalTournament failed:", error);
    return "unavailable";
  }
});

function parsePhases(raw: string | null): NonNullable<ExternalTournamentDetail["events"][number]["phases"]> {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(p => p && typeof p.id === "string").map(p => ({ id: p.id, name: typeof p.name === "string" ? p.name : null, bracketType: typeof p.bracketType === "string" ? p.bracketType : null }));
  } catch { return []; }
}
