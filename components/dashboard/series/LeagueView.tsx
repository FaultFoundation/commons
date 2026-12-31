"use client";

import Link from "next/link";
import { TwoRows } from "@/components/TwoRows";
import { useState } from "react";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { DetailsPanel } from "@/components/dashboard/tournaments/DetailsPanel";
import { Count } from "@/components/dashboard/tournaments/DiscoveryFilters";
import { Markdown } from "@/components/dashboard/tournaments/Markdown";
import { ShareBar, socialLinks } from "@/components/dashboard/tournaments/ShareBar";
import { TournamentBannerImage } from "@/components/dashboard/tournaments/TournamentBannerImage";
import {
  TournamentCardRows,
  type TournamentListEntry,
} from "@/components/dashboard/tournaments/TournamentList";
import { OrganizerBubble } from "@/components/dashboard/tournaments/OrganizerBubble";
import { OrganizerMenu, type OrganizerEntry } from "@/components/dashboard/tournaments/OrganizerMenu";
import type { LeagueViewGroup, LeagueViewKey } from "@/lib/league-shared";
import { outboundRel } from "@/lib/outbound-links";
import type { Crumb } from "@/lib/seo-shared";

export type LeagueStat = {
  label: string;
  value: string;
  /** A page of this site (starts with "/"), or an outside address already
      through `outboundLink`. The page builds these. */
  href?: string | null;
};

/**
 * The league page: one page per league (owner, 2026-12-19).
 *
 * Three parts and nothing between them, by decision: no captions and no
 * section subheadings.
 *
 * - **The header** is the tournament hero (`.ff-thero`): the league's banner
 *   and its name as the page's one `<h1>`, with a thin white outline that
 *   marks it as a league and not one tournament. Its facts (type, organizer,
 *   tournaments, games, regions, dates, entry fee, prizes, source) are in
 *   the right-hand Details panel, the same one a tournament page has. There
 *   is no Follow or Claim: those are later features (owner, 2026-12-22).
 * - **The tournaments** are the tournament list's own cards in a swipeable
 *   track, two rows deep (`TournamentCardRows`). A card opens that
 *   tournament's own page. The league page does not show a tournament inside
 *   itself, and a tournament page has no league view of its own: to pick
 *   another tournament a visitor comes back here. (The page this replaced was
 *   the other way round, a tournament page framed by its series with a strip
 *   to switch on; that is the idea the owner turned down.)
 * - **About** is what the league says about itself, once: its description,
 *   then any link the banner does not already show as a social icon (owner,
 *   2026-12-25: the same buttons twice were redundant).
 *
 * Who runs it is the organizer bubble in the banner, the one a tournament
 * page has, linking to the organizer's page on this site. A league that is
 * its own organizer (LeagueOS) and a circuit, which lists many organizers'
 * tournaments, have none.
 *
 * A circuit is the same page with leagues underneath it: a row of links to
 * the leagues it holds stands over its stops' cards, and a league that is
 * part of a circuit links back the same way.
 *
 * Over the cards are the tournament list's three views, All, Active and
 * Concluded (lib/league-shared.ts `leagueViews`), opening on Active while
 * anything is running. They replaced a row of school-year pills. The choice
 * is not remembered between visits.
 *
 * Client only for that switch and the track's arrows. Everything it shows is
 * in the server's HTML for the view it opens on.
 */
export function LeagueView({
  signedIn,
  title,
  statusLabel,
  statusLive,
  bannerUrl,
  lookId,
  stats,
  platform,
  description,
  links,
  related,
  organizer = null,
  organizers = [],
  views,
  defaultView,
  emptyLabel,
  shareUrl,
  crumbs,
}: {
  /** False for a signed-out visitor (the page is public): the cards carry no
      "?" correction button. */
  signedIn: boolean;
  title: string;
  statusLabel: string;
  statusLive: boolean;
  bannerUrl: string | null;
  /** The league's id, which picks its default art. */
  lookId: string;
  /** The league's facts, shown in the right-hand Details panel: the same
      panel a tournament page has (DetailsPanel). */
  stats: LeagueStat[];
  /** The league's own page on its platform ("View on LeagueOS"). */
  platform: { label: string; url: string } | null;
  description: string | null;
  links: { label: string; url: string }[];
  /** Pages of this site this one belongs with: a circuit's leagues (each
      with how many of the circuit's tournaments it holds), or the circuits a
      league is part of. */
  related: { label: string; href: string; count?: number }[];
  /** Who runs the league, for the banner's organizer bubble. `href` is the
      organizer's page on this site. */
  organizer?: { name: string; logoUrl: string | null; href: string | null } | null;
  /** Everyone who runs it, when two or more organizer accounts do (a shared
      league): the bubble then opens this list (OrganizerMenu), each name a
      link to that organizer's page. Empty for one organizer. */
  organizers?: OrganizerEntry[];
  /** All, Active and Concluded, worked out on the server. */
  views: LeagueViewGroup<TournamentListEntry>[];
  defaultView: LeagueViewKey;
  /** What the page calls itself when it has no tournaments ("league"). */
  emptyLabel: string;
  shareUrl: string;
  crumbs: Crumb[];
}) {
  const [viewKey, setViewKey] = useState<LeagueViewKey>(defaultView);
  const view = views.find((v) => v.key === viewKey) ?? views[0] ?? null;
  const total = views.find((v) => v.key === "all")?.tournaments.length ?? 0;
  // The banner's share bar already shows one icon for each social platform
  // it knows; About keeps only the links it does not.
  const inBanner = new Set(socialLinks(links).map((account) => account.url));
  const aboutLinks = links.filter((link) => !inBanner.has(link.url));
  // Who runs it: one organizer is a link to its page; several open the list
  // of all of them (a league shared by its organizers).
  const organizerBubble = (place: "banner" | "body") =>
    organizers.length > 1 ? (
      <OrganizerMenu place={place} organizers={organizers} />
    ) : organizer ? (
      <OrganizerBubble place={place} {...organizer} />
    ) : null;

  return (
    <>
      <Breadcrumbs items={crumbs} />
      <div className="ff-tview ff-league">
        <section className="ff-thero">
          <div className="ff-thero__banner">
            <TournamentBannerImage
              url={bannerUrl}
              lookId={lookId}
              className="ff-thero__banner-img"
              eager
            />
            <div className="ff-thero__head">
              <div className="ff-thero__titlerow">
                <div className="ff-thero__titlecol">
                  <span
                    className={`ff-thero__status${statusLive ? " ff-thero__status--live" : ""}`}
                  >
                    {statusLabel}
                  </span>
                  <TwoRows as="h1" className="ff-thero__title" text={title} />
                </div>
                {organizerBubble("banner")}
              </div>
            </div>
          </div>
          <div className="ff-thero__body">
            <div className="ff-thero__row">
            <div className="ff-thero__left">
            <div className="ff-thero__actions">
              {platform ? (
                <a
                  className="ff-btn ff-btn--outline ff-btn--sm"
                  href={platform.url}
                  target="_blank"
                  rel={outboundRel(platform.url)}
                >
                  View on {platform.label}
                </a>
              ) : null}
              <ShareBar url={shareUrl} title={title} message={title} socials={links} />
            </div>
            </div>
            {organizerBubble("body")}
            </div>
          </div>
        </section>

        <div className="ff-league__body">
        <div className="ff-league__main">
        {related.length > 0 ? (
          <div className="ff-league__links ff-league__related">
            {related.map((item) => (
              <Link
                key={item.href}
                className="ff-btn ff-btn--outline ff-btn--sm"
                href={item.href}
                prefetch={false}
              >
                {item.label}
                {item.count != null ? <Count n={item.count} /> : null}
              </Link>
            ))}
          </div>
        ) : null}

        {total > 0 ? (
          <div className="ff-ticket-views ff-league__seasons">
            <div className="ff-ticket-views__list">
              {views.map((v) => (
                <button
                  key={v.key}
                  className="ff-ticket-view"
                  type="button"
                  aria-current={v.key === view?.key ? "page" : undefined}
                  onClick={() => setViewKey(v.key)}
                >
                  {v.label}
                  <Count n={v.tournaments.length} />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {view && view.tournaments.length > 0 ? (
          // Keyed on the view: a new view starts its track at the left.
          <TournamentCardRows
            key={view.key}
            tournaments={view.tournaments}
            signedIn={signedIn}
            label={`${title} tournaments`}
          />
        ) : total > 0 ? (
          <p className="ff-ticket-empty">
            {view?.key === "concluded" ? "Nothing has finished yet." : "Nothing is running right now."}
          </p>
        ) : (
          <p className="ff-ticket-empty">
            No tournaments have been recorded for this {emptyLabel} yet.
          </p>
        )}

        {description || aboutLinks.length > 0 ? (
          <Bubble title="About" span="full">
            {description ? (
              <div className="ff-about-md">
                <Markdown source={description} />
              </div>
            ) : null}
            {aboutLinks.length > 0 ? (
              <div className="ff-league__links">
                {aboutLinks.map((link) => (
                  <a
                    key={link.url}
                    className="ff-btn ff-btn--outline ff-btn--sm"
                    href={link.url}
                    target="_blank"
                    rel={outboundRel(link.url)}
                  >
                    {link.label} ↗
                  </a>
                ))}
              </div>
            ) : null}
          </Bubble>
        ) : null}
        </div>
        <DetailsPanel
          className="ff-league__details"
          details={stats.map((stat) => ({
            label: stat.label,
            // An address on this site (the organizer's page) stays in the
            // tab; anything else opens the platform's page.
            node: stat.href?.startsWith("/") ? (
              <Link href={stat.href} prefetch={false}>
                {stat.value}
              </Link>
            ) : stat.href ? (
              <a href={stat.href} target="_blank" rel={outboundRel(stat.href)}>
                {stat.value}
              </a>
            ) : (
              stat.value
            ),
          }))}
        />
        </div>
      </div>
    </>
  );
}
