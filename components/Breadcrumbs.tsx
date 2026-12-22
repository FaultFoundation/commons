import Link from "next/link";
import type { MouseEvent } from "react";

import type { Crumb } from "@/lib/seo-shared";

/**
 * A page's place in the site tree: "Esports Commons › Tournaments › United
 * States › Overwatch › Winter Clash". The trail itself is built in
 * lib/seo-shared.ts (`tournamentCrumbs`, `listCrumbs`, `pageCrumbs`), the same
 * list the page's BreadcrumbList JSON-LD is made from, so what a visitor reads
 * and what a search engine reads are one thing.
 *
 * The last step is the page being read: text with `aria-current`, not a link
 * to itself. No directive, so server pages and the client tournament list both
 * render it. Links don't prefetch, like every link that repeats on each
 * tournament page: a prefetch is a Worker render.
 *
 * `onNavigate` is for a client host that answers a step itself: the
 * tournament list, whose steps are other views of the list already on screen.
 * It may call `preventDefault()`. A server page cannot pass a function and
 * has no reason to.
 */
export function Breadcrumbs<T extends Crumb>({
  items,
  onNavigate,
}: {
  items: T[];
  onNavigate?: (item: T, event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  if (items.length < 2) return null;
  const last = items.length - 1;
  return (
    <nav className="ff-crumbs" aria-label="Breadcrumb">
      <ol className="ff-crumbs__list">
        {items.map((item, index) => (
          <li key={`${index}:${item.path}`} className="ff-crumbs__item">
            {index === last ? (
              <span className="ff-crumbs__here" aria-current="page">
                {item.name}
              </span>
            ) : (
              <Link
                className="ff-crumbs__link"
                href={item.path}
                prefetch={false}
                onClick={onNavigate ? (event) => onNavigate(item, event) : undefined}
              >
                {item.name}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
