import { cache } from "react";
import { and, eq, inArray, max, min, sql } from "drizzle-orm";

import { extEvents, extOrganizers, extTournaments } from "@/db/cen-schema";
import { getCenDb } from "@/lib/cen-db";
import { discoveryId, leagueRecordId, organizerIdentity } from "@/lib/discovery-shared";
import { outboundLink } from "@/lib/outbound-links";

/**
 * What a league says about itself, from the platform's own record of it.
 * Today that is a LeagueOS league, stored as its organizer account
 * (`ext_organizers`: on LeagueOS the organizer IS the league). The league page
 * shows these once, in its header and its About bubble, instead of repeating
 * what each tournament says.
 *
 * Nothing here is a stand-in. A league with no record (an inferred series, or
 * one the scraper has not re-read since its migration 0020) returns null, and
 * a record without a description has none: the page then shows less, never a
 * tournament's text in the league's name.
 */
export type LeagueRecord = {
  name: string | null;
  bannerUrl: string | null;
  logoUrl: string | null;
  description: string | null;
  /** The league's own page on its platform. */
  url: string | null;
  links: { label: string; url: string }[];
  /** An organizer account's own number (`/users/<number>/`), when the
      scraper has given it one. */
  number?: number | null;
  /** The organizer account itself: its platform and its id there. */
  account?: { source: string; id: string };
};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** Art from the platform's own upload fields: an https address or nothing. */
const art = (value: unknown): string | null => {
  const url = text(value);
  return url && /^https:\/\//i.test(url) ? url : null;
};

/** `links_json`: `[{ label, url, handle }]`. Only an entry with a label and an
    address that may be linked survives (lib/outbound-links.ts); a handle with
    no address (a Discord server's name) is not a link. */
function links(value: unknown): { label: string; url: string }[] {
  const raw = text(value);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed.flatMap((entry): { label: string; url: string }[] => {
      const label = text((entry as { label?: unknown })?.label);
      const url = outboundLink(text((entry as { url?: unknown })?.url));
      if (!label || !url || seen.has(url)) return [];
      seen.add(url);
      return [{ label, url }];
    });
  } catch {
    return [];
  }
}

/**
 * The stored record behind a league profile, or null. React-`cache`d: the
 * page and its metadata read it in one request.
 *
 * Degrades like every cen-sql read: no binding, a cen-sql without the table
 * (it arrives with the scraper's migration 0020), or a failed query is "no
 * record", and the page renders from its tournaments alone.
 */
export const getLeagueRecord = cache(
  async (profileId: string): Promise<LeagueRecord | null> => {
    const id = leagueRecordId(profileId);
    const db = getCenDb();
    if (!id || !db) return null;
    try {
      const [row] = await db
        .select()
        .from(extOrganizers)
        .where(eq(extOrganizers.id, id))
        .limit(1);
      if (!row) return null;
      return {
        name: text(row.name),
        bannerUrl: art(row.bannerUrl),
        logoUrl: art(row.logoUrl),
        description: text(row.description),
        url: outboundLink(text(row.url)),
        links: links(row.linksJson),
      };
    } catch (error) {
      console.error("getLeagueRecord failed:", error);
      return null;
    }
  },
);

/**
 * The platform's own record of the organizer ACCOUNT behind a tournament:
 * its logo, its words about itself, its page and its links. Found by the
 * account id the tournament row carries (`ext_tournaments.organizer_id`),
 * never by name. Null when the row names no account, the profile pass has
 * not stored one, or the read fails: the page then shows its default logo
 * and no About, and nothing stands in.
 *
 * The person behind an account (`ext_organizers.person_id`, `ext_people`) is
 * not read here or anywhere: an organizer page shows the account, not the
 * person.
 */
export const getOrganizerRecord = cache(
  async (tournamentRowId: string): Promise<LeagueRecord | null> => {
    const db = getCenDb();
    if (!db) return null;
    try {
      const [t] = await db
        .select({ source: extTournaments.source, organizerId: extTournaments.organizerId, organizerUrl: extTournaments.organizerUrl })
        .from(extTournaments)
        .where(eq(extTournaments.id, tournamentRowId))
        .limit(1);
      const organizerId = text(t?.organizerId);
      // On a cen-sql without the column D1 answers with the column's own
      // name; that finds no profile, which is the right answer.
      if (!t) return null;
      let [row] = organizerId
        ? await db
            .select()
            .from(extOrganizers)
            .where(eq(extOrganizers.id, `${t.source}:${organizerId}`))
            .limit(1)
        : [];
      // A tournament not read since the scraper began storing the account id
      // still carries the address of the account's page, which is the same
      // key: the same account, found by its own address, never by name.
      const accountUrl = text(t.organizerUrl);
      if (!row && accountUrl) {
        [row] = await db
          .select()
          .from(extOrganizers)
          .where(and(eq(extOrganizers.source, t.source), eq(extOrganizers.url, accountUrl)))
          .limit(1);
      }
      if (!row) return null;
      return {
        number: wholeNumber(row.number),
        account: { source: row.source, id: row.sourceOrganizerId },
        name: text(row.name),
        bannerUrl: art(row.bannerUrl),
        logoUrl: art(row.logoUrl),
        description: text(row.description),
        url: outboundLink(text(row.url)),
        links: links(row.linksJson),
      };
    } catch (error) {
      console.error("getOrganizerRecord failed:", error);
      return null;
    }
  },
);

/**
 * What a league's tournaments state about cost and prizes, for its header.
 *
 * Nothing here is a total the data cannot support. A fee is the range of the
 * fees the platform STATES, with how many of the league's tournaments state
 * one (0 is the platform saying free; no fee stored is unknown, never free).
 * Prize pools are added up only when they are plain amounts in ONE unit, and
 * the count of tournaments that have one always goes with the sum. Amounts
 * in different units, or a start.gg fee (it has no currency), are never
 * added together.
 */
export type LeagueMoney = {
  tournaments: number;
  fee: { min: number; max: number; stated: number; currency: string | null } | null;
  prize: { stated: number; total: number | null; unit: string | null; units: string[] } | null;
};

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : null;

/** A stored organizer number, or null: D1 answers a column the database
    lacks with the column's name, which is not a number. */
function wholeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * The profile an organizer number names (`/users/<number>/`), or null.
 *
 * The number is the scraper's (cen-sql `ext_organizers.number`): given once
 * to an organizer account and never reused. It resolves to the same profile
 * id the organizer page has always had, the address of the account's page on
 * its platform, so the page's tournaments are found exactly as before. On
 * LeagueOS the organizer is the league, so the number opens the league.
 */
export const organizerProfileId = cache(async (number: number): Promise<string | null> => {
  const db = getCenDb();
  if (!db) return null;
  try {
    const [row] = await db
      .select({ source: extOrganizers.source, sourceOrganizerId: extOrganizers.sourceOrganizerId, url: extOrganizers.url, number: extOrganizers.number })
      .from(extOrganizers)
      .where(eq(extOrganizers.number, number))
      .limit(1);
    if (!row || wholeNumber(row.number) !== number) return null;
    if (row.source === "leagueos") return `series:leagueos:${row.sourceOrganizerId}`;
    const identity = organizerIdentity({ source: row.source, organizerUrl: outboundLink(text(row.url)) } as Parameters<typeof organizerIdentity>[0]);
    return identity ? discoveryId("organization", identity) : null;
  } catch {
    // Expected until the scraper's migration 0031 is applied.
    return null;
  }
});

export async function getLeagueMoney(rowIds: string[]): Promise<LeagueMoney | null> {
  const db = getCenDb();
  if (!db || rowIds.length === 0) return null;
  try {
    // One tournament can be several rows (one per game); a fee or a prize
    // pool is the tournament's, so each is read once per tournament.
    const seen = new Map<string, { fees: number[]; currency: string | null; prize: string | null }>();
    for (let i = 0; i < rowIds.length; i += 90) {
      const ids = rowIds.slice(i, i + 90);
      const [rows, events] = await db.batch([
        db
          .select({ id: extTournaments.id, key: sql<string>`${extTournaments.source} || ':' || ${extTournaments.sourceTournamentId}`, fee: extTournaments.entryFee, currency: extTournaments.currency, prize: extTournaments.prizePool })
          .from(extTournaments)
          .where(inArray(extTournaments.id, ids)),
        db
          .select({ id: extEvents.tournamentId, low: min(extEvents.entryFee), high: max(extEvents.entryFee) })
          .from(extEvents)
          .where(inArray(extEvents.tournamentId, ids))
          .groupBy(extEvents.tournamentId),
      ]);
      const eventFees = new Map(events.map((event) => [event.id, event]));
      for (const row of rows) {
        const entry = seen.get(row.key) ?? { fees: [], currency: null, prize: null };
        const event = eventFees.get(row.id);
        for (const fee of [num(row.fee), num(event?.low), num(event?.high)]) if (fee != null && fee >= 0) entry.fees.push(fee);
        if (typeof row.currency === "string" && row.currency.trim() && row.currency !== "currency") entry.currency ??= row.currency.trim();
        if (typeof row.prize === "string" && row.prize.trim()) entry.prize ??= row.prize.trim();
        seen.set(row.key, entry);
      }
    }
    const all = [...seen.values()];
    const withFee = all.filter((entry) => entry.fees.length > 0);
    const fees = withFee.flatMap((entry) => entry.fees);
    const currencies = new Set(withFee.map((entry) => entry.currency ?? ""));
    const prizes = all.flatMap((entry) => (entry.prize ? [entry.prize] : []));
    // "68,000 FACEIT Points", "100 USD": a plain amount and its unit.
    const parsed = prizes.map((text) => /^([\d,]+(?:\.\d+)?)\s+(\S.*)$/.exec(text));
    const units = [...new Set(parsed.map((match, index) => (match ? match[2] : prizes[index])))];
    const summable = prizes.length > 0 && parsed.every(Boolean) && units.length === 1;
    return {
      tournaments: all.length,
      fee: fees.length
        ? { min: Math.min(...fees), max: Math.max(...fees), stated: withFee.length, currency: currencies.size === 1 ? [...currencies][0] || null : null }
        : null,
      prize: prizes.length
        ? {
            stated: prizes.length,
            total: summable ? parsed.reduce((sum, match) => sum + Number(match![1].replace(/,/g, "")), 0) : null,
            unit: summable ? units[0] : null,
            units,
          }
        : null,
    };
  } catch (error) {
    console.error("getLeagueMoney failed:", error);
    return null;
  }
}
