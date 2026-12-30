import { SCHEDULE_PATH } from "@/lib/public-paths";
import {
  SITE_ORIGIN,
  openListViews,
  sitemapFileNamed,
  sitemapFileOf,
  sitemapXml,
  tournamentListPath,
  type SitemapEntry,
} from "@/lib/seo-shared";
import { profilePath } from "@/lib/discovery-shared";
import { loadTournamentEntries } from "@/lib/tournament-entries";
import { openLeagues } from "@/lib/tournament-list-shared";
import {
  canonicalTournamentPath,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";
import { WEEKLY_PATH } from "@/lib/weekly-shared";

// Request-time, never prerendered: the tournament list lives in D1, and the
// Cloudflare bindings exist only on a request. A static sitemap would be built
// without them, fall back to the fixed pages, and serve that forever.
export const dynamic = "force-dynamic";

/**
 * The sitemap protocol's per-file limit; a longer file is rejected whole. This
 * is a guard, not a budget: every listed tournament goes in. The list's page
 * links reach only what is upcoming, so the sitemap is how a crawler finds a
 * concluded tournament. (It used to cap at 2,000, which hid ~70% of the
 * catalog.) Only the `closed` file can come near it; when the warning below
 * starts firing, split that file by year rather than raising this.
 */
const MAX_URLS = 50_000;

/** What Next's own sitemap route answered with, kept as it was. */
const HEADERS = {
  "Content-Type": "application/xml",
  "Cache-Control": "public, max-age=0, must-revalidate",
};

/**
 * One file of the sitemap: /sitemap/pages.xml, /sitemap/open.xml or
 * /sitemap/closed.xml, the three the index at /sitemap.xml names
 * (app/sitemap.xml/route.ts). Which file holds what, why it is split, and why
 * the XML is written by hand is lib/seo-shared.ts ("The sitemap's files").
 *
 * Between them: the landing page, the public tournament list, the Weekly
 * Roundup (its weeks are #fragments, so it is one URL), the Schedule, the
 * list's filter views (`?game=…`, `?region=…`, and a game inside a region
 * group), and every listed tournament at its canonical URL. Built on each
 * request from the cached list, so a tournament the scraper adds shows up
 * within the list cache's TTL — nothing here is maintained by hand.
 *
 * - Tournament URLs come from `canonicalTournamentPath` — the same builder as
 *   the pages' canonical tags, so the two never disagree.
 * - A tournament is in `open` or in `closed` (`sitemapFileOf`), never both and
 *   never neither, and moves from one to the other by itself when its
 *   registration closes. A URL changing files is fine: a sitemap is a list of
 *   addresses to crawl, and what is indexed is the page.
 * - The filter views are `openListViews`: the ones `listViewIndexable`, the
 *   rule behind each page's robots tag, calls indexable. One game, one region
 *   or place, or a game inside a region group, each with something upcoming.
 *   A sitemap URL that answers noindex is wasted crawl. The list's paged
 *   addresses (`?page=2`) are deliberately not listed: what is on page 2
 *   changes daily, and a crawler reaches them by the links under the list.
 * - Cancelled tournaments and ones that ended with no entrants stay in, by
 *   decision (2026-12-18): they are part of the record people search for. One
 *   its platform has deleted without it being played is out (`offSearch`,
 *   owner, 2026-12-30): its page is noindex.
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
 * Login/sign-up and member pages are noindex. A league page is in `pages`
 * only while it is indexable (`openLeagues`); every other series, circuit
 * and organizer page stays out (noindex).
 *
 * If the list cannot be read, `pages` still answers with its fixed pages, and
 * the two tournament files answer 503: "try again later" is true, and an
 * empty file would say "there are no tournaments".
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const file = sitemapFileNamed((await params).file);
  if (!file) return new Response("Not found", { status: 404 });

  const fixed: SitemapEntry[] = [
    { url: `${SITE_ORIGIN}/` },
    { url: `${SITE_ORIGIN}/tournaments/` },
    { url: `${SITE_ORIGIN}${WEEKLY_PATH}` },
    { url: `${SITE_ORIGIN}${SCHEDULE_PATH}` },
  ];
  try {
    const listed = withoutDiscordSourced(await loadTournamentEntries());

    if (file === "pages") {
      // Sorted so the file reads the same on every request: regions, then
      // games, then each game inside a region.
      const rank = (view: { game: string | null; region: string | null }) =>
        view.game ? (view.region ? 2 : 1) : 0;
      const filters: SitemapEntry[] = openListViews(listed)
        .map((view) => ({ rank: rank(view), path: tournamentListPath(view) }))
        .sort((a, b) => a.rank - b.rank || a.path.localeCompare(b.path))
        .map(({ path }) => ({ url: `${SITE_ORIGIN}${path}` }));
      // The league pages a search engine may index: `openLeagues`, the rule
      // behind each league page's robots tag. A league leaves this file, and
      // goes back to noindex, when its last registration closes.
      const leagues: SitemapEntry[] = openLeagues(listed, Date.now()).map((league) => ({
        url: `${SITE_ORIGIN}${profilePath(league.id)}`,
      }));
      return new Response(sitemapXml([...fixed, ...filters, ...leagues]), { headers: HEADERS });
    }

    const now = Date.now();
    const mine = listed.filter((t) => !t.offSearch && sitemapFileOf(t, now) === file);
    if (mine.length > MAX_URLS) {
      console.warn(
        `sitemap: ${mine.length} tournaments in "${file}" exceed the ${MAX_URLS}-URL limit; ` +
          `the oldest ${mine.length - MAX_URLS} are left out — split the file`,
      );
    }
    const entries = mine.slice(0, MAX_URLS).map((t): SitemapEntry => {
      const finished =
        (t.status === "completed" || t.status === "cancelled") && (t.endsAt ?? t.startsAt);
      return {
        url: `${SITE_ORIGIN}${canonicalTournamentPath(t.id, t.name, t.game)}`,
        ...(finished ? { lastModified: new Date(Math.min(finished, now)) } : {}),
      };
    });
    return new Response(sitemapXml(entries), { headers: HEADERS });
  } catch (error) {
    console.error(`sitemap: tournament list unavailable for "${file}"`, error);
    if (file === "pages") return new Response(sitemapXml(fixed), { headers: HEADERS });
    return new Response("Tournament list unavailable", {
      status: 503,
      headers: { "Retry-After": "600" },
    });
  }
}
