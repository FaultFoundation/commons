// Search-result and link-preview vocabulary: site name, page titles and
// descriptions, the game/region filter URLs of /tournaments/, and region
// labels. Imported by server pages AND the client tournament list (which keeps
// the URL in step with its filters), so — the *-shared.ts rule — it must stay
// free of server-only imports. The JSON-LD builders and per-tournament
// composition that need D1 live in lib/seo.ts.

import type { Metadata } from "next";

import { formatEasternDate, slugifyName } from "@/lib/tournaments-shared";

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
const PLATFORMS_TEXT = "start.gg, FACEIT, Challonge and LeagueOS";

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
// Regions
//
// The list's "region" is the projection's `country` column, which mixes two
// vocabularies: start.gg writes the venue's ISO country code (US, CA, FR…) and
// FACEIT writes its own server regions (EU, NA, SA, SEA, GLOBAL…). The two
// collide on NA and SA — FACEIT's North/South America versus ISO Namibia and
// Saudi Arabia — and FACEIT's reading wins, since that is what almost every
// such row means.
// ---------------------------------------------------------------------------

const PROVIDER_REGIONS: Record<string, string> = {
  NA: "North America",
  SA: "South America",
  EU: "Europe",
  EUW: "Western Europe",
  EUNE: "Nordic and Eastern Europe",
  EMEA: "Europe, the Middle East and Africa",
  LATAM: "Latin America",
  SEA: "Southeast Asia",
  APAC: "Asia-Pacific",
  OCE: "Oceania",
  ME: "the Middle East",
  GLOBAL: "Global",
};

let countryNames: Intl.DisplayNames | null | undefined;

/** "US" → "United States", "EU" → "Europe"; anything unknown stays as written. */
export function regionLabel(code: string): string {
  const upper = code.toUpperCase();
  const provider = PROVIDER_REGIONS[upper];
  if (provider) return provider;
  if (/^[A-Z]{2}$/.test(upper)) {
    if (countryNames === undefined) {
      try {
        countryNames = new Intl.DisplayNames(["en"], { type: "region" });
      } catch {
        countryNames = null;
      }
    }
    try {
      const name = countryNames?.of(upper);
      if (name && name !== upper) return name;
    } catch {
      // Not a code the runtime knows.
    }
  }
  return code;
}

/** True for a two-letter ISO country (not a FACEIT server region) — the only
    kind that belongs in a postal address. */
export function isCountryCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code) && !(code in PROVIDER_REGIONS);
}

/** GLOBAL means "anywhere": a filter worth offering, not a place anyone
    searches for, so its page is never indexed. */
function isIndexableRegion(code: string): boolean {
  return code.toUpperCase() !== "GLOBAL";
}

// ---------------------------------------------------------------------------
// The tournament list's filter URLs
//
// /tournaments/?game=overwatch and /tournaments/?region=us are the same list
// page with one filter preset, rendered filtered on the server so search
// engines see it. Game is the game name's slug, region the lowercase code, and
// the parameter order is fixed (game, then region). Exactly one filter is an
// indexable page; both together are a valid URL but noindex, so the crawlable
// space stays one page per game and per region rather than every combination.
// Every other facet (venue, search, paging…) stays in localStorage — see
// CLAUDE.md "Remembered view state".
// ---------------------------------------------------------------------------

export function gameSlug(game: string): string {
  // "+" is part of some names (Project+): spelled out, or Project+ would share
  // Project M's leading "project" and read as a typo in the address.
  return slugifyName(game.replace(/\+/g, " plus "));
}

export function regionSlug(code: string): string {
  return code.toLowerCase();
}

/** The list URL for a game NAME and/or region CODE (not slugs). */
export function tournamentListPath(
  filter: { game?: string | null; region?: string | null } = {},
): string {
  const params: string[] = [];
  if (filter.game) params.push(`game=${encodeURIComponent(gameSlug(filter.game))}`);
  if (filter.region) params.push(`region=${encodeURIComponent(regionSlug(filter.region))}`);
  return `/tournaments/${params.length ? `?${params.join("&")}` : ""}`;
}

export type ListPreset = {
  /** The game name exactly as entries carry it, or null. */
  game: string | null;
  /** The region code exactly as entries carry it, or null. */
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
  entries: { game?: string | null; country?: string | null }[],
): ListPreset {
  const wantedGame = firstParam(params.game);
  const wantedRegion = firstParam(params.region);
  if (!wantedGame && !wantedRegion) return { game: null, region: null, unmatched: false };

  const games = new Set<string>();
  const regions = new Set<string>();
  for (const entry of entries) {
    if (entry.game) games.add(entry.game);
    if (entry.country) regions.add(entry.country);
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
  const region = wantedRegion
    ? ([...regions].sort().find((code) => regionSlug(code) === wantedRegion) ?? null)
    : null;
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
  entries: { game?: string | null; country?: string | null; status: string }[],
): ListPageSeo {
  const { game, region } = preset;
  const label = region ? regionLabel(region) : null;
  const open = entries.filter(
    (t) =>
      isOpenStatus(t.status) &&
      (!game || t.game === game) &&
      (!region || t.country === region),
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

  const single = Boolean(game) !== Boolean(region);
  const index =
    !preset.unmatched &&
    (!game && !region
      ? true
      : single && open > 0 && (!region || isIndexableRegion(region)));
  return {
    title,
    description,
    canonical: preset.unmatched ? null : tournamentListPath({ game, region }),
    index,
    heading,
  };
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
  if (venue.kind === "country") return `in ${regionLabel(venue.country)}`;
  return `in ${venue.city}${venue.country ? `, ${regionLabel(venue.country)}` : ""}`;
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
