"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ShareButton } from "@/components/dashboard/tournaments/ShareBar";
import { onLinkClick, trackEvent } from "@/lib/analytics-client";
import { tournamentParams } from "@/lib/analytics-shared";
import {
  packGameColumns,
  weeklyShareText,
  weeklyShareTitle,
  weeklyShareUrl,
  type WeeklyGame,
  type WeeklyWeek,
} from "@/lib/weekly-shared";

/**
 * The Weekly Roundup: one collapsible bubble per week, newest first, each
 * holding the tournaments UPLOADED that week (lib/weekly-shared.ts).
 *
 * Which weeks are open is deliberately NOT remembered (`usePersistentState`):
 * the weeks roll over every Friday, and the useful default is always "the
 * newest week open" — a remembered set would reopen last month's weeks and
 * leave the new one shut. A shared link (`/weekly/#2026-w50`) opens its week
 * instead, marks it, and scrolls to it. The fragment never reaches the server,
 * so the server renders the default and the link is applied after hydration,
 * the same one-frame trade every remembered view makes.
 *
 * Links are `prefetch={false}`, like every dense list in the portal: an open
 * week holds dozens, and each prefetch is a Worker render of a tournament page.
 *
 * Every link out of a week reports its click to Analytics (`trackEvent`, which
 * does nothing wherever the page isn't measured): a tournament link names the
 * tournament, its organizer and the week it was listed under — the count an
 * organizer is shown. Arrivals on the page itself are counted by
 * lib/analytics-client.ts, from the link that was followed.
 */
export function WeeklyRoundup({
  weeks,
  origin,
}: {
  weeks: WeeklyWeek[];
  /** `https://<host>`, so share links are absolute. */
  origin: string;
}) {
  const [open, setOpen] = useState<string[]>(() => (weeks[0] ? [weeks[0].id] : []));
  const [linked, setLinked] = useState<string | null>(null);
  // Scrolling waits for the commit that opens the week (a separate effect on
  // this value), or it would measure the page before the week expands. The
  // counter re-fires a scroll to the same week.
  const [scrollTo, setScrollTo] = useState<{ id: string; n: number } | null>(null);

  // Arrival is once per mount, not once per effect run: a router.refresh()
  // (the rail's admin unlock does one) hands this a new `weeks` array with the
  // same content, and re-running arrival would close the weeks the visitor
  // opened and scroll them back to the linked one. The effect is keyed on the
  // ids for the same reason.
  const arrived = useRef(false);
  const weekIds = weeks.map((w) => w.id).join(" ");

  useEffect(() => {
    const ids = new Set(weekIds.split(" "));
    function follow(arriving: boolean) {
      let id = "";
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        /* malformed escape: not one of ours */
      }
      if (!ids.has(id)) return;
      setLinked(id);
      // Arriving on a shared link shows THAT week; a later in-page hash change
      // adds it to whatever is already open.
      setOpen((current) => (arriving ? [id] : current.includes(id) ? current : [...current, id]));
      setScrollTo((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
    }
    if (!arrived.current) {
      arrived.current = true;
      follow(true);
    }
    const onHashChange = () => follow(false);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [weekIds]);

  useEffect(() => {
    if (!scrollTo) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById(scrollTo.id)
      ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [scrollTo]);

  function toggle(id: string) {
    setOpen((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }

  if (weeks.length === 0) {
    return (
      <div className="ff-bubble-grid">
        <section className="ff-card ff-bubble ff-bubble--full">
          <p className="ff-weekly__empty">No tournaments to round up yet.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="ff-bubble-grid">
      {weeks.map((week, i) => (
        <WeekBubble
          key={week.id}
          week={week}
          latest={i === 0}
          isOpen={open.includes(week.id)}
          isLinked={linked === week.id}
          shareUrl={weeklyShareUrl(origin, week.id)}
          onToggle={() => toggle(week.id)}
        />
      ))}
    </div>
  );
}

function Chevron() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

/**
 * One week. Its own section rather than a `Bubble`: the heading IS the
 * disclosure control (the ARIA accordion shape, `<h2><button aria-expanded>`),
 * which `Bubble`'s static `<h2>` title can't be. Same card surface and padding
 * (`ff-card ff-bubble ff-bubble--full`).
 *
 * The body is rendered closed as well, behind `hidden`: every week's
 * tournaments are in the HTML a crawler reads, and opening a week costs no
 * render work beyond flipping the attribute.
 */
function WeekBubble({
  week,
  latest,
  isOpen,
  isLinked,
  shareUrl,
  onToggle,
}: {
  week: WeeklyWeek;
  latest: boolean;
  isOpen: boolean;
  isLinked: boolean;
  shareUrl: string;
  onToggle: () => void;
}) {
  const bodyId = `${week.id}-body`;
  return (
    <section
      id={week.id}
      className="ff-card ff-bubble ff-bubble--full ff-weekly"
      data-linked={isLinked || undefined}
      aria-labelledby={`${week.id}-title`}
    >
      <header className="ff-weekly__head">
        <h2 className="ff-weekly__heading">
          <button
            type="button"
            className="ff-weekly__toggle"
            aria-expanded={isOpen}
            aria-controls={bodyId}
            onClick={onToggle}
          >
            <span className="ff-weekly__chevron" aria-hidden="true">
              <Chevron />
            </span>
            <span className="ff-weekly__titles">
              <span className="ff-weekly__titleline">
                <span id={`${week.id}-title`} className="ff-weekly__title">
                  Week of {week.dateLabel}
                </span>
                {latest ? <span className="ff-badge ff-weekly__badge--latest">Latest</span> : null}
                {isLinked ? (
                  <span className="ff-badge ff-weekly__badge--linked">Opened from a shared link</span>
                ) : null}
              </span>
              <span className="ff-weekly__sub">
                {week.weekLabel} · Uploaded {week.spanLabel} · {week.total}{" "}
                {week.total === 1 ? "new tournament" : "new tournaments"}
              </span>
            </span>
          </button>
        </h2>
        {isOpen ? null : (
          <ul className="ff-weekly__chips" aria-label="New tournaments by game">
            {week.games.map((g) => (
              <li key={g.key} className="ff-weekly__chip">
                <GameMark game={g} className="ff-weekly__chip-logo" />
                <span>
                  <span className="screen-reader-text">{g.name}: </span>
                  {g.count}
                </span>
              </li>
            ))}
          </ul>
        )}
        <ShareButton
          url={shareUrl}
          title={weeklyShareTitle(week)}
          message={weeklyShareText(week)}
          label={`Share the week of ${week.dateLabel}`}
          onShare={() =>
            trackEvent("share", {
              method: "share_button",
              content_type: "weekly_roundup",
              item_id: week.id,
            })
          }
        />
      </header>

      <div id={bodyId} className="ff-weekly__body" hidden={!isOpen}>
        <div className="ff-weekly__games">
          {packGameColumns(week.games).map((column) => (
            <div key={column.map((g) => g.key).join("+")} className="ff-weekly__column">
              {column.map((g) => (
                <GameCard key={g.key} weekId={week.id} game={g} />
              ))}
            </div>
          ))}
        </div>
        <div className="ff-weekly__ongoing">
          <p className="ff-weekly__ongoing-text">
            <span className="ff-weekly__dot" aria-hidden="true" />
            <strong>
              {week.ongoingTotal} ongoing {week.ongoingTotal === 1 ? "tournament" : "tournaments"}
            </strong>
            <span className="ff-weekly__ongoing-games">
              {week.games.map((g) => `${g.name} ${g.ongoing}`).join(" · ")}
            </span>
          </p>
          <Link
            className="ff-weekly__more"
            href="/tournaments/"
            prefetch={false}
            {...onLinkClick(() =>
              trackEvent("roundup_more_click", { week_id: week.id, link_kind: "ongoing" }),
            )}
          >
            See ongoing tournaments →
          </Link>
        </div>
      </div>
    </section>
  );
}

function GameMark({ game, className }: { game: WeeklyGame; className: string }) {
  return (
    <img
      className={`${className}${game.invertLogo ? " ff-weekly__logo--invert" : ""}`}
      src={game.logo}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}

function GameCard({ weekId, game }: { weekId: string; game: WeeklyGame }) {
  // Every week renders the same games, so the heading id carries the week.
  const titleId = `${weekId}-${game.key}`;
  return (
    <section className="ff-weekly__game" aria-labelledby={titleId}>
      <header className="ff-weekly__game-head">
        <GameMark game={game} className="ff-weekly__game-logo" />
        <h3 id={titleId} className="ff-weekly__game-title">
          {game.name}
        </h3>
        <span className="ff-weekly__count">{game.count} new</span>
      </header>
      {game.items.length > 0 ? (
        <ol className="ff-weekly__list">
          {game.items.map((t, i) => (
            <li key={t.id} className="ff-weekly__item">
              <Link
                className="ff-weekly__name"
                href={t.href}
                prefetch={false}
                {...onLinkClick(() =>
                  trackEvent("tournament_click", {
                    ...tournamentParams(t),
                    week_id: weekId,
                    link_position: i + 1,
                    click_surface: "weekly_roundup",
                  }),
                )}
              >
                {t.name}
              </Link>
              <span className="ff-weekly__meta">
                {t.tags.map((tag) => (
                  <span key={tag} className="ff-weekly__tag">
                    {tag}
                  </span>
                ))}
                <span>{t.meta}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="ff-weekly__empty">No new {game.name} tournaments this week.</p>
      )}
      {game.more > 0 ? (
        <Link
          className="ff-weekly__more"
          href={game.moreHref}
          prefetch={false}
          {...onLinkClick(() =>
            trackEvent("roundup_more_click", {
              week_id: weekId,
              game: game.name,
              link_kind: "more",
            }),
          )}
        >
          +{game.more} more {game.name} tournaments →
        </Link>
      ) : null}
    </section>
  );
}
