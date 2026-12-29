// Search-result and link-preview vocabulary: site name, page titles and
// descriptions, the game/region filter URLs of /tournaments/, and region
// labels. Imported by server pages AND the client tournament list (which keeps
// the URL in step with its filters), so — the *-shared.ts rule — it must stay
// free of server-only imports. The JSON-LD builders and per-tournament
// composition that need D1 live in lib/seo.ts.

import type { Metadata } from "next";

import {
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
import { signUpsOpen, type StageFacts } from "@/lib/tournament-stage";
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

/**
 * The title of every public page but the home page: what the page is about
 * first, the site's name last ("Overwatch – Winter Clash Results and Bracket
 * | Esports Commons"). Owner, 2026-12-27: "Go with the game or tournament
 * first and "Esports Commons" last in page titles, except on the home page."
 * A search result shows about the first sixty characters of a title, so the
 * words someone searched for lead and the name is what gets cut. It replaced
 * titles that began "Esports Commons |". The home page keeps `HOME_TITLE`.
 */
export function pageTitle(subject: string): string {
  return `${subject} | ${SITE_NAME}`;
}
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
 *
 * Melee and Project+ were added in December 2026: by tournaments still to
 * start they were the second and fourth largest games on the list (78 and 38,
 * behind Ultimate's 166 and beside Rocket League's 41), and the front page,
 * where a crawler starts, linked neither. A fixed list drifts from the data,
 * so recount it when the catalog changes.
 */
export const FEATURED_GAMES = [
  "Overwatch",
  "VALORANT",
  "Rocket League",
  "League of Legends",
  "Counter-Strike 2",
  "Super Smash Bros. Ultimate",
  "Super Smash Bros. Melee",
  "Project+",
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
//
// `?page=<n>` is the one other parameter: page n of that same view (12 a
// page, the Active view), rendered on the server like the filter. It exists
// so the page numbers under the list can be real links: a crawler follows an
// `<a href>` and never presses a button, so until each page had an address
// the list linked only its first twelve tournaments. Page 1 has no parameter;
// it is the view's own address. Every other facet (venue, search, view, page
// size…) stays in localStorage — see CLAUDE.md "Remembered view state".
// ---------------------------------------------------------------------------

export function gameSlug(game: string): string {
  // "+" is part of some names (Project+): spelled out, or Project+ would share
  // Project M's leading "project" and read as a typo in the address.
  return slugifyName(game.replace(/\+/g, " plus "));
}

/** The list URL for a game NAME and/or region KEY (not slugs), and a page of
    it. The order is fixed (game, region, page), and page 1 is never written:
    one view has one address. */
export function tournamentListPath(
  filter: { game?: string | null; region?: string | null; page?: number | null } = {},
): string {
  const params: string[] = [];
  if (filter.game) params.push(`game=${encodeURIComponent(gameSlug(filter.game))}`);
  if (filter.region) params.push(`region=${encodeURIComponent(regionSlug(filter.region))}`);
  if (filter.page && filter.page > 1) params.push(`page=${Math.floor(filter.page)}`);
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
  /** The page of the view the URL asks for; 1 when it names none. Whether
      the view HAS that many pages is not known here: `listPageSeo` is told. */
  page: number;
  /** A `game`/`region` parameter was present but named nothing listed, or
      `page` was not a page number. */
  unmatched: boolean;
};

type SearchParamValue = string | string[] | undefined;

function firstParam(value: SearchParamValue): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ? raw.trim().toLowerCase().slice(0, 200) : null;
}

/** `?page=` as a page number: 1 when absent, null when it is not a whole
    number from 1 up, which names no page. */
function pageParam(value: SearchParamValue): number | null {
  const raw = firstParam(value);
  if (!raw) return 1;
  return /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : null;
}

/** Resolve `?game=`/`?region=` slugs against the games and regions actually
    listed, and read `?page=`. Distinct values are sorted first, so if two
    names ever slugify alike the same one wins on every request. */
export function resolveListPreset(
  params: Record<string, SearchParamValue>,
  entries: ({ game?: string | null } & Placed)[],
): ListPreset {
  const wantedGame = firstParam(params.game);
  const wantedRegion = firstParam(params.region);
  const wantedPage = pageParam(params.page);
  const page = wantedPage ?? 1;
  if (!wantedGame && !wantedRegion) {
    return { game: null, region: null, page, unmatched: wantedPage === null };
  }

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
    page,
    unmatched: Boolean((wantedGame && !game) || (wantedRegion && !region) || wantedPage === null),
  };
}

/** Upcoming or underway — what "N upcoming now" counts and what keeps a filter
    page indexable. Same rule as the list's Active view. */
export function isOpenStatus(status: string): boolean {
  return status !== "completed" && status !== "cancelled";
}

/**
 * Whether a tournament can be signed up for right now, as far as the data
 * says: the same reading as its "Sign Up" tag (`signUpsOpen`,
 * lib/tournament-stage.ts), plus late registration on one already live. One
 * rule for the "Sign Up" title, the sign-up offer in a tournament's Event
 * markup (lib/seo.ts) and which sitemap file lists it (`sitemapFileOf`), so
 * none of them can disagree with the tag. Unknown is not open.
 */
export function isRegistrationOpen(t: StageFacts, now: number): boolean {
  return signUpsOpen(t, now);
}

/**
 * Whether a list view with `open` upcoming tournaments may be indexed. The
 * one rule behind the page's robots tag (`listPageSeo`), the sitemap
 * (`openListViews`), so the two cannot disagree.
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

/** What a list description is counted from: one listed tournament, with
    what its stage tag is read from (`StageFacts`: its status, sign-up times
    and the platform's own answer), so "open for sign-ups" counts by the
    rule the tags use. */
export type ListSeoEntry = { game?: string | null; city?: string | null } & StageFacts & Placed;

const PLATFORM_NAMES: Record<string, string> = {
  startgg: "start.gg",
  faceit: "FACEIT",
  challonge: "Challonge",
  leagueos: "LeagueOS",
};

/**
 * A list page's description, led by live counts (decision 2026-12-27):
 * "229 Super Smash Bros. Ultimate tournaments open for sign-ups, 164 in
 * person. Dates, brackets and links to register on start.gg. Updated daily."
 *
 * Every number is counted from the list on each request, so it is never
 * stale, and nothing is said that the count does not support:
 *
 * - "open for sign-ups" is `isRegistrationOpen`, the rule behind the Sign Up
 *   tag, the Sign Up title and the sitemap's `open` file: a tournament the
 *   data does not show to be open is not counted. With none open it says how many are
 *   upcoming, and with none upcoming it returns null (the caller says "Past
 *   brackets and results", and the view is noindex anyway).
 * - "in person" is a tournament with a stored city. It is left out when none
 *   has one and when all do.
 * - The platforms are the ones the counted tournaments are really on, most
 *   tournaments first. Our own tournaments name no platform.
 */
function listDescriptionLead(upcoming: ListSeoEntry[], what: string, where: string, now: number): string | null {
  if (upcoming.length === 0) return null;
  const signUps = upcoming.filter((t) => isRegistrationOpen(t, now));
  const counted = signUps.length > 0 ? signUps : upcoming;
  const n = counted.length;
  const noun = n === 1 ? what.replace(/tournaments$/, "tournament") : what;
  const inPerson = counted.filter((t) => t.city?.trim()).length;
  const venues = inPerson > 0 && inPerson < n ? `, ${inPerson.toLocaleString("en-US")} in person` : "";
  const first =
    signUps.length > 0
      ? `${n.toLocaleString("en-US")} ${noun} open for sign-ups${where}${venues}.`
      : `${n.toLocaleString("en-US")} upcoming ${noun}${where}${venues}.`;
  const tally = new Map<string, number>();
  for (const t of counted) {
    const name = t.source ? PLATFORM_NAMES[t.source] : undefined;
    if (name) tally.set(name, (tally.get(name) ?? 0) + 1);
  }
  const names = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
  const on =
    names.length === 0
      ? ""
      : ` on ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`}`;
  const second =
    signUps.length > 0 ? `Dates, brackets and links to register${on}.` : `Dates, brackets and results${on ? ` from${on.slice(3)}` : ""}.`;
  return `${first} ${second} Updated daily.`;
}

/**
 * Title, description, canonical and indexability of one /tournaments/ URL.
 *
 * A page of a view (`?page=3`) is that view again: the same title and
 * description (Google's guidance for a paginated list says they may repeat),
 * the same answer on indexing, and its OWN address as the canonical, never
 * page 1's, which would tell a search engine to ignore the tournaments only
 * the later pages link. `totalPages` is how many pages the view has as the
 * server rendered it; a page past the last one names nothing, like a slug
 * that matches nothing listed. Left out, the page is taken to exist.
 */
export function listPageSeo(
  preset: ListPreset,
  entries: ListSeoEntry[],
  totalPages?: number,
  now: number = Date.now(),
): ListPageSeo {
  const { game, region, page } = preset;
  const missing = preset.unmatched || (totalPages != null && page > Math.max(1, totalPages));
  const label = region ? regionLabel(region) : null;
  const upcomingHere = entries.filter(
    (t) =>
      isOpenStatus(t.status) &&
      (!game || t.game === game) &&
      (!region || regionKeys(t).includes(region)),
  );
  const open = upcomingHere.length;
  const lead = (what: string, where: string) => listDescriptionLead(upcomingHere, what, where, now);

  let title: string;
  let description: string;
  let heading: string;
  if (game && label) {
    title = pageTitle(`${game} Tournaments in ${label}`);
    description =
      lead(`${game} tournaments`, ` in ${label}`) ??
      `${game} tournaments in ${label} from ${PLATFORMS_TEXT}. Past brackets and results.`;
    heading = `${game} tournaments in ${label}`;
  } else if (game) {
    title = pageTitle(`${game} Tournaments: Upcoming Brackets and Results`);
    description =
      lead(`${game} tournaments`, "") ??
      `${game} tournaments in one list, online and in person, from ${PLATFORMS_TEXT}. Past brackets and results.`;
    heading = `${game} tournaments`;
  } else if (label) {
    title = pageTitle(`Esports Tournaments in ${label}: Upcoming Brackets and Results`);
    description =
      lead("esports tournaments", ` in ${label}`) ??
      `Esports tournaments in ${label}, online and in person, from ${PLATFORMS_TEXT}. Past brackets and results.`;
    heading = `Esports tournaments in ${label}`;
  } else {
    title = pageTitle("Esports Tournaments: Upcoming Brackets and Results");
    description =
      lead("esports tournaments", "") ??
      `Every esports tournament in one list: brackets, standings and results from ${PLATFORMS_TEXT}, free and run by the nonprofit Fault Foundation.`;
    heading = "Tournaments";
  }

  return {
    title,
    description,
    canonical: missing ? null : tournamentListPath({ game, region, page }),
    index: !missing && listViewIndexable(game, region, open),
    heading,
  };
}

// ---------------------------------------------------------------------------
// The sitemap's filter views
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

// ---------------------------------------------------------------------------
// The sitemap's files
//
// The sitemap is three files under one index (/sitemap.xml), split by what a
// search engine's indexing report can then be read by: Search Console filters
// its "Pages" report by submitted sitemap, so a file that holds only the
// tournaments still open to sign-ups shows whether THOSE are being indexed.
// In one file of about 7,900 URLs they were 5% of the total and could not be
// told from the archive.
//
//   pages   the front page, the list, the roundup, the schedule, the
//           list's indexable filter views and the indexable league pages
//   open    tournaments that can still be signed up for (`isRegistrationOpen`)
//   closed  every other listed tournament: sign-ups not open yet or already
//           closed, under way, concluded, or called off
//
// Every listed tournament is in exactly one of the last two, so together they
// are the same set the single file held.
//
// The XML is written here, by `sitemapXml` and `sitemapIndexXml`, and not by
// Next's `app/sitemap.ts` convention, for two reasons. That convention writes
// each URL into the file as it is, and a filter view with two parameters
// (`?game=…&region=…`) carries a bare "&", which is not XML: a parser stops
// at the first one, and the filter views come before every tournament. And it
// writes no index for a sitemap in several files.
// ---------------------------------------------------------------------------

export const SITEMAP_FILES = ["pages", "open", "closed"] as const;
export type SitemapFile = (typeof SITEMAP_FILES)[number];

export function isSitemapFile(value: unknown): value is SitemapFile {
  return typeof value === "string" && (SITEMAP_FILES as readonly string[]).includes(value);
}

/** The address of one sitemap file, as robots.txt and the index name it. */
export function sitemapFilePath(file: SitemapFile): string {
  return `/sitemap/${file}.xml`;
}

/** The file a request's last path segment names (`open.xml`), or null. */
export function sitemapFileNamed(segment: string): SitemapFile | null {
  const name = /^(.+)\.xml$/.exec(segment)?.[1];
  return isSitemapFile(name) ? name : null;
}

/** Which of the two tournament files lists a tournament. */
export function sitemapFileOf(
  t: StageFacts,
  now: number,
): Exclude<SitemapFile, "pages"> {
  return isRegistrationOpen(t, now) ? "open" : "closed";
}

/** One address in a sitemap file. `lastModified` only where it is known. */
export type SitemapEntry = { url: string; lastModified?: Date };

const XML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** Text as it is written inside an XML element: the five characters the
    sitemap protocol says a value must escape. */
export function xmlText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => XML_ENTITIES[char]);
}

const SITEMAP_XMLNS = "http://www.sitemaps.org/schemas/sitemap/0.9";

/** A sitemap file: one `<url>` per entry, in the order given. */
export function sitemapXml(entries: readonly SitemapEntry[]): string {
  const urls = entries.map(({ url, lastModified }) => {
    const lastmod = lastModified ? `<lastmod>${lastModified.toISOString()}</lastmod>` : "";
    return `<url><loc>${xmlText(url)}</loc>${lastmod}</url>\n`;
  });
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="${SITEMAP_XMLNS}">\n${urls.join("")}</urlset>\n`
  );
}

/** The sitemap index: the files' addresses. No `lastmod`: the files are built
    on each request, and claiming "now" every time teaches a crawler to
    ignore it. */
export function sitemapIndexXml(urls: readonly string[]): string {
  const files = urls.map((url) => `<sitemap><loc>${xmlText(url)}</loc></sitemap>\n`);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="${SITEMAP_XMLNS}">\n${files.join("")}</sitemapindex>\n`
  );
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

/** A league page's trail: "Esports Commons › Tournaments › {League}". A league
    sits under the tournament list it gathers from, not under a region or a
    game: one league runs several games, often in several places. */
export function leagueCrumbs(name: string, path: string): Crumb[] {
  return [HOME_CRUMB, TOURNAMENTS_CRUMB, { name, path }];
}

/**
 * A league page's description while it is indexed (it is indexed only while
 * a tournament of it can be signed up for: `openLeagues`,
 * lib/tournament-list-shared.ts). "Bay State Beatdown is a Super Smash Bros.
 * Ultimate series with 2 tournaments open for registration, 14 in all. See
 * the dates, sign up, and follow the brackets and results." Built from our
 * own counts only, like a tournament's: never from the league's About text.
 */
export function leagueDescription(l: {
  name: string;
  kind: "league" | "series";
  open: number;
  size: number;
  games: readonly string[];
}): string {
  const game = l.games.length === 1 ? `${l.games[0]} ` : l.games.length > 1 ? "multi-game " : "esports ";
  const article = /^[aeiou]/i.test(game) ? "an" : "a";
  const open = `${l.open} ${l.open === 1 ? "tournament" : "tournaments"} open for registration`;
  const all = l.size > l.open ? `, ${l.size} in all` : "";
  return `${l.name.trim().slice(0, 80)} is ${article} ${game}${l.kind} with ${open}${all}. See the dates, sign up, and follow the brackets and results.`;
}

// ---------------------------------------------------------------------------
// Tournament pages
// ---------------------------------------------------------------------------

/** "Overwatch – Winter Clash Results and Bracket | Esports Commons"
    (`pageTitle`: the game and the tournament first, the site's name last).
    The game is dropped when the name already says it. Absolute: the root
    layout's " - The Fault Foundation" template must not be appended on top. */
export function tournamentTitle(name: string, game: string | null): string {
  const prefix =
    game && !name.toLowerCase().includes(game.toLowerCase()) ? `${game} – ` : "";
  return pageTitle(`${prefix}${name} Results and Bracket`);
}

/**
 * The title while a tournament can still be signed up for
 * (`isRegistrationOpen`): "Super Smash Bros. Melee – Rootown Rumble 6 Sign
 * Up, Akron, OH, Jan 16 | Esports Commons". "Sign Up" follows the name, where
 * "Results and Bracket" sits in the other title, so the game and the
 * tournament still come first (it was "Sign Up: {name}" until the site's
 * name moved to the end). By decision (2026-12-27) this replaces the "Results
 * and Bracket" title for exactly that time: someone who sees an open
 * tournament in a search result is looking for where and when, and whether
 * they can still enter. The title goes back to `tournamentTitle` by itself
 * when registration closes. The place is said only for a venue with a city,
 * and the day is the Eastern calendar day, like the description's.
 */
export function openTournamentTitle(
  name: string,
  game: string | null,
  venue: TournamentVenue,
  startAt: Date | null,
): string {
  const prefix =
    game && !name.toLowerCase().includes(game.toLowerCase()) ? `${game} – ` : "";
  const place = venue.kind === "in-person" ? `, ${placeText(venue.city, venue.state)}` : "";
  // "Jan 16, 2027" without its year: a title is short, and the day is near.
  const day = startAt ? `, ${formatEasternDate(startAt).replace(/,\s*\d{4}$/, "")}` : "";
  return pageTitle(`${prefix}${name} Sign Up${place}${day}`);
}

/**
 * Where a tournament happens, as far as the data honestly says. start.gg's
 * city/country come from the venue address, so a city means in person; FACEIT
 * runs online, and so do our own (internal) tournaments and LeagueOS leagues;
 * a start.gg event with no venue at all is its online pattern. A country with
 * no city is left as just that — not claimed as either.
 */
export type TournamentVenue =
  | {
      kind: "in-person";
      city: string;
      state: string | null;
      country: string | null;
      /** The venue's own name ("The Laboratory") and its address as one
          line, each as the platform wrote it; absent where it gave none.
          Read by the Event markup only: a page's description still names
          the city. */
      name?: string | null;
      address?: string | null;
    }
  | { kind: "country"; country: string }
  | { kind: "online" };

export function tournamentVenue(t: {
  source: string;
  city: string | null;
  /** The venue's state or province where the platform gave one ("MO"). */
  state?: string | null;
  country: string | null;
  venueName?: string | null;
  venueAddress?: string | null;
}): TournamentVenue {
  if (t.city) {
    const name = t.venueName?.trim() || null;
    const address = t.venueAddress?.trim() || null;
    return {
      kind: "in-person",
      city: t.city,
      state: t.state?.trim() || null,
      country: t.country,
      ...(name ? { name } : {}),
      ...(address ? { address } : {}),
    };
  }
  if (t.source === "faceit" || t.source === "commons" || t.source === "leagueos") {
    return { kind: "online" };
  }
  return t.country ? { kind: "country", country: t.country } : { kind: "online" };
}

/**
 * A city with its state or province: "Troy, MO". A city alone names dozens
 * of places (there are Troys in Missouri, Michigan, Ohio, New York and
 * Alabama), so the state is shown wherever the platform gave one. It is the
 * platform's own text and is never worked out from the city.
 */
export function placeText(city: string, state: string | null | undefined): string {
  const region = state?.trim();
  return region && region.toLowerCase() !== city.trim().toLowerCase() ? `${city}, ${region}` : city;
}

/**
 * Where a tournament is, for its card: city and state in the United States
 * ("Akron, OH"), city and country anywhere else ("Toronto, Canada"). Owner,
 * 2026-12-27: "we should have the city and state or city and country. If it's
 * international." Only what the platform stored: no city is no place (a
 * country or a server region alone is not one), a city whose state is not
 * stored is the city alone, and a tournament the platform says is played
 * online has none, whatever address is on file for it.
 */
export function cardPlace(t: {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  online?: boolean | null;
}): string | null {
  const city = t.city?.trim();
  if (!city || t.online) return null;
  const country = t.country?.trim();
  if (!country || country.toUpperCase() === "US") return placeText(city, t.state);
  const name = countryLabel(country);
  return name.toLowerCase() === city.toLowerCase() ? city : `${city}, ${name}`;
}

function venueText(venue: TournamentVenue): string {
  if (venue.kind === "online") return "online";
  // A venue's country comes from a source that writes countries.
  if (venue.kind === "country") return `in ${countryLabel(venue.country)}`;
  return `in ${placeText(venue.city, venue.state)}${venue.country ? `, ${countryLabel(venue.country)}` : ""}`;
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
  /** Set while the tournament can still be signed up for: the description
      then opens by saying so, with the stored closing day where there is
      one, and ends on signing up instead of on results. */
  registration?: { closesAt: Date | null } | null;
}): string {
  if (t.registration) {
    const open = t.registration.closesAt
      ? `Registration is open until ${formatEasternDate(t.registration.closesAt)}.`
      : "Registration is open.";
    const rest = tournamentDescription({ ...t, registration: null });
    return `${open} ${rest.replace(/See the bracket, standings and results\.$/, "Sign up, or see who has entered.")}`;
  }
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
