"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { pageRedraw } from "@/lib/page-redraw";

/** How long a main page stays as it was drawn while someone goes in and out
    of it (owner, 2026-12-31: "5 minutes is fine"). */
const REDRAW_AFTER_MS = 5 * 60 * 1000;

/** When this document first showed each page's current drawing, by page. */
const shown = new Map<string, { drawn: number; at: number }>();

/**
 * Going back to a main page shows it at once, exactly as it was left. That
 * alone would leave it hours old for someone who only ever goes back, so when
 * it was drawn more than five minutes ago it is drawn again behind what is on
 * screen, in place. `drawn` is the server's time of drawing, used only to tell
 * one drawing from the next; the age is counted on this device's clock.
 */
export function MainPageRedraw({ page, drawn }: { page: string; drawn: number }) {
  const router = useRouter();
  useEffect(() => {
    const last = shown.get(page);
    if (last?.drawn !== drawn) {
      shown.set(page, { drawn, at: Date.now() });
      return;
    }
    if (Date.now() - last.at < REDRAW_AFTER_MS) return;
    const { redraw, stop } = pageRedraw(router);
    redraw();
    return stop;
  }, [page, drawn, router]);
  return null;
}
