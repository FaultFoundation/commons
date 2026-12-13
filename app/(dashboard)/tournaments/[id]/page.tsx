import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { sourceKey } from "@/components/brand/SourceLogo";
import { ExternalTournamentView } from "@/components/dashboard/tournaments/ExternalTournamentView";
import { InternalTournamentView } from "@/components/dashboard/tournaments/InternalTournamentView";
import { SOURCE_LABELS } from "@/components/dashboard/tournaments/tournament-view-shared";
import { isTestTournamentName } from "@/lib/discovery-audience";
import { getExternalTournament } from "@/lib/external-tournaments";
import { listGames } from "@/lib/games";
import { getSessionCached } from "@/lib/session";
import { getTournament } from "@/lib/tournaments";
import {
  canonicalTournamentPath,
  formatEasternDate,
  isDiscordSourced,
  isPublic,
  isTournamentId,
  tournamentShareText,
} from "@/lib/tournaments-shared";

// Reads the session (optional here) and D1 per request.
export const dynamic = "force-dynamic";

/** Decode a route param, tolerating a malformed sequence rather than throwing. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Missing, draft, or otherwise not ours to index: a plain title, no canonical
    pointing at a page that 404s (the same fallback `/t/[id]` uses). */
const UNLISTED: Metadata = { title: "Tournament", robots: { index: false } };

/**
 * "Overwatch 2 tournament on start.gg, Sep 4, 2026 (ET). Bracket, standings and
 * results on The Commons." Built only from our own structured facts — never
 * from the provider's description/About text, which is organizer-written prose
 * (often markdown mixed with raw HTML) we neither control nor vouch for.
 */
function describeTournament({
  game,
  startAt,
  where,
}: {
  game: string | null;
  startAt: Date | null;
  /** "on start.gg" / "run by The Fault Foundation". */
  where: string;
}): string {
  const date = startAt ? `, ${formatEasternDate(startAt)} (ET)` : "";
  return `${game ?? "Esports"} tournament ${where}${date}. Bracket, standings and results on The Commons.`;
}

/**
 * Public and indexable (lib/public-paths.ts), so every tournament gets its own
 * title, description and canonical. Shares the page's reads: both
 * `getExternalTournament` and `getTournament` are React-`cache`d, and the id is
 * decoded exactly as the page decodes it so the cache key matches.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const id = safeDecode((await params).id);

  if (!isTournamentId(id)) {
    const external = await getExternalTournament(id);
    if (!external) return UNLISTED;
    const source = sourceKey(external.source);
    return {
      title: external.name,
      description: describeTournament({
        game: external.game,
        startAt: external.startAt,
        where: `on ${SOURCE_LABELS[source] ?? external.source}`,
      }),
      alternates: { canonical: canonicalTournamentPath(id) },
      // Discord-sourced tournaments are experimental and shown only inside a
      // series; test events are dropped from the list. Neither is kept out of
      // reach by URL, but neither belongs in a search index (or the sitemap).
      ...(isDiscordSourced(external) || isTestTournamentName(external.name)
        ? { robots: { index: false } }
        : {}),
    };
  }

  const tournament = await getTournament(id);
  if (!tournament || !isPublic(tournament.status)) return UNLISTED;
  // The row carries only the game id; the registry is a small seeded table.
  let game: string | null = null;
  if (tournament.gameId) {
    try {
      game = (await listGames()).find((g) => g.id === tournament.gameId)?.name ?? null;
    } catch {
      game = null;
    }
  }
  return {
    title: tournament.name,
    description: describeTournament({
      game,
      startAt: tournament.startsAt,
      where: `run by ${SOURCE_LABELS.commons}`,
    }),
    // The short public bracket `/t/<id>/` is the internal tournament's
    // canonical URL; this in-portal page is the same tournament with the rail.
    alternates: { canonical: canonicalTournamentPath(id) },
    ...(isTestTournamentName(tournament.name) ? { robots: { index: false } } : {}),
  };
}

/**
 * The standalone tournament page.
 *
 * It is now only a router: the id decides which of the two views renders, and
 * both of those are components shared with the series profile's in-page
 * tournament strip (`/tournaments/discovery/<series>/<tid>/`), so a tournament
 * looks and behaves the same whichever way it was opened.
 *
 * Renders signed out (lib/public-paths.ts). A visitor gets the same read-only
 * view; the member-only pieces — registerable teams and the after-paint
 * scraper refresh — need a session, and their actions/routes re-check it.
 */
export default async function TournamentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  // External ids carry a `source:` prefix, so the card links encode them; Next
  // hands the param back still-encoded. Internal 6-digit ids are unaffected.
  const id = safeDecode(rawId);
  const [hdrs, session] = await Promise.all([headers(), getSessionCached()]);
  const userId = session?.user.id ?? null;

  const host = hdrs.get("host") ?? "commons.fault.foundation";

  // External (start.gg / FACEIT) tournaments carry a `source:` prefixed id and
  // are served the branded read-only view from the cen-sql projection. Internal
  // Challonge-backed tournaments (6-digit ids) fall through to the flow below.
  if (!isTournamentId(id)) {
    const external = await getExternalTournament(id);
    if (!external) notFound();
    return (
      <>
        <h1 className="screen-reader-text">{external.name}</h1>
        <ExternalTournamentView
          tournament={external}
          shareUrl={`https://${host}/tournaments/${encodeURIComponent(id)}/`}
          shareMessage={tournamentShareText(external.name)}
          refresh={userId !== null}
        />
      </>
    );
  }

  const tournament = await getTournament(id);
  // Drafts are staff-only; members can't see them.
  if (!tournament || !isPublic(tournament.status)) notFound();

  return (
    <InternalTournamentView
      tournament={tournament}
      userId={userId}
      host={host}
    />
  );
}
