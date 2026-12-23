"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";

import type { Crumb } from "@/lib/seo-shared";

/** Layout effects do not run on the server; this keeps React quiet there. */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * A page's place in the site tree: "Esports Commons › Tournaments › United
 * States › Overwatch › Winter Clash". The trail itself is built in
 * lib/seo-shared.ts (`tournamentCrumbs`, `listCrumbs`, `pageCrumbs`), the same
 * list the page's BreadcrumbList JSON-LD is made from, so what a visitor reads
 * and what a search engine reads are one thing.
 *
 * **One row, at every width** (owner, 2026-12-22). The trail shows the most
 * recent steps that fit; the earlier ones fold into a small "…" menu in front
 * of them, which opens on a click, a tap or the keyboard (it is a native
 * `<details>`). The page's own name is the one step that shortens with an
 * ellipsis when it is too long by itself. Every step stays in the markup
 * whether shown or folded, and the JSON-LD is separate, so a search engine
 * still reads the whole trail.
 *
 * How it fits: the server renders every step on one clipped line (it cannot
 * know the width). In the browser a layout effect folds steps from the front,
 * one at a time, until the line no longer overflows, before the first paint
 * after hydration; a change of width starts over.
 *
 * The last step is the page being read: text with `aria-current`, not a link
 * to itself. Links don't prefetch, like every link that repeats on each
 * tournament page: a prefetch is a Worker render.
 *
 * `onNavigate` is for a client host that answers a step itself: the
 * tournament list, whose steps are other views of the list already on screen.
 * It may call `preventDefault()`.
 */
export function Breadcrumbs<T extends Crumb>({
  items,
  onNavigate,
}: {
  items: T[];
  onNavigate?: (item: T, event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  /** How many steps, from the front, are folded into the menu. */
  const [folded, setFolded] = useState(0);
  const last = items.length - 1;
  const trail = items.map((item) => item.path).join("|");

  // Fold one more step while the line overflows. Never the page itself.
  useIsomorphicLayoutEffect(() => {
    const el = list.current;
    if (el && folded < last && el.scrollWidth > el.clientWidth + 1) setFolded(folded + 1);
  }, [folded, last, trail]);

  // A new width or a new trail: unfold everything and fit again.
  useEffect(() => {
    setFolded(0);
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - width) < 2) return;
      width = el.clientWidth;
      setFolded(0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [trail]);

  // The menu closes on Escape and on a click anywhere else.
  useEffect(() => {
    const close = (event: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !el.contains(event.target as Node)) el.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  if (items.length < 2) return null;

  const link = (item: T, className: string) => (
    <Link
      className={className}
      href={item.path}
      prefetch={false}
      onClick={(event) => {
        if (menu.current) menu.current.open = false;
        onNavigate?.(item, event);
      }}
    >
      {item.name}
    </Link>
  );

  return (
    <nav className="ff-crumbs" aria-label="Breadcrumb">
      <ol className="ff-crumbs__list" ref={list}>
        {folded > 0 ? (
          <li className="ff-crumbs__item ff-crumbs__more">
            <details ref={menu}>
              <summary className="ff-crumbs__toggle" aria-label={`Show ${folded} earlier ${folded === 1 ? "step" : "steps"}`}>
                …
              </summary>
              <ol className="ff-crumbs__menu">
                {items.slice(0, folded).map((item, index) => (
                  <li key={`${index}:${item.path}`}>{link(item, "ff-crumbs__menulink")}</li>
                ))}
              </ol>
            </details>
          </li>
        ) : null}
        {items.map((item, index) =>
          index < folded ? null : (
            <li key={`${index}:${item.path}`} className="ff-crumbs__item">
              {index === last ? (
                <span className="ff-crumbs__here" aria-current="page" title={item.name}>
                  {item.name}
                </span>
              ) : (
                link(item, "ff-crumbs__link")
              )}
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}
