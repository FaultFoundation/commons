import { loadTournamentList } from "@/lib/tournament-entries";
import { packTournamentEntries } from "@/lib/tournament-wire";
import { withoutDiscordSourced } from "@/lib/tournaments-shared";

// Reads D1 per request.
export const dynamic = "force-dynamic";

/**
 * The whole tournament list, for the browser to filter and page through.
 *
 * The /tournaments/ page is server-rendered with one view's worth of the list
 * (lib/tournament-list-shared.ts); `TournamentList` fetches this once it is on
 * screen (lib/tournament-list-client.ts). It used to ride inside the page's
 * HTML, where its 5 MB pushed the title, the canonical tag and every card past
 * the 2 MB of a page Google reads.
 *
 * Public, like the page it serves: the same list for every viewer, signed in
 * or not, and exactly what the page used to embed. That means WITHOUT
 * Discord-sourced tournaments, which are Series-tab only and must not be
 * listed here either. Being under /api/ keeps it out of robots.txt's allowed
 * paths, so a crawler renders the page's first view and never downloads this.
 *
 * Cacheable only when the caller asked for the build it got. The page names
 * the build it rendered from (`?v=`), so that URL keeps meaning one list and
 * the browser may keep it for five minutes. Anything else (no `v`, a build
 * that has since been replaced, the "can't say" version 0) is `no-store`: a
 * response cached under a URL that names a different build could hand a later
 * page an older list than the one its HTML was rendered from.
 */
export async function GET(request: Request) {
  const { entries, version } = await loadTournamentList();
  const wanted = Number(new URL(request.url).searchParams.get("v"));
  const cacheable = version > 0 && wanted === version;
  return new Response(
    JSON.stringify({
      version,
      data: packTournamentEntries(withoutDiscordSourced(entries)),
    }),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": cacheable ? "public, max-age=300" : "no-store",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
