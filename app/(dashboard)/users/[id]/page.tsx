import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProfilePage, profileMetadata } from "@/components/dashboard/series/ProfilePage";
import { organizerUsersPath } from "@/lib/discovery-shared";
import { organizerProfileId } from "@/lib/league";

export const dynamic = "force-dynamic";

// An organizer's page, at the number the scraper gave the account
// (cen-sql `ext_organizers.number`). Public and noindex, like the league
// pages: it is the same page (components/dashboard/series/ProfilePage.tsx).
async function resolve(param: string): Promise<{ number: number; profileId: string } | null> {
  if (!/^[1-9]\d{0,9}$/.test(param)) return null;
  const number = Number(param);
  const profileId = await organizerProfileId(number);
  return profileId ? { number, profileId } : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const found = await resolve((await params).id);
  return found ? profileMetadata(found.profileId) : { title: "Organizer", robots: { index: false } };
}

export default async function OrganizerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const found = await resolve((await params).id);
  if (!found) notFound();
  return <ProfilePage routeId={found.profileId} usersPath={organizerUsersPath(found.number)} />;
}
