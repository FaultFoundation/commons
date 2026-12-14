// Google Analytics: what is measured, and where. Client-safe, no server-only
// imports — components/Analytics.tsx (mounted once in app/layout.tsx) is the
// only consumer, and it is the only place the Google tag is loaded.
//
// The rule is an ALLOWLIST of public pages. Member pages are never sent, and
// neither are /join/<token>/, /consent/<token>/ or /f/<id>/: on those the URL
// itself is a credential or a private link. Query strings are never sent either
// (`?next=` can carry one of those paths), nor fragments.

import { isPublicPortalPath } from "@/lib/public-paths";

/** The Google tag loader. */
export const GA_SCRIPT_SRC = "https://www.googletagmanager.com/gtag/js";

/**
 * The GA4 web stream's measurement ID. The same Google tag also answers to
 * `GT-TNSMBN4N` (the ID the old WordPress Site Kit snippet loaded); the G- ID is
 * used because Google documents its per-page off switch,
 * `window['ga-disable-<ID>']`, for measurement IDs. Public by design — it ships
 * in every page that loads the tag. Set to "" to turn analytics off entirely.
 */
export const GA_MEASUREMENT_ID = "G-Z2WXL1G9FP";

/** Only the production host is measured — never localhost, previews or
    workers.dev. */
export const ANALYTICS_HOSTNAME = "commons.fault.foundation";
export const ANALYTICS_ORIGIN = `https://${ANALYTICS_HOSTNAME}`;

/** Cross-domain measurement with the marketing site, carried over from the
    Site Kit snippet so a visit that crosses between the two stays one session. */
export const GA_LINKER_DOMAINS = ["fault.foundation"];

/** The bare path with its trailing slash, no query or fragment. */
function barePath(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0] ?? "";
  return path.endsWith("/") ? path : `${path}/`;
}

/**
 * Whether a page may be measured: the landing page, sign-in, sign-up, the public
 * `/t/<id>/` brackets and the public portal pages (lib/public-paths.ts: the
 * tournament pages and the Weekly Roundup) — nothing else. Accepts the path with or without a trailing slash (paths with a
 * dot skip middleware's slash redirect).
 */
export function isTrackedPath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) return false;
  const path = barePath(pathname);
  return (
    path === "/" ||
    path === "/login/" ||
    path === "/signup/" ||
    (path.startsWith("/t/") && path.length > "/t/".length) ||
    isPublicPortalPath(path)
  );
}

/** The bare path to report for a tracked page, or null when it must not be sent. */
export function analyticsPath(pathname: string | null | undefined): string | null {
  return isTrackedPath(pathname) ? barePath(pathname as string) : null;
}

/**
 * The page title reported for a tracked path — a fixed label per kind of page,
 * never `document.title`. On a client-side navigation the new page's title can
 * land after the pathname changes, so `document.title` may still be the previous
 * (member) page's; the specific tournament is already in the reported path.
 */
export function analyticsPageTitle(path: string): string {
  if (path === "/") return "Home";
  if (path === "/login/") return "Sign in";
  if (path === "/signup/") return "Sign up";
  if (path.startsWith("/t/")) return "Bracket";
  if (path === "/weekly/") return "Weekly Roundup";
  if (path === "/tournaments/") return "Tournaments";
  if (path.startsWith("/tournaments/discovery/")) return "Series";
  return "Tournament";
}
