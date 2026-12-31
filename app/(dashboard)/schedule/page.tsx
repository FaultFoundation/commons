import type { Metadata } from "next";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { ScheduleView } from "@/components/dashboard/schedule/ScheduleView";
import { listUpcomingExternalScheduleEntries } from "@/lib/external-tournaments";
import { getSessionCached } from "@/lib/session";
import { getAccountLinksCached } from "@/lib/account-links";
import { DashboardDataRefresh } from "@/components/dashboard/DashboardDataRefresh";
import { MainPageRedraw } from "@/components/dashboard/MainPageRedraw";
import { SCHEDULE_PATH } from "@/lib/public-paths";
import { loadSchedule } from "@/lib/schedule";
import { breadcrumbJsonLd } from "@/lib/seo";
import { PLATFORMS_TEXT, pageCrumbs, pageTitle, previewMetadata } from "@/lib/seo-shared";

// Reads the session and D1: always rendered per request.
export const dynamic = "force-dynamic";

const TITLE = pageTitle("Esports Match Schedule: Upcoming Tournament Matches");
const DESCRIPTION = `A calendar of upcoming esports tournament matches and start dates from ${PLATFORMS_TEXT}, free and run by the nonprofit Fault Foundation.`;

/** Public and indexable (lib/public-paths.ts), self-canonical. */
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: SCHEDULE_PATH },
  ...previewMetadata({ title: TITLE, description: DESCRIPTION, url: SCHEDULE_PATH }),
};

const CRUMBS = pageCrumbs("Schedule", SCHEDULE_PATH);

/**
 * Renders signed out. A visitor gets the All Matches calendar: the scraped,
 * global list every viewer shares (cached, lib/public-schedule-cache.ts).
 * Everything about a member is read only with a session: their own matches
 * and results, their connected accounts, and the after-paint provider sync,
 * whose route is member-only.
 */
export default async function SchedulePage() {
  const session = await getSessionCached();
  const userId = session?.user.id ?? null;
  // Cached calendar and account links only; provider work starts after paint.
  const [mine, allUpcoming, connects] = await Promise.all([
    userId ? loadSchedule(userId) : null,
    listUpcomingExternalScheduleEntries(),
    userId ? getAccountLinksCached(userId) : [],
  ]);
  const anyConnected = connects.some((c) => ["faceit", "startgg", "challonge"].includes(c.providerId));

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(CRUMBS)} />
      <h1 className="screen-reader-text">Schedule</h1>
      <Breadcrumbs items={CRUMBS} />
      {userId ? <DashboardDataRefresh schedule /> : null}
      <MainPageRedraw page="schedule" drawn={Date.now()} />
      <ScheduleView
        allUpcoming={allUpcoming}
        upcoming={mine?.upcoming ?? []}
        past={mine?.past ?? []}
        anyConnected={anyConnected}
        signedIn={userId !== null}
      />
    </>
  );
}
