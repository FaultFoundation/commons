"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { PageLoading } from "@/components/PageLoading";
import { isHeadFirstClient } from "@/lib/crawlers";
import { pageRedraw } from "@/lib/page-redraw";

// Fires the on-demand top-up when anyone opens an external tournament, signed
// in or not: POSTs the refresh route (which asks the scraper to re-pull it),
// and only when the projection actually changed does it re-render the server
// page with the fresh data. The page has already painted from cache, so this
// is purely additive — a brief loading bar while the bracket catches up, never
// a blank state. Anything but `refreshed: true` (the scraper's lease says the
// copy is fresh, its hourly cap says `busy`, a timeout, a refusal) leaves the
// cached view as it is.
//
// The indicator starts hidden and appears in the effect, so the server's HTML
// never contains a loading message: that HTML is what a search engine indexes, and
// the tournament pages are public. A crawler that runs the script is turned
// back here as well as by the route, which saves it the request.
export function ExternalTournamentRefresh({ id }: { id: string }) {
  const router = useRouter();
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (isHeadFirstClient(navigator.userAgent)) return;
    let cancelled = false;
    const page = pageRedraw(router);
    setUpdating(true);
    (async () => {
      try {
        const res = await fetch(
          `/api/tournaments/external/${encodeURIComponent(id)}/refresh`,
          { method: "POST" },
        );
        const data = (await res.json().catch(() => ({}))) as {
          refreshed?: boolean;
        };
        if (!cancelled && res.ok && data.refreshed === true) page.redraw();
      } catch {
        // Best-effort: the cached view is already on screen.
      } finally {
        if (!cancelled) setUpdating(false);
      }
    })();
    return () => {
      cancelled = true;
      page.stop();
    };
  }, [id, router]);

  return updating ? <PageLoading label="Updating this tournament…" /> : null;
}
