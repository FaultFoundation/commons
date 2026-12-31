"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { PageLoading } from "@/components/PageLoading";
import { isHeadFirstClient } from "@/lib/crawlers";
import { pageRedraw } from "@/lib/page-redraw";

/** Rounds asked for in one visit, across the organizer's accounts. A round
    stores up to 125 tournaments, so this covers about 500; an organizer with
    more carries on at the next visit, from where this one stopped. */
const MAX_ROUNDS = 4;

/**
 * Checks an organizer on its platform when its page is opened (owner,
 * 2026-12-25: "when a page is open, it shows the same loading and does a
 * quick check of the organizer's pages ... and updates the page"). The same
 * shape as a tournament's refresh (ExternalTournamentRefresh):
 *
 * - The page has already painted from what is stored; this only adds to it.
 * - Each of the organizer's accounts is asked for in turn (one today; more
 *   once accounts on several platforms are linked). The scraper reads the
 *   account's profile, what it created and what it helps run, a bounded
 *   amount per round, and says whether more is left.
 * - The page re-renders after a round that changed something, so a long
 *   history fills in while the visitor watches, and stops after MAX_ROUNDS.
 * - Anything else (checked recently, the scraper busy or not reachable, a
 *   refusal) leaves the page as it is.
 *
 * The loading bar appears in the effect, so it is never in the server's HTML,
 * and a crawler that runs the script is turned back here and by the route.
 */
export function OrganizerRefresh({ number, accounts }: { number: number; accounts: string[] }) {
  const router = useRouter();
  const [updating, setUpdating] = useState(false);
  const key = accounts.join("|");

  useEffect(() => {
    if (isHeadFirstClient(navigator.userAgent)) return;
    let cancelled = false;
    const page = pageRedraw(router);
    setUpdating(true);
    (async () => {
      let rounds = 0;
      try {
        for (const account of key.split("|")) {
          let skip = 0;
          while (!cancelled && account && rounds < MAX_ROUNDS) {
            rounds += 1;
            const res = await fetch(`/api/organizers/${number}/refresh`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ account, skip }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              changed?: boolean;
              more?: boolean;
              skip?: number;
            };
            if (cancelled || !res.ok) break;
            if (data.changed === true) page.redraw();
            if (data.more !== true) break;
            skip = typeof data.skip === "number" ? data.skip : 0;
          }
        }
      } catch {
        // Best-effort: what is stored is already on screen.
      } finally {
        if (!cancelled) setUpdating(false);
      }
    })();
    return () => {
      cancelled = true;
      page.stop();
    };
  }, [number, key, router]);

  return updating ? <PageLoading label="Checking for new tournaments…" /> : null;
}
