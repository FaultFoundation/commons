// Browser-only: fetches the whole tournament list for `TournamentList`, which
// is server-rendered with one view's worth of it (lib/tournament-list-shared.ts
// says why the list no longer rides inside the page).
//
// The list is kept for the life of the document, keyed by the `version` the
// server rendered from (when its cached copy was built, lib/tournament-entries).
// Going from the list to a tournament and back re-renders the page on the
// server but finds the same version here, so it costs no second download. A
// rebuilt list (every ten minutes at most, or right after a staff edit) has a
// newer version, which this copy doesn't satisfy, so it is fetched again.

import type { TournamentListEntry } from "@/components/dashboard/tournaments/TournamentList";
import {
  unpackTournamentEntries,
  type PackedTournamentEntries,
} from "@/lib/tournament-wire";

/** No trailing slash: API routes are exempt from the redirect (middleware.ts). */
export const TOURNAMENT_LIST_API = "/api/tournaments/list";

export type LoadedTournamentList = {
  /** When the server built this copy (epoch ms). 0: it couldn't say. */
  version: number;
  entries: TournamentListEntry[];
};

let latest: LoadedTournamentList | null = null;
let inflight: { version: number; promise: Promise<LoadedTournamentList> } | null = null;

/**
 * The list already in memory, if it is at least as new as `version`. A page
 * rendered from an unversioned copy (0) is never satisfied from memory: there
 * is nothing to compare, so it is fetched.
 */
export function cachedTournamentList(version: number): LoadedTournamentList | null {
  return version > 0 && latest && latest.version >= version ? latest : null;
}

/**
 * Whatever list is in memory, however old. It stands in while a newer build
 * is fetched: a list at most a few minutes behind, filtered the way the
 * visitor left it, is a better thing to look at than the server's unfiltered
 * first page (which is what showed, dimmed, every time the list had been
 * rebuilt between two visits to the tab).
 */
export function heldTournamentList(): LoadedTournamentList | null {
  return latest;
}

async function request(version: number): Promise<LoadedTournamentList> {
  const response = await fetch(`${TOURNAMENT_LIST_API}?v=${version}`, {
    // Long enough for a slow connection to finish 1 MB; short enough that a
    // stalled request turns into the retry prompt instead of a spinner.
    signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(45_000) : undefined,
  });
  if (!response.ok) throw new Error(`tournament list: HTTP ${response.status}`);
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("data" in body)) {
    throw new Error("tournament list: unexpected response");
  }
  const sent = (body as { version?: unknown }).version;
  return {
    version: typeof sent === "number" && Number.isFinite(sent) ? sent : 0,
    entries: unpackTournamentEntries((body as { data: PackedTournamentEntries }).data),
  };
}

/**
 * The whole list, at least as new as `version`. Concurrent callers share one
 * request (the Tournaments bubble can be mounted twice in a document's life,
 * and React runs effects twice in development). Rejects on a network error, a
 * non-200 or a malformed body; the caller decides whether that is worth
 * showing (lib/tournament-list-shared.ts: only once the visitor asks for
 * something the server didn't render).
 */
export function fetchTournamentList(version: number): Promise<LoadedTournamentList> {
  const cached = cachedTournamentList(version);
  if (cached) return Promise.resolve(cached);
  if (inflight && inflight.version >= version) return inflight.promise;

  const promise = request(version).then((list) => {
    if (!latest || list.version >= latest.version) latest = list;
    return list;
  });
  const mine = { version, promise };
  inflight = mine;
  const done = () => {
    if (inflight === mine) inflight = null;
  };
  promise.then(done, done);
  return promise;
}
