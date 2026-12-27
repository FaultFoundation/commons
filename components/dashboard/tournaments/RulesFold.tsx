"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** The folded height in px (styles/theme.css `.ff-rules__text--folded` must
    match), and how much taller than that a text may be and still be shown
    whole: a fold that hides three lines is worse than the three lines. */
export const RULES_FOLD_HEIGHT = 420;
const RULES_FOLD_SLACK = 140;

/**
 * One set of rules on the Rules tab, folded when it is long (owner's plan,
 * 2026-12-25: long rulebooks open at a fixed height with "Show all rules").
 *
 * The whole text is always in the page: the fold only limits how much of it
 * shows, so a search engine and the browser's find-on-page read all of it.
 * `long` comes from the text's length on the server, so the first paint is
 * already folded. Here the real height is measured once the text is laid
 * out, and a text that fits within the slack is shown whole with no button.
 * `footer` sits on the button's row (the link to the provider's copy), so a
 * short set of rules and a long one end on the same row.
 */
export function RulesFold({
  long,
  footer,
  children,
}: {
  long: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const text = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [fits, setFits] = useState(!long);

  useEffect(() => {
    const el = text.current;
    if (!long || !el) return;
    const measure = () => setFits(el.scrollHeight <= RULES_FOLD_HEIGHT + RULES_FOLD_SLACK);
    measure();
    // The same text is taller on a phone and shorter on a wide screen.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [long]);

  // Folding a long text again would leave the reader far below it, looking
  // at whatever followed: bring the top of this set of rules back into view.
  const closed = useRef(false);
  useEffect(() => {
    if (!closed.current) return;
    closed.current = false;
    const bubble = text.current?.closest(".ff-bubble");
    if (bubble && bubble.getBoundingClientRect().top < 0) bubble.scrollIntoView({ block: "start" });
  }, [open]);

  const folded = !fits && !open;
  const toggle = () => {
    closed.current = open;
    setOpen(!open);
  };

  return (
    <>
      <div
        ref={text}
        id={id}
        className={`ff-ext-about ff-rules__text${folded ? " ff-rules__text--folded" : ""}`}
      >
        {children}
      </div>
      {!fits || footer ? (
        <div className="ff-rules__foot">
          {!fits ? (
            <button
              type="button"
              className="ff-rules__toggle"
              aria-expanded={open}
              aria-controls={id}
              onClick={toggle}
            >
              {open ? "Show less" : "Show all rules"}
            </button>
          ) : null}
          {footer}
        </div>
      ) : null}
    </>
  );
}
