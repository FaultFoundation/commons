"use client";

import { useEffect, useRef } from "react";

import { leaveCheck } from "@/components/OutboundLinkGuard";
import { trackEvent } from "@/lib/analytics-client";
import { outboundLink, tournamentParams } from "@/lib/analytics-shared";

/** Where a click counts: the tournament view, or a page that marks itself
    (`data-ga-scope`, the public bracket at /t/<id>/). */
const SCOPE = ".ff-tview, [data-ga-scope]";

/**
 * Reports what an organizer is shown about their tournament's page here: that
 * it was opened (`tournament_view`), the clicks that leave it for the
 * organizer's own page, stream, rules or a match on the platform
 * (`outbound_click`), and each use of the share bar (`share`).
 *
 * The view is an event of its own because the page view Analytics.tsx sends
 * knows only the path: this one carries the tournament's name, game and
 * organizer, so views can be totalled per organizer. It waits for that page
 * view (`trackEvent` queues it), so it is never the first hit of a visit.
 *
 * One listener on the document instead of a handler per link: the links live
 * in server components (ExternalTournamentView, InternalTournamentView) and in
 * organizer-written About text, where there is nothing to attach a handler
 * to. Only clicks inside the tournament view (`SCOPE`) count, so the rail
 * and the footer don't. A link may say what it is with `data-ga-link`
 * (lib/analytics-shared.ts, `OUTBOUND_KINDS`); the share bar's controls name
 * their target with `data-share`.
 *
 * What is sent is the tournament, the kind of link and the site it goes to —
 * never the URL (lib/analytics-shared.ts, `outboundLink`), and nothing at all
 * for a `mailto:`. Renders nothing. Mounted once per tournament page: by the
 * two tournament views when they stand alone, by the series shell for the
 * tournament selected in its strip, and by the public bracket page.
 */
export function TournamentLinkTracker({
  id,
  name,
  game,
  organizer,
}: {
  /** The Commons id — the one in the page URL. */
  id: string;
  name: string;
  game?: string | null;
  organizer?: string | null;
}) {
  // Once per tournament shown: a ref, so a development double-effect doesn't
  // count twice, while the series shell — one instance, whose tournament
  // changes as the strip is clicked — counts each one it shows.
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (viewed.current === id) return;
    viewed.current = id;
    trackEvent("tournament_view", tournamentParams({ id, name, game, organizer }));
  }, [id, name, game, organizer]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      // `click` is the primary button (and the keyboard); of the others only
      // the middle one opens a link.
      if (event.type === "auxclick" && event.button !== 1) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(SCOPE)) return;
      const tournament = tournamentParams({ id, name, game, organizer });

      const share = target.closest<HTMLElement>("[data-share]");
      if (share) {
        // A middle click opens a share LINK; on a share button it does
        // nothing, so there is nothing to count.
        if (event.type === "auxclick" && !share.matches("a[href]")) return;
        trackEvent("share", {
          ...tournament,
          method: share.dataset.share,
          content_type: "tournament",
          item_id: id,
        });
        return;
      }

      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      // A link to a site off the listed ones opens the leaving-the-site
      // warning first, and a visitor may go back from it. The click that
      // counts is the one OutboundLinkGuard makes on "I understand".
      if (anchor instanceof HTMLAnchorElement && leaveCheck(anchor)) return;
      const link = outboundLink(anchor.href, window.location.origin, anchor.dataset.gaLink);
      if (!link) return;
      trackEvent("outbound_click", {
        ...tournament,
        link_kind: link.kind,
        outbound_domain: link.domain,
      });
    }
    // Capture: a handler further down may stop the event, and the click is
    // real either way.
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, [id, name, game, organizer]);

  return null;
}
