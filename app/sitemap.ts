import type { MetadataRoute } from "next";

import { loadTournamentEntries } from "@/lib/tournament-entries";
import {
  canonicalTournamentPath,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";

// Request-time, never prerendered: the tournament list lives in D1, and the
// Cloudflare bindings exist only on a request. A static sitemap would be built
// without them, fall back to the two fixed pages, and serve that forever.
export const dynamic = "force-dynamic";

const BASE = "https://commons.fault.foundation";

/** Sitemaps cap at 50,000 URLs; this keeps the response small and cheap. */
const MAX_TOURNAMENTS = 2000;

/**
 * The indexable pages: the landing page, the public tournament list, and every
 * listed tournament at its canonical URL (`canonicalTournamentPath` — the same
 * builder as the pages' canonical tags, so the two never disagree).
 *
 * The list comes from `loadTournamentEntries()`, the one cached unified list
 * (drafts and test events already dropped), minus Discord-sourced tournaments,
 * which are experimental and series-only. Internal entries come first, then
 * external ones newest-first, so the cap trims the oldest external events.
 * Login/sign-up and member pages are noindex; series pages stay out (noindex).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { url: `${BASE}/` },
    { url: `${BASE}/tournaments/` },
  ];
  try {
    const tournaments = withoutDiscordSourced(await loadTournamentEntries())
      .slice(0, MAX_TOURNAMENTS)
      .map((t) => ({ url: `${BASE}${canonicalTournamentPath(t.id)}` }));
    return [...fixed, ...tournaments];
  } catch (error) {
    console.error("sitemap: tournament list unavailable", error);
    return fixed;
  }
}
