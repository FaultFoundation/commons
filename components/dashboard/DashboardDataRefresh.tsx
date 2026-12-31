"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { VISITOR_REFRESH_MS, markRefreshed, refreshDue } from "@/lib/refresh-limit";

const TOURNAMENTS_KEY = "tournament-list";

/** Cached content paints first. TTLs are enforced in D1, including across tabs.
    The tournaments source is also asked for at most once in 30 minutes per
    browser, so going back to the list does not ask again (lib/refresh-limit.ts). */
export function DashboardDataRefresh({
  schedule = false,
  tournaments = false,
}: {
  schedule?: boolean;
  tournaments?: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    const askTournaments = tournaments && refreshDue(TOURNAMENTS_KEY, VISITOR_REFRESH_MS);
    if (!schedule && !askTournaments) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/dashboard/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ schedule, tournaments: askTournaments }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) return;
        if (askTournaments) markRefreshed(TOURNAMENTS_KEY);
        const result = await response.json() as { refreshed?: boolean };
        if (!cancelled && result.refreshed === true) router.refresh();
      } catch {
        // The stored view remains usable during provider outages.
      }
    })();
    return () => { cancelled = true; };
  }, [router, schedule, tournaments]);
  return null;
}
