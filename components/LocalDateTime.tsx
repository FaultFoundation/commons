"use client";

import { useEffect, useState } from "react";

import { ORG_TIME_ZONE } from "@/lib/tournaments-shared";

const FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

/**
 * A date and time in the VISITOR's own time zone, the way the tournament
 * tiles show theirs.
 *
 * The server cannot know that zone, and a Worker's own clock is UTC: until
 * December 2026 the Details panel printed "6:01 PM" for a tournament its tile
 * said starts at 11:01 AM. So the server's HTML carries the time in the org's
 * zone WITH its label ("Feb 8, 2027, 1:01 PM EST": correct for anyone who
 * reads the label, and what a crawler indexes), and the browser replaces it
 * with the local time once it has mounted. Same first render on both sides,
 * so nothing fails to hydrate.
 */
export function LocalDateTime({ ms }: { ms: number }) {
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    setLocal(new Date(ms).toLocaleString(undefined, FORMAT));
  }, [ms]);
  if (local) return <time dateTime={new Date(ms).toISOString()}>{local}</time>;
  let server: string;
  try {
    server = new Date(ms).toLocaleString("en-US", { ...FORMAT, timeZone: ORG_TIME_ZONE, timeZoneName: "short" });
  } catch {
    server = new Date(ms).toISOString().slice(0, 10);
  }
  return <time dateTime={new Date(ms).toISOString()}>{server}</time>;
}

/** "Feb 26 – 28, 2027" in one time zone (the runtime's own when none is
    given). Collapses a shared month or year; either end may be missing. */
function rangeText(start: number | null, end: number | null, timeZone?: string): string | null {
  const parts = (ms: number) => {
    const out: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).formatToParts(new Date(ms))) {
      out[part.type] = part.value;
    }
    return { month: out.month, day: out.day, year: out.year };
  };
  const full = (d: { month: string; day: string; year: string }) => `${d.month} ${d.day}, ${d.year}`;
  if (start == null && end == null) return null;
  if (start == null || end == null) return full(parts((start ?? end) as number));
  const s = parts(start);
  const e = parts(end);
  if (s.year === e.year && s.month === e.month && s.day === e.day) return full(s);
  if (s.year !== e.year) return `${full(s)} – ${full(e)}`;
  return s.month === e.month ? `${s.month} ${s.day} – ${e.day}, ${e.year}` : `${s.month} ${s.day} – ${full(e)}`;
}

/**
 * A tournament's dates as days in the VISITOR's own time zone, the same days
 * its tile shows.
 *
 * Until December 2026 the hero printed the range with the server's clock,
 * which on a Worker is UTC: an event a tile dated Feb 25, 11:00 PM read
 * "Feb 26 – Mar 1" on its own page. As with LocalDateTime, the server's HTML
 * is the org's (Eastern) days and the browser swaps in local days after
 * mount.
 */
export function LocalDateRange({ start, end }: { start: number | null; end: number | null }) {
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    setLocal(rangeText(start, end));
  }, [start, end]);
  if (local) return <>{local}</>;
  let server: string | null;
  try {
    server = rangeText(start, end, ORG_TIME_ZONE);
  } catch {
    server = rangeText(start, end, "UTC");
  }
  return <>{server}</>;
}
