import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ProfilePage, profileMetadata } from "@/components/dashboard/series/ProfilePage";
import { organizerUsersPath } from "@/lib/discovery-shared";
import { resolveOrganizerAddress, type ResolvedOrganizer } from "@/lib/organizers";

export const dynamic = "force-dynamic";

// An organizer's page, at the organizer's own number (cen-sql `organizers`,
// the scraper's migration 0034; lib/organizers.ts). Public and noindex, like
// the league pages: it is the same page
// (components/dashboard/series/ProfilePage.tsx). A number that was merged
// into another moves the visitor to the one that will last, and so does a
// four-digit number from before the numbers became seven digits
// (/users/1492/ opens /users/1001492/).
async function resolve(param: string): Promise<ResolvedOrganizer | null> {
  if (!/^[1-9]\d{0,9}$/.test(param)) return null;
  const found = await resolveOrganizerAddress(Number(param));
  // The page is gathered under its accounts' profile ids; one with no page
  // address stored on any account has nothing to show.
  return found && found.accounts.some((account) => account.profileId) ? found : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const found = await resolve((await params).id);
  const first = found?.accounts.find((account) => account.profileId)?.profileId;
  return first ? profileMetadata(first) : { title: "Organizer", robots: { index: false } };
}

export default async function OrganizerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const found = await resolve((await params).id);
  if (!found) notFound();
  if (found.redirectedFrom != null) redirect(organizerUsersPath(found.number));
  const profiles = found.accounts.flatMap((account) => (account.profileId ? [account.profileId] : []));
  return (
    <ProfilePage
      routeId={profiles[0]}
      usersPath={organizerUsersPath(found.number)}
      organizer={{ number: found.number, accounts: found.accounts }}
    />
  );
}
