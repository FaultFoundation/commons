import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { BracketView } from "@/components/tournaments/BracketView";
import { RoundRobinView } from "@/components/dashboard/tournaments/RoundRobinView";
import { TournamentLinkTracker } from "@/components/dashboard/tournaments/TournamentLinkTracker";
import { formatViewKind } from "@/lib/tournament-format";
import { rrGroupsFromSnapshot } from "@/lib/round-robin-shared";
import { gameName, internalTournamentSeo } from "@/lib/seo";
import { getOrRefreshSnapshot, getTournament } from "@/lib/tournaments";
import {
  TOURNAMENT_FORMAT_LABELS,
  isPublic,
  isTournamentId,
  type BracketSnapshot,
} from "@/lib/tournaments-shared";
import { TOURNAMENT_STAGE_LABELS, tournamentStage } from "@/lib/tournament-stage";
import { outboundLink } from "@/lib/outbound-links";

// Reads the per-request D1 binding.
export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// The public bracket, at /t/<id>/.
//
// The short, shell-less share link, and the canonical URL search engines index
// for an internal tournament — /tournaments/<id>/ (the same tournament inside
// the portal rail, also public now) points its canonical tag here, and the
// sitemap lists this URL (lib/tournaments-shared.ts `canonicalTournamentPath`).
// The id is the whole URL — no cosmetic name slug — so the link is short and
// never goes stale on a rename. Deliberately signed-out-safe: no session read,
// nothing gated. A draft tournament 404s so its existence stays private.
// ---------------------------------------------------------------------------

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const tournament = isTournamentId(id) ? await getTournament(id) : null;

  if (!tournament || !isPublic(tournament.status)) {
    return { title: "Tournament", robots: { index: false } };
  }
  // Title, description, canonical (this page), link preview with the banner,
  // shared with the in-portal /tournaments/<id>/ page (lib/seo.ts).
  return (await internalTournamentSeo(tournament)).metadata;
}

export default async function PublicBracketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (!isTournamentId(id)) notFound();

  const tournament = await getTournament(id);
  // A draft tournament is staff-only; 404 rather than 403 keeps its existence
  // out of the answer.
  if (!tournament || !isPublic(tournament.status)) notFound();

  const [snapshot, seo, game] = await Promise.all([
    getOrRefreshSnapshot(tournament),
    internalTournamentSeo(tournament),
    // The same cached read the SEO helper makes; here it names the game in
    // the page's analytics events.
    tournament.gameId ? gameName(tournament.gameId) : Promise.resolve(null),
  ]);
  const initial: BracketSnapshot = {
    ...snapshot.payload,
    version: snapshot.version,
    nextPollMs:
      tournament.status === "completed" || tournament.status === "cancelled"
        ? null
        : 60_000,
  };

  // A round robin renders the purpose-built RoundRobinView (matrix + graph +
  // schedule); the .ff-dash wrapper gives its bubbles the portal density tokens
  // this standalone page otherwise lacks. Standings stay in BracketView, whose
  // round-robin table computes W–L–Pts. Everything else keeps the bracket.
  const isRoundRobin = formatViewKind(tournament.format) === "roundrobin";

  return (
    <main className="ff-bracket-page" data-ga-scope>
      <JsonLd data={seo.jsonLd} />
      {/* This is the URL a shared or searched-for internal tournament lands
          on, so its views and outbound clicks are reported like the portal
          page's (the tracker counts clicks inside `data-ga-scope`). */}
      <TournamentLinkTracker id={tournament.id} name={tournament.name} game={game} />
      <Breadcrumbs items={seo.crumbs} />
      <header className="ff-bracket-page__head">
        <h1 className="ff-bracket-page__title">{tournament.name}</h1>
        <p className="ff-bracket-page__sub">
          {TOURNAMENT_FORMAT_LABELS[tournament.format] ?? tournament.format}
          {" · "}
          {
            TOURNAMENT_STAGE_LABELS[
              tournamentStage(
                {
                  status: tournament.status,
                  registrationOpensAt: tournament.registrationOpensAt?.getTime(),
                  registrationClosesAt: tournament.registrationClosesAt?.getTime(),
                  signUps: tournament.status === "registration" ? "open" : null,
                },
                Date.now(),
              )
            ]
          }
          {tournament.startsAt
            ? ` · ${tournament.startsAt.toLocaleDateString(undefined, {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}`
            : ""}
        </p>
        {outboundLink(tournament.rulesUrl) ? (
          <a
            className="ff-btn ff-btn--outline ff-btn--sm"
            href={tournament.rulesUrl ?? undefined}
            target="_blank"
            rel="noreferrer noopener"
            data-ga-link="rules"
          >
            Rules
          </a>
        ) : null}
      </header>

      {isRoundRobin ? (
        <div className="ff-dash">
          <RoundRobinView groups={rrGroupsFromSnapshot(initial)} />
          <BracketView
            tournamentId={tournament.id}
            initial={initial}
            showBracket={false}
            standingsHeading="Standings"
          />
        </div>
      ) : (
        <BracketView tournamentId={tournament.id} initial={initial} />
      )}
    </main>
  );
}
