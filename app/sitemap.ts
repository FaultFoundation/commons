import type { MetadataRoute } from "next";

import { listPageSeo, tournamentListPath, SITE_ORIGIN } from "@/lib/seo-shared";
import { loadTournamentEntries } from "@/lib/tournament-entries";
import {
  canonicalTournamentPath,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";

// Request-time, never prerendered: the tournament list lives in D1, and the
// Cloudflare bindings exist only on a request. A static sitemap would be built
// without them, fall back to the two fixed pages, and serve that forever.
export const dynamic = "force-dynamic";

/** Sitemaps cap at 50,000 URLs; this keeps the response small and cheap. */
const MAX_TOURNAMENTS = 2000;

/**
 * The indexable pages: the landing page, the public tournament list, its
 * single-filter views (`?game=…`, `?region=…`), and every listed tournament at
 * its canonical URL.
 *
 * - Tournament URLs come from `canonicalTournamentPath` — the same builder as
 *   the pages' canonical tags, so the two never disagree.
 * - A filter view is listed only when `listPageSeo` — the function that writes
 *   that page's robots tag — calls it indexable: one game or one region, with
 *   something upcoming. A sitemap URL that answers noindex is wasted crawl.
 * - `lastModified` only where it's honest: a concluded tournament's results
 *   are final by its end date. Upcoming and live ones change on every scrape,
 *   and the list carries no per-row write time, so they go without one rather
 *   than claiming "now" on every fetch — which teaches crawlers to ignore it.
 *
 * The list comes from `loadTournamentEntries()`, the one cached unified list
 * (drafts and test events already dropped), minus Discord-sourced tournaments,
 * which are experimental and series-only. Internal entries come first, then
 * external ones newest-first, so the cap trims the oldest external events.
 * Login/sign-up and member pages are noindex; series pages stay out (noindex).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { url: `${SITE_ORIGIN}/` },
    { url: `${SITE_ORIGIN}/tournaments/` },
  ];
  try {
    const listed = withoutDiscordSourced(await loadTournamentEntries());

    const games = [...new Set(listed.map((t) => t.game).filter((g): g is string => Boolean(g)))];
    const regions = [
      ...new Set(listed.map((t) => t.country).filter((c): c is string => Boolean(c))),
    ];
    const filters: MetadataRoute.Sitemap = [
      ...games.sort().map((game) => ({ game, region: null })),
      ...regions.sort().map((region) => ({ game: null, region })),
    ]
      .filter((preset) => listPageSeo({ ...preset, unmatched: false }, listed).index)
      .map((preset) => ({ url: `${SITE_ORIGIN}${tournamentListPath(preset)}` }));

    const now = Date.now();
    const tournaments: MetadataRoute.Sitemap = listed.slice(0, MAX_TOURNAMENTS).map((t) => {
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
