import type { ReactNode } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isHeadFirstClient } from "@/lib/crawlers";
import { isPublicPortalPath } from "@/lib/public-paths";
import { tournamentPageIsMissing } from "@/lib/seo";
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
//
// It is also the last place a status code can still be chosen. Everything
// below renders inside loading.tsx's boundary, after the shell has been sent
// with a 200, so a page's own `notFound()` only swaps the content. That left
// the address of a tournament its provider had deleted answering 200 to
// search engines, which keep such a page (as a "soft 404") instead of dropping
// it. So a tournament URL that names nothing is answered 404 from here, for
// crawlers: the clients Next already holds the response for until the page's
// metadata is read (lib/crawlers.ts), which is this same tournament read, so
// the check costs them nothing. For a person's browser it would hold back the
// shell on every tournament page for the length of that read; a person gets
// the same "not found" content with a 200, as before.
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const [session, requestHeaders] = await Promise.all([getSessionCached(), headers()]);
  const pathname = requestHeaders.get(PATHNAME_HEADER);
  if (!session && !isPublicPortalPath(pathname)) {
    redirect("/login/");
  }
  if (
    isHeadFirstClient(requestHeaders.get("user-agent")) &&
    (await tournamentPageIsMissing(pathname))
  ) {
    notFound();
  }
  return <DashboardShell>{children}</DashboardShell>;
}
