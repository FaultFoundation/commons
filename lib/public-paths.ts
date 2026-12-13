// Which portal (`app/(dashboard)/`) paths render for signed-out visitors.
// Pure and dependency-free: imported by the dashboard layout (server) and the
// analytics allowlist (client). Middleware doesn't call it — its cookie gate
// covers only /home — but its `/tournaments/:path*` matcher entry mirrors this
// set by hand, so widen both together.
//
// Only the tournament pages are public. The list, every tournament detail page
// and the series pages under /tournaments/discovery/ hold the same global data
// for every viewer; the member-specific parts (follows, registerable teams,
// after-paint refreshes) are skipped when there is no session, and every write
// behind them still re-checks the session on the server.

/**
 * True for `/tournaments` and everything under `/tournaments/`, with or
 * without a trailing slash (dotted paths skip middleware's slash redirect).
 * Never matches `/admin/tournaments/` or a look-alike such as `/tournamentsx`.
 */
export function isPublicPortalPath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== "string") return false;
  return pathname === "/tournaments" || pathname.startsWith("/tournaments/");
}
