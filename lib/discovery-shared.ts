import { inferAudience } from "@/lib/discovery-audience";
import { canonicalRegionKey, regionKeys } from "@/lib/regions-shared";
import type { SignUpAnswer } from "@/lib/tournament-stage";

/** Pure discovery rules. Unknown is a first-class value, never "not collegiate". */
export type DiscoveryFacts = {
  audience: "collegiate" | "open" | "unknown";
  venue: "online" | "in-person" | "hybrid" | "unknown";
  competition: "league" | "tournament" | "unknown";
  organizationId: string | null;
  seriesId: string | null;
  featured: boolean;
};
export type DiscoveryMetadata = DiscoveryFacts & {
  organizationName?: string;
  /** Stable provider parent retained separately from competitive series.
   * Historical parent IDs retain their series: prefix for compatibility. */
  providerParentId?: string;
  providerParentName?: string;
  seriesName?: string;
  /** League or series, when the group comes from the scraper's stored
      leagues (lib/stored-leagues-shared.ts). Absent on an inferred group. */
  leagueTag?: "league" | "series";
  /** The series id this tournament was grouped under before stored leagues
      replaced the title inference, so an old link or follow still finds it. */
  legacySeriesId?: string;
  /** The circuits this tournament is a stop of. A stop still belongs to its
      own league: a circuit takes nothing out of one. */
  circuits?: { id: string; name: string }[];
  reasons: string[];
  reviewed: boolean;
};
export type DiscoverySource = {
  id: string;
  name: string;
  source?: string | null;
  game?: string | null;
  academicVerificationRequired?: boolean;
  description?: string | null;
  organizer?: string | null;
  organizerUrl?: string | null;
  startsAt: number | null;
  sourceStartsAt?: number | null;
  endsAt?: number | null;
  country?: string | null;
  city?: string | null;
  featured: boolean;
};
export type DiscoveryProfile = {
  id: string;
  kind: "organization" | "series";
  name: string;
  description: string;
  website: string | null;
  ownerId: string | null;
};
export function safeWebsite(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
/** Up to two initials of an organizer's name, for the default logo. */
export function organizerInitials(name: string): string {
  const words = name.trim().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters =
    words.length >= 2 ? [words[0], words[1]].map((w) => [...w][0]) : [...(words[0] ?? "")].slice(0, 2);
  return letters.join("").toUpperCase() || "?";
}

export function organizerIdentity(t: DiscoverySource): string | null {
  const url = safeWebsite(t.organizerUrl);
  if (!url) return null;
  const u = new URL(url);
  u.hash = "";
  u.search = "";
  return `${t.source ?? "commons"}:${u.href.replace(/\/$/, "")}`;
}
// Reversible URL-safe ids retain the whole key; no lossy hash or acronym merge.
export function discoveryId(
  kind: "organization" | "series",
  key: string,
): string {
  return `${kind}:${key}`;
}
/** An organizer's own address: the number the scraper gave the account. */
export function organizerUsersPath(number: number): string {
  return `/users/${number}/`;
}
export function profilePath(id: string): string {
  return `/tournaments/discovery/${encodeURIComponent(id)}/`;
}
/**
 * The stored record a league profile's own name, art and About text come
 * from, as an `ext_organizers.id`: a LeagueOS league is its organizer account
 * (on LeagueOS the organizer IS the league). Null for every other profile,
 * which has no record of its own: an inferred series, or a start.gg / FACEIT
 * organizer.
 */
export function leagueRecordId(profileId: string): string | null {
  const leagueos = /^series:leagueos:([a-z0-9]+)$/i.exec(profileId);
  return leagueos ? `leagueos:${leagueos[1]}` : null;
}
export function seriesName(name: string): string {
  // Keep game numbers, season/year and division intact. Only explicit installment
  // markers and trailing stages are removed; "Open"/"Championship" are brands too.
  return name
    .replace(/\s*(?:[-–—|:]\s*)?(?:week|wk|round|day)\s*#?\d+\b/gi, "")
    .replace(/\s*(?:#\d+|\(\d+\))\s*$/g, "")
    .replace(
      /\s*[-–—|:]\s*(?:(?:regional|grand)\s+)?(?:playoffs?|finals?|qualifier(?:s)?(?:\s*#?\d+)?|group stage)\s*$/i,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}

/** Every LeagueOS tournament carries its authoritative parent league id.
 * League membership spans games, divisions and seasons; titles and dates describe
 * the children, not the identity of their parent. */
export function leagueosParent(t: Pick<DiscoverySource, "source" | "organizer"> & { sourceTournamentId?: string | null }):
  { id: string; name: string } | null {
  if (t.source !== "leagueos") return null;
  const identity = /^([a-z0-9]+):[a-z0-9]+$/i.exec(t.sourceTournamentId ?? "");
  if (!identity) return null;
  return {
    id: discoveryId("series", `leagueos:${identity[1]}`),
    name: t.organizer?.trim() || "LeagueOS organizer",
  };
}

/** Provider-scoped parent membership, deliberately independent of seasons and
 * title similarity. Owner/community groups are broad catalogs, not proof that
 * every child belongs to the same competitive season. */
export function providerParent(t: DiscoverySource & {
  sourceTournamentId?: string | null;
  externalUrl?: string | null;
}): { id: string; name: string; reason: string } | null {
  const league = leagueosParent(t);
  if (league) return { ...league, reason: "LeagueOS parent league identity links tournaments across games, divisions and seasons" };
  const raw = t.source === "startgg" || t.source === "faceit"
    ? t.organizerUrl : (!t.source || t.source === "challonge") ? t.externalUrl : null;
  const safe = safeWebsite(raw);
  if (!safe) return null;
  const url = new URL(safe);
  if (url.port) return null;
  let key: string | undefined;
  let label: string | undefined;
  if (t.source === "startgg" && ["start.gg", "www.start.gg"].includes(url.hostname)) {
    const match = /^\/user\/([a-zA-Z0-9_-]+)\/?$/.exec(url.pathname);
    if (match) { key = `startgg:owner:${match[1]}`; label = "Organizer name unavailable"; }
  } else if (t.source === "faceit" && ["faceit.com", "www.faceit.com"].includes(url.hostname)) {
    const match = /^\/(?:[a-z]{2}\/)?organizers\/([a-zA-Z0-9_-]+)(?:\/[^/]+)?\/?$/.exec(url.pathname);
    if (match && match[1] !== "faceit") { key = `faceit:organizer:${match[1]}`; label = "Organizer name unavailable"; }
  } else if (!t.source || t.source === "challonge") {
    const match = /^([a-z0-9-]+)\.challonge\.com$/.exec(url.hostname);
    if (match && !["www", "api", "connect", "community", "kb", "feedback", "blog", "feedback2", "support"].includes(match[1])) {
      key = `challonge:community:${match[1]}`; label = match[1];
    }
  }
  return key ? { id: discoveryId("series", key), name: t.organizer?.trim() || label!,
    reason: "Shared provider owner or community identity links tournaments across games and seasons" } : null;
}

export function inferFacts(t: DiscoverySource): DiscoveryMetadata {
  const text = `${t.name}\n${(t.description ?? "").slice(0, 20000)}`;
  const audience = inferAudience(t);
  const online =
    /\b(?:online[- ]only|online (?:tournament|event|league|competition)|(?:venue|location|format)\s*:\s*online)\b/i.test(
      text,
    );
  const physical =
    /\b(?:in[- ]person|LAN (?:finals?|events?|tournaments?))/i.test(
      text,
    );
  const hybrid = /\bhybrid\b/i.test(text) || (online && physical);
  const league = /\b(?:league|conference)\b/i.test(t.name);
  return {
    audience: audience.audience,
    venue: hybrid
      ? "hybrid"
      : online
        ? "online"
        : physical
          ? "in-person"
          : "unknown",
    competition: league ? "league" : "unknown",
    organizationId: null,
    seriesId: null,
    featured: t.featured,
    reviewed: false,
    reasons: [
      ...audience.reasons,
      league && "League wording in title",
      (online || physical || hybrid) && "Venue wording in source",
    ].filter((v): v is string => Boolean(v)),
  };
}
export function validFacts(value: unknown): value is DiscoveryFacts {
  if (!value || typeof value !== "object") return false;
  const v = value as DiscoveryFacts;
  return (
    ["collegiate", "open", "unknown"].includes(v.audience) &&
    ["online", "in-person", "hybrid", "unknown"].includes(v.venue) &&
    ["league", "tournament", "unknown"].includes(v.competition) &&
    typeof v.featured === "boolean" &&
    [v.organizationId, v.seriesId].every(
      (id) => id === null || (typeof id === "string" && id.length <= 2000),
    )
  );
}
export type DiscoveryFilters = {
  query: string;
  audience: string;
  venue: string;
  competition: string;
  source: string;
  /** Region is multi-select: an empty list means "any region", otherwise a
   * tournament matches when one of its region keys is among these. A key is a
   * region group ("north-america") or a narrower place as its provider stored
   * it ("US", "EUW"): see `regionKeys` in lib/regions-shared.ts. Persisted as
   * an array so it round-trips through localStorage. The name is from when
   * every key was a country code. */
  countries: string[];
  registration: string;
  days: string;
  following: boolean;
};
/**
 * Platforms the tournament list can filter by, and their labels — one list, so
 * the popover's switches and the validator below cannot drift.
 *
 * **Discord is deliberately absent.** Discord-sourced tournaments never reach
 * the general list (`withoutDiscordSourced` in lib/tournaments-shared.ts keeps
 * them to the Series tab), so the facet could only ever return an empty page.
 */
export const DISCOVERY_SOURCE_FILTERS: { value: string; label: string }[] = [
  { value: "startgg", label: "start.gg" },
  { value: "faceit", label: "FACEIT" },
  { value: "challonge", label: "Challonge" },
  { value: "leagueos", label: "LeagueOS" },
];

export const EMPTY_FILTERS: DiscoveryFilters = {
  query: "",
  audience: "",
  venue: "",
  competition: "",
  source: "",
  countries: [],
  registration: "",
  days: "",
  following: false,
};

/**
 * How many facets are actively narrowing the list — the count shown on the
 * Filter button and used to decide the "no matches" copy. Deliberately excludes
 * `query` (the head-bar search box lives outside the popover) and games (those
 * live in `ListState`, not this filter blob). One helper so the button badge and
 * the empty-state message can't drift, and so `countries: []` (a truthy empty
 * array) is never mistaken for an active filter.
 */
export function activeFilterCount(f: DiscoveryFilters): number {
  return (
    [f.audience, f.venue, f.competition, f.source, f.days, f.registration].filter(
      Boolean,
    ).length +
    f.countries.length +
    (f.following ? 1 : 0)
  );
}
/**
 * Revive a persisted (or otherwise untrusted) filter blob into a known-good set.
 * Unknown keys are dropped and a wrong-typed or oversized field falls back to
 * its empty value, so a stale shape in a member's browser can never smuggle
 * anything unexpected into `matchesDiscovery`.
 */
export function asDiscoveryFilters(raw: unknown): DiscoveryFilters {
  if (!raw || typeof raw !== "object") return { ...EMPTY_FILTERS };
  const v = raw as Record<string, unknown>;
  const str = (key: keyof DiscoveryFilters): string => {
    const value = v[key];
    return typeof value === "string" && value.length <= 200 ? value : "";
  };
  // `source` is checked against the offered platforms rather than merely
  // type-checked: a filter persisted while "Discord" was still on offer would
  // otherwise strand its owner on a permanently empty list, with no switch left
  // in the popover to turn it back off.
  const source = str("source");
  // Region is an array now. A blob written while it was a single `country`
  // string is migrated into a one-element list rather than silently dropped, so
  // a member's saved region survives the change.
  // A FACEIT region that is now a whole region group ("NA") is upgraded to
  // the group's key: on its own it would match nothing, and the popover no
  // longer offers it to be switched off.
  const countries = [
    ...new Set(
      (Array.isArray(v.countries)
        ? v.countries
            .filter((c): c is string => typeof c === "string" && c.length <= 200)
            .slice(0, 50)
        : typeof v.country === "string" && v.country
          ? [v.country.slice(0, 200)]
          : []
      ).map(canonicalRegionKey),
    ),
  ];
  return {
    query: str("query"),
    audience: str("audience"),
    venue: str("venue"),
    competition: str("competition"),
    source: DISCOVERY_SOURCE_FILTERS.some((o) => o.value === source)
      ? source
      : "",
    countries,
    registration: str("registration"),
    days: str("days"),
    following: v.following === true,
  };
}
/**
 * Every facet the Filter popover offers, each a separate AND-ed constraint.
 * Search text is deliberately not one: it lives in the head bar, and it narrows
 * every count rather than having counts of its own. Games ride here too, even
 * though they persist outside the filter blob (`ListState.games`), because they
 * are counted exactly like Region.
 */
export const DISCOVERY_FACETS = [
  "games",
  "competition",
  "audience",
  "venue",
  "source",
  "days",
  "countries",
  "registration",
  "following",
] as const;
export type DiscoveryFacet = (typeof DISCOVERY_FACETS)[number];

/** "Starts within" windows, in days. */
export const STARTS_WITHIN_DAYS = ["7", "30", "90"] as const;

type FacetEntry = DiscoverySource & {
  discovery?: DiscoveryMetadata;
  registrationClosesAt?: number | null;
  signUps?: SignUpAnswer | null;
};

const NO_GAMES: ReadonlySet<string> = new Set();

function matchesQuery(t: DiscoverySource, query: string): boolean {
  return (
    !query ||
    `${t.name} ${t.organizer ?? ""} ${t.game ?? ""}`
      .toLowerCase()
      .includes(query.toLowerCase())
  );
}

function startsWithin(t: FacetEntry, days: number, now: number): boolean {
  return Boolean(
    t.startsAt &&
      t.startsAt <= now + days * 86400000 &&
      (t.endsAt ?? t.startsAt) >= now,
  );
}

/** Sign-ups close within three days, and the platform doesn't say they are
    shut already (lib/tournament-stage.ts). */
function closingSoon(t: Pick<FacetEntry, "registrationClosesAt" | "signUps">, now: number): boolean {
  return Boolean(
    (t.signUps ?? "open") === "open" &&
      t.registrationClosesAt &&
      t.registrationClosesAt > now &&
      t.registrationClosesAt <= now + 72 * 3600000,
  );
}

function isFollowed(d: DiscoveryMetadata, follows: string[]): boolean {
  // The id a tournament was grouped under before stored leagues still counts:
  // a follow made then is a follow of the league it is in now.
  return [d.organizationId, d.seriesId, d.providerParentId, d.legacySeriesId, ...(d.circuits ?? []).map((c) => c.id)].some(
    (id) => id && follows.includes(id),
  );
}

/** Whether one facet's current setting lets this tournament through. */
function facetPasses(
  facet: DiscoveryFacet,
  t: FacetEntry,
  d: DiscoveryMetadata,
  f: DiscoveryFilters,
  games: ReadonlySet<string>,
  follows: string[],
  now: number,
): boolean {
  switch (facet) {
    case "games":
      return games.size === 0 || (t.game != null && games.has(t.game));
    case "competition":
      // The Type switch sends "league" | "tournament"; "tournament" means
      // "anything that isn't a league" so inferred (unknown-competition) events
      // still show. "series" (kept for completeness) means "belongs to a series".
      if (f.competition === "series") return Boolean(d.seriesId);
      if (f.competition === "league") return d.competition === "league";
      if (f.competition === "tournament") return d.competition !== "league";
      return true;
    case "audience":
      return !f.audience || d.audience === f.audience;
    case "venue":
      return !f.venue || d.venue === f.venue;
    case "source":
      return !f.source || (t.source ?? "challonge") === f.source;
    case "days":
      return !f.days || startsWithin(t, Number(f.days), now);
    case "countries":
      return (
        !f.countries.length ||
        regionKeys(t).some((key) => f.countries.includes(key))
      );
    case "registration":
      return !f.registration || closingSoon(t, now);
    case "following":
      return !f.following || isFollowed(d, follows);
  }
}

/**
 * What a tournament is counted as under one facet — the option value(s) whose
 * number it adds to. Mirrors `facetPasses`: picking a value returned here is
 * exactly what lets the tournament through, so a count can never promise rows
 * the filter then hides. "Starts within" is the one many-valued facet (a
 * tournament three days out is inside all three windows).
 */
function facetValues(
  facet: DiscoveryFacet,
  t: FacetEntry,
  d: DiscoveryMetadata,
  follows: string[],
  now: number,
  familyOf?: ReadonlyMap<string, string>,
): string[] {
  switch (facet) {
    case "games": {
      if (!t.game) return [];
      const family = familyOf?.get(t.game);
      return family ? [t.game, gameFamilyKey(family)] : [t.game];
    }
    case "competition":
      return [d.competition === "league" ? "league" : "tournament"];
    case "audience":
      return [d.audience];
    case "venue":
      return [d.venue];
    case "source":
      return [t.source ?? "challonge"];
    case "days":
      return STARTS_WITHIN_DAYS.filter((n) => startsWithin(t, Number(n), now));
    case "countries":
      return regionKeys(t);
    case "registration":
      return closingSoon(t, now) ? ["closing"] : [];
    case "following":
      return isFollowed(d, follows) ? ["true"] : [];
  }
}

/**
 * Whether a tournament passes the search and every facet. `games` is the
 * selected game set (empty = any game); callers that keep games elsewhere can
 * leave it off.
 */
export function matchesDiscovery(
  t: FacetEntry,
  f: DiscoveryFilters,
  follows: string[],
  now: number,
  games: ReadonlySet<string> = NO_GAMES,
): boolean {
  if (!matchesQuery(t, f.query)) return false;
  const d = t.discovery ?? inferFacts(t);
  return DISCOVERY_FACETS.every((facet) =>
    facetPasses(facet, t, d, f, games, follows, now),
  );
}

/**
 * Per-facet option counts. `counts[facet][value]` is how many results picking
 * that value would show given every OTHER facet as currently set, and
 * `counts[facet][""]` is the facet's "Any" — so Overwatch narrows the Region and
 * Platform numbers, while the other games keep the counts they would add.
 * `total` is the result set itself.
 */
export type DiscoveryFacetCounts = Record<DiscoveryFacet, Record<string, number>> & {
  total: number;
};

/**
 * Counts for every facet option in ONE pass over the list. A tournament failing
 * two or more facets can't appear by changing one, so it is skipped; one failing
 * only facet F counts toward F's options alone (changing F could bring it in);
 * one failing nothing counts everywhere. That is the standard disjunctive-facet
 * rule at O(rows × facets), rather than re-filtering the list once per option —
 * the list runs to thousands of rows and this re-runs on every click.
 *
 * - `inView` scopes the pass (the All / Active / Concluded pills).
 * - `groupKey` counts distinct groups instead of rows — the Series tab counts
 *   series, each a set of tournaments.
 * - `exceptGroupsWith` (with `groupKey`) leaves a group out of a number when
 *   any of its rows COUNTED TOWARD THAT NUMBER satisfies it. The Series tab's
 *   Concluded view is "leagues with nothing still running among what matches",
 *   which no per-row test can say: it is every matching league less the ones
 *   with a matching row still running, and this counts exactly that.
 * - `familyOf` maps a game to the family it is listed under, so a family's
 *   number is counted directly (a series running two Call of Duty titles is one
 *   Call of Duty series, not two).
 */
export function discoveryFacetCounts<T extends FacetEntry>(
  items: readonly T[],
  f: DiscoveryFilters,
  games: ReadonlySet<string>,
  follows: string[],
  now: number,
  options: {
    inView?: (t: T) => boolean;
    groupKey?: (t: T) => string;
    exceptGroupsWith?: (t: T) => boolean;
    familyOf?: ReadonlyMap<string, string>;
  } = {},
): DiscoveryFacetCounts {
  const { inView, groupKey, exceptGroupsWith, familyOf } = options;
  const counts = Object.fromEntries(
    DISCOVERY_FACETS.map((facet) => [facet, {}]),
  ) as Record<DiscoveryFacet, Record<string, number>>;
  // Distinct-group mode: a value's number grows only when a new group joins it.
  const seen = groupKey ? new Map<string, Set<string>>() : null;
  // Groups a value has met through an excepting row: they come back out.
  const excepted = groupKey && exceptGroupsWith ? new Map<string, Set<string>>() : null;
  const bump = (bucket: Record<string, number>, id: string, value: string, t: T) => {
    if (seen && groupKey) {
      let groups = seen.get(id);
      if (!groups) seen.set(id, (groups = new Set()));
      const group = groupKey(t);
      if (excepted && exceptGroupsWith) {
        groups.add(group);
        let out = excepted.get(id);
        if (!out) excepted.set(id, (out = new Set()));
        if (exceptGroupsWith(t)) out.add(group);
        // Every excepted group is also a seen one, so the difference is the
        // number of groups with no excepting row. An option left with none is
        // not an option of this view at all.
        const n = groups.size - out.size;
        if (n > 0) bucket[value] = n;
        else delete bucket[value];
        return;
      }
      const before = groups.size;
      groups.add(group);
      if (groups.size === before) return;
    }
    bucket[value] = (bucket[value] ?? 0) + 1;
  };
  const tally = (facet: DiscoveryFacet, t: T, d: DiscoveryMetadata) => {
    bump(counts[facet], `${facet}\u0000`, "", t);
    for (const value of facetValues(facet, t, d, follows, now, familyOf)) {
      bump(counts[facet], `${facet}\u0000${value}`, value, t);
    }
  };
  const total: Record<string, number> = {};

  for (const t of items) {
    if (inView && !inView(t)) continue;
    if (!matchesQuery(t, f.query)) continue;
    const d = t.discovery ?? inferFacts(t);
    let failed: DiscoveryFacet | null = null;
    let failures = 0;
    for (const facet of DISCOVERY_FACETS) {
      if (facetPasses(facet, t, d, f, games, follows, now)) continue;
      failed = facet;
      if (++failures > 1) break;
    }
    if (failures > 1) continue;
    if (failed) {
      tally(failed, t, d);
      continue;
    }
    bump(total, "\u0000total", "", t);
    for (const facet of DISCOVERY_FACETS) tally(facet, t, d);
  }
  return { ...counts, total: total[""] ?? 0 };
}

/**
 * Game families: titles of one franchise that the Games filter lists under one
 * expandable entry once three or more of them have tournaments (start.gg lists
 * every Call of Duty as its own game; there are 25). A game belongs to a family
 * when its name is the family name, starts with it plus a space or a colon, or
 * is one of its aliases.
 *
 * Curated entries cover franchises whose titles don't share a "Series: Subtitle"
 * shape (`Call of Duty 4: Modern Warfare`, `Super Smash Bros. Melee`,
 * `Counter-Strike 2`). Smash's aliases are its competitive mods — Project+ and
 * Project M (Brawl), HewDraw Remix (Ultimate), Smash Remix (64) — which start.gg
 * lists as separate games but the scene plays as Smash. Anything else named
 * "Series: Subtitle" falls back to grouping on the part before the colon, so a
 * new franchise groups without an entry here.
 */
export const GAME_FAMILIES: { name: string; aliases?: string[] }[] = [
  { name: "Call of Duty" },
  { name: "Counter-Strike" },
  {
    name: "Super Smash Bros.",
    aliases: ["Project+", "Project M", "HewDraw Remix", "Smash Remix"],
  },
  { name: "Street Fighter" },
  { name: "Tekken" },
  { name: "Mortal Kombat" },
  { name: "Guilty Gear" },
  { name: "Halo" },
];

/** Families with fewer titles than this stay flat in the Games list. */
export const MIN_GAME_FAMILY_SIZE = 3;

/** The family a game is listed under, or null. */
export function gameFamily(game: string): string | null {
  const name = game.trim();
  const lower = name.toLowerCase();
  for (const family of GAME_FAMILIES) {
    const head = family.name.toLowerCase();
    if (
      lower === head ||
      lower.startsWith(`${head} `) ||
      lower.startsWith(`${head}:`) ||
      family.aliases?.some((a) => a.toLowerCase() === lower)
    ) {
      return family.name;
    }
  }
  const colon = name.indexOf(":");
  return colon > 0 ? name.slice(0, colon).trim() || null : null;
}

/** A title as listed inside its family's dropdown: "Call of Duty: Warzone" is
    just "Warzone" under Call of Duty. Only the "Family: Subtitle" form is
    shortened — "Call of Duty 4: Modern Warfare" and "Super Smash Bros. Melee"
    don't read as names once cut. */
export function gameTitleInFamily(family: string, game: string): string {
  if (!game.toLowerCase().startsWith(`${family.toLowerCase()}:`)) return game;
  return game.slice(family.length + 1).trim() || game;
}

/**
 * How many games-facet choices a selection makes, for the Filter badge: a
 * family counts once however many of its titles are picked (choosing Call of
 * Duty is one choice, not 25), any other game once each.
 */
export function gameChoiceCount(
  selected: ReadonlySet<string>,
  groups: readonly { family: string | null; games: string[] }[],
): number {
  let n = selected.size;
  for (const g of groups) {
    if (!g.family) continue;
    const picked = g.games.filter((name) => selected.has(name)).length;
    if (picked > 1) n -= picked - 1;
  }
  return n;
}

/** The counts key a family's own number is kept under, in the `games` facet.
    The NUL keeps it from colliding with a real game name. */
export function gameFamilyKey(family: string): string {
  return `\u0000family:${family}`;
}

export function isGameFamilyKey(key: string): boolean {
  return key.startsWith("\u0000family:");
}

/**
 * Splits a game list into the Games filter's entries: a family of at least
 * `MIN_GAME_FAMILY_SIZE` titles becomes one entry holding them all, every other
 * game is its own entry. A title named exactly like a colon-derived family
 * (`StarCraft II` beside `StarCraft II: Legacy of the Void`) joins it. Entry and
 * member order follow the input's.
 */
export function groupGames(
  games: readonly string[],
): { family: string | null; games: string[] }[] {
  const members = new Map<string, string[]>();
  const familyOf = new Map<string, string>();
  for (const game of games) {
    const family = gameFamily(game);
    if (!family) continue;
    familyOf.set(game, family);
    members.set(family, [...(members.get(family) ?? []), game]);
  }
  for (const game of games) {
    if (!familyOf.has(game) && members.has(game)) {
      familyOf.set(game, game);
      members.set(game, [...members.get(game)!, game]);
    }
  }
  const out: { family: string | null; games: string[] }[] = [];
  const placed = new Set<string>();
  for (const game of games) {
    const family = familyOf.get(game);
    const list = family ? members.get(family)! : null;
    if (family && list && list.length >= MIN_GAME_FAMILY_SIZE) {
      if (placed.has(family)) continue;
      placed.add(family);
      out.push({ family, games: games.filter((g) => list.includes(g)) });
    } else {
      out.push({ family: null, games: [game] });
    }
  }
  return out;
}
export function discoveryScore(
  t: {
    discovery?: DiscoveryMetadata;
    featured: boolean;
    status: string;
    registrationClosesAt?: number | null;
    signUps?: SignUpAnswer | null;
  },
  now: number,
): number {
  return (
    ((t.discovery?.featured ?? t.featured) ? 1000 : 0) +
    (t.discovery?.audience === "collegiate" ? 100 : 0) +
    (t.discovery?.competition === "league" ? 20 : 0) +
    (t.discovery?.seriesId ? 10 : 0) +
    (t.status === "active" ? 5 : 0) +
    (closingSoon(t, now) ? 15 : 0)
  );
}
