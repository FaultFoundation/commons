import type { Metadata } from "next";
import { cookies } from "next/headers";

import { DashboardDataRefresh } from "@/components/dashboard/DashboardDataRefresh";
import { PackedTournamentsPanel } from "@/components/dashboard/tournaments/PackedTournamentsPanel";
import { discoveryFollowIds } from "@/lib/discovery";
import {
  listPageSeo,
  previewMetadata,
  resolveListPreset,
} from "@/lib/seo-shared";
import { getSessionCached } from "@/lib/session";
import { loadTournamentEntries } from "@/lib/tournament-entries";
import { packTournamentEntries } from "@/lib/tournament-wire";
import {
  TOURNAMENT_LAYOUT_COOKIE,
  asTournamentLayout,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";

// Reads the session (optional here), a cookie, the query and D1 per request.
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The listed tournaments plus what this URL's `?game=` / `?region=` preset
 * resolves to. `loadTournamentEntries` is React-`cache`d, so the metadata and
 * the page share one read of the cached list.
 *
 * Discord-sourced tournaments are Series-tab only, so they never reach the
 * general list — including its counts, filters, pagination and featured hero.
 */
async function listView(searchParams: SearchParams) {
  const [params, entries] = await Promise.all([searchParams, loadTournamentEntries()]);
  const tournaments = withoutDiscordSourced(entries);
  const preset = resolveListPreset(params, tournaments);
  return { tournaments, preset, seo: listPageSeo(preset, tournaments) };
}

/**
 * Public and indexable (lib/public-paths.ts). The bare list and each
 * single-filter view (`?game=overwatch`, `?region=us`) are their own indexable
 * pages with a self-referencing canonical; a game+region combination, a filter
 * with nothing upcoming, or a slug that names nothing listed is noindex (see
 * `listPageSeo`). Every other facet lives in localStorage, never the URL.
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
  const [{ tournaments, preset, seo }, follows, cookieJar] = await Promise.all([
    listView(searchParams),
    userId ? discoveryFollowIds(userId) : Promise.resolve<string[]>([]),
    cookies(),
  ]);
  const initialLayout = asTournamentLayout(
    cookieJar.get(TOURNAMENT_LAYOUT_COOKIE)?.value,
  );

  return (
    <>
      <h1 className="screen-reader-text">{seo.heading}</h1>
      {userId ? <DashboardDataRefresh tournaments /> : null}
      <div className="ff-bubble-grid">
        <PackedTournamentsPanel
          tournaments={packTournamentEntries(tournaments)}
          initialLayout={initialLayout}
          follows={follows}
          signedIn={userId !== null}
          // The URL's filter is rendered on the server — so the HTML a search
          // engine reads is the filtered list — and wins over the visitor's
          // remembered filters once the list hydrates.
          preset={
            preset.game || preset.region
              ? {
                  games: preset.game ? [preset.game] : [],
                  countries: preset.region ? [preset.region] : [],
                }
              : null
          }
          syncUrl
        />
      </div>
    </>
  );
}
