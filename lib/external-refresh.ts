import { getCloudflareContext } from "@opennextjs/cloudflare";

import { isHeadFirstClient } from "@/lib/crawlers";

// The Commons' side of the on-demand external-tournament refresh. The Commons
// never writes cen-sql itself — it asks the cen-scraper Worker to re-pull one
// tournament (which owns every write), then re-reads the freshened projection.
// Everything here is best-effort: any missing config, timeout, or error
// degrades to { refreshed:false } and the caller just renders the cache.

// A big tournament's deep re-pull (many set pages + the widget fetch) runs ~8s+
// at the scraper's rate limit, so a short timeout aborted before it finished and
// the freshly-opened page never re-rendered with the update. The scraper now
// completes the write via waitUntil regardless, but wait long enough here that
// the first open usually SEES the result and re-renders (a reload always shows it
// either way). Still bounded — the page is already painted; this is a background
// top-up behind the loading bubble under the header, never a blocking load.
const REFRESH_TIMEOUT_MS = 12000;

export type RefreshOutcome = { refreshed: boolean; skipped?: string };

/**
 * Whether a request may start a refresh. The route behind this is open to
 * signed-out visitors (the tournament pages are public), so the request, not a
 * session, is what gets checked:
 *
 * - `invalid_origin`: it must come from a page of this site. A browser sends
 *   `Origin` on every POST and a page cannot forge it, so another site cannot
 *   make its visitors' browsers start refreshes. `Sec-Fetch-Site`, where the
 *   browser sends it, has to agree.
 * - `crawler`: a client that identifies itself as a bot (lib/crawlers.ts, the
 *   same pattern that decides who gets a real 404) renders the page and would
 *   run the script that calls this; it is refused.
 *
 * Neither stops a script that sets its own headers. That is the scraper's job:
 * it refreshes only tournaments already in the projection, at most once per
 * tournament per lease (two minutes while live or within a week of ending, a
 * day after that), and at most a fixed number of provider reads an hour across
 * every tournament, answering `busy` past it. Whatever the caller, the cost is
 * bounded there, and the response says only whether anything changed.
 */
export function refreshRequestCheck(
  request: Request,
): "ok" | "invalid_origin" | "crawler" {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return "invalid_origin";
  }
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return "invalid_origin";
  if (isHeadFirstClient(request.headers.get("user-agent"))) return "crawler";
  return "ok";
}

export async function requestExternalRefresh(
  id: string,
): Promise<RefreshOutcome> {
  if (id.startsWith("discord:")) return { refreshed: false, skipped: "forward_updates" };
  const { env } = getCloudflareContext();
  const rawBase = env.CEN_SCRAPER_URL?.trim();
  const secret = env.CEN_REFRESH_SECRET?.trim();
  // Unconfigured (or not an external id) → no-op, render the cached projection.
  if (!rawBase || !secret || !id.includes(":")) {
    return { refreshed: false, skipped: "not_configured" };
  }

  // Tolerate a scheme-less value (e.g. "data.fault.foundation"): without this,
  // fetch() throws "Invalid URL", which the catch below swallowed as a silent
  // {refreshed:false} — so a bare-hostname CEN_SCRAPER_URL made every on-demand
  // refresh a no-op and left active brackets perpetually stale.
  const base = (
    /^https?:\/\//i.test(rawBase) ? rawBase : `https://${rawBase}`
  ).replace(/\/$/, "");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/refresh`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id }),
      signal: controller.signal,
    });
    if (!res.ok) return { refreshed: false, skipped: `status_${res.status}` };
    const data = (await res.json().catch(() => ({}))) as {
      refreshed?: boolean;
      status?: string;
    };
    // `busy`: the scraper has spent its hourly allowance of on-open reads. It
    // answers 200 with nothing refreshed; the cached view stands, and the name
    // is passed on so the response says why.
    if (data.status === "busy") return { refreshed: false, skipped: "busy" };
    return { refreshed: Boolean(data.refreshed) };
  } catch {
    return { refreshed: false, skipped: "error" };
  } finally {
    clearTimeout(timer);
  }
}

/** A round of an organizer's refresh takes about eight seconds at the
    scraper's pace; wait long enough to see its answer. */
const ORGANIZER_REFRESH_TIMEOUT_MS = 20000;

export type OrganizerRefreshOutcome = {
  /** Something the page shows changed: re-render it. */
  changed: boolean;
  /** Listed tournaments are still not stored: ask again, passing `skip`. */
  more: boolean;
  skip: number;
  skipped?: string;
};

/**
 * Ask the scraper to check one organizer account on its platform (its
 * `POST /refresh-organizer`): the Commons' side of the refresh an organizer's
 * page starts when it is opened. Best-effort like the tournament refresh
 * above: no configuration, a timeout, an error, or the scraper answering
 * that the account was checked recently or that it is busy all mean
 * "nothing changed", and the stored page stands.
 */
export async function requestOrganizerRefresh(
  accountId: string,
  skip: number,
): Promise<OrganizerRefreshOutcome> {
  const idle = (skipped: string): OrganizerRefreshOutcome => ({ changed: false, more: false, skip: 0, skipped });
  const { env } = getCloudflareContext();
  const rawBase = env.CEN_SCRAPER_URL?.trim();
  const secret = env.CEN_REFRESH_SECRET?.trim();
  if (!rawBase || !secret) return idle("not_configured");
  const base = (/^https?:\/\//i.test(rawBase) ? rawBase : `https://${rawBase}`).replace(/\/$/, "");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ORGANIZER_REFRESH_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/refresh-organizer`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ id: accountId, skip }),
      signal: controller.signal,
    });
    if (!res.ok) return idle(`status_${res.status}`);
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      changed?: boolean;
      more?: boolean;
      skip?: number;
    };
    if (data.status !== "refreshed") return idle(data.status ?? "unknown");
    return {
      changed: data.changed === true,
      more: data.more === true,
      skip: typeof data.skip === "number" && Number.isFinite(data.skip) ? Math.max(0, Math.trunc(data.skip)) : 0,
    };
  } catch {
    return idle("error");
  } finally {
    clearTimeout(timer);
  }
}
