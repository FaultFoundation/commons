"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { organizerInitials } from "@/lib/discovery-shared";

export type OrganizerEntry = { name: string; logoUrl: string | null; href: string | null };

function Logo({ organizer, className }: { organizer: OrganizerEntry; className: string }) {
  return organizer.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={className} src={organizer.logoUrl} alt="" loading="lazy" />
  ) : (
    <span className={`${className} ff-orgcard__logo--initials`} aria-hidden="true">
      {organizerInitials(organizer.name)}
    </span>
  );
}

/**
 * The organizer bubble of a league that SEVERAL organizers run (owner-approved
 * drawing, 2026-12-26: "Shared league, organizers open"). It reads like the
 * ordinary bubble, with the organizer that runs most of the league and "+N"
 * for the others; pressing it opens the list of everyone who runs the
 * league, each a link to that organizer's page on this site.
 *
 * This is the only place organizers are shown together: people who run
 * tournaments with each other are found through the leagues they share, and
 * there are no group pages.
 *
 * The list is drawn in a portal, fixed under the bubble: the bubble sits on
 * the banner art, which clips what hangs out of it. It closes on Escape, a
 * press outside, a scroll or a resize (its place is worked out once, when it
 * opens). `place` is the same pair the plain bubble has: CSS shows one.
 */
export function OrganizerMenu({
  place,
  organizers,
}: {
  place: "banner" | "body";
  /** Everyone who runs the league, the one that runs the most of it first.
      Two or more. */
  organizers: OrganizerEntry[];
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<CSSProperties | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const id = useId();
  const [first, ...rest] = organizers;

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !menu.current?.contains(target)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      button.current?.focus();
    };
    // The page scrolling moves the bubble out from over a fixed list; the
    // list's own scrolling (a long list of organizers) must not close it.
    const scrolled = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function toggle() {
    if (open) return setOpen(false);
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    // As wide as the bubble (never narrower than a name needs), its right
    // edge on the bubble's, kept inside the window.
    const width = Math.min(Math.max(box.width, 264), window.innerWidth - 16);
    const left = Math.min(Math.max(8, box.right - width), window.innerWidth - width - 8);
    setAt({ top: box.bottom + 8, left, width, maxHeight: Math.max(160, window.innerHeight - box.bottom - 24) });
    setOpen(true);
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`ff-orgcard ff-orgcard--${place} ff-orgcard--menu`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Organized by ${first.name} and ${rest.length} more`}
        onClick={toggle}
      >
        <Logo organizer={first} className="ff-orgcard__logo" />
        <span className="ff-orgcard__text">
          <span className="ff-stat__label ff-orgcard__label">Organized by</span>
          <span className="ff-orgcard__names">
            <span className="ff-stat__value ff-orgcard__name">{first.name}</span>
            <span className="ff-tcard__leaguecount" aria-hidden="true">+{rest.length}</span>
          </span>
        </span>
        <svg className={`ff-orgcard__chevron${open ? " ff-orgcard__chevron--open" : ""}`} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && at
        ? createPortal(
            <nav ref={menu} id={id} className="ff-orgmenu" aria-label="Organizers of this league" style={at}>
              {organizers.map((organizer) => {
                const inner = (
                  <>
                    <Logo organizer={organizer} className="ff-orgmenu__logo" />
                    <span className="ff-orgmenu__name">{organizer.name}</span>
                    {organizer.href ? (
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    ) : null}
                  </>
                );
                // An organizer with no account page stored has no page here.
                return organizer.href ? (
                  <Link key={`${organizer.href}`} className="ff-orgmenu__item" href={organizer.href} prefetch={false} onClick={() => setOpen(false)}>
                    {inner}
                  </Link>
                ) : (
                  <div key={organizer.name} className="ff-orgmenu__item">{inner}</div>
                );
              })}
            </nav>,
            document.body,
          )
        : null}
    </>
  );
}
