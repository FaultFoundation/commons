import { NextResponse, type NextRequest } from "next/server";

import { shortLinkTarget } from "@/lib/short-links";
import {
  legacySeriesTournamentPath,
  legacyTournamentPath,
} from "@/lib/tournaments-shared";

/**
 * Trailing-slash redirects, minus /api/*. Next's built-in enforcement
 * (trailingSlash: true) also 308s API routes to trailing-slash URLs, which
 * better-auth's router 404s — so sign-in/out died under `next dev` (the
 * OpenNext worker never applied the redirect to API routes, hence prod
 * worked). skipTrailingSlashRedirect hands the job to us instead.
 */
/** Request header carrying the resolved pathname down to server components. */
export const PATHNAME_HEADER = "x-ff-pathname";

/** The portal used to live under /dashboard; keep those URLs working. */
const LEGACY_PATHS: Record<string, string> = {
  "/dashboard/": "/home/",
  "/dashboard/accounts/": "/account/",
  "/dashboard/register/": "/overfault/",
};

/** League registration moved from /account/setup/* to the Overfault tab. Kept
    as a prefix redirect for bookmarks and any OAuth popup still in flight
    with the old integrations callbackURL. */
const LEGACY_SETUP_PREFIX = "/account/setup";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // A short link from a post, `/go/x/2026-w50` (lib/short-links.ts): one hop
  // to the page it stands for, with the tags that say where it was posted.
  // Before the slash redirect below, or `/go/x` would cost two hops. 302, not
  // 308: a browser keeps a permanent redirect, and what a short link opens
  // must stay ours to change. The request's own query string is dropped.
  const shortLink = shortLinkTarget(pathname);
  if (shortLink) return NextResponse.redirect(new URL(shortLink, request.url), 302);

  // Cheap rejection only; pages still validate the real session before reads.
  // A forged/expired cookie cannot authorize anything. The tournament pages
  // and /weekly/ are deliberately absent: they render signed out
  // (lib/public-paths.ts).
  if ((pathname === "/home" || pathname.startsWith("/home/")) &&
      !request.cookies.get("better-auth.session_token")?.value &&
      !request.cookies.get("__Secure-better-auth.session_token")?.value) {
    return NextResponse.redirect(new URL("/login/", request.url));
  }

  const moved = LEGACY_PATHS[pathname];
  if (moved) {
    const url = new URL(request.url);
    url.pathname = moved;
    return NextResponse.redirect(url, 308);
  }
  // A tournament link from before readable URLs, `/tournaments/startgg%3A1%3Ag2/`
  // → `/tournaments/startgg_1_g2/`. Done here because only middleware can
  // answer with a real redirect status: the page sits below the dashboard
  // loading boundary, where redirect() degrades to a client-side hop. The page
  // it lands on names the full slugged URL as its canonical.
  // A tournament once shown inside its series page is that tournament's own
  // page now (the league page lists tournaments, it does not frame one).
  const tournamentPath =
    legacyTournamentPath(pathname) ?? legacySeriesTournamentPath(pathname);
  if (tournamentPath) {
    const url = new URL(request.url);
    url.pathname = tournamentPath;
    return NextResponse.redirect(url, 308);
  }
  if (
    pathname === LEGACY_SETUP_PREFIX ||
    pathname.startsWith(`${LEGACY_SETUP_PREFIX}/`)
  ) {
    // Query survives (an OAuth `?error=` the bridge needs to show).
    const url = new URL(request.url);
    url.pathname = `/overfault/${pathname
      .slice(LEGACY_SETUP_PREFIX.length)
      .replace(/^\//, "")}`;
    return NextResponse.redirect(url, 308);
  }

  if (
    !pathname.endsWith("/") &&
    !pathname.startsWith("/api/") &&
    !/\.[^/]*$/.test(pathname)
  ) {
    // Plain URL, not request.nextUrl.clone(): NextURL re-normalizes the
    // pathname on serialize and strips the very slash we're adding.
    const url = new URL(request.url);
    url.pathname = `${pathname}/`;
    return NextResponse.redirect(url, 308);
  }

  // Server components can't see their own URL, so publish it as a request
  // header rather than threading a prop through every page (which the next new
  // page would forget). Two readers: AdminGate builds its "come back here after
  // unlocking" link from it, and the (dashboard) layout uses it to let the
  // public portal paths (lib/public-paths.ts) render signed out. `.set` overwrites anything the client
  // sent, but only where this middleware runs — so a missing header must be
  // read as "not public", and every member page keeps its own session check.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(PATHNAME_HEADER, pathname);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  // Skip API routes, Next internals, and anything with a file extension —
  // the function re-checks, but the matcher keeps middleware off the hot
  // path for assets. The first pattern also skips any path containing a dot
  // ANYWHERE, and series profile ids embed organizer URLs
  // (`organization:startgg:https://www.start.gg/…`), so the second entry
  // makes sure every /tournaments/ page still gets the pathname header —
  // without it the dashboard layout would bounce signed-out visitors on those
  // pages to /login/. The slash redirect above already skips a last segment
  // that looks like a file. Short links get an entry for the same reason: a
  // `/go/` address with a dot in it (a typo, a pasted file name) should still
  // land on the roundup rather than a 404.
  matcher: ["/((?!api/|_next/|wp-content/|.*\\.).*)", "/tournaments/:path*", "/go/:path*"],
};
