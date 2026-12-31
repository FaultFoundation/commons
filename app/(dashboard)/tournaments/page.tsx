import type { Metadata } from "next";
import { cookies } from "next/headers";
import { cache } from "react";

import { JsonLd } from "@/components/JsonLd";
import { DashboardDataRefresh } from "@/components/dashboard/DashboardDataRefresh";
import { MainPageRedraw } from "@/components/dashboard/MainPageRedraw";
import { TournamentsPanel } from "@/components/dashboard/tournaments/TournamentsPanel";
import { discoveryFollowIds } from "@/lib/discovery";
import { breadcrumbJsonLd } from "@/lib/seo";
import {
  listCrumbs,
  listPageSeo,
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
 * What this URL shows: what its `?game=` / `?region=` / `?page=` resolve to,
 * the ONE view of the list the page is rendered with, and the search markup
 * that follows from both.
 *
 * The view is derived here, not only in the page, because the metadata needs
 * it too: whether `?page=9` is a page of this list is a question about the
 * list as rendered (`initial.totalPages`), and a page past the end must not
 * be offered to a search engine as a page. So the metadata and the page read
 * it through `firstView`, which is React-`cache`d on the request's own
 * values (plain strings, so the two calls are one): one read of the cached
 * list and one derivation a request, and a canonical tag that is about the
 * very list the HTML shows.
 */
async function listView(searchParams: SearchParams) {
  const [params, cookieJar] = await Promise.all([searchParams, cookies()]);
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value) ?? "";
  return firstView(
    first(params.game),
    first(params.region),
    first(params.page),
    cookieJar.get(TOURNAMENT_LAYOUT_COOKIE)?.value ?? "",
  );
}

/**
 * Discord-sourced tournaments are Series-tab only, so they never reach the
 * general list — including its counts, filters, pagination and featured hero.
 */
const firstView = cache(async (game: string, region: string, page: string, layout: string) => {
  const { entries, version } = await loadTournamentList();
  const tournaments = withoutDiscordSourced(entries);
  const preset = resolveListPreset({ game, region, page }, tournaments);
  const initialLayout = asTournamentLayout(layout);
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

  // The page carries ONE view of the list, not the list: the hero, one page
  // of cards and the ongoing section, for the state every visitor starts in
  // at this URL. The whole list is ~7,000 tournaments and 5 MB; inside the
  // HTML it put the title, the canonical tag and every card past the 2 MB of
  // a page Google reads. The browser fetches it instead
  // (/api/tournaments/list), and derives every other view with the same
  // function used here.
  //
  // No follows: the state rendered here has "Only followed" off, so they
  // change nothing in it, and leaving them out keeps this the same for the
  // metadata (which has no session to read) and the page.
  const now = Date.now();
  const initial = firstPaintView(
    deriveListView({
      tournaments,
      query: fallbackListState(listPreset, preset.page),
      layout: initialLayout,
      follows: [],
      now,
      // The Worker's clock is UTC; the list's "today" is the organization's.
      today: startOfDayIn(ORG_TIME_ZONE, now),
    }),
  );
  return {
    version,
    preset,
    listPreset,
    initialLayout,
    initial,
    seo: listPageSeo(preset, tournaments, initial.totalPages),
  };
});

/**
 * Public and indexable (lib/public-paths.ts). The bare list, each
 * single-filter view (`?game=overwatch`, `?region=north-america`,
 * `?region=us`) and each game inside a region group
 * (`?game=overwatch&region=north-america`) are their own indexable pages with
 * a self-referencing canonical; a game inside one country, a filter with
 * nothing upcoming, or a slug that names nothing listed is noindex (see
 * `listViewIndexable`). `?page=<n>` is page n of any of those: indexed or not
 * as its view is, canonical to itself, and noindex when the view has no such
 * page. Every other facet lives in localStorage, never the URL.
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
  const [{ version, preset, listPreset, initialLayout, initial, seo }, follows] =
    await Promise.all([
      listView(searchParams),
      userId ? discoveryFollowIds(userId) : Promise.resolve<string[]>([]),
    ]);

  return (
    <>
      {/* The trail of the URL as requested, which is what a crawler reads. A
          slug that names nothing listed has no page to place in the tree. The
          visible breadcrumb is the list's own (it follows the filters). */}
      {preset.unmatched ? null : <JsonLd data={breadcrumbJsonLd(listCrumbs(preset))} />}
      <h1 className="screen-reader-text">{seo.heading}</h1>
      {userId ? <DashboardDataRefresh tournaments /> : null}
      <MainPageRedraw page="tournaments" drawn={Date.now()} />
      <div className="ff-bubble-grid">
        <TournamentsPanel
          initial={initial}
          listVersion={version}
          initialLayout={initialLayout}
          follows={follows}
          signedIn={userId !== null}
          preset={listPreset}
          // The page actually rendered: a `?page=` past the end shows the
          // last page, and the list starts from what the HTML shows.
          urlPage={initial.page}
          syncUrl
        />
      </div>
    </>
  );
}
