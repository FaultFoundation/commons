import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { SeriesTournamentPanel } from "@/components/dashboard/tournaments/SeriesTournamentPanel";
import { getSeriesProfile, preferredTournament } from "@/lib/series-profile";
import { getSessionCached } from "@/lib/session";

export const dynamic = "force-dynamic";
// Public (lib/public-paths.ts) but never indexed: series groupings are inferred,
// revisable suggestions — not verified organizational identity — and each
// tournament in them is already indexable at its own canonical URL. Not
// disallowed in robots.txt either, or crawlers couldn't see this noindex.
export const metadata = {
  title: "Series",
  robots: { index: false },
};

/**
 * The series profile's landing panel.
 *
 * Opening a series lands on a TOURNAMENT — whatever is live, else taking
 * registrations, else next up, else the most recent (`preferredTournament`) —
 * because that is what a member following a season came for. The series'
 * identity stays in the hero's eyebrow and its Follow / claim / edit controls
 * in the hero's action row (SeriesChrome), whichever tournament is open.
 *
 * It RENDERS that tournament rather than redirecting to its `[tid]` URL: the
 * dashboard's loading boundary flushes the shell before this resolves, so a
 * `redirect()` here degrades into a client-side hop — a blank shell, then a
 * second navigation. The layout tells the shell which tournament the index
 * shows (`defaultSelectedId`), so the hero and strip agree with this panel.
 */
export default async function SeriesProfileIndex({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Renders signed out; see the layout for what a session adds.
  const session = await getSessionCached();

  const { id: routeId } = await params;
  const series = await getSeriesProfile(routeId);
  if (!series) notFound();

  const preferred = preferredTournament(series.tournaments);
  if (!preferred) {
    return (
      <p className="ff-ticket-empty">
        No tournaments have been recorded for this {series.kindLabel.toLowerCase()}{" "}
        yet.
      </p>
    );
  }

  const host = (await headers()).get("host") ?? "commons.fault.foundation";
  return (
    <SeriesTournamentPanel
      entry={preferred}
      profileId={series.profile.id}
      userId={session?.user.id ?? null}
      host={host}
    />
  );
}
