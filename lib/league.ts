import { cache } from "react";
import { eq } from "drizzle-orm";

import { extOrganizers } from "@/db/cen-schema";
import { getCenDb } from "@/lib/cen-db";
import { leagueRecordId } from "@/lib/discovery-shared";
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
