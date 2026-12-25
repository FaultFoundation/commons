import type { Metadata } from "next";

import { ProfilePage, profileMetadata } from "@/components/dashboard/series/ProfilePage";

export const dynamic = "force-dynamic";

// The page itself is components/dashboard/series/ProfilePage.tsx, shared with
// an organizer's own address, /users/<number>/.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  return profileMetadata((await params).id);
}

export default async function LeaguePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <ProfilePage routeId={(await params).id} />;
}
