import type { MetadataRoute } from "next";

import { SCHEDULE_PATH } from "@/lib/public-paths";
import { openListViews, tournamentListPath, SITE_ORIGIN } from "@/lib/seo-shared";
import { loadTournamentEntries } from "@/lib/tournament-entries";
import {
  canonicalTournamentPath,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";
import { WEEKLY_PATH } from "@/lib/weekly-shared";

// Request-time, never prerendered: the tournament list lives in D1, and the
// Cloudflare bindings exist only on a request. A static sitemap would be built
// without them, fall back to the two fixed pages, and serve that forever.
export const dynamic = "force-dynamic";

/**
 * The sitemap protocol's per-file limit; a longer file is rejected whole. This
 * is a guard, not a budget: every listed tournament goes in, because the list
 * page pages client-side, so the sitemap is how crawlers discover all but its
 * first page. (It used to cap at 2,000, which hid ~70% of the catalog.) When
 * the warning below starts firing, split into several files with Next's
 * `generateSitemaps` rather than raising this.
 */
const MAX_URLS = 50_000;

/**
 * The indexable pages: the landing page, the public tournament list, the
 * Weekly Roundup (its weeks are #fragments, so it is one URL), the Schedule,
 * the list's filter views (`?game=…`, `?region=…`, and a game inside a region
 * group), and every listed tournament at its canonical URL. Built on each
 * request from the cached list, so a tournament the scraper adds shows up
 * within the list cache's TTL — nothing here is maintained by hand.
 *
 * - Tournament URLs come from `canonicalTournamentPath` — the same builder as
 *   the pages' canonical tags, so the two never disagree.
 * - The filter views are `openListViews`: the ones `listViewIndexable`, the
 *   rule behind each page's robots tag, calls indexable. One game, one region
 *   or place, or a game inside a region group, each with something upcoming.
 *   A sitemap URL that answers noindex is wasted crawl.
 * - Cancelled tournaments and ones that ended with no entrants stay in, by
 *   decision (2026-12-18): they are part of the record people search for.
 * - `lastModified` only where it's honest: a concluded tournament's results
 *   are final by its end date. Upcoming and live ones change on every scrape,
 *   and the list carries no per-row write time, so they go without one rather
 *   than claiming "now" on every fetch — which teaches crawlers to ignore it.
 *
 * The list comes from `loadTournamentEntries()`, the one cached unified list
 * (drafts and test events already dropped), minus Discord-sourced tournaments,
 * which are experimental and series-only. Internal entries come first, then
 * external ones newest-first, so if the guard ever trims, it trims the oldest
 * external events.
 * Login/sign-up and member pages are noindex; series pages stay out (noindex).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { url: `${SITE_ORIGIN}/` },
    { url: `${SITE_ORIGIN}/tournaments/` },
    { url: `${SITE_ORIGIN}${WEEKLY_PATH}` },
    { url: `${SITE_ORIGIN}${SCHEDULE_PATH}` },
  ];
  try {
    const listed = withoutDiscordSourced(await loadTournamentEntries());

    // Sorted so the file reads the same on every request: regions, then games,
    // then each game inside a region.
    const rank = (view: { game: string | null; region: string | null }) =>
      view.game ? (view.region ? 2 : 1) : 0;
    const filters: MetadataRoute.Sitemap = openListViews(listed)
      .map((view) => ({ rank: rank(view), path: tournamentListPath(view) }))
      .sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path))
      .map(({ path }) => ({ url: `${SITE_ORIGIN}${path}` }));

    const room = MAX_URLS - fixed.length - filters.length;
    if (listed.length > room) {
      console.warn(
        `sitemap: ${listed.length} tournaments exceed the ${MAX_URLS}-URL limit; ` +
          `the oldest ${listed.length - room} are left out — split with generateSitemaps`,
      );
    }
    const now = Date.now();
    const tournaments: MetadataRoute.Sitemap = listed.slice(0, room).map((t) => {
      const finished =
        (t.status === "completed" || t.status === "cancelled") && (t.endsAt ?? t.startsAt);
      return {
        url: `${SITE_ORIGIN}${canonicalTournamentPath(t.id, t.name, t.game)}`,
        ...(finished ? { lastModified: new Date(Math.min(finished, now)) } : {}),
      };
    });
    return [...fixed, ...filters, ...tournaments];
  } catch (error) {
    console.error("sitemap: tournament list unavailable", error);
    return fixed;
  }
}
