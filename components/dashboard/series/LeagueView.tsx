"use client";

import Link from "next/link";
import { useState } from "react";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { ProfileActions } from "@/components/dashboard/tournaments/DiscoveryActions";
import { Count } from "@/components/dashboard/tournaments/DiscoveryFilters";
import { Markdown } from "@/components/dashboard/tournaments/Markdown";
import { ShareBar } from "@/components/dashboard/tournaments/ShareBar";
import { TournamentBannerImage } from "@/components/dashboard/tournaments/TournamentBannerImage";
import {
  TournamentCardRows,
  type TournamentListEntry,
} from "@/components/dashboard/tournaments/TournamentList";
import type { DiscoveryProfile } from "@/lib/discovery-shared";
import type { LeagueSeason } from "@/lib/league-shared";
import { outboundRel } from "@/lib/outbound-links";
import type { Crumb } from "@/lib/seo-shared";

export type LeagueStat = {
  label: string;
  value: string;
  /** An address already through `outboundLink` (the page builds these). */
  href?: string | null;
  /** The full value where `value` is a count (the regions' names). */
  title?: string;
  hi?: boolean;
};

/**
 * The league page: one page per league (owner, 2026-12-19).
 *
 * Three parts and nothing between them, by decision: no captions and no
 * section subheadings.
 *
 * - **The header** is the tournament hero (`.ff-thero`): the league's banner,
 *   its name as the page's one `<h1>`, and the stat row with who runs it.
 * - **The tournaments** are the tournament list's own cards in a swipeable
 *   track, two rows deep (`TournamentCardRows`). A card opens that
 *   tournament's own page. The league page does not show a tournament inside
 *   itself, and a tournament page has no league view of its own: to pick
 *   another tournament a visitor comes back here. (The page this replaced was
 *   the other way round, a tournament page framed by its series with a strip
 *   to switch on; that is the idea the owner turned down.)
 * - **About** is what the league says about itself, once: its description,
 *   then who runs it and its links.
 *
 * A circuit is the same page with leagues underneath it: a row of links to
 * the leagues it holds stands over its stops' cards, and a league that is
 * part of a circuit links back the same way.
 *
 * A league that runs for years (LeagueOS) is still one page: its seasons
 * (school years by start date, lib/league-shared.ts) are a row of pills over
 * the cards, opening on the season that is running now. The choice is not
 * remembered between visits, for the reason the Weekly Roundup's open week is
 * not: seasons roll over, and a remembered one would reopen last year's.
 *
 * Client only for that switch and the track's arrows. Everything it shows is
 * in the server's HTML for the season it opens on.
 */
export function LeagueView({
  profile,
  claimable,
  signedIn,
  following,
  canEdit,
  title,
  statusLabel,
  statusLive,
  bannerUrl,
  stats,
  platform,
  description,
  links,
  related,
  seasons,
  defaultSeason,
  emptyLabel,
  shareUrl,
  crumbs,
}: {
  /** The profile minus `ownerId`: a member's user id stays server-side. */
  profile: Omit<DiscoveryProfile, "ownerId">;
  /** An unclaimed organization: offers "Claim this organization". */
  claimable: boolean;
  /** False for a signed-out visitor (the page is public): Follow becomes a
      sign-in link, and claim, edit and the cards' "?" go away. */
  signedIn: boolean;
  following: boolean;
  canEdit: boolean;
  title: string;
  statusLabel: string;
  statusLive: boolean;
  bannerUrl: string | null;
  stats: LeagueStat[];
  /** The league's own page on its platform ("View on LeagueOS"). */
  platform: { label: string; url: string } | null;
  description: string | null;
  links: { label: string; url: string }[];
  /** Pages of this site this one belongs with: a circuit's leagues (each
      with how many of the circuit's tournaments it holds), or the circuits a
      league is part of. */
  related: { label: string; href: string; count?: number }[];
  seasons: LeagueSeason<TournamentListEntry>[];
  defaultSeason: string | null;
  /** What the page calls itself when it has no tournaments ("league"). */
  emptyLabel: string;
  shareUrl: string;
  crumbs: Crumb[];
}) {
  const [seasonKey, setSeasonKey] = useState(defaultSeason);
  const season = seasons.find((s) => s.key === seasonKey) ?? seasons[0] ?? null;

  return (
    <>
      <Breadcrumbs items={crumbs} />
      <div className="ff-tview ff-league">
        <section className="ff-thero">
          <div className="ff-thero__banner">
            <TournamentBannerImage
              url={bannerUrl}
              className="ff-thero__banner-img"
              eager
            />
            <div className="ff-thero__head">
              <span
                className={`ff-thero__status${statusLive ? " ff-thero__status--live" : ""}`}
              >
                {statusLabel}
              </span>
              <h1 className="ff-thero__title">{title}</h1>
            </div>
          </div>
          <div className="ff-thero__body">
            <div className="ff-thero__meta">
              <div className="ff-thero__stats">
                {stats.map((stat) => (
                  <div className="ff-stat" key={stat.label} title={stat.title}>
                    <span className="ff-stat__label">{stat.label}</span>
                    <span
                      className={`ff-stat__value${stat.hi ? " ff-stat__value--hi" : ""}`}
                    >
                      {stat.href ? (
                        <a
                          href={stat.href}
                          target="_blank"
                          rel={outboundRel(stat.href)}
                        >
                          {stat.value}
                        </a>
                      ) : (
                        stat.value
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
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
              <ShareBar url={shareUrl} title={title} message={title} />
              <ProfileActions
                profile={profile}
                claimable={claimable}
                signedIn={signedIn}
                following={following}
                canEdit={canEdit}
              />
            </div>
          </div>
        </section>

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

        {seasons.length > 1 ? (
          <div className="ff-ticket-views ff-league__seasons">
            <div className="ff-ticket-views__list">
              {seasons.map((s) => (
                <button
                  key={s.key}
                  className="ff-ticket-view"
                  type="button"
                  aria-current={s.key === season?.key ? "page" : undefined}
                  onClick={() => setSeasonKey(s.key)}
                >
                  {s.label}
                  <Count n={s.tournaments.length} />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {season && season.tournaments.length > 0 ? (
          // Keyed on the season: a new season starts its track at the left.
          <TournamentCardRows
            key={season.key}
            tournaments={season.tournaments}
            signedIn={signedIn}
            label={`${title} tournaments`}
          />
        ) : (
          <p className="ff-ticket-empty">
            No tournaments have been recorded for this {emptyLabel} yet.
          </p>
        )}

        {description || links.length > 0 ? (
          <Bubble title="About" span="full">
            {description ? (
              <div className="ff-about-md">
                <Markdown source={description} />
              </div>
            ) : null}
            {links.length > 0 ? (
              <div className="ff-league__links">
                {links.map((link) => (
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
    </>
  );
}
