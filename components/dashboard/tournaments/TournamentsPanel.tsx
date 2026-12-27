"use client";

import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import {
  mergeChrome,
  type PanelChrome,
} from "@/components/dashboard/bubbles/PanelChrome";
import {
  TournamentList,
  type ListPresetFilters,
  type TournamentListSource,
} from "@/components/dashboard/tournaments/TournamentList";
import type { TournamentLayout } from "@/lib/tournaments-shared";

/**
 * The Tournaments tab's one bubble, as a pinnable panel — the unified internal
 * (Challonge) + external (cen-sql) list, with its own view/layout/game filters
 * intact. Home mounts this same component, so a member who pins Tournaments
 * gets the real list rather than a trimmed copy of it.
 *
 * The two hosts hand it the list differently (`TournamentListSource`): Home
 * passes the whole list, the /tournaments/ page passes the first view it
 * rendered and lets the list fetch the rest.
 */
export function TournamentsPanel({
  initialLayout,
  chrome,
  follows = [],
  signedIn = true,
  preset = null,
  urlPage = 1,
  syncUrl = false,
  ...source
}: TournamentListSource & {
  initialLayout: TournamentLayout;
  chrome?: PanelChrome;
  follows?: string[];
  /** False only on the signed-out /tournaments/ page; Home is always signed in. */
  signedIn?: boolean;
  /** The /tournaments/ page's `?game=`/`?region=` filter; never set on Home. */
  preset?: ListPresetFilters | null;
  /** The page of the list that page rendered for `?page=`; never set on Home. */
  urlPage?: number;
  /** Only the /tournaments/ page owns its URL — Home must never rewrite it. */
  syncUrl?: boolean;
}) {
  return (
    // The list renders the bubble through `frame`, so that on the
    // /tournaments/ page its breadcrumb bar sits above the bubble, not in it.
    // `titleHidden` on both surfaces: the list renders its own "Tournaments"
    // section head beside the matching-count, so a visible bubble title would
    // just repeat it. On Home the header row survives for the board's chrome.
    <TournamentList
      {...source}
      initialLayout={initialLayout}
      follows={follows}
      signedIn={signedIn}
      preset={preset}
      urlPage={urlPage}
      syncUrl={syncUrl}
      frame={(body) => (
        <Bubble title="Tournaments" titleHidden {...mergeChrome(chrome, { span: "full" })}>
          {body}
        </Bubble>
      )}
    />
  );
}
