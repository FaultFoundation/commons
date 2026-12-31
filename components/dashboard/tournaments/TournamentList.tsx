"use client";

import Link from "next/link";
import { TournamentBannerImage as BannerImage } from "./TournamentBannerImage";
import {
  Count,
  DiscoveryFilters,
  formatCount,
  useDiscoveryFacets,
} from "./DiscoveryFilters";
import { activeFilterCount, profilePath } from "@/lib/discovery-shared";
import { CorrectionDialog } from "./DiscoveryActions";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";

import {
  cardPlace,
  gameSlug,
  listCrumbs,
  regionSlug,
  tournamentListPath,
  type ListFilter,
} from "@/lib/seo-shared";
import {
  cachedTournamentList,
  fetchTournamentList,
  heldTournamentList,
  type LoadedTournamentList,
} from "@/lib/tournament-list-client";
import {
  DEFAULT_LIST_STATE,
  LIST_STATE_KEY,
  PAGE_SIZE_OPTIONS,
  VIEWS,
  deriveListView,
  fallbackListState,
  inTournamentView,
  reviveListState,
  sameListQuery,
  withUrlState,
  type LeagueTotals,
  type ListPresetFilters,
  type ListState,
  type ListView,
  type ViewKey,
} from "@/lib/tournament-list-shared";
import { usePhone } from "@/lib/use-phone";
import { readViewState, usePersistentState } from "@/lib/view-state";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { PageLoading } from "@/components/PageLoading";
import { TournamentTilesSkeleton } from "@/components/dashboard/DashboardLoading";
import { CardRow } from "@/components/dashboard/series/CardRow";
import { GameLogo } from "@/components/brand/GameLogo";
import { SourceLogo, sourceKey } from "@/components/brand/SourceLogo";
import {
  TOURNAMENT_LAYOUT_COOKIE,
  TOURNAMENT_LAYOUT_COOKIE_MAX_AGE,
  TOURNAMENT_FORMAT_LABELS,
  tournamentPagePath,
  type TournamentLayout,
  type TournamentFormat,
} from "@/lib/tournaments-shared";
import { isGoStage, TOURNAMENT_STAGE_LABELS, tournamentStage } from "@/lib/tournament-stage";

export type TournamentListEntry = {
  academicVerificationRequired?: boolean;
  description?: string | null;
  organizer?: string | null;
  organizerUrl?: string | null;
  endsAt?: number | null;
  sourceStartsAt?: number | null;
  country?: string | null;
  city?: string | null;
  /** The platform's own state or province ("OH"); absent when it gave none. */
  state?: string | null;
  /** Set when the platform says it is played online and a city is on file. */
  online?: boolean;
  registrationClosesAt?: number | null;
  registrationOpensAt?: number | null;
  /** The platform's own answer to "can people sign up?"; absent when it gave
      none. Read through `tournamentStage` (lib/tournament-stage.ts). */
  signUps?: import("@/lib/tournament-stage").SignUpAnswer | null;
  prizePool?: string | null;
  discovery?: import("@/lib/discovery-shared").DiscoveryMetadata;
  /** Set only on a LEAGUE TILE: one tile on the main list standing for every
      listed tournament of a stored league (`collapseLeagues`,
      lib/tournament-list-shared.ts). The entry is otherwise the league's
      current tournament (its banner, date and status), named for the league,
      and it opens the league's page. */
  league?: {
    id: string;
    tournaments: number;
    regions: number;
    games: number;
    /** Organizer accounts that run it; the tile says so when there are two
        or more (a shared league). */
    organizers: number;
  };
  id: string;
  name: string;
  format: string;
  status: string;
  entrantCount: number;
  maxParticipants: number | null;
  startsAt: number | null;
  /** When it was uploaded (epoch ms): an internal tournament's creation, an
      external one's provider creation date or first sighting. Null when
      unknown. Read by the Weekly Roundup. */
  addedAt?: number | null;
  /** Set when its platform has deleted it and it was not played: the sitemap
      leaves it out (its page is noindex). It is listed as Cancelled. */
  offSearch?: boolean;
  bannerUrl: string | null;
  /** At most one is featured — the hero at the top of the tab. */
  featured: boolean;
  /** Game shown as the bottom-right mark: name for the monogram fallback,
      logoUrl for real art (see components/brand/GameLogo). */
  game?: string | null;
  gameLogoUrl?: string | null;
  // External (cen-sql) tournaments carry a source; internal Commons ones leave
  // these unset. `externalUrl` is the native-site link the card opens for now.
  source?: string | null; // 'startgg' | 'faceit'
  externalUrl?: string | null;
  // The provider tournament id, shared across a multi-game tournament's per-game
  // rows. `${source}:${sourceTournamentId}` groups those cards into one series.
  sourceTournamentId?: string | null;
};

// The list's state, its validator and the function that derives what shows
// live in lib/tournament-list-shared.ts, because the server derives the first
// view with them. Re-exported here for the components that have always
// imported them from the list (the Series tab shares this state).
export {
  DEFAULT_LIST_STATE,
  LIST_STATE_KEY,
  VIEWS,
  reviveListState,
  type ListPresetFilters,
  type ListState,
  type ViewKey,
};

/** An ordinary click on a link: the primary button with no modifier key, and
    nothing has already handled it. Anything else (a new tab, a new window, a
    download) is the browser's to answer with the link's real address. */
function isPlainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !(
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/** A compact page-number window: first, last, and the pages around the current
    one, with "…" gaps. */
function pageWindow(current: number, total: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  for (let i = 1; i <= total; i += 1) {
    if (i === 1 || i === total || (i >= current - 1 && i <= current + 1)) {
      out.push(i);
    } else if (out[out.length - 1] !== "…") {
      out.push("…");
    }
  }
  return out;
}

/**
 * The All / Active / Concluded pills, each with its count under the current
 * filters. Shared by the Tournaments list and the Series & Leagues row, which
 * carry the same universal view state.
 *
 * `menu` lets the same control fold into a dropdown on a phone: a button
 * naming the current view, and the three options with their counts as a small
 * bubble under it. Both forms are always in the markup and the stylesheet's
 * phone block picks one, so the right one is there before any script runs. At
 * every other width the button is not drawn and the options lay out as pills.
 */
export function ViewPills({
  view,
  counts,
  onView,
  menu = false,
}: {
  view: ViewKey;
  counts: Record<ViewKey, number>;
  onView: (view: ViewKey) => void;
  menu?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = VIEWS.find((option) => option.key === view) ?? VIEWS[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={menu ? "ff-ticket-views ff-ticket-views--menu" : "ff-ticket-views"}
      data-open={open || undefined}
    >
      {menu ? (
        <button
          className="ff-ticket-views__toggle"
          type="button"
          aria-expanded={open}
          aria-label={`Showing ${current.label.toLowerCase()} tournaments, change`}
          onClick={() => setOpen((v) => !v)}
        >
          {current.label}
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d={open ? "M5 15l7-7 7 7" : "M5 9l7 7 7-7"} />
          </svg>
        </button>
      ) : null}
      <div className="ff-ticket-views__list">
        {VIEWS.map((option) => (
          <button
            key={option.key}
            className="ff-ticket-view"
            type="button"
            aria-current={view === option.key ? "page" : undefined}
            onClick={() => {
              setOpen(false);
              onView(option.key);
            }}
          >
            {option.label}
            <Count n={counts[option.key]} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Midnight this morning, local time — the boundary between "upcoming" tiles and
    the "Past tournaments" archive. */
function startOfTodayMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Stable defaults, so the memos below aren't invalidated every render. */
const NO_FOLLOWS: string[] = [];
const NO_TOURNAMENTS: TournamentListEntry[] = [];

/**
 * Where the list's tournaments come from. Exactly one of the two:
 *
 * - `tournaments`: the whole list, handed down by the host. The pinned Home
 *   tile, a member-only page nothing crawls.
 * - `initial` + `listVersion`: the /tournaments/ page. The server renders the
 *   first view (`deriveListView` over the fallback state) and sends only the
 *   tournaments in it; the rest are fetched once the list is on screen
 *   (lib/tournament-list-client.ts). The whole list is about 5 MB, and inside
 *   the page it pushed the title, the canonical tag and every card past the
 *   2 MB of a page Google reads.
 */
export type TournamentListSource =
  | { tournaments: TournamentListEntry[]; initial?: undefined; listVersion?: undefined }
  | {
      tournaments?: undefined;
      /** The view the server rendered: `firstPaintView(deriveListView(…))`
          for `fallbackListState(preset)` in `initialLayout`. */
      initial: ListView;
      /** Which build of the list `initial` came from
          (`TournamentListSnapshot.version`). */
      listVersion: number;
    };

/**
 * The member's tournament list. **Active** (default) shows a featured hero — the
 * admin-set featured tournament, else the best-scoring one — then tiles for
 * tournaments starting today or later (soonest first), with older still-running
 * ones tucked into an "Ongoing tournaments" disclosure. **Concluded** is the
 * archive, most-recent first. Two layouts (modern card grid / compact table)
 * toggle top-right and persist in a cookie so the server can render the saved
 * layout on first paint; the view, filters, games, page and page size persist
 * too, but in the browser (see `ListState` and lib/view-state.ts) because only
 * the layout changes the server's markup.
 *
 * All filtering is client-side, over the whole list (see `TournamentListSource` for how
 * it gets here). What shows for a given state is one pure function,
 * `deriveListView`; until the whole list has arrived the component shows the
 * view the server derived with it.
 */
export function TournamentList({
  tournaments,
  initial,
  listVersion,
  initialLayout,
  follows = NO_FOLLOWS,
  signedIn = true,
  preset = null,
  urlPage = 1,
  syncUrl = false,
  frame,
  stateKey = LIST_STATE_KEY,
  startState,
  noHero = false,
  leagueTotals,
}: TournamentListSource & {
  initialLayout: TournamentLayout;
  follows?: string[];
  /** False on the signed-out public list. Hides the member-only controls —
      "Only followed" (there are no follows) and the "?" correction buttons
      (the discovery API answers 401) — rather than offering dead ends. */
  signedIn?: boolean;
  /** The URL's game/region filter (the /tournaments/ page only). */
  preset?: ListPresetFilters | null;
  /** The page of the list the server rendered for the URL's `?page=` (the
      /tournaments/ page only); 1 when the URL names none. */
  urlPage?: number;
  /** Keep `?game=`/`?region=`/`?page=` in step with what is shown, and make
      the page numbers links to those addresses. Only the page that owns the
      URL sets this — the pinned Home tile must never rewrite it. */
  syncUrl?: boolean;
  /** Wraps the list itself (its host's bubble). The breadcrumb is rendered
      outside it, as its own bar above: it follows this component's filter
      state, so it has to be rendered here, but it is not part of the bubble. */
  frame?: (body: ReactNode) => ReactNode;
  /** Where the head bar's state is remembered. The main list, the pinned Home
      tile and the Series tab share one key on purpose. A page that lists
      only PART of the catalog (an organizer's page) passes null: a game
      filter remembered from the main list would empty it, and its own
      choices would leak back. */
  stateKey?: string | null;
  /** The state such a page opens in (an organizer with nothing running opens
      on All, not on an empty Active view). */
  startState?: ListState;
  /** No featured tile: every tournament is an ordinary tile (an organizer's
      page, where the page's own header is the hero). */
  noHero?: boolean;
  /** The totals of the whole leagues this list's tournaments are in, where
      the list is only one organizer's part of them (an organizer's page).
      With it a shared league is one tile even when this organizer ran one
      of its tournaments (lib/tournament-list-shared.ts `collapseLeagues`). */
  leagueTotals?: Readonly<Record<string, LeagueTotals>>;
}) {
  // The head bar's whole state, restored from the member's last visit (see
  // lib/view-state.ts). Filtering stays a plain .filter() over the list in the
  // browser, so remembering it costs no request and no Worker CPU.
  //
  // With a URL filter the fallback is that filter, so the server renders the
  // filtered list — the HTML a search engine reads for /tournaments/?game=….
  // The same for a URL page: /tournaments/?page=3 is rendered as page 3.
  const fallback = useMemo(
    () => startState ?? fallbackListState(preset, urlPage),
    [preset, urlPage, startState],
  );
  // What the URL names is laid over what was remembered inside the restore
  // itself, so the state is right in the same render that reads it (a click
  // to /tournaments/?game=… from another tab of the portal reads it on the
  // first render: lib/view-state.ts).
  const fromUrl = preset !== null || urlPage > 1;
  const [state, setState, restored] = usePersistentState<ListState>(
    stateKey,
    fallback,
    (stored) => {
      const remembered = reviveListState(stored);
      return fromUrl
        ? withUrlState(remembered ?? DEFAULT_LIST_STATE, preset, urlPage)
        : remembered;
    },
  );

  // An explicit URL wins over memory (CLAUDE.md "Remembered view state"):
  // re-apply the URL's facets and page on top of whatever was remembered, and
  // remember the result. Declared after the hook, so on mount this runs right
  // after the restore in the same effect pass — React batches the two updates
  // into one render, and the URL's filter never flickers out for a frame.
  useEffect(() => {
    if (!fromUrl) return;
    setState(
      withUrlState(
        reviveListState(readViewState(LIST_STATE_KEY)) ?? DEFAULT_LIST_STATE,
        preset,
        urlPage,
      ),
    );
    // Mount only: a later change of filter or page is the member's, not the
    // URL's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The breadcrumb follows the same rule as the address bar: a game or region
  // is a step only when exactly one is selected. Until the restore the state
  // is the fallback the server rendered from, so the two agree on first paint.
  // Only the page that owns its URL shows one; the pinned Home tile does not.
  const shown: ListFilter = {
    game: state.games.length === 1 ? state.games[0] : null,
    region: state.filters.countries.length === 1 ? state.filters.countries[0] : null,
  };
  const crumbs = syncUrl ? listCrumbs(shown) : null;
  const { view, pageSize, page, showPast } = state;
  // Signed out, a remembered "Only followed" (left by a member whose session
  // expired in this browser) would empty the list against zero follows — so
  // it is ignored, without rewriting the stored state.
  const filters = useMemo(
    () => (signedIn ? state.filters : { ...state.filters, following: false }),
    [signedIn, state.filters],
  );
  const [layout, setLayout] = useState<TournamentLayout>(initialLayout);
  // The phone layout (styles/theme.css, "Phone layout"). Most of it is the
  // stylesheet's; `phone` covers what a phone shows differently rather than
  // lays out differently: tiles under day headings with "time · game", no
  // featured card, cards whatever layout the member saved on a wider screen.
  //
  // Only on the page that owns its URL (`syncUrl`, the /tournaments/ page):
  // the pinned Home tile is one bubble among many, and a search bar fixed to
  // the bottom of the Home board would belong to no tile in particular.
  const atPhoneWidth = usePhone();
  const phone = atPhoneWidth && syncUrl;
  const shownLayout: TournamentLayout = phone ? "modern" : layout;
  // One shared correction dialog for the whole list — the "?" on any card/hero
  // opens it with that tournament.
  const [correcting, setCorrecting] = useState<TournamentListEntry | null>(null);
  const onCorrect = signedIn ? setCorrecting : undefined;
  // Which games to show; empty = no filter (every game shows).
  const selectedGames = useMemo(() => new Set(state.games), [state.games]);

  // The whole list. A host that has it passes it; otherwise it is fetched, and
  // kept for the document's life so coming back to the list from a tournament
  // doesn't download it twice. On a document's first render the memory is
  // empty on both sides, so this matches the server's HTML.
  const fetches = tournaments === undefined;
  const wantedVersion = listVersion ?? 0;
  // A list from an older build stands in while the newer one is fetched
  // (the effect below), so a visitor coming back to the tab sees their own
  // filtered list at once, never the server's unfiltered first page.
  const [loaded, setLoaded] = useState<LoadedTournamentList | null>(() =>
    fetches ? (cachedTournamentList(wantedVersion) ?? heldTournamentList()) : null,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!fetches) return;
    // Also re-runs when a refresh re-renders the page from a newer build
    // (`router.refresh()` after a provider sync): the list in hand keeps
    // showing until the newer one lands.
    if (cachedTournamentList(wantedVersion)) {
      setLoaded(cachedTournamentList(wantedVersion));
      setFetching(false);
      return;
    }
    let stale = false;
    setLoadFailed(false);
    setFetching(true);
    fetchTournamentList(wantedVersion).then(
      (list) => {
        if (stale) return;
        setLoaded(list);
        setFetching(false);
      },
      (error) => {
        console.error("Tournament list failed to load:", error);
        if (stale) return;
        setLoadFailed(true);
        setFetching(false);
      },
    );
    return () => {
      stale = true;
    };
  }, [fetches, wantedVersion, attempt]);
  const all = tournaments ?? loaded?.entries ?? null;
  const retryLoad = () => setAttempt((n) => n + 1);

  /** Every change to the list's state goes through here: if the list failed to
      load, asking for something new is a reason to try again, so the retry
      prompt only shows when that attempt fails too. */
  const update = (next: ListState) => {
    if (loadFailed) retryLoad();
    setState(next);
  };
  /** A change that leaves the result set alone (paging, the archive toggle). */
  const patch = (next: Partial<ListState>) => update({ ...state, ...next });
  /** A change that reshapes the list — always back to page 1, so a shrinking
      result set can never strand the viewer on a page that no longer exists. */
  const refine = (next: Partial<ListState>) =>
    update({ ...state, ...next, page: 1 });

  /**
   * A click on one of the list's own links to another view of itself: a
   * breadcrumb step. The link has a real address, which is what
   * a crawler follows and what opens in a new tab, but an ordinary click is
   * answered here, by setting the filter. Navigating would change the address
   * and nothing else: this component stays mounted across list URLs, and its
   * state is the remembered one, not the URL's. Setting the filter also keeps
   * a member's other facets, as following a game link always has.
   */
  function showView(filter: ListFilter, event: MouseEvent<HTMLAnchorElement>) {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    refine({
      games: filter.game ? [filter.game] : [],
      filters: { ...state.filters, countries: filter.region ? [filter.region] : [] },
    });
  }

  function chooseLayout(next: TournamentLayout) {
    setLayout(next);
    // The active view's primary list differs by layout (the compact table folds
    // in the ongoing tournaments the card grid keeps behind a toggle).
    patch({ page: 1 });
    document.cookie = `${TOURNAMENT_LAYOUT_COOKIE}=${next}; path=/; max-age=${TOURNAMENT_LAYOUT_COOKIE_MAX_AGE}; samesite=lax`;
  }

  // The popover's counts are scoped to the view being shown, so "Overwatch 12"
  // means 12 cards in THIS view — and an option only appears when this view has
  // tournaments for it. They need the whole list: until it is here the popover
  // says so instead of counting the handful of tournaments the page came with.
  const inView = useMemo(() => inTournamentView(view), [view]);
  const facets = useDiscoveryFacets({
    items: all ?? NO_TOURNAMENTS,
    filters,
    games: selectedGames,
    follows,
    inView,
  });

  // What shows. With the whole list it is derived here, on the visitor's own
  // clock and midnight. Without it, it is the server's derivation of the
  // fallback state: exactly right while the state IS the fallback (the
  // signed-out visitor, the crawler), and a placeholder — dimmed, marked busy —
  // for the moment between a remembered state being restored, or a control
  // being used, and the list arriving.
  const list: ListView = useMemo(() => {
    if (!all) return initial!;
    const now = Date.now();
    return deriveListView({
      tournaments: all,
      query: { view, filters, games: state.games, pageSize, page },
      layout: shownLayout,
      follows,
      now,
      today: startOfTodayMs(),
      // No hero on a phone, so its tournament keeps its place in the list.
      hero: !phone && !noHero,
      leagueTotals,
    });
  }, [all, initial, view, filters, state.games, pageSize, page, shownLayout, follows, phone, noHero, leagueTotals]);
  const waiting =
    !all &&
    !(
      layout === initialLayout &&
      sameListQuery({ view, filters, games: state.games, pageSize, page }, fallback)
    );

  // The address bar names what is shown, the other way round from the URL
  // winning on load: the game and the region (a parameter only when exactly
  // one is selected, matching the indexable URLs) and the page, when it is
  // past the first. Once the list is here the page is the one actually shown
  // (a remembered page past the end is clamped), so the address never names
  // a page that does not exist. history.replaceState, not router.replace:
  // Next syncs its router with it, and it costs no server render (filtering
  // and paging are client-side).
  const shownPage = all ? list.page : page;
  useEffect(() => {
    if (!syncUrl || !restored) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("game");
    url.searchParams.delete("region");
    url.searchParams.delete("page");
    if (state.games.length === 1) url.searchParams.set("game", gameSlug(state.games[0]));
    if (state.filters.countries.length === 1) {
      url.searchParams.set("region", regionSlug(state.filters.countries[0]));
    }
    if (shownPage > 1) url.searchParams.set("page", String(shownPage));
    const next = `${url.pathname}${url.search}${url.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) window.history.replaceState(null, "", next);
  }, [syncUrl, restored, state.games, state.filters.countries, shownPage]);

  const { ongoing } = list;
  const featured = phone ? null : list.featured;
  // Until the whole list is here a phone is still showing the server's view,
  // which set its hero aside. It goes back among the tiles, in start order.
  const pageItems = useMemo(
    () =>
      phone && list.featured
        ? [list.featured, ...list.pageItems].sort(
            (a, b) => (a.startsAt ?? Infinity) - (b.startsAt ?? Infinity),
          )
        : list.pageItems,
    [phone, list.featured, list.pageItems],
  );
  const today = startOfTodayMs();
  const isEmpty = list.matching === 0;
  const emptyMessage =
    view === "all"
      ? "No tournaments yet."
      : view === "concluded"
        ? "No concluded tournaments yet."
        : "Nothing here right now.";

  const body = (
    // No box at any width but a phone's (display: contents), where it is what
    // the phone block lays the list out in: see "Phone layout" in theme.css.
    <div className={syncUrl ? "ff-tlist ff-tlist--page" : "ff-tlist"}>
      <div className="ff-list-head">
        <div className="ff-list-head__controls">
          <ViewPills
            view={view}
            counts={list.viewCounts}
            onView={(next) => refine({ view: next })}
            menu={syncUrl}
          />
          <span className="ff-list-head__divider" aria-hidden="true" />
          <DiscoveryFilters
            value={filters}
            onChange={(next) =>
              refine({
                filters: signedIn
                  ? next
                  : { ...next, following: state.filters.following },
              })
            }
            games={selectedGames}
            onGamesChange={(games) => refine({ games })}
            facets={facets}
            signedIn={signedIn}
            loading={!all}
            loadFailed={loadFailed}
            onRetry={retryLoad}
          />
        </div>

        <input
          className="ff-list-search"
          type="search"
          value={filters.query}
          onChange={(e) =>
            refine({ filters: { ...state.filters, query: e.target.value } })
          }
          placeholder={
            phone ? "Search tournaments" : "Search tournaments, organizers or games"
          }
          aria-label="Search tournaments"
        />

        <div className="ff-viewtoggle" role="group" aria-label="View style">
          <button
            className="ff-viewtoggle__btn"
            type="button"
            aria-pressed={layout === "modern"}
            title="Card view"
            onClick={() => chooseLayout("modern")}
          >
            <GridIcon />
            <span className="screen-reader-text">Card view</span>
          </button>
          <button
            className="ff-viewtoggle__btn"
            type="button"
            aria-pressed={layout === "compact"}
            title="Compact view"
            onClick={() => chooseLayout("compact")}
          >
            <RowsIcon />
            <span className="screen-reader-text">Compact view</span>
          </button>
        </div>
      </div>

      {/* The grid's own section head, built like the "Series & leagues" one
          above it: the name left, the dim count beside it. This is where the
          word "Tournaments" lives now — TournamentsPanel hides the bubble's
          title so the card carries one heading, not two saying the same
          thing. */}
      <div className="ff-list-heading">
        {/* On a phone the header bar already says "Tournaments"; this row
            names the day the first tiles start on, with the count under it. */}
        <h2>{phone && pageItems.length > 0 ? dayLabel(pageItems[0].startsAt, today) : "Tournaments"}</h2>
        <span className="ff-list-count" aria-live="polite">
          {waiting
            ? loadFailed
              ? "Couldn't load the full list"
              : "Loading tournaments…"
            : phone
              ? `${formatCount(list.matching)} of ${formatCount(list.catalog)} tournaments`
              : `${list.matching} matching ${list.matching === 1 ? "tournament" : "tournaments"}`}
        </span>
      </div>
      {waiting && loadFailed ? (
        <p className="ff-list-retry" role="alert">
          The rest of the tournaments didn&apos;t load, so this is still the
          first page.
          <button
            className="ff-btn ff-btn--outline ff-btn--sm"
            type="button"
            onClick={retryLoad}
          >
            Try again
          </button>
        </p>
      ) : null}
      {/* While `waiting`, the list being asked for is not here yet. The
          server's first view is NOT shown in its place (owner, 2026-12-26):
          it is the unfiltered list, and showing it for a moment before a
          remembered filter applied read as the filter being lost. Empty
          tiles of the same shape hold the page still instead. Only a failed
          load keeps the first page on screen, dimmed, beside its retry. */}
      <div
        className={waiting && loadFailed ? "ff-list-results ff-list-results--waiting" : "ff-list-results"}
        aria-busy={waiting || undefined}
      >
        {fetching ? <PageLoading label="Loading tournaments…" /> : null}
        {waiting && !loadFailed ? (
          <div aria-hidden="true">
            <TournamentTilesSkeleton hero={!phone && !noHero} />
          </div>
        ) : isEmpty ? (
          <p className="ff-ticket-empty">
            {activeFilterCount(filters) > 0 || filters.query || selectedGames.size
              ? "No tournaments match these filters. Try clearing a filter or choosing All."
              : emptyMessage}
          </p>
        ) : (
          <>
            {featured ? (
              <div className="ff-tcard-wrap ff-tcard-wrap--hero">
                <FeaturedHero tournament={featured} />
                <div className="ff-tcard__corner">
                  <BrandMarks t={featured} />
                  {signedIn ? (
                    <CorrectButton onClick={() => setCorrecting(featured)} />
                  ) : null}
                </div>
              </div>
            ) : null}

            {pageItems.length > 0 ? (
              shownLayout === "modern" ? (
                <CardGrid
                  tournaments={pageItems}
                  onCorrect={onCorrect}
                  phone={phone ? { days: true, today } : undefined}
                />
              ) : (
                <CompactTable tournaments={pageItems} onCorrect={onCorrect} />
              )
            ) : null}

            {/* Active card view keeps still-running older tournaments behind a
                toggle, separate from the paginated upcoming grid. */}
            {ongoing.length > 0 ? (
              <div className="ff-tpast">
                <button
                  className="ff-tpast__toggle"
                  type="button"
                  aria-expanded={showPast}
                  onClick={() => patch({ showPast: !showPast })}
                >
                  <Chevron open={showPast} />
                  Ongoing tournaments ({list.ongoingTotal})
                </button>
                {showPast ? (
                  <CardGrid
                    tournaments={ongoing}
                    onCorrect={onCorrect}
                    phone={phone ? { days: false, today } : undefined}
                  />
                ) : null}
              </div>
            ) : null}

            <PaginationBar
              total={list.total}
              totalPages={list.totalPages}
              page={list.page}
              pageSize={pageSize}
              onPage={(next) => patch({ page: next })}
              onPageSize={(next) => refine({ pageSize: next })}
              // Only the page that owns its URL has an address for each page
              // of the list (the same game or region the address bar names).
              // The Home tile and an organizer's page keep plain buttons.
              hrefFor={
                syncUrl
                  ? (n) => tournamentListPath({ game: shown.game, region: shown.region, page: n })
                  : undefined
              }
            />
          </>
        )}
      </div>
      {signedIn ? (
        <CorrectionDialog
          tournament={correcting}
          onClose={() => setCorrecting(null)}
        />
      ) : null}
    </div>
  );
  return (
    <>
      {crumbs ? (
        <Breadcrumbs
          items={crumbs}
          onNavigate={(crumb, event) => {
            if (crumb.filter) showView(crumb.filter, event);
          }}
        />
      ) : null}
      {frame ? frame(body) : body}
    </>
  );
}

/**
 * One control of the pager: a page number, or the previous / next arrow.
 *
 * With an address (`href`) it is a real link. That is the point of it: a
 * search engine's crawler follows the `href` of an `<a>` and never presses a
 * button, so while these were buttons the tournaments on every page but the
 * first had no link from the list at all. An ordinary click is still answered
 * in place (`onGo`), exactly as the button was: the list stays mounted and
 * pages in the browser. The address is what a crawler follows and what a new
 * tab opens. An arrow with nowhere to go is not a link.
 */
function PagerControl({
  href,
  disabled = false,
  current = false,
  label,
  onGo,
  children,
}: {
  href?: string;
  disabled?: boolean;
  current?: boolean;
  label?: string;
  onGo: () => void;
  children: ReactNode;
}) {
  if (href === undefined) {
    return (
      <button
        className="ff-pager__btn"
        type="button"
        disabled={disabled}
        aria-current={current ? "page" : undefined}
        aria-label={label}
        onClick={onGo}
      >
        {children}
      </button>
    );
  }
  if (disabled) {
    return (
      <span className="ff-pager__btn" aria-disabled="true" aria-label={label} role="link">
        {children}
      </span>
    );
  }
  return (
    <a
      className="ff-pager__btn"
      href={href}
      aria-current={current ? "page" : undefined}
      aria-label={label}
      onClick={(event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        onGo();
      }}
    >
      {children}
    </a>
  );
}

/** Page numbers + a per-page dropdown, below the list. Hidden entirely when the
    list is empty; the page numbers appear only when there's more than one page,
    but the dropdown always shows so the viewer can change the page size.
    `hrefFor` gives each page its address, which makes the numbers links
    (`PagerControl`); without it they are buttons. */
function PaginationBar({
  total,
  totalPages,
  page,
  pageSize,
  onPage,
  onPageSize,
  hrefFor,
}: {
  total: number;
  totalPages: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
  hrefFor?: (page: number) => string;
}) {
  if (total === 0) return null;
  return (
    <div className="ff-pager">
      {totalPages > 1 ? (
        <nav className="ff-pager__pages" aria-label="Pagination">
          <PagerControl
            href={hrefFor?.(page - 1)}
            disabled={page <= 1}
            label="Previous page"
            onGo={() => onPage(page - 1)}
          >
            ‹
          </PagerControl>
          {pageWindow(page, totalPages).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="ff-pager__gap" aria-hidden="true">
                …
              </span>
            ) : (
              <PagerControl
                key={p}
                href={hrefFor?.(p)}
                current={p === page}
                onGo={() => onPage(p)}
              >
                {p}
              </PagerControl>
            ),
          )}
          <PagerControl
            href={hrefFor?.(page + 1)}
            disabled={page >= totalPages}
            label="Next page"
            onGo={() => onPage(page + 1)}
          >
            ›
          </PagerControl>
        </nav>
      ) : (
        <span className="ff-pager__summary">
          {total} {total === 1 ? "tournament" : "tournaments"}
        </span>
      )}
      <label className="ff-pager__size">
        <span>Per page</span>
        <select
          className="ff-pager__select"
          value={pageSize}
          onChange={(event) => onPageSize(Number(event.target.value))}
        >
          {PAGE_SIZE_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n === 0 ? "All" : n}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Where a card/hero links — always the branded Commons view now, for both
    internal and external tournaments: the readable `/tournaments/<name>-<game>-
    <id>/` form (`tournamentPagePath`), the same URL the page names as its
    canonical, so a crawler following a card needs no redirect. */
function hrefFor(t: TournamentListEntry): string {
  // A league tile opens the league's page, where its tournaments are listed.
  if (t.league) return profilePath(t.league.id);
  return tournamentPagePath(t.id, t.name, t.game);
}

function TournamentLink({
  tournament,
  className,
  children,
}: {
  tournament: TournamentListEntry;
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      // A league tile carries a thin white outline: it opens a league, not
      // one tournament.
      className={tournament.league ? `${className} ff-tcard--league` : className}
      href={hrefFor(tournament)}
      prefetch={false}
      data-status={tournament.status}
    >
      {children}
    </Link>
  );
}

function metaFor(t: TournamentListEntry): string {
  if (t.league) {
    const count = `${t.league.tournaments} ${t.league.tournaments === 1 ? "tournament" : "tournaments"}`;
    // A league several organizers run together says how many.
    return t.league.organizers > 1 ? `${count} · ${t.league.organizers} organizers` : count;
  }
  if (t.source) {
    return t.entrantCount ? `${t.entrantCount} entrants` : "";
  }
  const teams = `${t.entrantCount}${
    t.maxParticipants ? ` / ${t.maxParticipants}` : ""
  } ${t.entrantCount === 1 ? "team" : "teams"}`;
  const format = TOURNAMENT_FORMAT_LABELS[t.format as TournamentFormat];
  return format ? `${format} · ${teams}` : teams;
}

/** Whether a timestamp carries a meaningful time-of-day (not local midnight,
    which is how a date-only value lands). */
function hasTime(d: Date): boolean {
  return d.getHours() !== 0 || d.getMinutes() !== 0;
}

function formatDate(ms: number | null): string {
  if (!ms) return "Date TBD";
  const d = new Date(ms);
  const date = d.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  if (!hasTime(d)) return date;
  return `${date} · ${d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/** Compact "Starts" cell: date, plus the time when the data has one. */
function formatDateShort(ms: number | null): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const date = d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  if (!hasTime(d)) return date;
  return `${date}, ${d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/** The banner overlay shared by the hero and the regular card: the status pill
    top-right. (The source + game marks moved down into the bottom-right corner
    cluster beside the "?" — see BrandMarks / .ff-tcard__corner.) */
function BannerChrome({ t }: { t: TournamentListEntry }) {
  const stage = tournamentStage(t, Date.now());
  const tone = isGoStage(stage) ? " ff-tcard__status--live" : stage === "cancelled" ? " ff-tcard__status--cancelled" : "";
  return <span className={`ff-tcard__status${tone}`}>{TOURNAMENT_STAGE_LABELS[stage]}</span>;
}

/** Source + game marks, shown in the card's bottom-right corner cluster (left of
    the "?") and in the compact table's brand column. */
function BrandMarks({ t }: { t: TournamentListEntry }) {
  return (
    <span className="ff-tcard__marks">
      <SourceLogo source={sourceKey(t.source)} />
      <span className="ff-tcard__brandsep" aria-hidden="true" />
      {t.league ? (
        // A league runs in several places and games: counts, not one logo.
        <span className="ff-tcard__leaguecount">
          {t.league.regions > 0
            ? `${t.league.regions} ${t.league.regions === 1 ? "region" : "regions"} · `
            : ""}
          {t.league.games} {t.league.games === 1 ? "game" : "games"}
        </span>
      ) : (
        <GameLogo name={t.game} logoUrl={t.gameLogoUrl} />
      )}
    </span>
  );
}

/** A tile's place. A league tile stands for tournaments in several places and
    counts its regions instead. */
function placeFor(t: TournamentListEntry): string | null {
  return t.league ? null : cardPlace(t);
}

/** The one line under a card's name: where it is, then how many entered
    ("Akron, OH · 24 entrants"). One line on every card, so a row of cards
    lines up whether or not a tournament has a place; a place too long for it
    gives way to the count. */
function CardMeta({ t }: { t: TournamentListEntry }) {
  const place = placeFor(t);
  const count = metaFor(t);
  if (!place) return <span className="ff-tcard__meta">{count || "—"}</span>;
  return (
    <span className="ff-tcard__meta ff-tcard__meta--place">
      <span className="ff-tcard__place" title={place}>{place}</span>
      {count ? <span className="ff-tcard__count">{` · ${count}`}</span> : null}
    </span>
  );
}

function FeaturedHero({ tournament: t }: { tournament: TournamentListEntry }) {
  return (
    <TournamentLink tournament={t} className="ff-tcard ff-tcard--hero">
      <div className="ff-tcard__banner">
        <BannerImage url={t.bannerUrl} lookId={t.league?.id ?? t.id} eager />
        <BannerChrome t={t} />
      </div>
      <div className="ff-tcard__body">
        <span className="ff-tcard__date">{formatDate(t.startsAt)}</span>
        <h2 className="ff-tcard__title" title={t.name}>{t.name}</h2>
        <CardMeta t={t} />
      </div>
    </TournamentLink>
  );
}

function TournamentCard({
  tournament: t,
  when,
}: {
  tournament: TournamentListEntry;
  /** The phone tile's line under the name ("3:00 PM · Overwatch"). Given, it
      and the place under it stand in for the date and meta lines, which the
      phone block hides. */
  when?: string;
}) {
  const phonePlace = when !== undefined ? placeFor(t) : null;
  return (
    <TournamentLink tournament={t} className="ff-tcard">
      <div className="ff-tcard__banner">
        <BannerImage url={t.bannerUrl} lookId={t.league?.id ?? t.id} />
        <BannerChrome t={t} />
      </div>
      <div className="ff-tcard__body">
        <span className="ff-tcard__date">{formatDate(t.startsAt)}</span>
        <h3 className="ff-tcard__title" title={t.name}>{t.name}</h3>
        <CardMeta t={t} />
        {when !== undefined ? <span className="ff-tcard__when">{when}</span> : null}
        {phonePlace ? <span className="ff-tcard__when ff-tcard__where">{phonePlace}</span> : null}
      </div>
    </TournamentLink>
  );
}

/** The calendar day a tournament starts on, in the visitor's own time zone. */
function dayKey(ms: number | null): string {
  if (!ms) return "tbd";
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** A day heading for the phone list: "Today, December 21", "Wednesday,
    December 23", with the year only when it isn't this one. */
function dayLabel(ms: number | null, today: number): string {
  if (!ms) return "Date TBD";
  const d = new Date(ms);
  const date = d.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    ...(d.getFullYear() === new Date(today).getFullYear() ? {} : { year: "numeric" }),
  });
  if (dayKey(ms) === dayKey(today)) return `Today, ${date}`;
  return `${d.toLocaleDateString(undefined, { weekday: "long" })}, ${date}`;
}

/** A phone tile's line under the name. Under a day heading it is the time,
    when the data has one, then the game; without headings (the ongoing
    section, which started on many days) it is the game alone. */
function phoneWhen(t: TournamentListEntry, withTime: boolean): string {
  const d = withTime && t.startsAt ? new Date(t.startsAt) : null;
  const time =
    d && hasTime(d)
      ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : null;
  return [time, t.game].filter(Boolean).join(" · ");
}

/** The small "?" affordance in a card's corner (or inline in a compact row) that
    opens the correction dialog. It sits OUTSIDE the card's `<a>` — an anchor can't
    hold a button — so the wrapper `.ff-tcard-wrap` is what positions it. */
function CorrectButton({
  onClick,
  inline = false,
}: {
  onClick: () => void;
  inline?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ff-tcard__correct${inline ? " ff-tcard__correct--inline" : ""}`}
      title="Suggest a correction"
      aria-label="Suggest a correction"
      onClick={onClick}
    >
      ?
    </button>
  );
}

/** The card grid, each card wrapped so its "?" can float in the corner. Shared by
    the list's paginated/past grids and the standalone `TournamentCards`. */
function CardGrid({
  tournaments,
  onCorrect,
  phone,
}: {
  tournaments: TournamentListEntry[];
  /** Omitted signed out: no "?" button. */
  onCorrect?: (t: TournamentListEntry) => void;
  /** The phone layout (the list only). `days` groups the tiles under a heading
      for each day after the first, whose heading is the list's own. */
  phone?: { days: boolean; today: number };
}) {
  return (
    <div className="ff-tcard-grid">
      {tournaments.map((t, index) => {
        const newDay =
          phone?.days &&
          index > 0 &&
          dayKey(t.startsAt) !== dayKey(tournaments[index - 1].startsAt);
        return (
          <Fragment key={t.id}>
            {newDay ? (
              <h3 className="ff-tcard-day">{dayLabel(t.startsAt, phone.today)}</h3>
            ) : null}
            <div className="ff-tcard-wrap">
              <TournamentCard
                tournament={t}
                when={phone ? phoneWhen(t, phone.days) : undefined}
              />
              <div className="ff-tcard__corner">
                <BrandMarks t={t} />
                {onCorrect ? <CorrectButton onClick={() => onCorrect(t)} /> : null}
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** A self-contained card grid with its own correction dialog — for surfaces that
    want the tournament bubbles without the whole list chrome (the series page). */
export function TournamentCards({
  tournaments,
  empty = "No tournaments recorded yet.",
}: {
  tournaments: TournamentListEntry[];
  empty?: string;
}) {
  const [correcting, setCorrecting] = useState<TournamentListEntry | null>(null);
  if (tournaments.length === 0)
    return <p className="ff-ticket-empty">{empty}</p>;
  return (
    <>
      <CardGrid tournaments={tournaments} onCorrect={setCorrecting} />
      <CorrectionDialog
        tournament={correcting}
        onClose={() => setCorrecting(null)}
      />
    </>
  );
}

/** From this many cards a swipeable track takes its second row. Fewer fit a
    single row with at most a short swipe, and two rows of two would read as a
    grid that happens to scroll. */
const TWO_ROWS_FROM = 5;

/**
 * The same cards in a swipeable track: the list's own tournament card, with
 * its corner marks, in the `.ff-scardrow` scroller (the same arrows as the
 * Series & Leagues row), two rows deep once there are enough of them. For the
 * league page, which lists a league's tournaments and nothing else.
 *
 * The cards fill the track column by column, so a swipe brings whole columns
 * in and half a card always shows at the edge (the column width is the
 * stylesheet's, `.ff-cardrows`). Each card opens the tournament's own page,
 * exactly as it does in the list.
 */
export function TournamentCardRows({
  tournaments,
  signedIn,
  label = "tournaments",
}: {
  tournaments: TournamentListEntry[];
  /** Signed out there is no "?" correction button (its route answers 401). */
  signedIn: boolean;
  label?: string;
}) {
  const [correcting, setCorrecting] = useState<TournamentListEntry | null>(null);
  const two = tournaments.length >= TWO_ROWS_FROM;
  // Two rows read left to right, then top to bottom (owner, 2026-12-22): the
  // first half of the list is the top row. The track fills by column (it
  // scrolls sideways), so the cards are handed to it a column at a time.
  const top = Math.ceil(tournaments.length / 2);
  const ordered = two
    ? Array.from({ length: top }, (_, column) => [tournaments[column], tournaments[top + column]])
        .flat()
        .filter((t): t is TournamentListEntry => t !== undefined)
    : tournaments;
  return (
    <div className={two ? "ff-cardrows ff-cardrows--two" : "ff-cardrows"}>
      <CardRow label={label}>
        {ordered.map((t) => (
          <div className="ff-tcard-wrap" key={t.id}>
            <TournamentCard tournament={t} />
            <div className="ff-tcard__corner">
              <BrandMarks t={t} />
              {signedIn ? <CorrectButton onClick={() => setCorrecting(t)} /> : null}
            </div>
          </div>
        ))}
      </CardRow>
      {signedIn ? (
        <CorrectionDialog
          tournament={correcting}
          onClose={() => setCorrecting(null)}
        />
      ) : null}
    </div>
  );
}

function CompactTable({
  tournaments,
  onCorrect,
}: {
  tournaments: TournamentListEntry[];
  /** Omitted signed out: no "?" button. */
  onCorrect?: (t: TournamentListEntry) => void;
}) {
  return (
    <div className="ff-ticket-table-wrap">
      <table className="ff-ticket-table">
        <thead>
          <tr>
            <th scope="col">Tournament</th>
            <th scope="col">Format</th>
            <th scope="col">Entrants</th>
            <th scope="col">Starts</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {tournaments.map((t) => {
            const external = Boolean(t.source);
            const stage = tournamentStage(t, Date.now());
            return (
              <tr key={t.id}>
                <td>
                  <span className="ff-ticket-row">
                    {onCorrect ? (
                      <CorrectButton onClick={() => onCorrect(t)} inline />
                    ) : null}
                    <span className="ff-ticket-brand">
                      <SourceLogo source={sourceKey(t.source)} />
                      <span className="ff-tcard__brandsep" aria-hidden="true" />
                      <GameLogo name={t.game} logoUrl={t.gameLogoUrl} />
                    </span>
                    <Link
                      className="ff-ticket-subject"
                      href={hrefFor(t)}
                      prefetch={false}
                    >
                      {t.name}
                    </Link>
                  </span>
                </td>
                <td>
                  {external
                    ? (t.game ?? "—")
                    : (TOURNAMENT_FORMAT_LABELS[t.format as TournamentFormat] ??
                      t.format)}
                </td>
                <td>
                  {t.entrantCount}
                  {!external && t.maxParticipants ? ` / ${t.maxParticipants}` : ""}
                </td>
                <td>{formatDateShort(t.startsAt)}</td>
                <td>
                  <span
                    className={
                      isGoStage(stage)
                        ? "ff-ticket-status ff-ticket-status--open"
                        : `ff-badge${stage === "cancelled" ? " ff-badge--cancelled" : ""}`
                    }
                  >
                    {TOURNAMENT_STAGE_LABELS[stage]}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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
      style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform .15s" }}
    >
      <path d="M6 4l4 4-4 4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" width="16" height="16">
      <rect x="1" y="1" width="6" height="6" rx="1.5" />
      <rect x="9" y="1" width="6" height="6" rx="1.5" />
      <rect x="1" y="9" width="6" height="6" rx="1.5" />
      <rect x="9" y="9" width="6" height="6" rx="1.5" />
    </svg>
  );
}

function RowsIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" width="16" height="16">
      <rect x="1" y="2" width="14" height="3" rx="1.5" />
      <rect x="1" y="7" width="14" height="3" rx="1.5" />
      <rect x="1" y="12" width="14" height="3" rx="1.5" />
    </svg>
  );
}
