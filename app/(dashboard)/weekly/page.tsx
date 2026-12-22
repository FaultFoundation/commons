import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache } from "react";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { WeeklyRoundup } from "@/components/dashboard/weekly/WeeklyRoundup";
import { breadcrumbJsonLd } from "@/lib/seo";
import { pageCrumbs, previewMetadata } from "@/lib/seo-shared";
import { loadTournamentEntries } from "@/lib/tournament-entries";
import { withoutDiscordSourced } from "@/lib/tournaments-shared";
import {
  WEEKLY_PATH,
  WEEKLY_TITLE,
  buildWeeklyRoundup,
  weeklyDescription,
} from "@/lib/weekly-shared";

// Reads the cached tournament list (D1) per request.
export const dynamic = "force-dynamic";

/**
 * The roundup, from the one cached tournament list. Both this and
 * `loadTournamentEntries` are React-`cache`d, so the metadata and the page
 * share a single read AND a single build — a pass over the whole catalog is
 * Worker CPU worth paying once. Discord-sourced tournaments stay Series-only,
 * as on every public surface.
 */
const roundup = cache(async () =>
  buildWeeklyRoundup(withoutDiscordSourced(await loadTournamentEntries()), Date.now()),
);

/** Public and indexable (lib/public-paths.ts), self-canonical. The description
    is built from counts and dates only. */
export async function generateMetadata(): Promise<Metadata> {
  const description = weeklyDescription((await roundup())[0]);
  return {
    title: { absolute: WEEKLY_TITLE },
    description,
    alternates: { canonical: WEEKLY_PATH },
    ...previewMetadata({ title: WEEKLY_TITLE, description, url: WEEKLY_PATH }),
  };
}

/** Esports Commons › Weekly Roundup, shown above the roundup and in its
    structured data. */
const CRUMBS = pageCrumbs("Weekly Roundup", WEEKLY_PATH);

// Renders signed out, and reads nothing member-specific: the roundup is the
// same global data for every viewer.
export default async function WeeklyPage() {
  const [weeks, hdrs] = await Promise.all([roundup(), headers()]);
  const host = hdrs.get("host") ?? "commons.fault.foundation";
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(CRUMBS)} />
      <h1 className="screen-reader-text">Weekly Tournament Roundup</h1>
      <Breadcrumbs items={CRUMBS} />
      <WeeklyRoundup weeks={weeks} origin={`https://${host}`} />
    </>
  );
}
