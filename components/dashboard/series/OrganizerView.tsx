"use client";

import { useMemo, useState } from "react";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { TwoRows } from "@/components/TwoRows";
import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { Markdown } from "@/components/dashboard/tournaments/Markdown";
import { Count } from "@/components/dashboard/tournaments/DiscoveryFilters";
import { ShareBar } from "@/components/dashboard/tournaments/ShareBar";
import { OrganizerRefresh } from "@/components/dashboard/series/OrganizerRefresh";
import {
  TournamentList,
  type TournamentListEntry,
} from "@/components/dashboard/tournaments/TournamentList";
import { organizerInitials } from "@/lib/discovery-shared";
import type { Crumb } from "@/lib/seo-shared";
import { tournamentCount } from "@/lib/series-status";
import { DEFAULT_LIST_STATE, type LeagueTotals } from "@/lib/tournament-list-shared";
import type { TournamentLayout } from "@/lib/tournaments-shared";

/** A description longer than this is shown as two rows with "Read more". */
const TAGLINE_FOLD = 140;

/**
 * The default organizer banner: the two-wave art from the approved organizer
 * page drawing (owner, 2026-12-22: "add this background default banner as a
 * new default, for org use"). Used wherever an organizer has no banner of its
 * own stored. Inline SVG, so it costs no request and scales to any width.
 */
export function OrganizerDefaultBanner() {
  return (
    <svg className="ff-orghero__art" viewBox="0 0 900 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path d="M0 105c120-40 210 25 340-5s200-70 330-35 150 45 230 20v65H0z" fill="#0074a6" />
      <path d="M0 128c140-30 240 18 380-6s220-46 340-20 130 26 180 12v36H0z" fill="#003f7d" />
    </svg>
  );
}

/**
 * An organizer's page: one page per organizer ACCOUNT on a platform (owner,
 * 2026-12-22), built to the approved "Organizer page" drawing.
 *
 * - **Who it is** is the account, never the name: a tournament belongs here
 *   because its row carries this account's page on the platform. Two
 *   accounts with one name are two pages, and the same organizer on start.gg
 *   and on FACEIT is two pages until matching accounts across platforms is
 *   approved.
 * - **The header** is one bubble: a banner (the organizer's own, else the
 *   default wave art), the logo overlapping the banner's lower left edge
 *   (the platform's upload, else the name's initials on the brand yellow),
 *   the name with the organizer's own description under it as a tagline, and
 *   on the right the share button and the organizer's own social icons. The
 *   last icon is the account's page on its platform: the way out to the
 *   original, kept small.
 * - **The tagline is at most two rows.** Most stored descriptions are one
 *   line; a long one shows two rows and a "Read more" that opens the whole
 *   text in place. With none stored there is no tagline and the name centres
 *   on the logo. (An About bubble beside a Details panel, as on a tournament
 *   page, was considered and not used: under half of stored organizer
 *   profiles have any description, and few are longer than a line.)
 * - **The tournaments are the main list itself** (`TournamentList`): its
 *   tiles, search bar, view pills and Filter, over this organizer's
 *   tournaments only, with no featured tile. A league or series of theirs
 *   is ONE tile, as on the main list, with the WHOLE league's counts
 *   (`leagueTotals`), and a league they share with other organizers says
 *   how many run it and is one tile even when this organizer ran a single
 *   tournament of it (owner-approved drawing, 2026-12-26). A tournament in
 *   no league keeps its own tile. Its state is not remembered and not
 *   shared with the main list (`stateKey={null}`).
 * - **Two lists when it has both** (owner, 2026-12-25): "Organized" is what
 *   its accounts created, "Helped run" is what another account created where
 *   the platform lists it as staff. With nothing helped there is one list
 *   and no switch.
 * - **It refreshes itself when opened** (`OrganizerRefresh`): what is stored
 *   shows at once, the account is checked on its platform, and the page
 *   updates if anything changed, as a tournament page does.
 * - No Follow, no Claim, no Details panel, and nothing about the person
 *   behind the account.
 */
export function OrganizerView({
  signedIn,
  name,
  logoUrl,
  bannerUrl,
  platform,
  description,
  links,
  tournaments,
  helped = [],
  leagueTotals,
  refresh = null,
  initialLayout,
  shareUrl,
  crumbs,
}: {
  signedIn: boolean;
  name: string;
  /** The platform's upload on the account's profile, or null. */
  logoUrl: string | null;
  bannerUrl: string | null;
  /** The account's own page on its platform, already through `outboundLink`. */
  platform: { label: string; url: string } | null;
  description: string | null;
  links: { label: string; url: string }[];
  tournaments: TournamentListEntry[];
  /** Tournaments another account created where this organizer is staff. */
  helped?: TournamentListEntry[];
  /** The whole leagues these tournaments are in, so a league shared with
      other organizers is one tile with the league's own counts. */
  leagueTotals?: Readonly<Record<string, LeagueTotals>>;
  /** The accounts to check on their platform when the page opens, or null
      when there is nothing to check (OrganizerRefresh). */
  refresh?: { number: number; accounts: string[] } | null;
  initialLayout: TournamentLayout;
  shareUrl: string;
  crumbs: Crumb[];
}) {
  // With nothing running or coming up the page opens on All: an Active view
  // of nothing would read as an organizer with no tournaments.
  const startState = useMemo(() => {
    const open = tournaments.some((t) => t.status !== "completed" && t.status !== "cancelled");
    return open ? DEFAULT_LIST_STATE : { ...DEFAULT_LIST_STATE, view: "all" as const };
  }, [tournaments]);
  const [expanded, setExpanded] = useState(false);
  // Which of the two lists is shown. Not remembered between visits.
  const [list, setList] = useState<"organized" | "helped">("organized");
  const shown = list === "helped" && helped.length > 0 ? helped : tournaments;
  const helpedStart = useMemo(() => ({ ...DEFAULT_LIST_STATE, view: "all" as const }), []);
  const long = description != null && (description.length > TAGLINE_FOLD || description.includes("\n"));

  return (
    <>
      <Breadcrumbs items={crumbs} />
      <div className="ff-tview ff-organizer">
        <section className="ff-orghero">
          <div className="ff-orghero__banner">
            {bannerUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="ff-orghero__art" src={bannerUrl} alt="" />
            ) : (
              <OrganizerDefaultBanner />
            )}
          </div>
          <div className="ff-orghero__row">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="ff-orghero__logo" src={logoUrl} alt="" width={96} height={96} />
            ) : (
              <span className="ff-orghero__logo ff-orghero__logo--initials" aria-hidden="true">
                {organizerInitials(name)}
              </span>
            )}
            <div className={`ff-orghero__text${description ? "" : " ff-orghero__text--bare"}`}>
              <TwoRows as="h1" className="ff-orghero__name" text={name} />
              {description ? (
                expanded ? (
                  <div className="ff-orghero__about ff-about-md">
                    <Markdown source={description} />
                  </div>
                ) : (
                  <p className="ff-orghero__tagline ff-two-rows">{description}</p>
                )
              ) : null}
              {long ? (
                <button
                  className="ff-orghero__more"
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded ? "Show less" : "Read more"}
                </button>
              ) : null}
            </div>
            <div className="ff-orghero__actions">
              {refresh ? <OrganizerRefresh number={refresh.number} accounts={refresh.accounts} /> : null}
              <ShareBar url={shareUrl} title={name} message={name} socials={links} platform={platform} />
            </div>
          </div>
        </section>

        {helped.length > 0 ? (
          // What it created, and what it helps run on another organizer's
          // tournaments: the platform's own two lists, never mixed.
          <div className="ff-ticket-views ff-organizer__lists">
            <div className="ff-ticket-views__list">
              <button className="ff-ticket-view" type="button" aria-current={list === "organized" ? "page" : undefined} onClick={() => setList("organized")}>
                Organized
                <Count n={tournamentCount(tournaments)} />
              </button>
              <button className="ff-ticket-view" type="button" aria-current={list === "helped" ? "page" : undefined} onClick={() => setList("helped")}>
                Helped run
                <Count n={tournamentCount(helped)} />
              </button>
            </div>
          </div>
        ) : null}

        <TournamentList
          // Keyed on the list: each starts from its own first view.
          key={shown === helped ? "helped" : "organized"}
          tournaments={shown}
          initialLayout={initialLayout}
          signedIn={signedIn}
          stateKey={null}
          startState={shown === helped ? helpedStart : startState}
          noHero
          leagueTotals={leagueTotals}
          frame={(body) => (
            <Bubble title={shown === helped ? "Helped run" : "Tournaments"} titleHidden span="full">
              {body}
            </Bubble>
          )}
        />
      </div>
    </>
  );
}
