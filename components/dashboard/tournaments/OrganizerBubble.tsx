import Link from "next/link";

import { organizerInitials } from "@/lib/discovery-shared";

/**
 * The organizer bubble in a page's banner: the organizer's logo, "Organized
 * by" and the name, and nothing else. A tournament page and a league page
 * show the same one (owner, 2026-12-25: "organizers aren't appearing on the
 * league page").
 *
 * A page renders it twice and CSS shows one (theme.css, `.ff-orgcard`):
 * `place="banner"` on the art beside the status tag and the title, for
 * tablet and desktop, and `place="body"` first under the art on a phone.
 *
 * `href` is the organizer's page on this site; without one the bubble is not
 * a link. With no stored logo it shows the organizer page design's default,
 * the name's initials on the brand yellow: a placeholder that says so by its
 * look, never passed off as the organizer's own art.
 */
export function OrganizerBubble({
  place,
  name,
  logoUrl,
  href,
}: {
  place: "banner" | "body";
  name: string;
  logoUrl: string | null;
  href: string | null;
}) {
  const inner = (
    <>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ff-orgcard__logo" src={logoUrl} alt="" width={44} height={44} loading="lazy" />
      ) : (
        <span className="ff-orgcard__logo ff-orgcard__logo--initials" aria-hidden="true">
          {organizerInitials(name)}
        </span>
      )}
      <span className="ff-orgcard__text">
        <span className="ff-stat__label ff-orgcard__label">Organized by</span>
        <span className="ff-stat__value ff-orgcard__name">{name}</span>
      </span>
      {href ? (
        <svg className="ff-orgcard__chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      ) : null}
    </>
  );
  return href ? (
    <Link className={`ff-orgcard ff-orgcard--${place}`} href={href} prefetch={false}>
      {inner}
    </Link>
  ) : (
    <div className={`ff-orgcard ff-orgcard--${place}`}>{inner}</div>
  );
}
