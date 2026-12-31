"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { PageLoading } from "@/components/PageLoading";
import { isHeadFirstClient } from "@/lib/crawlers";
import { VISITOR_REFRESH_MS, markRefreshed, pageRedraw, refreshDue } from "@/lib/refresh-limit";

// Checks a tournament's linked rules documents when its page opens. The page
// is already on screen with the saved text; this asks the server to look at
// each file again and, only when what is saved is now different from what the
// page was drawn from, draws the page again with the new text. So an edited
// document shows up in the same visit.
//
// Separate from ExternalTournamentRefresh, which reads the tournament itself
// and is skipped when that was just done: a document can change at any time.
// So the check itself runs on every open, with no limit per visitor; only its
// loading bar is held to once in 30 minutes per tournament, so going in and
// out of a page does not keep showing it.
// Like it, nothing here is in the server's HTML, and crawlers do not run it.
export function RulebookCheck({ id, documents, version }: { id: string; documents: string; version: string }) {
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  const drawnFrom = useRef(version);
  drawnFrom.current = version;

  useEffect(() => {
    if (isHeadFirstClient(navigator.userAgent)) return;
    let cancelled = false;
    const page = pageRedraw(router);
    const key = `rules:${id}`;
    setChecking(refreshDue(key, VISITOR_REFRESH_MS));
    (async () => {
      try {
        const res = await fetch(`/api/tournaments/external/${encodeURIComponent(id)}/rulebooks`, { method: "POST" });
        const data = (await res.json().catch(() => ({}))) as { version?: string };
        if (res.ok) markRefreshed(key);
        if (!cancelled && res.ok && typeof data.version === "string" && data.version !== drawnFrom.current) page.redraw();
      } catch {
        // The saved text is already on screen.
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
      page.stop();
    };
  }, [id, documents, router]);

  return checking ? <PageLoading label="Checking the rules…" /> : null;
}
