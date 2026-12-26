import { cache } from "react";
import { eq, inArray } from "drizzle-orm";

import { extOrganizers, organizerAccounts, organizers } from "@/db/cen-schema";
import { getCenDb } from "@/lib/cen-db";
import { discoveryId, organizerIdentity } from "@/lib/discovery-shared";
import { outboundLink } from "@/lib/outbound-links";

// The organizer above its platform accounts (scraper migration 0034).
//
// `ext_organizers` is one row per ACCOUNT on a platform. `organizers` is the
// real-world organizer those accounts belong to, and its id is the number in
// an organizer page's address (/users/<number>/). Every account starts as its
// own organizer; when the scraper's matching finds two accounts to be one
// organizer, the account moves under the older number and the other number
// points at it (`merged_into`), so its address redirects.
//
// Everything here degrades. On a cen-sql without the migration the tables
// are missing and the reads throw: the number is then the copy still kept on
// the account (`ext_organizers.number`, migration 0031), as before.

/** One platform account of an organizer. */
export type OrganizerAccount = {
  /** `ext_organizers.id`: `<source>:<the platform's id>`. */
  rowId: string;
  source: string;
  sourceOrganizerId: string;
  /** The profile id the organizer page's tournaments are gathered under
      (lib/discovery-shared.ts `organizerIdentity`), or the league's on
      LeagueOS, where the organizer is the league. Null with no page address
      stored. */
  profileId: string | null;
};

export type ResolvedOrganizer = {
  /** The number the page is at. */
  number: number;
  /** Set when the number asked for was merged into this one. */
  redirectedFrom: number | null;
  /** Its accounts, the primary one first. */
  accounts: OrganizerAccount[];
};

/** A stored number, or null: D1 answers a column the database lacks with the
    column's name, which is not a number. */
function wholeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function toAccount(row: { id: string; source: string; sourceOrganizerId: string; url: string | null }): OrganizerAccount {
  const url = typeof row.url === "string" && row.url.trim() ? outboundLink(row.url.trim()) : null;
  const identity =
    row.source === "leagueos"
      ? null
      : organizerIdentity({ source: row.source, organizerUrl: url } as Parameters<typeof organizerIdentity>[0]);
  return {
    rowId: row.id,
    source: row.source,
    sourceOrganizerId: row.sourceOrganizerId,
    profileId:
      row.source === "leagueos"
        ? `series:leagueos:${row.sourceOrganizerId}`
        : identity
          ? discoveryId("organization", identity)
          : null,
  };
}

/**
 * What every organizer number gained when the numbers became seven digits
 * (scraper migration 0035, owner 2026-12-26): 1492 is now 1001492. Numbers
 * given out before that were all below this, and none are now.
 */
export const ORGANIZER_NUMBER_SHIFT = 1_000_000;

/** The number an address written before the change names now, or null when
    the address is not one of the old ones. */
export function movedOrganizerNumber(number: number): number | null {
  return Number.isInteger(number) && number > 0 && number < ORGANIZER_NUMBER_SHIFT
    ? number + ORGANIZER_NUMBER_SHIFT
    : null;
}

/** How many merges a number is followed through before giving up. */
const MERGE_HOPS = 5;

/**
 * The organizer a number names, with its accounts, or null.
 *
 * Reads `organizers` and `organizer_accounts`; a number merged into another
 * resolves to the survivor, with `redirectedFrom` set so the page can move
 * the visitor to the address that will last. Without those tables it is the
 * one account that carries the number.
 */
export const resolveOrganizer = cache(async (number: number): Promise<ResolvedOrganizer | null> => {
  const db = getCenDb();
  if (!db) return null;
  const columns = {
    id: extOrganizers.id,
    source: extOrganizers.source,
    sourceOrganizerId: extOrganizers.sourceOrganizerId,
    url: extOrganizers.url,
  };
  try {
    let current = number;
    let primary: string | null = null;
    for (let hop = 0; ; hop += 1) {
      const [row] = await db
        .select({ id: organizers.id, mergedInto: organizers.mergedInto, primaryAccountId: organizers.primaryAccountId })
        .from(organizers)
        .where(eq(organizers.id, current))
        .limit(1);
      if (!row || wholeNumber(row.id) !== current) return null;
      const next = wholeNumber(row.mergedInto);
      if (next == null || hop >= MERGE_HOPS) {
        primary = typeof row.primaryAccountId === "string" ? row.primaryAccountId : null;
        break;
      }
      current = next;
    }
    const links = await db
      .select({ accountId: organizerAccounts.accountId })
      .from(organizerAccounts)
      .where(eq(organizerAccounts.organizerId, current));
    const ids = links.map((link) => link.accountId).filter((id): id is string => typeof id === "string");
    if (ids.length === 0) return null;
    const rows = await db.select(columns).from(extOrganizers).where(inArray(extOrganizers.id, ids.slice(0, 50)));
    const accounts = rows
      .map(toAccount)
      .sort((a, b) => Number(b.rowId === primary) - Number(a.rowId === primary) || a.rowId.localeCompare(b.rowId));
    return accounts.length
      ? { number: current, redirectedFrom: current === number ? null : number, accounts }
      : null;
  } catch {
    // Expected until the scraper's migration 0034 is applied: the number is
    // still on the account.
  }
  try {
    const [row] = await db
      .select({ ...columns, number: extOrganizers.number })
      .from(extOrganizers)
      .where(eq(extOrganizers.number, number))
      .limit(1);
    if (!row || wholeNumber(row.number) !== number) return null;
    return { number, redirectedFrom: null, accounts: [toAccount(row)] };
  } catch {
    return null;
  }
});

/**
 * The organizer an ADDRESS names: the number itself, else the number an old
 * four-digit address became (`redirectedFrom` is then set, so the page moves
 * the visitor to the address that will last). The number itself is tried
 * first, so this is right on a cen-sql from before the change too, where the
 * four-digit numbers are still the stored ones.
 */
export async function resolveOrganizerAddress(number: number): Promise<ResolvedOrganizer | null> {
  const found = await resolveOrganizer(number);
  if (found) return found;
  const moved = movedOrganizerNumber(number);
  const now = moved == null ? null : await resolveOrganizer(moved);
  return now ? { ...now, redirectedFrom: number } : null;
}

/**
 * The number of the organizer an account belongs to, or null.
 *
 * `legacy` is the copy on the account row (`ext_organizers.number`), used
 * only where the organizer tables are missing.
 */
export async function organizerNumberOf(accountRowId: string, legacy: unknown): Promise<number | null> {
  const db = getCenDb();
  if (!db) return null;
  try {
    const [link] = await db
      .select({ organizerId: organizerAccounts.organizerId })
      .from(organizerAccounts)
      .where(eq(organizerAccounts.accountId, accountRowId))
      .limit(1);
    const number = wholeNumber(link?.organizerId);
    if (number != null) return number;
  } catch {
    // Expected until the scraper's migration 0034 is applied.
  }
  return wholeNumber(legacy);
}
