import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isPublicPortalPath } from "@/lib/public-paths";
import { getSessionCached } from "@/lib/session";
import { PATHNAME_HEADER } from "@/middleware";

export const dynamic = "force-dynamic";

// Shared across member tabs: only the content below this layout is replaced
// by loading.tsx. The tournament pages and /weekly/ render signed out
// (lib/public-paths.ts), so with no session this only redirects off a
// non-public path.
//
// This is a convenience, not the gate. A layout is not re-rendered on client
// navigation, so a signed-out visitor who clicks from /tournaments/ to a member
// tab is stopped only by that page's own session check — and the pathname
// header is set by middleware, which does not run on every path. A missing
// header therefore reads as "not public", and every member page keeps its own
// `redirect("/login/")` (or AdminGate).
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const [session, requestHeaders] = await Promise.all([getSessionCached(), headers()]);
  if (!session && !isPublicPortalPath(requestHeaders.get(PATHNAME_HEADER))) {
    redirect("/login/");
  }
  return <DashboardShell>{children}</DashboardShell>;
}
