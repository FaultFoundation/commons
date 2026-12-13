import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import {
  mergeChrome,
  type PanelChrome,
} from "@/components/dashboard/bubbles/PanelChrome";
import {
  TournamentList,
  type ListPresetFilters,
  type TournamentListEntry,
} from "@/components/dashboard/tournaments/TournamentList";
import type { TournamentLayout } from "@/lib/tournaments-shared";

/**
 * The Tournaments tab's one bubble, as a pinnable panel — the unified internal
 * (Challonge) + external (cen-sql) list, with its own view/layout/game filters
 * intact. Home mounts this same component, so a member who pins Tournaments
 * gets the real list rather than a trimmed copy of it.
 */
export function TournamentsPanel({
  tournaments,
  initialLayout,
  chrome,
  follows = [],
  signedIn = true,
  preset = null,
  syncUrl = false,
}: {
  tournaments: TournamentListEntry[];
  initialLayout: TournamentLayout;
  chrome?: PanelChrome;
  follows?: string[];
  /** False only on the signed-out /tournaments/ page; Home is always signed in. */
  signedIn?: boolean;
  /** The /tournaments/ page's `?game=`/`?region=` filter; never set on Home. */
  preset?: ListPresetFilters | null;
  /** Only the /tournaments/ page owns its URL — Home must never rewrite it. */
  syncUrl?: boolean;
}) {
  return (
    // `titleHidden` on both surfaces: the list renders its own "Tournaments"
    // section head beside the matching-count, so a visible bubble title would
    // just repeat it. On Home the header row survives for the board's chrome.
    <Bubble
      title="Tournaments"
      titleHidden
      {...mergeChrome(chrome, { span: "full" })}
    >
      <TournamentList
        tournaments={tournaments}
        initialLayout={initialLayout}
        follows={follows}
        signedIn={signedIn}
        preset={preset}
        syncUrl={syncUrl}
      />
    </Bubble>
  );
}
