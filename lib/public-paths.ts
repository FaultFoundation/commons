// Which portal (`app/(dashboard)/`) paths render for signed-out visitors.
// Pure and dependency-free: imported by the dashboard layout (server) and the
// analytics allowlist (client). Middleware doesn't call it — its cookie gate
// covers only /home — but it must still RUN on every public path, because it
// sets the pathname header the layout reads. Its main matcher skips any path
// containing a dot, so a public area whose URLs can hold one (series ids embed
// organizer URLs) also needs its own matcher entry, like `/tournaments/:path*`.
//
// Public: the tournament pages, the Weekly Roundup and the Schedule. The tournament list,
// every tournament detail page and the series pages under
// /tournaments/discovery/ hold the same global data for every viewer; the
// member-specific parts (follows, registerable teams, after-paint refreshes)
// are skipped when there is no session, and every write behind them still
// re-checks the session on the server. /weekly/ reads nothing member-specific
// at all, and has no sub-paths (its weeks are #fragments). /schedule/ signed
// out is the All Matches calendar alone: the scraped, global match list, with
// a member's own matches and results never loaded.

export const SCHEDULE_PATH = "/schedule/";

/** `/prefix` or anything under `/prefix/`, never a look-alike `/prefixx`. */
function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * True for `/tournaments` and everything under `/tournaments/`, and for
 * `/weekly/` and `/schedule/`, with or without a trailing slash (dotted paths skip middleware's
 * slash redirect). Never matches `/admin/tournaments/` or a look-alike such as
 * `/tournamentsx`.
 */
export function isPublicPortalPath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== "string") return false;
  return (
    under(pathname, "/tournaments") ||
    // An organizer's page (/users/<number>/): the same public page as a
    // league's, at the organizer's own address.
    under(pathname, "/users") ||
    pathname === "/weekly" ||
    pathname === "/weekly/" ||
    pathname === "/schedule" ||
    pathname === "/schedule/"
  );
}
