// Search-result and link-preview vocabulary: site name, page titles and
// descriptions, the game/region filter URLs of /tournaments/, and region
// labels. Imported by server pages AND the client tournament list (which keeps
// the URL in step with its filters), so — the *-shared.ts rule — it must stay
// free of server-only imports. The JSON-LD builders and per-tournament
// composition that need D1 live in lib/seo.ts.

import type { Metadata } from "next";

import {
  REGION_GROUPS,
  canonicalRegionKey,
  countryLabel,
  isCountryCode,
  isPlace,
  isRegionGroup,
  readRegion,
  regionGroupOfKey,
  regionKeys,
  regionLabel,
  regionName,
  regionSlug,
} from "@/lib/regions-shared";
import { formatEasternDate, slugifyName } from "@/lib/tournaments-shared";

// The region vocabulary lives in lib/regions-shared.ts; these are re-exported
// because most callers reach it through the list's URLs and titles.
export { isCountryCode, regionLabel, regionName, regionSlug };

export const SITE_NAME = "Esports Commons";
export const SITE_ORIGIN = "https://commons.fault.foundation";

/** A 1200×630 crop of the tournament list (public/og/), the link preview for
    any page without art of its own — the homepage, the list, and tournaments
    whose provider sent no banner. */
export const DEFAULT_OG_IMAGE = {
  url: "/og/tournaments.jpg",
  width: 1200,
  height: 630,
  alt: "The Esports Commons tournament list: upcoming tournaments from start.gg, FACEIT, Challonge and LeagueOS.",
};

export const HOME_TITLE = `${SITE_NAME}: Every Tournament in One Place`;
export const HOME_DESCRIPTION =
  "Find esports tournaments from start.gg, FACEIT, Challonge and LeagueOS in one free calendar, run by the nonprofit Fault Foundation.";

/** The platforms named in list descriptions. Discord is absent for the same
    reason it's absent from the list (`withoutDiscordSourced`). */
export const PLATFORMS_TEXT = "start.gg, FACEIT, Challonge and LeagueOS";

/**
 * Games the homepage links to by name. The homepage is static by design (no D1
 * read), so it can't ask which games are listed; these are the largest by
 * production volume plus the Foundation's own focus. Each name must match the
 * provider's game name exactly — the URL slug is derived from it — and a game
 * that drops out of the data just leads to an empty, noindex filter page.
 */
export const FEATURED_GAMES = [
  "Overwatch",
  "VALORANT",
  "Rocket League",
  "League of Legends",
  "Counter-Strike 2",
  "Super Smash Bros. Ultimate",
  "Marvel Rivals",
  "Rainbow Six Siege",
] as const;

// ---------------------------------------------------------------------------
// The tournament list's filter URLs
//
// /tournaments/?game=overwatch and /tournaments/?region=north-america are the
// same list page with a filter preset, rendered filtered on the server so
// search engines see it. Game is the game name's slug; region is a region
// KEY's slug (lib/regions-shared.ts): a region group ("north-america") or a
// narrower place as its provider stored it ("us", "euw"). The parameter order
// is fixed (game, then region).
//
// Which of these may be indexed is one rule, `listViewIndexable`: the bare
// list; one game or one place with something upcoming; and a game inside a
// region GROUP with something upcoming ("Overwatch in North America"). A game
// inside a single country stays noindex: there are a few hundred such pairs
// and most would be thin pages, where the six groups give about 120.
// Every other facet (venue, search, paging…) stays in localStorage — see
// CLAUDE.md "Remembered view state".
// ---------------------------------------------------------------------------

export function gameSlug(game: string): string {
  // "+" is part of some names (Project+): spelled out, or Project+ would share
  // Project M's leading "project" and read as a typo in the address.
  return slugifyName(game.replace(/\+/g, " plus "));
}

/** The list URL for a game NAME and/or region KEY (not slugs). */
export function tournamentListPath(
  filter: { game?: string | null; region?: string | null } = {},
): string {
  const params: string[] = [];
  if (filter.game) params.push(`game=${encodeURIComponent(gameSlug(filter.game))}`);
  if (filter.region) params.push(`region=${encodeURIComponent(regionSlug(filter.region))}`);
  return `/tournaments/${params.length ? `?${params.join("&")}` : ""}`;
}

/** What the list's region rules read of a tournament. */
type Placed = { country?: string | null; source?: string | null };

/** One view of the list: a game NAME and/or a region KEY, or neither. */
export type ListFilter = { game: string | null; region: string | null };

export type ListPreset = {
  /** The game name exactly as entries carry it, or null. */
  game: string | null;
  /** The region key (a group's slug, or a place as entries store it), or null. */
  region: string | null;
  /** A `game`/`region` parameter was present but named nothing listed. */
  unmatched: boolean;
};

type SearchParamValue = string | string[] | undefined;

function firstParam(value: SearchParamValue): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ? raw.trim().toLowerCase().slice(0, 200) : null;
}

/** Resolve `?game=`/`?region=` slugs against the games and regions actually
    listed. Distinct values are sorted first, so if two names ever slugify
    alike the same one wins on every request. */
export function resolveListPreset(
  params: Record<string, SearchParamValue>,
  entries: ({ game?: string | null } & Placed)[],
): ListPreset {
  const wantedGame = firstParam(params.game);
  const wantedRegion = firstParam(params.region);
  if (!wantedGame && !wantedRegion) return { game: null, region: null, unmatched: false };

  const games = new Set<string>();
  const regions = new Set<string>();
  for (const entry of entries) {
    if (entry.game) games.add(entry.game);
    for (const key of regionKeys(entry)) regions.add(key);
  }
  const sortedGames = [...games].sort();
  // A slug from before gameSlug spelled out "+" (`?game=project`) still finds
  // its game, so a link or crawl of the old address gets the page with the
  // current address as its canonical rather than a dead noindex.
  const game = wantedGame
    ? (sortedGames.find((name) => gameSlug(name) === wantedGame) ??
      sortedGames.find((name) => slugifyName(name) === wantedGame) ??
      null)
    : null;
  let region: string | null = null;
  if (wantedRegion) {
    region = [...regions].sort().find((key) => regionSlug(key) === wantedRegion) ?? null;
    // The same for an address from before the region groups: `?region=na` was
    // FACEIT's North America and is now the group that holds it.
    if (!region) {
      const group = canonicalRegionKey(wantedRegion);
      if (group !== wantedRegion && regions.has(group)) region = group;
    }
  }
  return {
    game,
    region,
    unmatched: Boolean((wantedGame && !game) || (wantedRegion && !region)),
  };
}

/** Upcoming or underway — what "N upcoming now" counts and what keeps a filter
    page indexable. Same rule as the list's Active view. */
export function isOpenStatus(status: string): boolean {
  return status !== "completed" && status !== "cancelled";
}

/**
 * Whether a list view with `open` upcoming tournaments may be indexed. The
 * one rule behind the page's robots tag (`listPageSeo`), the sitemap
 * (`openListViews`) and the links the list offers (`listHubSections`), so the
 * three cannot disagree.
 */
export function listViewIndexable(
  game: string | null,
  region: string | null,
  open: number,
): boolean {
  if (!game && !region) return true;
  if (open <= 0) return false;
  // GLOBAL means "anywhere": a filter worth offering, not a page to index.
  if (region && !isPlace(region)) return false;
  // Both filters: only a game inside a region group.
  return !(game && region) || isRegionGroup(region);
}

export type ListPageSeo = {
  title: string;
  description: string;
  /** Null when the URL named something unlisted: noindex with no canonical,
      since pointing a noindex page's canonical elsewhere is a mixed signal. */
  canonical: string | null;
  index: boolean;
  /** Visible page heading (the list renders it screen-reader-only). */
  heading: string;
};

/** Title, description, canonical and indexability of one /tournaments/ URL. */
export function listPageSeo(
  preset: ListPreset,
  entries: ({ game?: string | null; status: string } & Placed)[],
): ListPageSeo {
  const { game, region } = preset;
  const label = region ? regionLabel(region) : null;
  const open = entries.filter(
    (t) =>
      isOpenStatus(t.status) &&
      (!game || t.game === game) &&
      (!region || regionKeys(t).includes(region)),
  ).length;
  // A filter with nothing upcoming is noindex, but its description still shows
  // in link previews, so say what it does have rather than "0 upcoming".
  const upcoming = open > 0 ? `${open} upcoming now.` : "Past brackets and results.";

  let title: string;
  let description: string;
  let heading: string;
  if (game && label) {
    title = `${SITE_NAME} | ${game} Tournaments in ${label}`;
    description = `Upcoming ${game} tournaments in ${label} from ${PLATFORMS_TEXT}. ${upcoming}`;
    heading = `${game} tournaments in ${label}`;
  } else if (game) {
    title = `${SITE_NAME} | ${game} Tournaments: Upcoming Brackets and Results`;
    description = `Every upcoming ${game} tournament in one list, online and in person, from ${PLATFORMS_TEXT}. ${upcoming}`;
    heading = `${game} tournaments`;
  } else if (label) {
    title = `${SITE_NAME} | Esports Tournaments in ${label}: Upcoming Brackets and Results`;
    description = `Upcoming esports tournaments in ${label}, online and in person, from ${PLATFORMS_TEXT}. ${upcoming}`;
    heading = `Esports tournaments in ${label}`;
  } else {
    title = `${SITE_NAME} | Esports Tournaments: Upcoming Brackets and Results`;
    description = `Every upcoming esports tournament in one list: brackets, standings and results from ${PLATFORMS_TEXT}, free and run by the nonprofit Fault Foundation.`;
    heading = "Tournaments";
  }

  return {
    title,
    description,
    canonical: preset.unmatched ? null : tournamentListPath({ game, region }),
    index: !preset.unmatched && listViewIndexable(game, region, open),
    heading,
  };
}

// ---------------------------------------------------------------------------
// Hub links
//
// A region page is a hub: it links the games played in that region and the
// countries inside it, a game page links the regions it is played in, and the
// bare list links every region and the busiest games. Those links are how a
// crawler (and a person) walks the tree the breadcrumbs describe, top down:
//
//   Tournaments › North America › Overwatch
//
// `openListViews` counts, in one pass, every view the list can link with
// something upcoming; the sitemap lists the same views, and the page hands
// them to the list, which picks the ones that belong under whatever is being
// shown (`listHubSections`). Only views `listViewIndexable` accepts are ever
// offered, so a hub never sends a crawler to a page that answers noindex.
// ---------------------------------------------------------------------------

/** One list view and how many of its tournaments are upcoming or underway. */
export type OpenListView = { game: string | null; region: string | null; open: number };

/**
 * Every indexable filter view of the list (not the bare list itself), with
 * its count: each game, each region group and narrower place, and each game
 * inside a region group. One pass over the list, and only the upcoming
 * tournaments in it do any work.
 */
export function openListViews(
  entries: ({ game?: string | null; status: string } & Placed)[],
): OpenListView[] {
  const counts = new Map<string, OpenListView>();
  const bump = (game: string | null, region: string | null) => {
    const id = `${game ?? ""}\u0000${region ?? ""}`;
    const view = counts.get(id);
    if (view) view.open += 1;
    else counts.set(id, { game, region, open: 1 });
  };
  for (const t of entries) {
    if (!isOpenStatus(t.status)) continue;
    const game = t.game || null;
    if (game) bump(game, null);
    for (const region of regionKeys(t)) {
      bump(null, region);
      if (game && isRegionGroup(region)) bump(game, region);
    }
  }
  return [...counts.values()].filter((view) =>
    listViewIndexable(view.game, view.region, view.open),
  );
}

/** A link to another view of the list. It carries that view's filter beside
    its address, for the list to apply without a reload. */
export type HubLink = ListFilter & { name: string; path: string; open: number };

export type HubSection = { title: string; links: HubLink[] };

/** The most links one hub section shows; the rest are a filter away. */
export const HUB_SECTION_MAX = 12;

const mostOpenFirst = (a: HubLink, b: HubLink) =>
  b.open - a.open || a.name.localeCompare(b.name);

const groupOrder = (key: string | null) =>
  REGION_GROUPS.findIndex((group) => group.slug === key);

/**
 * The hub links for the list as it is being shown: `current` follows the
 * breadcrumb's rule (a game or region counts only when exactly one is
 * selected). Region groups keep their fixed order; games and countries are
 * listed busiest first.
 */
export function listHubSections(
  views: readonly OpenListView[],
  current: { game?: string | null; region?: string | null } = {},
): HubSection[] {
  const game = current.game || null;
  const region = current.region || null;
  const link = (view: OpenListView, name: string): HubLink => ({
    name,
    path: tournamentListPath(view),
    game: view.game,
    region: view.region,
    open: view.open,
  });
  const section = (title: string, links: HubLink[]): HubSection[] =>
    links.length ? [{ title, links: links.slice(0, HUB_SECTION_MAX) }] : [];

  if (game && region) return [];
  if (game) {
    // The regions this game is played in.
    return section(
      `${game} by region`,
      views
        .filter((v) => v.game === game && v.region)
        .sort((a, b) => groupOrder(a.region) - groupOrder(b.region))
        .map((v) => link(v, regionName(v.region!))),
    );
  }
  if (region) {
    if (!isRegionGroup(region)) return [];
    const places = views.filter(
      (v) => !v.game && v.region && regionGroupOfKey(v.region) === region,
    );
    return [
      ...section(
        `Games in ${regionLabel(region)}`,
        views
          .filter((v) => v.game && v.region === region)
          .map((v) => link(v, v.game!))
          .sort(mostOpenFirst),
      ),
      ...section(
        places.every((v) => isCountryCode(v.region!.toUpperCase())) ? "Countries" : "Places",
        places.map((v) => link(v, regionName(v.region!))).sort(mostOpenFirst),
      ),
    ];
  }
  return [
    ...section(
      "Regions",
      views
        .filter((v) => !v.game && isRegionGroup(v.region))
        .sort((a, b) => groupOrder(a.region) - groupOrder(b.region))
        .map((v) => link(v, regionName(v.region!))),
    ),
    ...section(
      "Games",
      views
        .filter((v) => v.game && !v.region)
        .map((v) => link(v, v.game!))
        .sort(mostOpenFirst),
    ),
  ];
}

// ---------------------------------------------------------------------------
// Breadcrumbs
//
// One trail per page, built here so the links a visitor sees
// (components/Breadcrumbs.tsx) and the BreadcrumbList a search engine reads
// (lib/seo.ts) are the same list and cannot disagree:
//
//   Esports Commons › Tournaments › {Region} › {Game} › {Tournament}
//
// The region comes before the game, and it is the region GROUP the
// tournament's stored country or provider region falls in (North America for
// a venue in the United States, and for FACEIT's NA). It is never a guess:
// the step is left out when the data has none (LeagueOS, our own tournaments,
// many online start.gg events) and for GLOBAL, which is not a place. A FACEIT
// region that spans groups (EMEA, LATAM) is its own step.
//
// Every step links a page that exists by itself, and the trail nests: the
// game step under a region group links that game INSIDE the group
// ("Overwatch in North America"), which is an indexable page while it has
// something upcoming. Under a place in no group the game step links the
// game's own list, because that pair is noindex.
//
// The first step is the site's name, not "Home": inside the portal "Home" is
// the member's own board (/home/), and this step leads to the public front
// page.
// ---------------------------------------------------------------------------

export type Crumb = { name: string; path: string };

/** A step of the list's own trail. `filter` is the view of the list that step
    is (none on the front-page step), so the list can show it without a
    navigation. Not part of the structured data, which reads name and path. */
export type ListCrumb = Crumb & { filter?: ListFilter };

const HOME_CRUMB: Crumb = { name: SITE_NAME, path: "/" };
const TOURNAMENTS_CRUMB: Crumb = { name: "Tournaments", path: tournamentListPath() };

const regionCrumb = (key: string): Crumb => ({
  name: regionName(key),
  path: tournamentListPath({ region: key }),
});

/** The trail of one tournament page; `path` is its canonical path. */
export function tournamentCrumbs(t: {
  name: string;
  game: string | null;
  /** The stored country or provider region code, or null. */
  region: string | null;
  /** The provider that stored it: FACEIT's "NA" is North America, start.gg's
      is Namibia (lib/regions-shared.ts `readRegion`). */
  source?: string | null;
  path: string;
}): Crumb[] {
  const { group, code } = readRegion(t.region, t.source);
  const region = group ?? (code && isPlace(code) ? code : null);
  return [
    HOME_CRUMB,
    TOURNAMENTS_CRUMB,
    ...(region ? [regionCrumb(region)] : []),
    ...(t.game
      ? [{ name: t.game, path: tournamentListPath({ game: t.game, region: group }) }]
      : []),
    { name: t.name, path: t.path },
  ];
}

/**
 * The trail of the tournament list under a game and/or region filter. A
 * country sits beneath its region group, so its page has both steps. The
 * filter is the page itself here, so GLOBAL is named like any other region.
 */
export function listCrumbs(
  filter: { game?: string | null; region?: string | null } = {},
): ListCrumb[] {
  const game = filter.game || null;
  const region = filter.region || null;
  const group = region ? regionGroupOfKey(region) : null;
  const step = (name: string, view: ListFilter): ListCrumb => ({
    name,
    path: tournamentListPath(view),
    filter: view,
  });
  return [
    HOME_CRUMB,
    step(TOURNAMENTS_CRUMB.name, { game: null, region: null }),
    ...(group ? [step(regionName(group), { game: null, region: group })] : []),
    ...(region ? [step(regionName(region), { game: null, region })] : []),
    ...(game ? [step(game, { game, region })] : []),
  ];
}

/** The trail of a top-level public page such as the Weekly Roundup. */
export function pageCrumbs(name: string, path: string): Crumb[] {
  return [HOME_CRUMB, { name, path }];
}

// ---------------------------------------------------------------------------
// Tournament pages
// ---------------------------------------------------------------------------

/** "Esports Commons | Overwatch – Winter Clash Results and Bracket". The game is
    dropped when the name already says it. Absolute: the root layout's
    " - The Fault Foundation" template must not be appended on top. */
export function tournamentTitle(name: string, game: string | null): string {
  const prefix =
    game && !name.toLowerCase().includes(game.toLowerCase()) ? `${game} – ` : "";
  return `${SITE_NAME} | ${prefix}${name} Results and Bracket`;
}

/**
 * Where a tournament happens, as far as the data honestly says. start.gg's
 * city/country come from the venue address, so a city means in person; FACEIT
 * runs online, and so do our own (internal) tournaments and LeagueOS leagues;
 * a start.gg event with no venue at all is its online pattern. A country with
 * no city is left as just that — not claimed as either.
 */
export type TournamentVenue =
  | { kind: "in-person"; city: string; country: string | null }
  | { kind: "country"; country: string }
  | { kind: "online" };

export function tournamentVenue(t: {
  source: string;
  city: string | null;
  country: string | null;
}): TournamentVenue {
  if (t.city) return { kind: "in-person", city: t.city, country: t.country };
  if (t.source === "faceit" || t.source === "commons" || t.source === "leagueos") {
    return { kind: "online" };
  }
  return t.country ? { kind: "country", country: t.country } : { kind: "online" };
}

function venueText(venue: TournamentVenue): string {
  if (venue.kind === "online") return "online";
  // A venue's country comes from a source that writes countries.
  if (venue.kind === "country") return `in ${countryLabel(venue.country)}`;
  return `in ${venue.city}${venue.country ? `, ${countryLabel(venue.country)}` : ""}`;
}

/**
 * "Overwatch tournament on Dec 20, 2026, online. Hosted by Crown Cup on FACEIT.
 * 64 entrants. See the bracket, standings and results." Built only from our own
 * structured facts — never from the provider's description/About text, which is
 * organizer-written prose (often markdown mixed with raw HTML) we neither
 * control nor vouch for. The date is the Eastern calendar day.
 */
export function tournamentDescription(t: {
  game: string | null;
  startAt: Date | null;
  venue: TournamentVenue;
  organizer: string | null;
  /** "start.gg" / "FACEIT"; null for our own tournaments. */
  platform: string | null;
  entrants: number | null;
}): string {
  let first = `${t.game ?? "Esports"} tournament`;
  if (t.startAt) first += ` on ${formatEasternDate(t.startAt)}`;
  first += `, ${venueText(t.venue)}.`;
  const parts = [first];
  const organizer = t.organizer?.trim().slice(0, 60) || null;
  if (organizer && t.platform) parts.push(`Hosted by ${organizer} on ${t.platform}.`);
  else if (organizer) parts.push(`Hosted by ${organizer}.`);
  else if (t.platform) parts.push(`Hosted on ${t.platform}.`);
  if (t.entrants && t.entrants > 0) {
    parts.push(`${t.entrants} ${t.entrants === 1 ? "entrant" : "entrants"}.`);
  }
  parts.push("See the bracket, standings and results.");
  return parts.join(" ");
}

/**
 * Open Graph + Twitter card fields. Next replaces (never merges) a parent
 * segment's `openGraph`, so every page that sets one sets all of it — which is
 * why the site name lives here rather than in the root layout. A relative image
 * resolves against the root layout's `metadataBase`.
 */
export function previewMetadata({
  title,
  description,
  url,
  image,
}: {
  title: string;
  description: string;
  url: string;
  image?: { url: string; alt: string; width?: number; height?: number } | null;
}): Pick<Metadata, "openGraph" | "twitter"> {
  const picture = image ?? DEFAULT_OG_IMAGE;
  return {
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      locale: "en_US",
      type: "website",
      images: [picture],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: picture.url, alt: picture.alt }],
    },
  };
}
