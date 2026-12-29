// Tournament format/status/lifecycle constants, shared by server code and
// client components. Must stay free of server-only imports (db, cloudflare
// context) — the server counterparts are lib/tournaments.ts (D1) and
// lib/challonge.ts (the Challonge v2.1 API).
//
// Challonge is the bracket engine, so the values here that describe a bracket
// (formats, match/side labels) are *our* names for what Challonge reports; the
// mapping to Challonge's own strings lives in CHALLONGE_TYPE / matchStatus etc.

// Pure and import-free itself, so this file stays safe for the client and
// for the middleware bundle (lib/short-links.ts imports it).
import { outboundLink } from "@/lib/outbound-links";

/** The scraper's value for a fact a provider shows on its website and does
    not return through its API (its model.ts, `SITE_ONLY`): today a FACEIT
    championship's entry requirement and its forfeits. It means "look on the
    provider's page", never "none": a page shows a "Check on FACEIT" link for
    it, and must not print an unknown as "free" or as "no forfeits". */
export const SITE_ONLY = "site only";

/** Whether a stored entry fee of 0 from this platform says nothing. It does
    on both platforms that store one, so a 0 is never read as "Free":
    - LeagueOS answers a team fee of 0 for every season: on 2026-12-27 all 360
      of its tournaments stored with a fee held 0 and none held an amount,
      leagues reported to charge (NECC, College CoD) among them.
    - start.gg's 0 is what an organizer who collects at the door leaves in
      place: of 180 zero-fee start.gg tournaments read by hand that day, 22%
      stated a real charge in their description and 18% said free.
    A 0 is "not stated", like a fee that was never stored, and the page shows
    "Cost not listed" for it. An amount above 0 is still an amount. FACEIT
    stores no fee at all. */
export function zeroFeeUnstated(source: string | null | undefined): boolean {
  return source === "leagueos" || source === "startgg";
}

// ---------------------------------------------------------------------------
// Formats — our id <-> Challonge `tournament_type`
// ---------------------------------------------------------------------------

export const TOURNAMENT_FORMATS = [
  "single_elim",
  "double_elim",
  "round_robin",
  "swiss",
] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];

export const TOURNAMENT_FORMAT_LABELS: Record<TournamentFormat, string> = {
  single_elim: "Single Elimination",
  double_elim: "Double Elimination",
  round_robin: "Round Robin",
  swiss: "Swiss",
};

/** Our format id -> the string Challonge's `tournament_type` expects. */
export const CHALLONGE_TYPE: Record<TournamentFormat, string> = {
  single_elim: "single elimination",
  double_elim: "double elimination",
  round_robin: "round robin",
  swiss: "swiss",
};

/** Challonge `tournament_type` -> our format id (case/space tolerant). */
export function fromChallongeType(raw: string | null | undefined): TournamentFormat {
  const normalized = (raw ?? "").toLowerCase().replace(/[\s_]+/g, " ").trim();
  switch (normalized) {
    case "double elimination":
      return "double_elim";
    case "round robin":
      return "round_robin";
    case "swiss":
      return "swiss";
    default:
      return "single_elim";
  }
}

export function isTournamentFormat(value: unknown): value is TournamentFormat {
  return (
    typeof value === "string" &&
    (TOURNAMENT_FORMATS as readonly string[]).includes(value)
  );
}

// ---------------------------------------------------------------------------
// Statuses — our lifecycle (richer than Challonge's pending/underway/complete)
// ---------------------------------------------------------------------------

export const TOURNAMENT_STATUSES = [
  "draft",
  "registration",
  "seeding",
  "active",
  "completed",
  "cancelled",
] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

export const TOURNAMENT_STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: "Draft",
  registration: "Registration Open",
  seeding: "Seeding",
  active: "Active",
  // "Concluded" is the one shared word for a finished tournament — the card
  // status pill, the list filter, and anywhere else this label surfaces.
  completed: "Concluded",
  cancelled: "Cancelled",
};

export function isTournamentStatus(value: unknown): value is TournamentStatus {
  return (
    typeof value === "string" &&
    (TOURNAMENT_STATUSES as readonly string[]).includes(value)
  );
}

// ---------------------------------------------------------------------------
// Tournament-list display preference
// ---------------------------------------------------------------------------

export const TOURNAMENT_LAYOUTS = ["modern", "compact"] as const;
export type TournamentLayout = (typeof TOURNAMENT_LAYOUTS)[number];
export const TOURNAMENT_LAYOUT_DEFAULT: TournamentLayout = "modern";
export const TOURNAMENT_LAYOUT_COOKIE = "ff-tournaments-layout";
export const TOURNAMENT_LAYOUT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function asTournamentLayout(
  value: string | null | undefined,
): TournamentLayout {
  return TOURNAMENT_LAYOUTS.includes(value as TournamentLayout)
    ? (value as TournamentLayout)
    : TOURNAMENT_LAYOUT_DEFAULT;
}

// ---------------------------------------------------------------------------
// Match statuses — normalized from Challonge's match `state`
// (open | pending | complete). Rendered by the bracket view.
// ---------------------------------------------------------------------------

export const MATCH_STATUSES = ["pending", "open", "complete"] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const MATCH_STATUS_LABELS: Record<MatchStatus, string> = {
  pending: "Pending",
  open: "Ready",
  complete: "Final",
};

// ---------------------------------------------------------------------------
// Bracket sides — derived from Challonge's signed round (round < 0 = losers).
// ---------------------------------------------------------------------------

export const BRACKET_SIDES = ["W", "L", "group"] as const;
export type BracketSide = (typeof BRACKET_SIDES)[number];

export const BRACKET_SIDE_LABELS: Record<BracketSide, string> = {
  W: "Winners",
  L: "Losers",
  group: "Group Stage",
};

// ---------------------------------------------------------------------------
// Caps and field limits
// ---------------------------------------------------------------------------

/** Challonge's own per-tournament ceiling. */
export const MAX_PARTICIPANTS = 256;
export const SWISS_ROUNDS_MIN = 3;
export const SWISS_ROUNDS_MAX = 9;
export const TOURNAMENT_NAME_MAX = 120;
export const TOURNAMENT_SLUG_MAX = 80;
export const RULES_URL_MAX = 500;

// ---------------------------------------------------------------------------
// Identity and URLs
//
// A tournament's id IS its public identifier: a random 6-digit number, used
// unchanged in the admin URL and the public URL. There is no separate slug
// column and no slug to choose — the name segment of a public URL is derived
// from the name and is purely cosmetic, so renaming a tournament can never
// orphan a link.
// ---------------------------------------------------------------------------

/** 100000–999999. Six digits keeps the id short enough to read out loud. */
export const TOURNAMENT_ID_MIN = 100_000;
export const TOURNAMENT_ID_MAX = 999_999;

const TOURNAMENT_ID_RE = /^[1-9][0-9]{5}$/;

export function isTournamentId(value: unknown): value is string {
  return typeof value === "string" && TOURNAMENT_ID_RE.test(value);
}

/**
 * The cosmetic name segment of a public URL. Unlike a stored slug this never
 * has to be unique and never has to round-trip: lookup is by id alone, so this
 * only has to be stable for a given name and safe in a path.
 */
export function slugifyName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, TOURNAMENT_SLUG_MAX)
    .replace(/-$/, "");
  return slug || "tournament";
}

/** Canonical public path — just the id, no cosmetic name slug (kept short and
    rename-proof). The single builder — never interpolate `/t/` by hand. The
    optional `name` arg is ignored; it stays for call-site compatibility. */
export function tournamentPath(id: string, _name?: string): string {
  return `/t/${id}/`;
}

// ---------------------------------------------------------------------------
// The portal tournament page: /tournaments/<name>-<game>-<id>/
//
// An external id is `source:rest` (`startgg:956899:g44087`, `faceit:<uuid>`,
// `leagueos:<a>:<b>`). In a path its colons used to be percent-encoded
// (`/tournaments/startgg%3A956899%3Ag44087/`) — opaque in search results, and
// rejected by Better Auth's relative-callbackURL check. The readable form swaps
// each colon for `_` and puts a cosmetic name+game slug in front:
//
//   /tournaments/winter-clash-2026-overwatch-startgg_956899_g44087/
//
// That is reversible because no external id contains `_` (checked against
// every production row) and `slugifyName` never emits one: the FIRST `_` sits
// right after the source name, and the last `-` before it is where the slug
// ends. As with `/t/<id>/`, lookup is by id alone — the slug is never checked,
// so a rename or a re-scraped name can't orphan a link; the page's canonical
// tag names the current slug. Old encoded URLs 308 to the id-only form in
// middleware.ts (`legacyTournamentPath`).
// ---------------------------------------------------------------------------

/** Room for the name+game slug, so a long tournament name can't produce a
    path nobody can read in a results page. */
const PAGE_SLUG_MAX = 60;

/** Cut a slug at a word boundary at or under `max`. */
function trimSlug(slug: string, max: number): string {
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max + 1);
  const at = cut.lastIndexOf("-");
  return (at > 0 ? cut.slice(0, at) : slug.slice(0, max)).replace(/-+$/, "");
}

/** `startgg:956899:g44087` → `startgg_956899_g44087`; null for an id that
    doesn't have the `source:rest` shape (internal ids, anything unexpected),
    which keeps the old percent-encoded form rather than guessing. */
function externalIdSegment(id: string): string | null {
  return /^[a-z]+:[A-Za-z0-9:-]+$/.test(id) ? id.replace(/:/g, "_") : null;
}

/** "Winter Clash 2026" + "Overwatch" → `winter-clash-2026-overwatch`. The game
    is left off when the name already says it ("ECG Summerfest - Overwatch"). */
function tournamentPageSlug(name?: string | null, game?: string | null): string {
  const gameSlug = game ? slugifyName(game) : "";
  const nameSlug = name ? slugifyName(name) : "";
  if (!gameSlug || `-${nameSlug}-`.includes(`-${gameSlug}-`)) {
    return trimSlug(nameSlug, PAGE_SLUG_MAX);
  }
  const room = PAGE_SLUG_MAX - gameSlug.length - 1;
  const head = room > 0 ? trimSlug(nameSlug, room) : "";
  return head ? `${head}-${gameSlug}` : trimSlug(gameSlug, PAGE_SLUG_MAX);
}

/**
 * The in-portal tournament page for any id. Pass the name and game whenever
 * they're at hand: without them an external page gets the bare id form
 * (`/tournaments/startgg_956899_g44087/`), which works but isn't canonical.
 * Internal 6-digit ids are unchanged (`/tournaments/123456/`).
 */
export function tournamentPagePath(
  id: string,
  name?: string | null,
  game?: string | null,
): string {
  const segment = externalIdSegment(id);
  if (!segment) return `/tournaments/${encodeURIComponent(id)}/`;
  const slug = tournamentPageSlug(name, game);
  return `/tournaments/${slug ? `${slug}-` : ""}${segment}/`;
}

/**
 * The `[id]` param of a tournament page's path: the one segment after
 * `/tournaments/`, with or without the trailing slash (a dotted path skips
 * middleware's slash redirect). Null for anything else: the list itself, the
 * series pages under `/tournaments/discovery/`, a deeper path, or a path that
 * isn't under `/tournaments/` at all. Not decoded; `tournamentIdFromParam`
 * does that.
 */
export function tournamentParamFromPath(pathname: string | null | undefined): string | null {
  if (typeof pathname !== "string") return null;
  const match = /^\/tournaments\/([^/]+)\/?$/.exec(pathname);
  if (!match || match[1] === "discovery") return null;
  return match[1];
}

/**
 * The tournament id a `/tournaments/[id]` route param names. Accepts all three
 * forms: an internal 6-digit id, the readable `<slug>-<source>_<rest>` form,
 * and a raw (or still percent-encoded) `source:rest` id from before slugs. The
 * page and its `generateMetadata` both call this, so the React-`cache`d
 * tournament reads they share are keyed identically.
 */
export function tournamentIdFromParam(param: string): string {
  let value = param;
  try {
    value = decodeURIComponent(param);
  } catch {
    // A malformed escape: look it up as written, which 404s cleanly.
  }
  // The regex, not isTournamentId: that guard narrows a string to `never`.
  if (TOURNAMENT_ID_RE.test(value) || value.includes(":")) return value;
  const underscore = value.indexOf("_");
  if (underscore < 0) return value;
  const start = value.lastIndexOf("-", underscore) + 1;
  return value.slice(start).replace(/_/g, ":");
}

/**
 * Where an old percent-encoded tournament URL should go: the id-only readable
 * form, or null when `pathname` isn't one. Middleware can't read D1, so it
 * can't add the name slug; the page it lands on carries the canonical tag that
 * does. Series pages (`/tournaments/discovery/…`) are deliberately not touched.
 */
export function legacyTournamentPath(pathname: string): string | null {
  const match = /^\/tournaments\/([^/]+)\/?$/.exec(pathname);
  if (!match || match[1] === "discovery") return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!id.includes(":")) return null;
  const segment = externalIdSegment(id);
  return segment ? `/tournaments/${segment}/` : null;
}

/**
 * Where an old series-framed tournament URL should go
 * (`/tournaments/discovery/<series>/<tournament>/`): the tournament's own
 * page, or null when `pathname` isn't one. Until December 2026 a series page
 * showed a tournament inside itself at that address; a league page now lists
 * its tournaments and each opens its own page, so the old address is the
 * tournament's. The league page itself (`/tournaments/discovery/<series>/`)
 * is not touched.
 */
export function legacySeriesTournamentPath(pathname: string): string | null {
  const match = /^\/tournaments\/discovery\/[^/]+\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return tournamentPagePath(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

/**
 * The URL search engines should index for a tournament: an internal
 * (Challonge-backed) one is canonical at its short public bracket `/t/<id>/`,
 * an external one at its readable portal page. The `/tournaments/[id]`
 * canonical tag and the sitemap both come from here, so they can never
 * disagree — which is why both pass the name and game.
 */
export function canonicalTournamentPath(
  id: string,
  name?: string | null,
  game?: string | null,
): string {
  return isTournamentId(id) ? tournamentPath(id) : tournamentPagePath(id, name, game);
}

/** The org's clock: dates shown or published without a time are Eastern days. */
export const ORG_TIME_ZONE = "America/New_York";

/**
 * "Sep 4, 2026" as an Eastern calendar day. Workers run in UTC, so an evening
 * start would otherwise be published as the next day. Falls back to UTC if the
 * runtime lacks the zone data.
 */
export function formatEasternDate(date: Date): string {
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
  };
  try {
    return date.toLocaleDateString("en-US", { ...options, timeZone: ORG_TIME_ZONE });
  } catch {
    return date.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
  }
}

/** The default share text. Used both as the prefilled compose text on the
    platforms that allow one (X, Bluesky) AND as the link-preview (Open Graph)
    description — Facebook and LinkedIn ignore prefilled text entirely and only
    read the preview, so this is the only way the message reaches them. */
export function tournamentShareText(name: string): string {
  return `The bracket for ${name} is live! Follow along at The Fault Foundation 🎮`;
}

// ---------------------------------------------------------------------------
// Lifecycle: which states allow which operations
// ---------------------------------------------------------------------------

export function acceptsEntries(status: TournamentStatus): boolean {
  return status === "registration";
}

/** Draft tournaments are staff-only; everything else is publicly viewable. */
export function isPublic(status: TournamentStatus): boolean {
  return status !== "draft";
}

export function isRosterLocked(
  status: TournamentStatus,
  rosterLockAt: number | null,
): boolean {
  if (status === "seeding" || status === "active" || status === "completed") {
    return true;
  }
  if (rosterLockAt && Date.now() >= rosterLockAt) return true;
  return false;
}

export function isRegistrationOpen(
  status: TournamentStatus,
  registrationOpensAt: number | null,
  registrationClosesAt: number | null,
): boolean {
  if (status !== "registration") return false;
  const now = Date.now();
  if (registrationOpensAt && now < registrationOpensAt) return false;
  if (registrationClosesAt && now >= registrationClosesAt) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Validators (truncate-and-normalize style, matching lib/teams.ts)
// ---------------------------------------------------------------------------

export function cleanTournamentName(raw: string): string | undefined {
  const trimmed = raw.trim().slice(0, TOURNAMENT_NAME_MAX);
  return trimmed.length >= 2 ? trimmed : undefined;
}

export function cleanRulesUrl(raw: string): string | null {
  const url = raw.trim().slice(0, RULES_URL_MAX);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    // https, and an address the Commons would render (lib/outbound-links.ts:
    // not a blocked site, no sign-in or port in it). A rules link that would
    // not be rendered is refused when it is saved, so staff are told instead
    // of finding the button missing.
    return parsed.protocol === "https:" && outboundLink(url) ? parsed.href : null;
  } catch {
    return null;
  }
}

export function clampMaxParticipants(n: number): number {
  return Math.max(2, Math.min(MAX_PARTICIPANTS, Math.trunc(n)));
}

export function clampBestOf(n: number): number {
  const v = Math.trunc(n);
  if (v < 1 || v > 9 || v % 2 === 0) return 3;
  return v;
}

export function clampSwissRounds(n: number): number {
  return Math.max(SWISS_ROUNDS_MIN, Math.min(SWISS_ROUNDS_MAX, Math.trunc(n)));
}

// ---------------------------------------------------------------------------
// Bracket snapshot — the PROVIDER-NEUTRAL bracket format.
//
// This is deliberately generic, not Challonge-shaped: BracketView renders it and
// nothing here knows where the data came from. Challonge is mapped into it in
// lib/challonge.ts (`fetchChallongeState`); a future scraper for another site or
// API (FACEIT, start.gg, a manual import) just writes its own mapper to these
// same fields and everything downstream — the bracket, results, connectors —
// works unchanged. So keep the vocabulary standard: `round` (signed; <0 =
// losers), `side` (W/L/group), `player1Id`/`player2Id`/`winnerId`/`loserId`
// (participant ids, teams or solo), `scores` (a set list "3-1,2-3,3-0"), `state`
// (pending/open/complete), `order` (play order), `seed`, `finalRank`. Defined
// here so server and client share one type and can't drift; stays client-safe.
// ---------------------------------------------------------------------------

export type SnapshotParticipant = {
  /** Challonge participant id (as a string). */
  id: string;
  /** Display label — our team name/tag, enriched from D1, falling back to the
      name we registered on Challonge. */
  name: string;
  /** The entrant's small logo/favicon for the bracket, results and podium — our
      team `logoUrl` for internal entrants, joined in during the snapshot build.
      Null when the team has no logo or the label came straight from Challonge.
      (Older cached snapshots predate this field and simply read as null.) */
  logoUrl: string | null;
  seed: number | null;
  /** Final placement once the tournament completes. */
  finalRank: number | null;
  active: boolean;
};

export type SnapshotMatch = {
  /** Challonge match id (as a string). */
  id: string;
  /** Challonge's signed round: negative rounds are the losers bracket. */
  round: number;
  /** Challonge's "A"/"B"/… match label within a round. */
  identifier: string | null;
  side: BracketSide;
  player1Id: string | null;
  player2Id: string | null;
  winnerId: string | null;
  loserId: string | null;
  /** Challonge scores_csv, e.g. "3-1,2-3,3-0". */
  scores: string | null;
  state: MatchStatus;
  /** Challonge's suggested_play_order, for stable sorting. */
  order: number | null;
};

export type SnapshotPayload = {
  tournament: {
    id: string;
    name: string;
    format: TournamentFormat;
    status: TournamentStatus;
    /** Deep link to the live Challonge bracket, when known. */
    challongeUrl: string | null;
  };
  participants: SnapshotParticipant[];
  matches: SnapshotMatch[];
};

/** What the poll route adds on the way out (server-owned cadence). */
export type BracketSnapshot = SnapshotPayload & {
  version: number;
  nextPollMs: number | null;
};

// ---------------------------------------------------------------------------
// Discord-sourced tournaments — Series tab only
// ---------------------------------------------------------------------------

/** The `source` value a Discord-projected tournament carries. */
export const DISCORD_SOURCE = "discord";

/**
 * Discord-sourced tournaments are deliberately kept OFF the general tournament
 * list. They surface only under Experimental → Series (`/series/`), which is
 * also where the "Discord Tournaments" bubble lives, and on a series profile
 * page reached from there — a Discord tournament that belongs to a series is
 * still part of that series.
 *
 * The predicate and the filter live here, next to the rest of the tournament
 * vocabulary, so the surfaces that hide them and the surface that shows them
 * read the same rule. Both are `source`-only, hence the structural parameter:
 * `TournamentListEntry` lives in a client component and importing it here
 * would drag the whole list into every consumer's bundle.
 */
export function isDiscordSourced(t: { source?: string | null }): boolean {
  return t.source === DISCORD_SOURCE;
}

/** General surfaces include LeagueOS but exclude experimental Discord tournaments.
 * Keep this compatibility name so every existing caller shares the same rule. */
export function withoutDiscordSourced<T extends { source?: string | null }>(
  tournaments: T[],
): T[] {
  return tournaments.filter((t) => !isDiscordSourced(t));
}
