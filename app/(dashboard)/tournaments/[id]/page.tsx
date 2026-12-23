import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { JsonLd } from "@/components/JsonLd";
import { ExternalTournamentView } from "@/components/dashboard/tournaments/ExternalTournamentView";
import { InternalTournamentView } from "@/components/dashboard/tournaments/InternalTournamentView";
import { getExternalTournament } from "@/lib/external-tournaments";
import { externalTournamentSeo, internalTournamentSeo } from "@/lib/seo";
import { getSessionCached } from "@/lib/session";
import { getTournament } from "@/lib/tournaments";
import {
  canonicalTournamentPath,
  isPublic,
  isTournamentId,
  tournamentIdFromParam,
  tournamentShareText,
} from "@/lib/tournaments-shared";

// Reads the session (optional here) and D1 per request.
export const dynamic = "force-dynamic";

/** Missing, draft, or otherwise not ours to index: a plain title, no canonical
    pointing at a page that 404s (the same fallback `/t/[id]` uses). */
const UNLISTED: Metadata = { title: "Tournament", robots: { index: false } };

/**
 * Public and indexable (lib/public-paths.ts), so every tournament gets its own
 * title, description, canonical, link preview and JSON-LD (lib/seo.ts). Shares
 * the page's reads: `getExternalTournament`, `getTournament` and the game
 * lookup are React-`cache`d, and the param goes through the same
 * `tournamentIdFromParam` as the page so the cache keys match.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const id = tournamentIdFromParam((await params).id);

  if (!isTournamentId(id)) {
    const external = await getExternalTournament(id);
    return external ? externalTournamentSeo(external).metadata : UNLISTED;
  }

  const tournament = await getTournament(id);
  if (!tournament || !isPublic(tournament.status)) return UNLISTED;
  // The short public bracket `/t/<id>/` is the internal tournament's canonical
  // URL; this in-portal page is the same tournament with the rail.
  return (await internalTournamentSeo(tournament)).metadata;
}

/**
 * The standalone tournament page.
 *
 * It is only a router: the id decides which of the two views renders. A
 * tournament has this one page. A league page lists its tournaments and each
 * card opens here (the older address that showed a tournament inside its
 * series, `/tournaments/discovery/<series>/<tid>/`, 308s here in middleware).
 *
 * The param is `<name>-<game>-<source>_<rest>` for an external tournament (see
 * `tournamentPagePath`); only the id half is read, so an outdated slug still
 * resolves and the canonical tag names the current one. The redirect from the
 * old percent-encoded form happens in middleware, not here: below the
 * dashboard loading boundary the response has already started streaming, so a
 * `redirect()` here would degrade to a client-side hop instead of a real 308.
 *
 * Renders signed out (lib/public-paths.ts). A visitor gets the same read-only
 * view, and an external tournament's after-paint scraper refresh runs for them
 * too (its route checks the request, not a session: lib/external-refresh.ts).
 * The member-only piece is the registerable teams, and the actions behind it
 * re-check the session.
 */
export default async function TournamentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = tournamentIdFromParam((await params).id);
  const [hdrs, session] = await Promise.all([headers(), getSessionCached()]);
  const userId = session?.user.id ?? null;

  const host = hdrs.get("host") ?? "commons.fault.foundation";

  // External (start.gg / FACEIT / LeagueOS) tournaments carry a `source:`
  // prefixed id and are served the branded read-only view from the cen-sql
  // projection. Internal Challonge-backed tournaments (6-digit ids) fall
  // through to the flow below.
  if (!isTournamentId(id)) {
    const external = await getExternalTournament(id);
    if (!external) notFound();
    // One trail for both: the links above the hero and the BreadcrumbList.
    const seo = externalTournamentSeo(external);
    return (
      <>
        <JsonLd data={seo.jsonLd} />
        <ExternalTournamentView
          tournament={external}
          crumbs={seo.crumbs}
          shareUrl={`https://${host}${canonicalTournamentPath(external.id, external.name, external.game)}`}
          shareMessage={tournamentShareText(external.name)}
        />
      </>
    );
  }

  const tournament = await getTournament(id);
  // Drafts are staff-only; members can't see them.
  if (!tournament || !isPublic(tournament.status)) notFound();

  // No JSON-LD here: this page's canonical is `/t/<id>/`, which carries it.
  // The visible breadcrumb is the same trail; its game lookup is the cached
  // read the metadata above already made.
  const { crumbs } = await internalTournamentSeo(tournament);
  return (
    <InternalTournamentView
      tournament={tournament}
      userId={userId}
      host={host}
      crumbs={crumbs}
    />
  );
}
