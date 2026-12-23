"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import { GameLogo } from "@/components/brand/GameLogo";
import { CardRow } from "@/components/dashboard/series/CardRow";
import { SourceLogo, sourceKey, type TournamentSource } from "@/components/brand/SourceLogo";
import { TournamentBannerImage as BannerImage } from "@/components/dashboard/tournaments/TournamentBannerImage";
import {
  DiscoveryFilters,
  useDiscoveryFacets,
} from "@/components/dashboard/tournaments/DiscoveryFilters";
import {
  DEFAULT_LIST_STATE,
  LIST_STATE_KEY,
  ViewPills,
  reviveListState,
  type ListState,
  type TournamentListEntry,
} from "@/components/dashboard/tournaments/TournamentList";
import {
  matchesDiscovery,
  profilePath,
  seriesName,
} from "@/lib/discovery-shared";
import { usePersistentState } from "@/lib/view-state";
import { eventConcluded, seriesStatus, tournamentCount } from "@/lib/series-status";
import { leagueosGroup } from "@/lib/leagueos-groups";

/** How many game marks to show in a card's corner before collapsing to "+N". */
const MAX_GAME_MARKS = 3;

/** A stable gradient per series, seeded off its id — the fallback ground behind
    the banner when no member tournament has real artwork. */
function swatch(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 360;
  return `linear-gradient(135deg, hsl(${h} 55% 42%), hsl(${(h + 40) % 360} 60% 30%))`;
}

function dateRange(events: TournamentListEntry[]): string | null {
  const starts = events
    .map((t) => t.startsAt)
    .filter((n): n is number => n != null);
  const ends = events
    .map((t) => t.endsAt ?? t.startsAt)
    .filter((n): n is number => n != null);
  if (!starts.length) return null;
  const fmt = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, {
      month: "short",
      year: "numeric",
    });
  const lo = fmt(Math.min(...starts));
  const hi = fmt(Math.max(...(ends.length ? ends : starts)));
  return lo === hi ? lo : `${lo} – ${hi}`;
}

/** Distinct games across a series' events, in first-seen order — the "all games
    offering" marks. */
function seriesGames(
  events: TournamentListEntry[],
): { name: string; logoUrl: string | null }[] {
  const out: { name: string; logoUrl: string | null }[] = [];
  const seen = new Set<string>();
  for (const t of events) {
    const name = t.game?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, logoUrl: t.gameLogoUrl ?? null });
  }
  return out;
}

/** Distinct external platforms the series runs on (usually one), in first-seen
    order. The internal "commons" mark is a wide wordmark and says nothing a
    reader needs in this compact corner, so it's skipped — the platform badge is
    about external provenance (start.gg / FACEIT / LeagueOS / …). */
function seriesSources(events: TournamentListEntry[]): TournamentSource[] {
  const out: TournamentSource[] = [];
  const seen = new Set<TournamentSource>();
  for (const t of events) {
    const key = sourceKey(t.source);
    if (key === "commons" || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/** One grouped series, with everything a card renders precomputed. */
type SeriesGroup = {
  id: string;
  name: string;
  events: TournamentListEntry[];
  done: number;
  total: number;
  concluded: boolean;
  isLeague: boolean;
  /** What the card's tag says. From the scraper's stored leagues where the
      group comes from them (league, series or circuit); else the Commons'
      own reading of its tournaments. */
  kind: "League" | "Series" | "Circuit";
  /** A circuit's leagues, counted from its stops. */
  leagues?: number;
  status: string;
  statusLive: boolean;
  range: string | null;
  banner: string | null;
  sources: TournamentSource[];
  games: { name: string; logoUrl: string | null }[];
};

/** A stable default, so the facet counts' memo isn't invalidated every render. */
const NO_FOLLOWS: string[] = [];

/** A league or a series is at least two tournaments (owner, 2026-12-22: "why
    would it be a league" otherwise). One tournament alone is an ordinary
    tournament and shows on the Tournaments tab like any other. */
const MIN_TOURNAMENTS = 2;

/** Leagues still running first, then collegiate ones, then by name. */
function bySeriesOrder(a: SeriesGroup, b: SeriesGroup): number {
  const collegiate = (g: SeriesGroup) =>
    Number(g.events.some((t) => t.discovery?.audience === "collegiate"));
  return (
    Number(a.concluded) - Number(b.concluded) ||
    collegiate(b) - collegiate(a) ||
    a.name.localeCompare(b.name)
  );
}

/**
 * The Series & Leagues surface — a single horizontal row of series cards (arrow
 * buttons scroll it), foldable behind its heading, and filtered by the SAME
 * universal filter set as the Tournaments tab (persisted under
 * `tournaments:list`), whose controls appear in the dropdown. A card is the
 * tournament tile shell (banner over body) with the platform/game marks in the
 * usual corner and a stage line + progress bar at the foot.
 *
 * Two rules about what counts as a league here (owner, 2026-12-22):
 *
 * - **A league is judged by what matches the filter.** Under "Overwatch", a
 *   league whose Overwatch tournaments are over is not an active Overwatch
 *   league, even while its Valorant season is still running: it leaves the
 *   Active view and shows under Concluded. So a league's standing (Active or
 *   Concluded, its status and its progress bar) comes from the member
 *   tournaments that match the filters, and with no filter that is all of
 *   them. This replaced the opposite rule, where standing always read the
 *   whole membership so that hiding a live game could not conclude a season:
 *   that is exactly what made a finished game's league keep showing.
 * - **One tournament is not a league.** A group needs `MIN_TOURNAMENTS`
 *   members to be listed, whatever kind it is. (A league with several
 *   tournaments still shows when a filter leaves one of them.)
 *
 * Neither changes how tournaments are GROUPED (lib/discovery.ts): they are
 * about which groups this tab lists.
 */
export function SeriesList({
  tournaments,
  follows = NO_FOLLOWS,
}: {
  tournaments: TournamentListEntry[];
  follows?: string[];
}) {
  // The one universal filter set, shared with the Tournaments tab. Changing a
  // filter here writes it there too (same localStorage key).
  const [list, setList] = usePersistentState<ListState>(
    LIST_STATE_KEY,
    DEFAULT_LIST_STATE,
    reviveListState,
  );
  // The section's own fold state is series-specific, so it keeps its own key.
  const [open, setOpen] = usePersistentState<boolean>(
    "series:open",
    true,
    (s) => (typeof s === "boolean" ? s : undefined),
  );
  const { view, filters } = list;
  const selectedGames = useMemo(() => new Set(list.games), [list.games]);
  // One "now" for everything below, so the row and the filter counts judge
  // each tournament at the same moment.
  const [now] = useState(() => Date.now());

  /** A filter change reshapes the list, so reset the shared page to 1 (matching
      the Tournaments tab's `refine`); series don't paginate, but the shared
      state is one object. */
  const refine = (next: Partial<ListState>) =>
    setList({ ...list, ...next, page: 1 });

  // Every recorded series, grouped ONCE per list, each with the standing of
  // its complete membership. The filters then narrow that standing (below).
  const allSeries = useMemo<SeriesGroup[]>(() => {
    const groups = new Map<
      string,
      { id: string; name: string; events: TournamentListEntry[] }
    >();
    for (const t of tournaments) {
      const league = leagueosGroup(t);
      const id = league?.id ?? t.discovery?.seriesId;
      if (!id) continue;
      const group =
        groups.get(id) ??
        (() => {
          const g = {
            id,
            name: league?.name ?? t.discovery?.seriesName ?? seriesName(t.name),
            events: [] as TournamentListEntry[],
          };
          groups.set(id, g);
          return g;
        })();
      group.events.push(t);
    }

    return [...groups.values()]
      // Tournaments, not list rows: one tournament that runs two games is
      // two rows and still one tournament.
      .filter((g) => tournamentCount(g.events) >= MIN_TOURNAMENTS)
      .map((g) => {
        // A stored league says which it is; an inferred group is read from
        // its tournaments as before.
        const tag = g.events.find((t) => t.discovery?.seriesId === g.id)?.discovery?.leagueTag;
        const isLeague =
          g.id.startsWith("series:leagueos:") ||
          (tag ? tag === "league" : g.events.some((t) => t.discovery?.competition === "league"));
        return {
          ...g,
          ...seriesStatus(g.events, now),
          isLeague,
          kind: isLeague ? ("League" as const) : ("Series" as const),
          range: dateRange(g.events),
          banner: g.events.find((t) => t.bannerUrl)?.bannerUrl ?? null,
          sources: seriesSources(g.events),
          games: seriesGames(g.events),
        };
      })
      .sort(bySeriesOrder);
  }, [tournaments, now]);

  /** Each series member tournament → its series. */
  const seriesOf = useMemo(() => {
    const map = new Map<string, SeriesGroup>();
    for (const g of allSeries) for (const t of g.events) map.set(t.id, g);
    return map;
  }, [allSeries]);
  const members = useMemo(
    () => tournaments.filter((t) => seriesOf.has(t.id)),
    [tournaments, seriesOf],
  );

  // Filters select series through matching members, and a selected series
  // takes the standing of those members: with nothing filtered that is its
  // whole membership, so the cards read as they always did.
  const series = useMemo(() => {
    const matching = new Map<string, TournamentListEntry[]>();
    for (const t of members) {
      if (!matchesDiscovery(t, filters, follows, now, selectedGames)) continue;
      const id = seriesOf.get(t.id)!.id;
      const list = matching.get(id);
      if (list) list.push(t);
      else matching.set(id, [t]);
    }
    return allSeries
      .flatMap((g) => {
        const events = matching.get(g.id);
        return events ? [{ ...g, ...seriesStatus(events, now) }] : [];
      })
      .sort(bySeriesOrder);
  }, [members, allSeries, seriesOf, filters, follows, selectedGames, now]);

  // The popover counts SERIES here (distinct groups, not member rows), scoped
  // to the view pill, by the same rule as the row: a league is Active while a
  // tournament matching the option is still running, and Concluded when none
  // is. "Still running" is a test of one tournament, so the Active view is an
  // ordinary scope. Concluded is not (it is about ALL of a league's matching
  // tournaments), so it is counted as every matching league less the ones
  // with a matching tournament still running (`exceptGroupsWith`).
  const stillRunning = useCallback(
    (t: TournamentListEntry) => !eventConcluded(t, now),
    [now],
  );
  const groupKey = useCallback(
    (t: TournamentListEntry) => seriesOf.get(t.id)!.id,
    [seriesOf],
  );
  const facets = useDiscoveryFacets({
    items: members,
    filters,
    games: selectedGames,
    follows,
    inView: view === "active" ? stillRunning : undefined,
    groupKey,
    exceptGroupsWith: view === "concluded" ? stillRunning : undefined,
  });

  const filtered = useMemo(() => {
    if (view === "concluded") return series.filter((g) => g.concluded);
    if (view === "active") return series.filter((g) => !g.concluded);
    return series;
  }, [series, view]);

  // Circuits: a platform League that lists several organizers' tournaments.
  // A circuit holds leagues, and its stops stay in their own series above, so
  // it is not one of the groups the pills and the Filter count. It shows as
  // a card of its own, by the same two rules: judged by the stops that match
  // the filter, and never for a single stop.
  const circuits = useMemo<SeriesGroup[]>(() => {
    const groups = new Map<string, { id: string; name: string; events: TournamentListEntry[] }>();
    for (const t of tournaments) {
      for (const circuit of t.discovery?.circuits ?? []) {
        const group = groups.get(circuit.id) ?? { id: circuit.id, name: circuit.name, events: [] };
        group.events.push(t);
        groups.set(circuit.id, group);
      }
    }
    return [...groups.values()]
      .filter((g) => tournamentCount(g.events) >= MIN_TOURNAMENTS)
      .flatMap((g) => {
        const matching = g.events.filter((t) => matchesDiscovery(t, filters, follows, now, selectedGames));
        if (matching.length === 0) return [];
        const status = seriesStatus(matching, now);
        if (view === "concluded" ? !status.concluded : view === "active" ? status.concluded : false) return [];
        return [{
          ...g,
          ...status,
          isLeague: false,
          kind: "Circuit" as const,
          leagues: new Set(g.events.map((t) => t.discovery?.seriesId).filter(Boolean)).size,
          range: dateRange(g.events),
          banner: g.events.find((t) => t.bannerUrl)?.bannerUrl ?? null,
          sources: seriesSources(g.events),
          games: seriesGames(g.events),
        }];
      })
      .sort(bySeriesOrder);
  }, [tournaments, filters, follows, selectedGames, now, view]);

  const concludedCount = series.filter((g) => g.concluded).length;
  const viewCounts = {
    all: series.length,
    active: series.length - concludedCount,
    concluded: concludedCount,
  };

  return (
    <section className="ff-serieslist">
      {/* The head's name is the fold toggle; the count reflects what's shown. */}
      <div className="ff-list-heading ff-serieslist__head">
        <button
          className="ff-serieslist__toggle"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Chevron open={open} />
          <h2>Series &amp; Leagues</h2>
        </button>
        <span className="ff-list-count">
          {filtered.length} leagues &amp; series
        </span>
      </div>

      {open ? (
        <>
          {/* The universal filter controls — the SAME view pills + Filter
              popover the Tournaments tab carries, bound to the shared state. */}
          <div className="ff-serieslist__controls">
            <ViewPills
              view={view}
              counts={viewCounts}
              onView={(next) => refine({ view: next })}
            />
            <span className="ff-list-head__divider" aria-hidden="true" />
            <DiscoveryFilters
              value={filters}
              onChange={(next) => refine({ filters: next })}
              games={selectedGames}
              onGamesChange={(games) => refine({ games })}
              facets={facets}
              noun={["series", "series"]}
            />
          </div>

          {filtered.length === 0 ? (
            <p className="ff-ticket-empty">
              {series.length === 0
                ? "No leagues or series match these filters."
                : "No leagues or series in this view."}
            </p>
          ) : (
            <CardRow key={view} label="series">
              {filtered.map((g) => (
                <SeriesCard key={g.id} group={g} />
              ))}
            </CardRow>
          )}
          {circuits.length > 0 ? (
            <CardRow key={`circuits-${view}`} label="circuits">
              {circuits.map((g) => (
                <SeriesCard key={g.id} group={g} />
              ))}
            </CardRow>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** A series card: the tournament tile shell (first tournament's banner, else the
    swatch), the platform/game marks in the usual corner, and a stage line +
    progress bar at the foot. */
function SeriesCard({ group: g }: { group: SeriesGroup }) {
  const shownGames = g.games.slice(0, MAX_GAME_MARKS);
  const extra = g.games.length - shownGames.length;
  const hasMarks = g.sources.length > 0 && shownGames.length > 0;
  return (
    <Link className="ff-tcard ff-scard" href={profilePath(g.id)} prefetch={false}>
      <div className="ff-tcard__banner" style={{ background: swatch(g.id) }}>
        <BannerImage url={g.banner} />
        <span
          className={`ff-scard__kind${g.kind === "Series" ? "" : ` ff-scard__kind--${g.kind.toLowerCase()}`}`}
        >
          {g.kind}
        </span>
        <span
          className={`ff-tcard__status${g.statusLive ? " ff-tcard__status--live" : ""}`}
        >
          {g.status}
        </span>
      </div>
      <div className="ff-tcard__body">
        {g.range ? <span className="ff-tcard__date">{g.range}</span> : null}
        <h3 className="ff-tcard__title">{g.name}</h3>
        <span className="ff-tcard__meta">
          {g.leagues ? `${g.leagues} ${g.leagues === 1 ? "league" : "leagues"} · ` : ""}
          {g.total} {g.total === 1 ? "tournament" : "tournaments"}
        </span>
        <div className="ff-scard__foot">
          <div className="ff-scard__stage">
            <span className="ff-scard__stagelabel">
              {g.concluded
                ? "All concluded"
                : `${g.done} of ${g.total} concluded`}
            </span>
            {/* Platform + game marks, the same cluster a tournament tile shows. */}
            <span className="ff-tcard__marks ff-scard__marks">
              {g.sources.map((s) => (
                <SourceLogo key={s} source={s} />
              ))}
              {hasMarks ? (
                <span className="ff-tcard__brandsep" aria-hidden="true" />
              ) : null}
              {shownGames.map((game) => (
                <GameLogo
                  key={game.name}
                  name={game.name}
                  logoUrl={game.logoUrl}
                />
              ))}
              {extra > 0 ? (
                <span className="ff-scard__gamemore">+{extra}</span>
              ) : null}
            </span>
          </div>
          <progress
            className="ff-scard__bar"
            max={g.total}
            value={g.done}
            aria-label={`${g.done} of ${g.total} tournaments concluded`}
          />
        </div>
      </div>
    </Link>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      width="14"
      height="14"
      style={{
        transform: open ? "rotate(90deg)" : undefined,
        transition: "transform .15s",
      }}
    >
      <path
        d="M6 4l4 4-4 4"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
