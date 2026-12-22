import type { Metadata } from "next";
import { cookies } from "next/headers";

import { JsonLd } from "@/components/JsonLd";
import { DashboardDataRefresh } from "@/components/dashboard/DashboardDataRefresh";
import { TournamentsPanel } from "@/components/dashboard/tournaments/TournamentsPanel";
import { discoveryFollowIds } from "@/lib/discovery";
import { breadcrumbJsonLd } from "@/lib/seo";
import {
  listCrumbs,
  listPageSeo,
  openListViews,
  previewMetadata,
  resolveListPreset,
} from "@/lib/seo-shared";
import { getSessionCached } from "@/lib/session";
import { loadTournamentList } from "@/lib/tournament-entries";
import {
  deriveListView,
  fallbackListState,
  firstPaintView,
  startOfDayIn,
} from "@/lib/tournament-list-shared";
import {
  ORG_TIME_ZONE,
  TOURNAMENT_LAYOUT_COOKIE,
  asTournamentLayout,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";

// Reads the session (optional here), a cookie, the query and D1 per request.
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The listed tournaments plus what this URL's `?game=` / `?region=` preset
 * resolves to. `loadTournamentList` is React-`cache`d, so the metadata and
 * the page share one read of the cached list.
 *
 * Discord-sourced tournaments are Series-tab only, so they never reach the
 * general list — including its counts, filters, pagination and featured hero.
 */
async function listView(searchParams: SearchParams) {
  const [params, { entries, version }] = await Promise.all([
    searchParams,
    loadTournamentList(),
  ]);
  const tournaments = withoutDiscordSourced(entries);
  const preset = resolveListPreset(params, tournaments);
  return { tournaments, version, preset, seo: listPageSeo(preset, tournaments) };
}

/**
 * Public and indexable (lib/public-paths.ts). The bare list, each
 * single-filter view (`?game=overwatch`, `?region=north-america`,
 * `?region=us`) and each game inside a region group
 * (`?game=overwatch&region=north-america`) are their own indexable pages with
 * a self-referencing canonical; a game inside one country, a filter with
 * nothing upcoming, or a slug that names nothing listed is noindex (see
 * `listViewIndexable`). Every other facet lives in localStorage, never the URL.
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { seo } = await listView(searchParams);
  return {
    title: { absolute: seo.title },
    description: seo.description,
    ...(seo.canonical ? { alternates: { canonical: seo.canonical } } : {}),
    ...(seo.index ? {} : { robots: { index: false, follow: true } }),
    ...previewMetadata({
      title: seo.title,
      description: seo.description,
      url: seo.canonical ?? "/tournaments/",
    }),
  };
}

// Renders signed out. The layout only supplies the shell; the member-specific
// pieces — follows and the after-paint provider refresh — are read only when
// there is a session (their APIs are member-only anyway).
export default async function TournamentsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await getSessionCached();
  const userId = session?.user.id ?? null;
  // Internal (Challonge-backed) + external (cen-sql projection) tournaments,
  // merged into one unified list — the same loader the Home board's pinned
  // Tournaments bubble uses, so the two can't disagree.
  const [{ tournaments, version, preset, seo }, follows, cookieJar] = await Promise.all([
    listView(searchParams),
    userId ? discoveryFollowIds(userId) : Promise.resolve<string[]>([]),
    cookies(),
  ]);
  const initialLayout = asTournamentLayout(
    cookieJar.get(TOURNAMENT_LAYOUT_COOKIE)?.value,
  );
  // The URL's filter is rendered on the server — so the HTML a search engine
  // reads is the filtered list — and wins over the visitor's remembered
  // filters once the list hydrates.
  const listPreset =
    preset.game || preset.region
      ? {
          games: preset.game ? [preset.game] : [],
          countries: preset.region ? [preset.region] : [],
        }
      : null;

  // The page carries ONE view of the list, not the list: the hero, the first
  // page of cards and the ongoing section, for the state every visitor starts
  // in. The whole list is ~7,000 tournaments and 5 MB; inside the HTML it put
  // the title, the canonical tag and every card past the 2 MB of a page
  // Google reads. The browser fetches it instead (/api/tournaments/list),
  // and derives every other view with the same function used here.
  const now = Date.now();
  // The hub links: every filter view with something upcoming, a few dozen
  // short rows however large the catalog. The list picks the ones that sit
  // under whatever it is showing.
  const hubs = openListViews(tournaments);
  const initial = firstPaintView(
    deriveListView({
      tournaments,
      query: fallbackListState(listPreset),
      layout: initialLayout,
      follows,
      now,
      // The Worker's clock is UTC; the list's "today" is the organization's.
      today: startOfDayIn(ORG_TIME_ZONE, now),
    }),
  );

  return (
    <>
      {/* The trail of the URL as requested, which is what a crawler reads. A
          slug that names nothing listed has no page to place in the tree. The
          visible breadcrumb is the list's own (it follows the filters). */}
      {preset.unmatched ? null : <JsonLd data={breadcrumbJsonLd(listCrumbs(preset))} />}
      <h1 className="screen-reader-text">{seo.heading}</h1>
      {userId ? <DashboardDataRefresh tournaments /> : null}
      <div className="ff-bubble-grid">
        <TournamentsPanel
          initial={initial}
          listVersion={version}
          initialLayout={initialLayout}
          follows={follows}
          signedIn={userId !== null}
          preset={listPreset}
          syncUrl
          hubs={hubs}
        />
      </div>
    </>
  );
}
