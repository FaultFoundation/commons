// The tournament list's remembered state, and the one function that turns
// (the list, that state) into what the list shows. Pure and client-safe (the
// `*-shared.ts` rule): the /tournaments/ page runs `deriveListView` on the
// server to render the first view, and `TournamentList` runs the same function
// in the browser once it holds the whole list. One function, so the HTML a
// search engine reads and the list a visitor filters cannot disagree.
//
// Why the server needs it at all: the whole list is about 7,000 tournaments
// and 5 MB. Sent inside the page (as it was until December 2026) it put the
// title, the canonical tag and every card behind 5 MB of data, and Google
// reads only the first 2 MB of a page. So the page now carries one view's
// worth of tournaments and the browser fetches the rest
// (lib/tournament-list-client.ts).

import type { TournamentListEntry } from "@/components/dashboard/tournaments/TournamentList";
import { firstBanner } from "@/lib/banner-art";
import {
  EMPTY_FILTERS,
  asDiscoveryFilters,
  discoveryScore,
  matchesDiscovery,
  type DiscoveryFilters,
  organizerIdentity,
} from "@/lib/discovery-shared";
import { regionsOf } from "@/lib/regions-shared";
import { isRegistrationOpen } from "@/lib/seo-shared";
import type { TournamentLayout } from "@/lib/tournaments-shared";

/** All is the complete catalog; Active remains the default working view and
    Concluded is the archive. */
export const VIEWS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "concluded", label: "Concluded" },
] as const;

export type ViewKey = (typeof VIEWS)[number]["key"];

/** Per-page choices; 0 means "All" (no pagination). */
export const PAGE_SIZE_OPTIONS = [12, 24, 48, 0] as const;
export const DEFAULT_PAGE_SIZE = 12;

/**
 * Everything the head bar controls, kept as ONE remembered object rather than
 * six `useState`s. Two reasons it's a single value: restoring is then one write
 * and one atomic change (six separate restores would each fire the "a filter
 * changed, go back to page 1" rule and fight each other), and the page number
 * can live alongside the filters that decide whether it's still valid.
 *
 * Layout is deliberately NOT in here — it's a cookie the server renders from
 * (see `TOURNAMENT_LAYOUT_COOKIE`), because it changes the markup on first paint.
 */
export type ListState = {
  view: ViewKey;
  filters: DiscoveryFilters;
  /** Persisted as an array; the Set the UI wants is derived from it. */
  games: string[];
  pageSize: number;
  page: number;
  showPast: boolean;
};

/** Shared by the Tournaments tab, the pinned Home tile AND the Series tab — they
    are the same universal filter set, so a filter changed on any of them is the
    filter the others show. */
export const LIST_STATE_KEY = "tournaments:list";

export const DEFAULT_LIST_STATE: ListState = {
  view: "active",
  filters: EMPTY_FILTERS,
  games: [],
  pageSize: DEFAULT_PAGE_SIZE,
  page: 1,
  showPast: true,
};

/** Storage is the member's own browser, but a stored blob can still be stale
    (an older shape, a view we no longer offer) — every field is checked and
    anything unrecognized falls back to its default. */
export function reviveListState(stored: unknown): ListState | undefined {
  if (!stored || typeof stored !== "object") return undefined;
  const v = stored as Record<string, unknown>;
  const pageSize = PAGE_SIZE_OPTIONS.includes(v.pageSize as (typeof PAGE_SIZE_OPTIONS)[number])
    ? (v.pageSize as number)
    : DEFAULT_PAGE_SIZE;
  return {
    view: VIEWS.some((o) => o.key === v.view)
      ? (v.view as ViewKey)
      : DEFAULT_LIST_STATE.view,
    filters: asDiscoveryFilters(v.filters),
    games: Array.isArray(v.games)
      ? // Room for whole franchises: picking a game family selects every
        // title in it (Call of Duty alone is 25).
        v.games.filter((g): g is string => typeof g === "string").slice(0, 200)
      : [],
    pageSize,
    page:
      typeof v.page === "number" && Number.isInteger(v.page) && v.page >= 1
        ? Math.min(v.page, 10_000)
        : 1,
    showPast: v.showPast !== false,
  };
}

/**
 * The /tournaments/ page's URL filter (`?game=`, `?region=`), already resolved
 * to the names and codes entries carry. It only ever names games and regions;
 * every other facet stays a remembered preference.
 */
export type ListPresetFilters = { games: string[]; countries: string[] };

/** `base` with the URL's facets laid over it — and only those, so a member's
    other remembered facets survive following a game link. Back to page 1. */
export function withPreset(base: ListState, preset: ListPresetFilters): ListState {
  return {
    ...base,
    games: preset.games,
    filters: { ...base.filters, countries: preset.countries },
    page: 1,
  };
}

/**
 * `base` with everything the URL names laid over it: the filter, when it has
 * one, and the page, when it names one past the first (`?page=3`). A URL
 * with no page says nothing about the page: a filter link still starts at
 * page 1 (`withPreset`), and the bare list keeps the page it was left on.
 */
export function withUrlState(
  base: ListState,
  preset: ListPresetFilters | null | undefined,
  page = 1,
): ListState {
  const state = preset ? withPreset(base, preset) : base;
  return page > 1 ? { ...state, page } : state;
}

/**
 * The state the list starts in, before anything remembered is restored: the
 * default, with the URL's filter and page over it. The server renders the
 * first view from this and the browser's first render must use the same
 * value, which is why both call this one function.
 */
export function fallbackListState(
  preset: ListPresetFilters | null | undefined,
  page = 1,
): ListState {
  return withUrlState(DEFAULT_LIST_STATE, preset, page);
}

/** The part of `ListState` that decides WHICH tournaments show. `showPast`
    only folds a section that is rendered either way. */
export type ListQuery = Pick<ListState, "view" | "filters" | "games" | "pageSize" | "page">;

function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const seen = new Set(a);
  return b.every((value) => seen.has(value));
}

/**
 * Whether two states ask for the same list. Used to tell "still showing what
 * the server rendered" from "the visitor (or their remembered state) asked for
 * something else", so it must never say yes to two different lists. Saying no
 * to two equal ones only costs a moment of the loading state.
 */
export function sameListQuery(a: ListQuery, b: ListQuery): boolean {
  if (a.view !== b.view || a.pageSize !== b.pageSize || a.page !== b.page) return false;
  if (!sameMembers(a.games, b.games)) return false;
  return (Object.keys(EMPTY_FILTERS) as (keyof DiscoveryFilters)[]).every((key) => {
    const x = a.filters[key];
    const y = b.filters[key];
    return Array.isArray(x) && Array.isArray(y) ? sameMembers(x, y) : x === y;
  });
}

/** completed/cancelled are the "concluded" states; everything else is active. */
export function isConcluded(status: string): boolean {
  return status === "completed" || status === "cancelled";
}

/** Which tournaments a view pill covers — the scope the filter counts use. */
export function inTournamentView(view: ViewKey): (t: TournamentListEntry) => boolean {
  if (view === "concluded") return (t) => isConcluded(t.status);
  if (view === "active") return (t) => !isConcluded(t.status);
  return () => true;
}

/** Upcoming = dated today-or-later, or undated (TBD sorts in with upcoming). */
function isUpcoming(entry: TournamentListEntry, today: number): boolean {
  return entry.startsAt == null || entry.startsAt >= today;
}

// Both comparators call two undated tournaments equal, so a (stable) sort
// leaves them in list order. That matters now that the server and the browser
// each run these: an answer that depended on the engine's sort could put a
// different card on the first page than the one the HTML showed.

/** Soonest first; undated last. */
function byStartAsc(a: TournamentListEntry, b: TournamentListEntry): number {
  if (a.startsAt == null) return b.startsAt == null ? 0 : 1;
  if (b.startsAt == null) return -1;
  return a.startsAt - b.startsAt;
}

/** Most recent first; undated last. */
function byStartDesc(a: TournamentListEntry, b: TournamentListEntry): number {
  if (a.startsAt == null) return b.startsAt == null ? 0 : 1;
  if (b.startsAt == null) return -1;
  return b.startsAt - a.startsAt;
}

/** Upcoming first (soonest to latest), then past (newest to oldest). */
function byTimeline(today: number) {
  return (a: TournamentListEntry, b: TournamentListEntry): number => {
    const aUpcoming = isUpcoming(a, today);
    const bUpcoming = isUpcoming(b, today);
    if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
    return aUpcoming ? byStartAsc(a, b) : byStartDesc(a, b);
  };
}

/**
 * Midnight at the start of the current day in `timeZone`, as epoch ms. The
 * server's stand-in for "today" (the browser uses the visitor's own midnight):
 * a Worker's clock is UTC, where the day turns over in the middle of a North
 * American evening. Off by an hour on the two days a year the zone's clocks
 * change, which moves nothing that matters here.
 */
export function startOfDayIn(timeZone: string, now: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const elapsed = (part("hour") * 60 + part("minute")) * 60 + part("second");
  return now - elapsed * 1000 - (now % 1000);
}

/**
 * What the list shows for one state: the hero, one page of cards, the folded
 * "Ongoing" section, and the numbers around them. Everything the component
 * renders comes from this object, so the server can build it for the first
 * view and send only the tournaments in it.
 */
export type ListView = {
  /** The hero above the grid: the best-scoring active tournament. Null in the
      Concluded view, or when nothing active matches. */
  featured: TournamentListEntry | null;
  /** This page of the view's main list. */
  pageItems: TournamentListEntry[];
  /** Active view, card layout only: tournaments still running that began
      before today, shown behind the "Ongoing tournaments" toggle. The compact
      table folds them into `pageItems` instead, so there it is empty. */
  ongoing: TournamentListEntry[];
  /** How many ongoing tournaments there are. More than `ongoing.length` only
      in the server's first view, which carries a capped number of them
      (`firstPaintView`). */
  ongoingTotal: number;
  /** The All / Active / Concluded pills' numbers under the current filters. */
  viewCounts: Record<ViewKey, number>;
  /** "N matching tournaments" for this view (the hero included). */
  matching: number;
  /** How many tournaments the list holds in all, whatever the filters: the
      "of 7,571" in the phone layout's "388 of 7,571 tournaments". */
  catalog: number;
  /** How many tournaments paginate (the main list's length). */
  total: number;
  totalPages: number;
  /** The requested page, clamped so a shrinking list never strands the viewer
      on a page that no longer exists. */
  page: number;
};

/**
 * Derive the list's view. **Active** (the default) is a hero, then tournaments
 * starting today or later (soonest first), with older still-running ones in
 * `ongoing`; **Concluded** is the archive, most recent first; **All** is one
 * timeline. `now` feeds the filters ("starts within 7 days"); `today` is the
 * caller's midnight, the line between upcoming and ongoing.
 *
 * `hero: false` picks no hero, so that tournament stays in the list at its own
 * place. The phone layout asks for this: it shows no featured card, and a hero
 * that was only hidden would take its tournament out of the list with it (the
 * top result of every search is the hero).
 */
/** The stored league a list entry is shown under, or null. Only a league the
    scraper stored (`leagueTag`): a group the Commons inferred from titles is
    never folded, since those are the ones that were wrong. */
export function storedLeagueOf(t: TournamentListEntry): { id: string; name: string } | null {
  const facts = t.discovery;
  if (!facts?.leagueTag) return null;
  if (t.source === "leagueos") {
    return facts.providerParentId && facts.providerParentName
      ? { id: facts.providerParentId, name: facts.providerParentName }
      : null;
  }
  return facts.seriesId && facts.seriesName ? { id: facts.seriesId, name: facts.seriesName } : null;
}

/** One tournament, whatever number of games (rows) it runs. */
const tournamentKey = (t: TournamentListEntry) => `${t.source}:${t.sourceTournamentId ?? t.id}`;

/**
 * What a league's tile says about the league, counted over the WHOLE league.
 *
 * `tournaments`, `regions` and `games` are of its CURRENT tournaments (those
 * not over), so the tile says the same thing under every filter and matches
 * the open cards on the league's page; a league with nothing open counts
 * everything it has run. `organizers` and `size` are of everything it has
 * run: who runs a league does not change when a season ends.
 */
export type LeagueTotals = {
  tournaments: number;
  regions: number;
  games: number;
  /** Organizer ACCOUNTS that created one of its tournaments, each counted
      once by its page address (never by name). 0 when no tournament names
      an account. */
  organizers: number;
  /** Every tournament the league has, over or not. */
  size: number;
};

/** The totals of every stored league in `all`, by league id. */
export function leagueTotalsOf(all: readonly TournamentListEntry[]): Record<string, LeagueTotals> {
  const whole = new Map<string, TournamentListEntry[]>();
  for (const t of all) {
    const league = storedLeagueOf(t);
    if (!league) continue;
    const list = whole.get(league.id);
    if (list) list.push(t);
    else whole.set(league.id, [t]);
  }
  const totals: Record<string, LeagueTotals> = {};
  for (const [id, league] of whole) {
    const current = league.filter((t) => !isConcluded(t.status));
    const counted = current.length > 0 ? current : league;
    totals[id] = {
      tournaments: new Set(counted.map(tournamentKey)).size,
      // The stored place, else the region the title names (an online
      // league's regional editions store none).
      regions: regionsOf(counted).names.length,
      games: new Set(counted.map((t) => t.game?.trim()).filter(Boolean)).size,
      organizers: new Set(league.map((t) => organizerIdentity(t)).filter(Boolean)).size,
      size: new Set(league.map(tournamentKey)).size,
    };
  }
  return totals;
}

/**
 * The leagues a search engine may index, and which of a league's tournaments
 * make it so (decision 2026-12-27: index league pages with registration
 * open).
 *
 * A league page is indexable while it is all of:
 *
 * - **a stored league** (`storedLeagueOf`): one the scraper stored, or the
 *   platform's own league on LeagueOS. A group the Commons inferred from
 *   titles is never indexed; those are revisable suggestions.
 * - **a league the list shows as one**: at least two tournaments, the same
 *   bar as the list's league tile.
 * - **open**: at least one of its tournaments can still be signed up for
 *   (`isRegistrationOpen`, the rule behind the "Sign Up" title, the Event's
 *   registration offer and the sitemap's `open` file).
 *
 * This is the one rule behind the league page's robots tag
 * (components/dashboard/series/ProfilePage.tsx) and the sitemap's league
 * entries, so the two cannot disagree. A league goes back to noindex by
 * itself when its last registration closes; its tournaments keep their own
 * indexed pages. Circuits and organizer pages are not leagues here.
 */
export type OpenLeague = {
  id: string;
  name: string;
  /** Its tournaments that can still be signed up for (games counted once). */
  open: number;
  /** Every tournament it has, over or not. */
  size: number;
  /** The games of the open tournaments, most tournaments first. */
  games: string[];
};

export function openLeagues(all: readonly TournamentListEntry[], now: number): OpenLeague[] {
  const whole = new Map<string, { name: string; members: TournamentListEntry[] }>();
  for (const t of all) {
    const league = storedLeagueOf(t);
    if (!league) continue;
    const group = whole.get(league.id) ?? { name: league.name, members: [] };
    group.members.push(t);
    whole.set(league.id, group);
  }
  const leagues: OpenLeague[] = [];
  for (const [id, { name, members }] of whole) {
    const size = new Set(members.map(tournamentKey)).size;
    if (size < 2) continue;
    const open = members.filter((t) => isRegistrationOpen(t, now));
    if (open.length === 0) continue;
    const games = new Map<string, number>();
    for (const t of open) {
      const game = t.game?.trim();
      if (game) games.set(game, (games.get(game) ?? 0) + 1);
    }
    leagues.push({
      id,
      name,
      open: new Set(open.map(tournamentKey)).size,
      size,
      games: [...games].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([game]) => game),
    });
  }
  return leagues.sort((a, b) => a.id.localeCompare(b.id));
}

/** The one league `id` names, where it is indexable now; else null. */
export function openLeague(
  id: string,
  members: readonly TournamentListEntry[],
  now: number,
): OpenLeague | null {
  return openLeagues(members, now).find((league) => league.id === id) ?? null;
}

/**
 * Fold the listed tournaments of each stored league into ONE tile (owner,
 * 2026-12-22: "if something is in a league, we should be showing those as one
 * tile with the game logo replaced with a region count and game count").
 *
 * The tile is the league's current tournament (one still running, the
 * soonest first; else the newest), carrying the league's name and `league`,
 * which the card reads to show the counts and to open the league page. A
 * league shared by several organizer accounts also says how many
 * (`league.organizers`). The tile keeps the place its first member had in
 * the list.
 *
 * Two callers, two rules for when a league folds:
 *
 * - **The main list** (no `totals`): the counts are worked out from `all`,
 *   the whole list, and a league with ONE listed tournament left stays that
 *   tournament's own tile.
 * - **An organizer's page** (`totals` given): the list is one organizer's
 *   tournaments, which is only their part of a shared league, so the server
 *   passes the totals of the whole league (`leagueTotalsOf` over the whole
 *   list). There a league folds even when the organizer ran ONE of its
 *   tournaments (owner-approved drawing, 2026-12-26: "Organizer who ran one
 *   part of a shared league"), as long as the league itself has two.
 */
export function collapseLeagues(
  entries: TournamentListEntry[],
  /** The whole list, for the tile's counts. Defaults to `entries`. */
  all: readonly TournamentListEntry[] = entries,
  /** The whole leagues' totals, where `all` is not the whole list. */
  totals?: Readonly<Record<string, LeagueTotals>>,
): TournamentListEntry[] {
  const counts = totals ?? leagueTotalsOf(all);
  const groups = new Map<string, { name: string; members: TournamentListEntry[] }>();
  for (const t of entries) {
    const league = storedLeagueOf(t);
    if (!league) continue;
    const group = groups.get(league.id) ?? { name: league.name, members: [] };
    group.members.push(t);
    groups.set(league.id, group);
  }
  const tiles = new Map<string, TournamentListEntry>();
  for (const [id, { name, members }] of groups) {
    const total = counts[id];
    const listed = new Set(members.map(tournamentKey)).size;
    // One tournament is not a league: two listed here, or (on an organizer's
    // page) two in the league as a whole.
    if (totals ? !total || total.size < 2 : listed < 2) continue;
    if (!total) continue;
    const open = members.filter((t) => !isConcluded(t.status)).sort(byStartAsc);
    const lead = open[0] ?? [...members].sort(byStartDesc)[0];
    tiles.set(id, {
      ...lead,
      name,
      bannerUrl: firstBanner([lead, ...members]),
      entrantCount: 0,
      league: {
        id,
        tournaments: total.tournaments,
        regions: total.regions,
        games: total.games,
        organizers: total.organizers,
      },
    });
  }
  if (tiles.size === 0) return entries;
  const placed = new Set<string>();
  return entries.flatMap((t) => {
    const league = storedLeagueOf(t);
    const tile = league ? tiles.get(league.id) : undefined;
    if (!league || !tile) return [t];
    if (placed.has(league.id)) return [];
    placed.add(league.id);
    return [tile];
  });
}

export function deriveListView({
  tournaments,
  query,
  layout,
  follows,
  now,
  today,
  hero: withHero = true,
  leagueTotals,
}: {
  tournaments: readonly TournamentListEntry[];
  query: ListQuery;
  layout: TournamentLayout;
  follows: string[];
  now: number;
  today: number;
  /** The whole leagues' totals, where `tournaments` is one organizer's part
      of the list (`collapseLeagues`). */
  leagueTotals?: Readonly<Record<string, LeagueTotals>>;
  hero?: boolean;
}): ListView {
  const games = new Set(query.games);
  const matched = tournaments.filter((t) =>
    matchesDiscovery(t, query.filters, follows, now, games),
  );
  // One tile per league. A search is looking for a tournament by name, so it
  // lists them one by one.
  const visible = query.filters.query.trim() ? matched : collapseLeagues(matched, tournaments, leagueTotals);
  const active = visible.filter((t) => !isConcluded(t.status));
  const viewCounts = {
    all: visible.length,
    active: active.length,
    concluded: visible.length - active.length,
  };

  // The hero: the best discovery score (an admin-featured tournament outranks
  // everything), ties to the soonest start. Null only when nothing is active.
  const hero = withHero
    ? ([...active].sort(
        (a, b) => discoveryScore(b, today) - discoveryScore(a, today) || byStartAsc(a, b),
      )[0] ?? null)
    : null;

  let featured: TournamentListEntry | null = hero;
  let primary: TournamentListEntry[];
  let ongoing: TournamentListEntry[] = [];
  let matching: number;

  if (query.view === "concluded") {
    featured = null;
    primary = visible.filter((t) => isConcluded(t.status)).sort(byStartDesc);
    matching = primary.length;
  } else if (query.view === "all") {
    primary = visible.filter((t) => t.id !== hero?.id).sort(byTimeline(today));
    matching = primary.length + (hero ? 1 : 0);
  } else {
    const rest = hero ? active.filter((t) => t.id !== hero.id) : active;
    const upcoming = rest.filter((t) => isUpcoming(t, today)).sort(byStartAsc);
    const past = rest.filter((t) => !isUpcoming(t, today)).sort(byStartDesc);
    // Card view keeps the "Ongoing tournaments" archive separate (a toggle
    // below the grid), so its main list is just `upcoming`; the compact table
    // folds them in.
    if (layout === "compact") {
      primary = [...upcoming, ...past];
    } else {
      primary = upcoming;
      ongoing = past;
    }
    matching = upcoming.length + past.length + (hero ? 1 : 0);
  }

  const { pageSize } = query;
  const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(primary.length / pageSize)) : 1;
  const page = Math.min(query.page, totalPages);
  const pageItems =
    pageSize > 0 ? primary.slice((page - 1) * pageSize, page * pageSize) : primary;

  return {
    featured,
    pageItems,
    ongoing,
    ongoingTotal: ongoing.length,
    viewCounts,
    matching,
    catalog: tournaments.length,
    total: primary.length,
    totalPages,
    page,
  };
}

/** The most "Ongoing tournaments" cards the server puts in the page. */
export const FIRST_PAINT_ONGOING = 60;

/**
 * A view cut down to what the server may put in the page. The page of cards is
 * already bounded by the page size; the ongoing section is not paged, and it
 * grows with every long-running league the scraper follows (52 on the bare
 * list in December 2026). Capped so that the size of the page never depends on
 * the size of the catalog, which is the whole point of sending a first view
 * instead of the list. The toggle still names the real total, and the rest
 * appear when the list arrives.
 */
export function firstPaintView(view: ListView): ListView {
  return view.ongoing.length > FIRST_PAINT_ONGOING
    ? { ...view, ongoing: view.ongoing.slice(0, FIRST_PAINT_ONGOING) }
    : view;
}
