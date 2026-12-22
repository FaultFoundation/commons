"use client";

import { useEffect, useRef, useState } from "react";

import { linkStanding, outboundHost } from "@/lib/outbound-links";
import { SITE_NAME } from "@/lib/seo-shared";

/** On a link for the one click that follows "I understand", so that click is
    let through here and counted by TournamentLinkTracker. */
const CONFIRMED = "data-leave-confirmed";

/**
 * What a click on `anchor` meets: nothing (a page of ours, a listed site, a
 * mail link, or the click that follows "I understand"), the leaving-the-site
 * warning, or a refusal.
 *
 * Read from the address the browser would open (`anchor.href`), not from
 * anything the link says about itself, so a link needs no marking to get the
 * warning and none can opt out of it.
 */
export function leaveCheck(anchor: HTMLAnchorElement): "warn" | "refuse" | null {
  if (anchor.hasAttribute(CONFIRMED)) return null;
  const href = anchor.href;
  if (!/^https?:/i.test(href)) return null;
  if (anchor.origin === window.location.origin) return null;
  const standing = linkStanding(href);
  return standing === "listed" ? null : standing === "unlisted" ? "warn" : "refuse";
}

type Held = {
  anchor: HTMLAnchorElement;
  href: string;
  host: string | null;
  refused: boolean;
};

/** Long addresses are cut for display; the site's name is shown in full. */
const SHOWN_ADDRESS_MAX = 160;

/**
 * The warning before a link leaves for a site that is not on the listed ones
 * (lib/outbound-links.ts): it names the site, says we have not checked it,
 * and opens the link only on "I understand". Mounted once, by the root
 * layout, so it covers every page.
 *
 * One listener on the document instead of a wrapper per link, for the reason
 * TournamentLinkTracker has one: the links live in server components and in
 * organizer-written text, and a link added later is covered without anyone
 * remembering to wrap it. The price is the moment before hydration, when a
 * click goes straight through; a blocked address is never in the HTML at all,
 * so that moment can only skip the warning, never reach a blocked site.
 *
 * A blocked address that reaches the page anyway (a render site that forgot
 * `outboundLink`) is refused here rather than opened.
 */
export function OutboundLinkGuard() {
  const ref = useRef<HTMLDialogElement>(null);
  const [held, setHeld] = useState<Held | null>(null);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      // `click` is the primary button (and the keyboard); of the others only
      // the middle one opens a link.
      if (event.type === "auxclick" && event.button !== 1) return;
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const check = leaveCheck(anchor);
      if (!check) return;
      event.preventDefault();
      setHeld({
        anchor,
        href: anchor.href,
        host: outboundHost(anchor.href),
        refused: check === "refuse",
      });
    }
    // Capture: the link must be held before any handler of its own runs.
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (held && !dialog.open) dialog.showModal();
    else if (!held && dialog.open) dialog.close();
  }, [held]);

  function proceed() {
    if (!held) return;
    const { anchor, href } = held;
    // Shut first: while a modal dialog is open the page under it is inert.
    ref.current?.close();
    setHeld(null);
    // Click the link itself, so it opens the way it was written to (its own
    // target and rel) and the click is counted like any other. Still inside
    // the button's click, so the browser treats it as the visitor's own.
    if (anchor.isConnected) {
      anchor.setAttribute(CONFIRMED, "");
      anchor.click();
      anchor.removeAttribute(CONFIRMED);
    } else {
      // The page re-rendered under the dialog and the link is gone.
      window.open(href, "_blank", "noopener,noreferrer");
    }
  }

  const address =
    held && held.href.length > SHOWN_ADDRESS_MAX
      ? `${held.href.slice(0, SHOWN_ADDRESS_MAX)}…`
      : held?.href;

  return (
    <dialog
      ref={ref}
      className="ff-dialog ff-dialog--leave"
      aria-labelledby="ff-leave-title"
      onClose={() => setHeld(null)}
    >
      {held?.refused ? (
        <>
          <h2 id="ff-leave-title" className="ff-dialog__title">
            This link is blocked
          </h2>
          <p className="ff-dialog__text">
            It goes to an address we do not open from {SITE_NAME}.
          </p>
        </>
      ) : (
        <>
          <h2 id="ff-leave-title" className="ff-dialog__title">
            You are leaving {SITE_NAME}
          </h2>
          <p className="ff-dialog__text">This link goes to</p>
          <p className="ff-leave__site">{held?.host}</p>
          <p className="ff-leave__address">{address}</p>
          <p className="ff-dialog__text">
            That site is not on our list of known sites, and we have not checked
            this link. Use caution with anything it asks you to sign in to,
            download or pay for.
          </p>
        </>
      )}
      <div className="ff-dialog__actions">
        {/* First, so it is what showModal focuses: Enter keeps the visitor here. */}
        <button type="button" className="ff-btn ff-btn--outline" onClick={() => setHeld(null)}>
          Go back
        </button>
        {held && !held.refused ? (
          <button type="button" className="ff-btn" onClick={proceed}>
            I understand
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
