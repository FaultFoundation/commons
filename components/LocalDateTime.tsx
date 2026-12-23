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
