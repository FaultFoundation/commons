"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** How often one loaded document asks about the tournaments source: going back to the
    list mounts this again, and must not ask every time (owner, 2026-12-31). */
const TOURNAMENTS_EVERY_MS = 5 * 60 * 1000;
/** When it last answered; kept until the document is reloaded. */
let tournamentsAnsweredAt = 0;

/** Cached content paints first. TTLs are enforced in D1, including across tabs.
    The schedule source has no limit here: its own is 15 minutes per provider,
    and an account connected a moment ago has to be read at once. */
export function DashboardDataRefresh({
  schedule = false,
  tournaments = false,
}: {
  schedule?: boolean;
  tournaments?: boolean;
}) {
  const router = useRouter();
  useEffect(() => {
    const askTournaments = tournaments && Date.now() - tournamentsAnsweredAt >= TOURNAMENTS_EVERY_MS;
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
        if (askTournaments) tournamentsAnsweredAt = Date.now();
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
