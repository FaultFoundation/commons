import { discoveryFollowIds } from "@/lib/discovery";
import { getSessionCached } from "@/lib/session";
import { DashboardDataRefresh } from "@/components/dashboard/DashboardDataRefresh";
import type { Metadata } from "next";
import { PackedTournamentsPanel } from "@/components/dashboard/tournaments/PackedTournamentsPanel";
import { packTournamentEntries } from "@/lib/tournament-wire";
import { cookies } from "next/headers";

import { loadTournamentEntries } from "@/lib/tournament-entries";
import {
  TOURNAMENT_LAYOUT_COOKIE,
  asTournamentLayout,
  withoutDiscordSourced,
} from "@/lib/tournaments-shared";

// Reads the session (optional here), a cookie and D1 per request.
export const dynamic = "force-dynamic";

// Public and indexable: the list is the same global data for every viewer
// (lib/public-paths.ts). Its filters/pagination live in localStorage, not the
// URL, so the one canonical is the bare list.
export const metadata: Metadata = {
  title: "Tournaments",
  description:
    "Browse esports tournaments on The Commons — brackets, standings and results " +
    "for events run by The Fault Foundation and on start.gg, FACEIT and Challonge.",
  alternates: { canonical: "/tournaments/" },
};

// Renders signed out. The layout only supplies the shell; the member-specific
// pieces — follows and the after-paint provider refresh — are read only when
// there is a session (their APIs are member-only anyway).
export default async function TournamentsPage() {
  const session = await getSessionCached();
  const userId = session?.user.id ?? null;
  // Internal (Challonge-backed) + external (cen-sql projection) tournaments,
  // merged into one unified list — the same loader the Home board's pinned
  // Tournaments bubble uses, so the two can't disagree.
  const [entries, follows, cookieJar] = await Promise.all([
    loadTournamentEntries(),
    userId ? discoveryFollowIds(userId) : Promise.resolve<string[]>([]),
    cookies(),
  ]);
  // Discord-sourced tournaments are Series-tab only, so they never reach the
  // general list — including its counts, filters, pagination and featured hero.
  const tournaments = withoutDiscordSourced(entries);
  const initialLayout = asTournamentLayout(
    cookieJar.get(TOURNAMENT_LAYOUT_COOKIE)?.value,
  );

  return (
    <>
      <h1 className="screen-reader-text">Tournaments</h1>
      {userId ? <DashboardDataRefresh tournaments /> : null}
      <div className="ff-bubble-grid">
        <PackedTournamentsPanel
          tournaments={packTournamentEntries(tournaments)}
          initialLayout={initialLayout}
          follows={follows}
          signedIn={userId !== null}
        />
      </div>
    </>
  );
}
