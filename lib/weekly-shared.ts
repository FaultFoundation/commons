// The Weekly Roundup (`/weekly/`): the tournaments UPLOADED each week, per game
// (the "come join" post), plus what was already underway. Upcoming-by-start
// lives on the Schedule calendar, so this page is only about what's new. Pure
// and client-safe (the `*-shared` rule): the page
// builds the roundup on the server from `loadTournamentEntries()`, and the
// client component imports only the types, `packGameColumns` and the share
// text and link. scripts/weekly.test.mjs runs the bucketing against fixed dates.
//
// Everything is computed on EASTERN calendar days (ORG_TIME_ZONE), the same
// clock every published date uses: Workers run in UTC, so bucketing on UTC
// would move a Thursday-evening upload into the next week.

import { gameFamily } from "@/lib/discovery-shared";
import { SITE_NAME, isOpenStatus, tournamentListPath } from "@/lib/seo-shared";
import { shortLinkPath } from "@/lib/short-links";
import { ORG_TIME_ZONE, tournamentPagePath } from "@/lib/tournaments-shared";

export const WEEKLY_PATH = "/weekly/";

/** How many weeks the roundup shows, the current one included. */
export const WEEKLY_WEEKS = 5;

/** Weeks run Friday → Thursday (0 = Sunday … 5 = Friday), so a roundup covers
    the weekend ahead. */
const WEEK_STARTS_ON = 5;

/** A game lists every new tournament up to this many. Past it — Smash sees
    ~200 uploads a week even limited to US + online — the card lists the
    `OVERFLOW_LISTED` with the most entrants, biggest first (decided
    2026-12-21: of two hundred locals, the ones people have signed up for are
    the ones worth a line), and links to the rest, so one game can't bury the
    others. */
export const LIST_ALL_UP_TO = 15;
export const OVERFLOW_LISTED = 8;

/** How many list rows a column of game cards holds before the next card starts
    a new column (see `packGameColumns`). */
export const COLUMN_ROWS = 8;

/** A tournament with no end date that's still open counts as running for at
    most this long — the external projection's own fallback (CLAUDE.md,
    "External tournaments"). */
const OPEN_FALLBACK_DAYS = 30;

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// The games the roundup covers
//
// A fixed list rather than "every game listed": the roundup is an editorial
// page about the scenes the Foundation follows, and a long tail of one-off
// games would turn each week into a wall of near-empty cards. Adding a game is
// one entry here (its art lives in public/brand/games/).
// ---------------------------------------------------------------------------

export type RoundupGameDef = {
  key: string;
  /** The card heading, and the name in "+N more … tournaments". */
  name: string;
  logo: string;
  /** The supplied mark is black and needs inverting on the navy surface (the
      same treatment as `.ff-tcard__game-img--black-mark`). */
  invertLogo?: boolean;
  matches: (game: string) => boolean;
  /** A short label for which title of a family a tournament is (Smash). */
  tag?: (game: string) => string | null;
};

const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Smash titles and the competitive mods the scene plays as Smash, as the
    labels players use. Anything unlisted keeps its subtitle after the series
    name ("Super Smash Bros. Something" → "Something"). */
const SMASH_TAGS: Record<string, string> = {
  supersmashbros: "Smash 64",
  supersmashbrosmelee: "Melee",
  supersmashbrosbrawl: "Brawl",
  supersmashbrosforwiiu: "Smash 4",
  supersmashbrosfornintendo3ds: "Smash 4",
  supersmashbrosultimate: "Ultimate",
  project: "Project+",
  projectm: "Project M",
  hewdrawremix: "HDR",
  smashremix: "Remix",
};

function smashTag(game: string): string | null {
  const known = SMASH_TAGS[norm(game)];
  if (known) return known;
  const rest = game.replace(/^super\s+smash\s+bros\.?\s*/i, "").trim();
  return rest || game;
}

export const ROUNDUP_GAMES: RoundupGameDef[] = [
  {
    key: "overwatch",
    name: "Overwatch",
    logo: "/brand/games/overwatch.svg",
    matches: (game) => ["overwatch", "overwatch2"].includes(norm(game)),
  },
  {
    key: "lol",
    name: "League of Legends",
    logo: "/brand/games/league-of-legends.svg",
    matches: (game) => ["leagueoflegends", "lol"].includes(norm(game)),
  },
  {
    key: "rl",
    name: "Rocket League",
    logo: "/brand/games/rocket-league.svg",
    matches: (game) => norm(game) === "rocketleague",
  },
  {
    key: "smash",
    name: "Smash",
    logo: "/brand/games/smash-ultimate.svg",
    invertLogo: true,
    // The discovery filter's family (Melee, Ultimate, Brawl, Project+, HDR…),
    // plus any "Super Smash Bros" spelled without the period.
    matches: (game) =>
      gameFamily(game) === "Super Smash Bros." || norm(game).startsWith("supersmashbros"),
    tag: smashTag,
  },
];

/** "Overwatch, League of Legends, Rocket League and Smash". */
export const ROUNDUP_GAME_NAMES = (() => {
  const names = ROUNDUP_GAMES.map((g) => g.name);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : (names[0] ?? "");
})();

// ---------------------------------------------------------------------------
// The payload the page hands the client — plain, serializable data.
// ---------------------------------------------------------------------------

export type WeeklyTournament = {
  id: string;
  name: string;
  href: string;
  /** "Starts Sat, Dec 19 · Sign-ups close Dec 18 · 12 entrants" */
  meta: string;
  /** Which titles of a family it runs ("Ultimate", "Melee"), biggest event
      first; empty outside a family. */
  tags: string[];
  /** The game and organizer as the provider names them. Not shown: they name
      the tournament in the click the list reports (lib/analytics-shared.ts,
      `tournament_click`), which is how a click is counted for an organizer. */
  game: string | null;
  organizer: string | null;
};

export type WeeklyGame = {
  key: string;
  name: string;
  logo: string;
  invertLogo: boolean;
  /** Every tournament uploaded this week, listed or not. */
  count: number;
  items: WeeklyTournament[];
  /** New tournaments this week that aren't listed (`count - items.length`). */
  more: number;
  moreHref: string;
  /** Already underway when the week began. */
  ongoing: number;
};

export type WeeklyWeek = {
  /** `2026-w50` — the ISO week of the week's Friday; the share-link hash. */
  id: string;
  /** "Dec 11, 2026" — the Friday the week starts on. */
  dateLabel: string;
  /** "Week 50" */
  weekLabel: string;
  /** "Dec 11 – 17", or "Nov 27 – Dec 3" across a month. */
  spanLabel: string;
  /** Tournaments uploaded this week, across the games. */
  total: number;
  ongoingTotal: number;
  games: WeeklyGame[];
};

/** The slice of a tournament list entry the roundup reads. */
export type WeeklyEntry = {
  id: string;
  name: string;
  status: string;
  game?: string | null;
  startsAt: number | null;
  endsAt?: number | null;
  /** When it was uploaded (`TournamentListEntry.addedAt`). Null = unknown,
      which is never new. */
  addedAt?: number | null;
  registrationClosesAt?: number | null;
  entrantCount: number;
  organizer?: string | null;
  /** A start.gg tournament projects one row per game, all sharing this id
      (CLAUDE.md, "External tournaments"); it is how those rows are folded
      back into one tournament within a game card. */
  source?: string | null;
  sourceTournamentId?: string | null;
};

// ---------------------------------------------------------------------------
// Calendar days
//
// A "day" is an integer: days since 1970-01-01 for the Eastern calendar date.
// Comparing whole days avoids offset arithmetic across DST changes entirely.
// ---------------------------------------------------------------------------

let dayParts: Intl.DateTimeFormat | null = null;
function dayFormatter(): Intl.DateTimeFormat {
  if (dayParts) return dayParts;
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  };
  try {
    dayParts = new Intl.DateTimeFormat("en-US", { ...options, timeZone: ORG_TIME_ZONE });
  } catch {
    // A runtime without zone data publishes UTC days, like formatEasternDate.
    dayParts = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  }
  return dayParts;
}

/** The Eastern calendar day a timestamp falls on. Callers pass finite
    timestamps only: Intl throws a RangeError on an invalid date. */
export function easternDay(ms: number): number {
  const parts = dayFormatter().formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS;
}

/** 0 = Sunday … 6 = Saturday. Day 0 (1970-01-01) was a Thursday. */
function weekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

/** The Friday that starts the week `day` falls in. */
export function weekStartDay(day: number): number {
  return day - ((weekday(day) - WEEK_STARTS_ON + 7) % 7);
}

const utcDate = (day: number) => new Date(day * DAY_MS);

/** Labels are drawn from day numbers, so they format in UTC. One formatter per
    option set: `toLocaleDateString` with options builds a new one per call,
    and the roundup formats a few hundred labels per render. */
const LABEL_FORMATS = {
  date: { month: "short", day: "numeric", year: "numeric" },
  monthDay: { month: "short", day: "numeric" },
  day: { day: "numeric" },
  weekdayDate: { weekday: "short", month: "short", day: "numeric" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;
const labelFormatters = new Map<keyof typeof LABEL_FORMATS, Intl.DateTimeFormat>();

function format(day: number, kind: keyof typeof LABEL_FORMATS): string {
  let formatter = labelFormatters.get(kind);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { ...LABEL_FORMATS[kind], timeZone: "UTC" });
    labelFormatters.set(kind, formatter);
  }
  return formatter.format(utcDate(day));
}

/** ISO 8601 week-year and week number of a day (Monday-based weeks, week 1
    holds the year's first Thursday). */
function isoWeek(day: number): { year: number; week: number } {
  const thursday = day - ((weekday(day) + 6) % 7) + 3;
  const year = utcDate(thursday).getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1) / DAY_MS;
  return { year, week: Math.floor((thursday - jan1) / 7) + 1 };
}

/** `2026-w50` for the week starting on `startDay`. */
export function weekId(startDay: number): string {
  const { year, week } = isoWeek(startDay);
  return `${year}-w${String(week).padStart(2, "0")}`;
}

function spanLabel(startDay: number): string {
  const endDay = startDay + 6;
  const start = format(startDay, "monthDay");
  const sameMonth = utcDate(startDay).getUTCMonth() === utcDate(endDay).getUTCMonth();
  const end = sameMonth ? format(endDay, "day") : format(endDay, "monthDay");
  return `${start} – ${end}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Starts Sat, Dec 19 · Sign-ups close Dec 18 · 12 entrants". The sign-up
    deadline only when the provider gave one and it isn't simply the start day;
    entrants only once there are some. */
function metaLine(t: Dated): string {
  const parts = [`Starts ${format(t.startDay, "weekdayDate")}`];
  const closes = finite(t.registrationClosesAt);
  if (closes != null) {
    const closeDay = easternDay(closes);
    if (closeDay !== t.startDay) parts.push(`Sign-ups close ${format(closeDay, "monthDay")}`);
  }
  if (t.entrantCount > 0) parts.push(plural(t.entrantCount, "entrant", "entrants"));
  return parts.join(" · ");
}

// ---------------------------------------------------------------------------
// The roundup
// ---------------------------------------------------------------------------

type Dated = WeeklyEntry & {
  startsAt: number;
  startDay: number;
  endDay: number;
  /** The upload day, when it counts as an upload at all (see `uploadDay`). */
  addedDay: number | null;
};

/** One tournament within one game card: its per-game rows folded together
    (a start.gg major running Ultimate and Melee is one Smash tournament). The
    biggest row stands for it: its name, link, date and entrant count. */
type Folded = { lead: Dated; rows: Dated[] };

/** Soonest start first — what a "come join" reader acts on. */
const soonestFirst = (a: Folded, b: Folded) =>
  a.lead.startsAt - b.lead.startsAt ||
  b.lead.entrantCount - a.lead.entrantCount ||
  a.lead.name.localeCompare(b.lead.name);

/** Most entrants first, for choosing what a card past the cap lists. Fresh
    uploads often have none yet; among equals the soonest start leads, so a
    week where nobody has signed up anywhere reads as it always did. */
const biggestFirst = (a: Folded, b: Folded) =>
  b.lead.entrantCount - a.lead.entrantCount || soonestFirst(a, b);

/** Rows that are one tournament share `${source}:${sourceTournamentId}`;
    anything without one (an internal tournament) is its own. */
function fold(rows: readonly Dated[]): Folded[] {
  const groups = new Map<string, Dated[]>();
  for (const row of rows) {
    const key =
      row.source && row.sourceTournamentId
        ? `${row.source}:${row.sourceTournamentId}`
        : `id:${row.id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map((group) => {
    const sorted = [...group].sort(
      (a, b) => b.entrantCount - a.entrantCount || a.startsAt - b.startsAt,
    );
    return { lead: sorted[0], rows: sorted };
  });
}

/** A folded tournament's family titles, biggest event first, each once. */
function titleTags(def: RoundupGameDef, rows: readonly Dated[]): string[] {
  if (!def.tag) return [];
  const tags = rows.map((t) => (t.game ? def.tag!(t.game) : null));
  return [...new Set(tags.filter((tag): tag is string => Boolean(tag)))];
}

/** A finite timestamp, or null. The projection can be reloaded by tools that
    leave a numeric column holding text (CLAUDE.md, `toNum`), which reaches the
    list as NaN; one such row must not take the page down. */
const finite = (ms: number | null | undefined): number | null =>
  typeof ms === "number" && Number.isFinite(ms) ? ms : null;

/**
 * The Eastern day a tournament was uploaded, or null when it isn't an upload
 * the roundup can call new: no upload date (a row that predates the scraper's
 * upload-date columns — genuinely unknown), or one that had already started
 * when it was added (history the scraper backfilled, or an event it first
 * met after its start). Only something that was upcoming when posted is "new".
 */
function uploadDay(addedAt: number | null, startsAt: number): number | null {
  if (addedAt == null || startsAt < addedAt) return null;
  return easternDay(addedAt);
}

/** A month of slack around the window's edges for the cheap millisecond
    pre-filter: Eastern days and the 30-day open fallback both fit inside it. */
const PREFILTER_SLACK_MS = (OPEN_FALLBACK_DAYS + 2) * DAY_MS;

/**
 * The last `WEEKLY_WEEKS` weeks, newest first, from the unified tournament
 * list (pass it through `withoutDiscordSourced` first, like every public
 * surface).
 *
 * - **New** this week: UPLOADED on one of the week's seven Eastern days
 *   (`addedAt`: the provider's creation date, else the scraper's first
 *   sighting, else — internal — the tournament's own creation), and upcoming
 *   when it was (`uploadDay`). Each card is that week's uploads, so last week's
 *   card is what last week's post covered and nothing uploaded earlier is ever
 *   new now. Tournaments with no valid start date are left out, and so are
 *   cancelled ones (internal ones, and external ones whose every event the
 *   provider called off — `deriveStatus`).
 * - **Ongoing**: started before the week did and was still running when it
 *   began. A missing end date reads as "still running, up to
 *   `OPEN_FALLBACK_DAYS`" for an open tournament and "a one-day event" for a
 *   finished one, so stale rows can't pile up as ongoing forever.
 * - Within a game, a tournament is counted and listed once however many of
 *   that game's titles it runs. A tournament running two of the roundup's games
 *   counts once in each, since it is new in both scenes.
 */
export function buildWeeklyRoundup(
  entries: readonly WeeklyEntry[],
  now: number,
  weeks: number = WEEKLY_WEEKS,
): WeeklyWeek[] {
  const today = easternDay(now);
  const current = weekStartDay(today);
  const starts = Array.from({ length: weeks }, (_, i) => current - i * 7);
  const oldest = starts[starts.length - 1] ?? current;
  // Eastern midnight is never more than a day off UTC midnight, so these
  // bounds (with slack) only skip rows that are certainly outside the window,
  // before paying for an Intl day lookup on each of the list's entries.
  const earliestMs = oldest * DAY_MS - PREFILTER_SLACK_MS;
  const latestMs = (current + 8) * DAY_MS;
  const inWindow = (ms: number | null) => ms != null && ms >= earliestMs && ms <= latestMs;

  const gameDefs = new Map<string, RoundupGameDef | null>();
  const defFor = (game: string) => {
    if (!gameDefs.has(game)) gameDefs.set(game, ROUNDUP_GAMES.find((g) => g.matches(game)) ?? null);
    return gameDefs.get(game)!;
  };

  // Every roundup-game tournament that could matter to any of these weeks:
  // uploaded inside the window, or possibly still running at the start of the
  // oldest week.
  const byGame = new Map<string, Dated[]>(ROUNDUP_GAMES.map((g) => [g.key, []]));
  for (const t of entries) {
    const startsAt = finite(t.startsAt);
    if (startsAt == null || !t.game || t.status === "cancelled") continue;
    const endsAt = finite(t.endsAt);
    const addedAt = finite(t.addedAt);
    const mayBeRunning =
      startsAt <= latestMs && Math.max(startsAt, endsAt ?? 0) + PREFILTER_SLACK_MS >= earliestMs;
    if (!inWindow(addedAt) && !mayBeRunning) continue;
    const def = defFor(t.game);
    if (!def) continue;
    const startDay = easternDay(startsAt);
    const endDay =
      endsAt != null
        ? easternDay(endsAt)
        : isOpenStatus(t.status)
          ? Math.min(today, startDay + OPEN_FALLBACK_DAYS)
          : startDay;
    const addedDay = uploadDay(addedAt, startsAt);
    const uploadedInWindow = addedDay != null && addedDay >= oldest && addedDay < current + 7;
    const runningInWindow = startDay < current + 7 && endDay >= oldest;
    if (!uploadedInWindow && !runningInWindow) continue;
    byGame.get(def.key)!.push({ ...t, startsAt, endsAt, addedAt, startDay, endDay, addedDay });
  }

  return starts.map((start) => {
    const games: WeeklyGame[] = ROUNDUP_GAMES.map((def) => {
      const pool = byGame.get(def.key)!;
      const fresh = fold(
        pool.filter((t) => t.addedDay != null && t.addedDay >= start && t.addedDay < start + 7),
      ).sort(soonestFirst);
      // A tournament is ongoing if any of its rows was; fold first so one with
      // two titles running counts once.
      const ongoing = fold(pool.filter((t) => t.startDay < start && t.endDay >= start)).length;
      const listed =
        fresh.length > LIST_ALL_UP_TO
          ? fresh.slice().sort(biggestFirst).slice(0, OVERFLOW_LISTED)
          : fresh;
      // "+N more" can only land on a filtered list when it's one game; a
      // family (Smash's several titles) has no single `?game=` to name.
      const names = new Set(fresh.flatMap((f) => f.rows.map((t) => t.game)));
      const onlyGame = names.size === 1 ? [...names][0] : null;
      return {
        key: def.key,
        name: def.name,
        logo: def.logo,
        invertLogo: Boolean(def.invertLogo),
        count: fresh.length,
        items: listed.map(({ lead, rows }) => ({
          id: lead.id,
          name: lead.name,
          href: tournamentPagePath(lead.id, lead.name, lead.game),
          meta: metaLine(lead),
          tags: titleTags(def, rows),
          game: lead.game ?? null,
          organizer: lead.organizer?.trim() || null,
        })),
        more: fresh.length - listed.length,
        moreHref: onlyGame ? tournamentListPath({ game: onlyGame }) : "/tournaments/",
        ongoing,
      };
    });
    return {
      id: weekId(start),
      dateLabel: format(start, "date"),
      weekLabel: `Week ${isoWeek(start).week}`,
      spanLabel: spanLabel(start),
      total: games.reduce((sum, g) => sum + g.count, 0),
      ongoingTotal: games.reduce((sum, g) => sum + g.ongoing, 0),
      games,
    };
  });
}

/**
 * Lays a week's game cards out in columns: shortest cards first, stacked into
 * one column while their list rows fit, so a one-line League card sits under a
 * one-line Overwatch card instead of leaving a tall gap beside Smash. A column
 * holds at most `maxRows`, and never more than the tallest card: in a quiet
 * week of one-line cards, stacking all four would leave one full-width column
 * with the rest of the grid empty. Card order is stable within equal heights.
 * An empty card counts as one row (its "No new … tournaments" line).
 */
export function packGameColumns<T extends { items: readonly unknown[] }>(
  games: readonly T[],
  maxRows: number = COLUMN_ROWS,
): T[][] {
  const sorted = games
    .map((game, index) => ({ game, index, rows: Math.max(1, game.items.length) }))
    .sort((a, b) => a.rows - b.rows || a.index - b.index);
  const capacity = Math.min(maxRows, Math.max(1, ...sorted.map((s) => s.rows)));
  const columns: { games: T[]; rows: number }[] = [];
  for (const { game, rows } of sorted) {
    const last = columns[columns.length - 1];
    if (last && last.rows + rows <= capacity) {
      last.games.push(game);
      last.rows += rows;
    } else {
      columns.push({ games: [game], rows });
    }
  }
  return columns.map((column) => column.games);
}

// ---------------------------------------------------------------------------
// Copy: share text and page metadata
// ---------------------------------------------------------------------------

export function weeklyShareTitle(week: Pick<WeeklyWeek, "dateLabel">): string {
  return `Weekly Tournament Roundup: Week of ${week.dateLabel}`;
}

/** The share sheet's text and the copied message, in the same voice as
    `tournamentShareText`. */
export function weeklyShareText(week: Pick<WeeklyWeek, "dateLabel" | "total">): string {
  return `${plural(week.total, "new tournament", "new tournaments")} added the week of ${week.dateLabel}. See the roundup at The Fault Foundation 🎮`;
}

/** The campaign every tagged link to the roundup names: the Share button's
    here, and the ones written into each week's posts (docs/dashboard-guide.md,
    "Linking to the roundup"). One name, so Analytics reads them as one
    campaign split by source. */
export const WEEKLY_CAMPAIGN = "weekly-roundup";

/**
 * The link a week's Share button hands out: a short link (lib/short-links.ts),
 * `/go/share/2026-w50`, which middleware redirects to this week of the roundup
 * tagged as a shared link (lib/analytics-shared.ts files `utm_source=share`
 * under its own channel). The tag is how a click on it is counted: a link
 * pasted into Discord or a group chat arrives with no referrer, so without it
 * the visit would be indistinguishable from a typed address. It rides in the
 * path because a link with `utm_` parameters in it is what link-cleaning bots
 * cut down, and a visitor forwards the link as it was handed to them.
 */
export function weeklyShareUrl(origin: string, weekId: string): string {
  return `${origin}${shortLinkPath("share", weekId)}`;
}

export const WEEKLY_TITLE = `${SITE_NAME} | Weekly Tournament Roundup`;

/** Built only from counts and dates, like every public description. */
export function weeklyDescription(latest: WeeklyWeek | undefined): string {
  if (!latest || latest.total === 0) return `New ${ROUNDUP_GAME_NAMES} tournaments, week by week.`;
  return (
    `${plural(latest.total, `new ${ROUNDUP_GAME_NAMES} tournament`, `new ${ROUNDUP_GAME_NAMES} tournaments`)} ` +
    `uploaded the week of ${latest.dateLabel}, plus ${latest.ongoingTotal} already underway.`
  );
}
