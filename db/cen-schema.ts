import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";

// ===========================================================================
// cen-sql — the external-tournaments projection (a SECOND D1 database).
//
// This is deliberately a separate database from website-sql (the member/
// identity core), bound to the Commons Worker read-only as CEN_DB. It holds a
// lean, display-oriented FLATTENING of the scraper's normalized store
// (`cen-news-notifications`, which walks start.gg + FACEIT). The Commons never
// writes it — the scraper (or the one-time import) is the only writer — and
// reads degrade to "no external tournaments" when the binding is absent, so a
// missing/empty cen-sql never breaks the Tournaments tab.
//
// Why a projection and not the full normalized schema: the Commons only needs
// enough to render tournaments in the unified Tournaments tab (list + a
// standings/results view). The rich lineage (organizers, players, entrant
// rosters, poll_runs/entity_changes) stays in the scraper's own store. Keeping
// this thin means the import is simple and the read queries are flat.
//
// Ids are deterministic so a re-import upserts in place rather than duplicating.
// FACEIT/Discord rows are `${source}:${source_id}`; a start.gg tournament runs
// several games as sibling events and projects to one row PER GAME
// (`startgg:${source_id}:g${videogameId}`), all sharing one source_tournament_id
// so the Commons can regroup a tournament's games into one series. There are no
// foreign-key constraints across to
// website-sql — the two databases are joined only in application code (D1 can't
// JOIN across bindings), by external id, exactly like the bot's Sheets↔D1 split.
//
// This file mirrors the columns the Commons READS. The scraper's migrations own
// the live schema, and its 0019 also added things deliberately not declared
// here: enforced links from events to their tournament and from matches and
// standings to their event (ON DELETE CASCADE), unique indexes on
// (tournament_id, source_event_id) and (event_id, source_match_id), and the
// `cen_runs` / `cen_run_errors` history tables, which nothing here reads.
//
// Its 0020 ("page data", December 2026) adds columns to the four tables below
// (venue, online flag, fees, team size, registration and check-in times,
// stream and prize lists, match start and finish, games, seeds) and five
// tables: `ext_organizers`, `ext_leagues`, `ext_league_events`, `ext_people`
// and `ext_participants`. NONE of that is declared here yet, because no page
// reads it yet: add a column to this file in the change that first reads it,
// coerced like every other new column. `ext_people` and `ext_participants`
// hold personal data (names, birthdays, places, connected accounts) collected
// for completeness and shown nowhere: they must never be declared in this
// file or read by the Commons.
// ===========================================================================

/** Compact school-name lookup used by the scraper to replace provider defaults. */
export const schoolFavicons = sqliteTable(
  "school_favicons",
  {
    id: integer("id").primaryKey(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    domain: text("domain").notNull(),
    faviconUrl: text("favicon_url").notNull(),
  },
  (t) => [index("school_favicons_normalized_name_idx").on(t.normalizedName)],
);

/** One external tournament — for start.gg, one row per GAME within a tournament
    (a tournament runs several games as sibling events); for FACEIT, one
    championship (single-game). */
export const extTournaments = sqliteTable(
  "ext_tournaments",
  {
    // Deterministic, so imports upsert. FACEIT: `${source}:${sourceTournamentId}`.
    // start.gg: `${source}:${sourceTournamentId}:g${videogameId}` (per game).
    id: text("id").primaryKey(),
    source: text("source").notNull(), // 'startgg' | 'faceit'
    // The provider tournament id — SHARED across a start.gg tournament's per-game
    // rows, so `${source}:${sourceTournamentId}` regroups them into one series.
    sourceTournamentId: text("source_tournament_id").notNull(),
    name: text("name").notNull(),
    slug: text("slug"),
    // Canonical game name (resolved from the scraper's canonical_games).
    game: text("game"),
    // Epoch ms (the scraper stores 'YYYY.MM.DD HH:MM' UTC; the import parses it).
    startAt: integer("start_at", { mode: "timestamp_ms" }),
    endAt: integer("end_at", { mode: "timestamp_ms" }),
    numAttendees: integer("num_attendees"),
    city: text("city"),
    country: text("country"),
    // Deep link to the tournament on its native site (start.gg / FACEIT).
    url: text("url"),
    // Cover/banner artwork for the branded tile + detail hero (FACEIT
    // cover_image, start.gg banner image); null when the provider ships none.
    bannerUrl: text("banner_url"),
    // Provider-authored blurb. FACEIT: the championship description. start.gg:
    // the concatenated Markdown widgets from the tournament's Details tab (its
    // real "About" — pulled from the internal widget API, since the public API
    // exposes no about field), else the `rules` link.
    description: text("description"),
    // Organizer contact surfaced on the tournament page — start.gg's
    // `primaryContact` (a Discord invite, email, Twitter, or URL) with its
    // `primaryContactType` (`discord`/`email`/`twitter`/…). Null for FACEIT
    // (no contact field) and when the organizer set none.
    contact: text("contact"),
    contactType: text("contact_type"),
    // A "watch" link when the tournament has a live stream — start.gg's first
    // `streams` entry (built from source+channel, e.g. twitch.tv/<name>); FACEIT's
    // `stream.source` when its stream is active. Null when there's no stream.
    streamUrl: text("stream_url"),
    // When registration/check-in closes — start.gg `registrationClosesAt`,
    // FACEIT `subscription_end`. Epoch ms. Null when the provider omits it.
    registrationClosesAt: integer("registration_closes_at", {
      mode: "timestamp_ms",
    }),
    // Prize pool as a display string — FACEIT `total_prizes` ("10,000 FACEIT
    // Points"), start.gg's event `payoutTotal` + currency when cash prizing is
    // enabled (start.gg usually keeps its prize breakdown in the About markdown,
    // so this is often null there). Null when there's no structured prize.
    prizePool: text("prize_pool"),
    // A promo/VOD video link — start.gg's Details-tab VideoWidget (YouTube/Twitch/
    // Drive). Distinct from `stream_url` (a live stream). Null when none.
    videoUrl: text("video_url"),
    // The organizer — start.gg tournament `owner` (its handle, `player.gamerTag`,
    // + a `/user/<slug>` link), FACEIT the championship's organizer (name + FACEIT
    // organizer page). Shown as "Organized by". The provider's own and nothing
    // else (no stand-in from another field or Discord); null only when the
    // provider names none.
    organizer: text("organizer"),
    organizerUrl: text("organizer_url"),
    // Social / external links as a JSON array of `{label,url}` — start.gg
    // tournament `links` (Facebook/Discord), FACEIT the organizer's
    // website/twitter/youtube/twitch/facebook. "[]" / null when none; the reader
    // parses it defensively.
    links: text("links_json"),
    // Extra graphics as a JSON array of `{url,caption}` — start.gg's Details-tab
    // ImageWidgets (schedules, sponsor art). Separate from the hero `banner_url`.
    // "[]" / null when none.
    images: text("images_json"),
    // The full start.gg About-tab layout, JSON `[{columns:[[widget,…],…]}]` — rows
    // preserving the source's 1–3 column split, each widget `{type:"md",content}`
    // / `{type:"img",url,caption,link}` (`url` the picture, `link` where the
    // organizer made it click through to; rows scraped before December 2026
    // have no `link`, and 839 of them hold the link in `url`, which the
    // scraper corrects as it re-reads them) / `{type:"vid",url}`. Lets the branded view
    // mimic start.gg's own layout instead of flattening to one column; the
    // markdown widgets carry inline HTML the renderer folds in. Null for FACEIT
    // and start.gg tournaments with no widget content.
    aboutLayout: text("about_layout"),
    // When this row was last written by the import/scraper.
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
    // Upload dates, for the Weekly Roundup (scraper migration 0018). The
    // scraper owns these; the Commons only reads them.
    // first_seen_at: the scrape time of the row's FIRST write. It is never
    //   updated, and is NULL on rows that predate the column (unknown).
    // source_created_at: the provider's own creation time (start.gg
    //   `createdAt`); NULL for FACEIT/LeagueOS, which have none. Preferred.
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }),
    sourceCreatedAt: integer("source_created_at", { mode: "timestamp_ms" }),
    // Refresh bookkeeping (scraper migration 0019). Scraper-owned, read-only
    // here.
    // refreshed_at: the last COMPLETE read + write of this tournament. A read
    //   cut short (a failed page, a page cap) never moves it, and the upload
    //   sweep's insert-if-new leaves it NULL, as does any row from before the
    //   column.
    // refresh_attempted_at: the last attempt by the scraper's refresh pass or
    //   the on-open refresh, complete or not. It only orders the scraper's
    //   work; the Commons mirrors it and reads nothing from it.
    refreshedAt: integer("refreshed_at", { mode: "timestamp_ms" }),
    refreshAttemptedAt: integer("refresh_attempted_at", {
      mode: "timestamp_ms",
    }),
    // Scraper migration 0020. Scraper-owned, read-only here.
    // entry_requirement: what entering takes beyond signing up, as the
    //   provider names it (a paid pass or membership). A name, never a price.
    // forfeits: how the tournament's forfeits are known; NULL = they come
    //   with its matches (ext_matches.forfeit).
    // Both hold 'site only' where the provider shows the fact on its website
    // and its API does not return it (FACEIT: only its keyed API is read, by
    // the owner's decision). 'site only' is not "free" and not "no forfeits":
    // the page shows a "Check on FACEIT" link, never either of those.
    entryRequirement: text("entry_requirement"),
    forfeits: text("forfeits"),
    // The tournament's rules as the provider's own rules field holds them
    // (start.gg `rules`: markdown, sometimes only an address). Shown in the
    // Rules tab. NULL when the provider gave none.
    rules: text("rules"),
    // Scraper migration 0032: 1 on a row its history pass stored from an
    // organizer's list of owned tournaments, for a tournament that had
    // already ended. Tile data only (no bracket until someone opens the
    // page). Kept OFF the main list, which is sent whole to the browser and
    // cannot hold every tournament every organizer ever ran; shown on the
    // organizer's page.
    listedOnly: integer("listed_only"),
    // Scraper migration 0025: the tournament this game row belongs to
    // (`tournaments.id`, `<source>:<source_tournament_id>`). Read to find the
    // rows of the tournaments an organizer account helps run.
    tournamentId: text("tournament_id"),
    // More of 0020, read for the Details panel. Each is what the provider
    // returned for that exact thing, NULL when it returned nothing.
    // is_online: 1 online, 0 in person, NULL not said.
    // entry_fee: a fee for the whole tournament. NULL is unknown, and a 0 is
    //   read as not stated, never as free (zeroFeeUnstated,
    //   lib/tournaments-shared.ts). (start.gg charges per event:
    //   ext_events.entry_fee.)
    // entrant_cap: the most entrants accepted, never a head count.
    // organizer_id: the account id at the provider; with `source` it is the
    //   key of ext_organizers (the organizer bubble's logo). Only on rows
    //   written since 0020.
    organizerId: text("organizer_id"),
    isOnline: integer("is_online"),
    venueName: text("venue_name"),
    venueAddress: text("venue_address"),
    // The state or province of the venue, as the platform writes it ("MO").
    // start.gg only, and only on rows read since 2026-12-23.
    addrState: text("addr_state"),
    registrationOpensAt: integer("registration_opens_at"),
    checkinStartsAt: integer("checkin_starts_at"),
    entrantCap: integer("entrant_cap"),
    entryFee: real("entry_fee"),
    currency: text("currency"),
  },
  (t) => [
    index("ext_tournaments_start_at_idx").on(t.startAt),
    // Unique per (source, source_tournament_id, GAME): a start.gg tournament runs
    // several games as sibling events, and the scraper projects one row PER GAME
    // (id `startgg:<tournamentId>:g<videogameId>`), all sharing one
    // source_tournament_id so the Commons can regroup them into a series. The
    // game is what keeps those rows distinct here. (Scraper migration 0016.)
    uniqueIndex("ext_tournaments_source_unique").on(
      t.source,
      t.sourceTournamentId,
      t.game,
    ),
  ],
);

/** An event within a tournament (a bracket/phase — e.g. "Overwatch 5v5"). */
export const extEvents = sqliteTable(
  "ext_events",
  {
    id: text("id").primaryKey(), // `${tournamentId}:${sourceEventId}`
    tournamentId: text("tournament_id").notNull(),
    sourceEventId: text("source_event_id").notNull(),
    name: text("name"),
    // Provider-reported state (e.g. start.gg's ACTIVE/COMPLETED); free text.
    state: text("state"),
    numEntrants: integer("num_entrants"),
    phases: text("phases_json"),
    // Scraper migration 0020: a start.gg event's own fee (NULL unknown, 0 read
    // as not stated: zeroFeeUnstated) and how many play a side.
    entryFee: real("entry_fee"),
    teamSizeMin: integer("team_size_min"),
    teamSizeMax: integer("team_size_max"),
    // `[{ placement, amount, percent, unit }]`: the event's payout by place.
    // amount is NULL where the provider gives only the share.
    prizes: text("prizes_json"),
    // The event's own rules (start.gg `rulesMarkdown`), where it has some.
    rules: text("rules"),
    // The rest of what the provider says about the event (scraper migration
    // 0020), as JSON. Read for one key: start.gg's `matchRulesMarkdown`, the
    // rules an organizer writes for the event's matches (game settings, lobby
    // setup), which the Rules tab shows.
    details: text("details_json"),
  },
  (t) => [index("ext_events_tournament_idx").on(t.tournamentId)],
);

/** A provider match/set within an external event, used by /schedule's calendar. */
export const extMatches = sqliteTable(
  "ext_matches",
  {
    id: text("id").primaryKey(), // `${eventId}:${sourceMatchId}`
    eventId: text("event_id").notNull(),
    sourceMatchId: text("source_match_id").notNull(),
    scheduledAt: integer("scheduled_at", { mode: "timestamp_ms" }),
    state: text("state"),
    // Display round name ("Winners Round 1", "Grand Final", "Round 3").
    round: text("round"),
    // Signed round number for bracket column ordering + winners/losers split
    // (start.gg's `round`: +winners/−losers; FACEIT's numeric round). Column
    // position = |roundOrder|.
    roundOrder: integer("round_order"),
    // Bracket position within a round, top-to-bottom (start.gg set identifier);
    // drives column layout and feed-forward connectors. Null when unavailable.
    orderKey: text("order_key"),
    entrant1Id: text("entrant_1_id"),
    entrant2Id: text("entrant_2_id"),
    entrant1Name: text("entrant_1_name"),
    entrant2Name: text("entrant_2_name"),
    entrant1LogoUrl: text("entrant_1_logo_url"),
    entrant2LogoUrl: text("entrant_2_logo_url"),
    entrant1SchoolName: text("entrant_1_school_name"),
    entrant1SchoolDomain: text("entrant_1_school_domain"),
    entrant2SchoolName: text("entrant_2_school_name"),
    entrant2SchoolDomain: text("entrant_2_school_domain"),
    // Per-side score as the provider sent it; null = not played. A negative
    // score is a forfeit/DQ side: start.gg's own DQ value (-1), and what the
    // scraper wrote over a LeagueOS forfeit before `forfeit` existed. Rows
    // written since keep the real map score and say who forfeited in `forfeit`.
    entrant1Score: integer("entrant_1_score"),
    entrant2Score: integer("entrant_2_score"),
    // Winning side: 1 = entrant1, 2 = entrant2, null = undecided.
    winner: integer("winner"),
    // The source match id feeding each slot (the true feed graph, from start.gg
    // prereqId) — the branded bracket draws exact connectors from these. Null
    // for a seeded slot or a provider without feed structure (FACEIT). A slot
    // can be fed by the LOSER of that match (a third-place match, a drop into
    // the losers bracket); `prereqLosers` says which.
    prereq1Id: text("prereq_1_id"),
    prereq2Id: text("prereq_2_id"),
    // The phase this match belongs to (start.gg phaseGroup.phase). A start.gg
    // event can hold SEVERAL independent brackets/phases ("Round 1 Bracket" +
    // "Round 2 Bracket"); without this the branded view mashed them into one
    // jumbled column set. The view groups matches by `phaseId` (ordered by
    // `phaseOrder`, titled `phaseName`) and lays each out as its own bracket.
    // Null for single-phase events and FACEIT (no phases) → renders as one.
    phaseId: text("phase_id"),
    phaseName: text("phase_name"),
    phaseOrder: integer("phase_order"),
    // The phase GROUP (pool) this match belongs to (start.gg phaseGroup) — one
    // level below the phase. A single phase can run SEVERAL independent pool
    // brackets ("A1".."A4"): they share one `phaseId` and identical round names,
    // so without this the branded view stacked all four pools into shared
    // columns and drew connectors crossing between unrelated brackets. The view
    // splits a phase into pools by `phaseGroupId` (labelled `phaseGroupName` —
    // the provider's "A1"; ordered by `phaseGroupOrder`), each its own tabbed
    // sub-bracket. Null for a single-pool phase and FACEIT → the view then infers
    // pools from the feed graph (prereq components), so old rows still split.
    phaseGroupId: text("phase_group_id"),
    phaseGroupName: text("phase_group_name"),
    phaseGroupOrder: integer("phase_group_order"),
    bracketType: text("bracket_type"),
    url: text("url"),
    // Scraper migration 0019, both bitmasks, NULL on rows written before it.
    // forfeit: 1 = side one forfeited, 2 = side two, 3 = both; NULL/0 = none
    //   or unknown.
    // prereq_losers: 1 = slot one is fed by the LOSER of `prereq_1_id`, 2 =
    //   slot two by the loser of `prereq_2_id`; NULL/0 = the winner feeds.
    forfeit: integer("forfeit"),
    prereqLosers: integer("prereq_losers"),
  },
  (t) => [
    index("ext_matches_event_idx").on(t.eventId),
    index("ext_matches_scheduled_at_idx").on(t.scheduledAt),
  ],
);

/** A registered entrant or final placement in an event. */
export const extStandings = sqliteTable(
  "ext_standings",
  {
    id: text("id").primaryKey(), // `${eventId}:${entrantId}`
    eventId: text("event_id").notNull(),
    entrantId: text("entrant_id"),
    entrantName: text("entrant_name").notNull(),
    entrantLogoUrl: text("entrant_logo_url"),
    entrantSchoolName: text("entrant_school_name"),
    entrantSchoolDomain: text("entrant_school_domain"),
    isTeam: integer("is_team", { mode: "boolean" }).notNull().default(true),
    placement: integer("placement"),
    // The entrant's record in this event, as the provider publishes it
    // (scraper migration 0019; LeagueOS stage rosters today). Match wins,
    // losses and draws, then map ("game") wins and losses, then how the
    // record came about. Each NULL when the provider gives none: nothing
    // here is counted from the matches.
    wins: integer("wins"),
    losses: integer("losses"),
    draws: integer("draws"),
    gameWins: integer("game_wins"),
    gameLosses: integer("game_losses"),
    forfeits: integer("forfeits"),
    forfeitWins: integer("forfeit_wins"),
    noShows: integer("no_shows"),
    byes: integer("byes"),
  },
  (t) => [index("ext_standings_event_idx").on(t.eventId)],
);


// Discord ingestion is migrated by cen-news-notifications/migrations/0015; the
// series/held columns by its 0017. These declarations mirror its reader-facing
// state; Commons does not write it.
// --- Organizer profiles (scraper migration 0020) -----------------------------
// Scraper-owned, read-only here, and mirrored only as far as the league page
// reads it (lib/league.ts). What a page may show about an organizer account
// is on `ext_organizers`; the person behind a start.gg account is NOT: the
// table's `person_id` points into `ext_people`, which the Commons never
// declares or reads, so that column is left out of the mirror on purpose.
// (`ext_leagues` and `ext_league_events`, start.gg's own League records, are
// not mirrored: the Commons does not read them. See `tournamentLeague` in
// lib/external-tournaments.ts for why.)

/** One profile per organizer account. `id` is `<source>:<organizer id>`; for
    LeagueOS the organizer account IS the league (`leagueos:<league id>`), so
    this row is a LeagueOS league's own name, art, About text and links. */
export const extOrganizers = sqliteTable("ext_organizers", {
  id: text("id").primaryKey(),
  source: text("source").notNull(),
  sourceOrganizerId: text("source_organizer_id").notNull(),
  name: text("name"),
  // The account's page on the platform.
  url: text("url"),
  logoUrl: text("logo_url"),
  bannerUrl: text("banner_url"),
  description: text("description"),
  // `[{ label, url, handle }]`: a link may have a handle and no address (a
  // LeagueOS league's Discord server is a name, not an invite).
  linksJson: text("links_json"),
  // Scraper migration 0031: our own permanent number for the account, the
  // id in its page's address (/users/<number>/). Null on a cen-sql without
  // the migration (read through a number check: D1 answers a missing column
  // with its name).
  number: integer("number"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// --- Organizers above accounts (scraper migration 0034) ----------------------
// `ext_organizers` is one row per platform ACCOUNT. These are the organizer
// itself and the links around it, mirrored as far as they are read:
//   organizers          one real-world organizer; its id IS the public number
//                       (/users/<number>). `merged_into` names the organizer
//                       it became part of, so its address redirects.
//   organizer_accounts  which organizer an account belongs to (one row per
//                       account).
//   tournament_helpers  an account a platform lists as staff on a tournament
//                       another account created. The creator is NOT here: it
//                       is the tournament's own organizer.
// The scraper's identifier, match and evidence tables are not read by a page
// and so are not declared. Every read degrades: a cen-sql without the
// migration answers as it did before (lib/organizers.ts).
export const organizers = sqliteTable("organizers", {
  id: integer("id").primaryKey(),
  kind: text("kind"),
  primaryAccountId: text("primary_account_id"),
  status: text("status"),
  mergedInto: integer("merged_into"),
});
export const organizerAccounts = sqliteTable("organizer_accounts", {
  accountId: text("account_id").primaryKey(),
  organizerId: integer("organizer_id").notNull(),
});
export const tournamentHelpers = sqliteTable(
  "tournament_helpers",
  {
    id: text("id").primaryKey(),
    tournamentId: text("tournament_id").notNull(),
    organizerId: text("organizer_id").notNull(),
  },
  (t) => [index("tournament_helpers_organizer_idx").on(t.organizerId)],
);

// --- Rulebooks (scraper migration 0033) --------------------------------------
// A platform's rules document that has an id of its own (a LeagueOS rulebook,
// shared by the seasons that point at it), and which tournament rows use it.
// Read for the Rules tab only, outside the detail batch, so a cen-sql without
// the tables costs nothing but the text. Mirrored as far as it is read.
export const extRulebooks = sqliteTable("ext_rulebooks", {
  id: text("id").primaryKey(), // `<source>:<the platform's rulebook id>`
  name: text("name"),
  // Markdown, as the platform holds it.
  body: text("body"),
});
export const extTournamentRulebooks = sqliteTable("ext_tournament_rulebooks", {
  id: text("id").primaryKey(),
  tournamentId: text("tournament_id").notNull(),
  rulebookId: text("rulebook_id").notNull(),
});

// --- Stored leagues (scraper migration 0021) ---------------------------------
// Scraper-owned and read-only here: which tournaments belong to which league,
// series or circuit, decided by the scraper's league pass from scored
// evidence and kept under a permanent id (`lg_…`). The Commons used to rebuild
// its groups from titles on every list build; where these tables hold shown
// leagues it reads them instead (lib/stored-leagues.ts), and where they are
// missing or empty it groups the way it did.
//
// Mirrored only as far as it is read. The scraper also keeps the records each
// league is made of (`league_sources`), who runs it (`league_organizers`), the
// evidence behind every score (`match_evidence`), per-game counts
// (`league_games`) and a circuit's leagues (`circuit_leagues`): none is read
// here, so none is declared.

/** One league, series or circuit. `tag` says which; `status` is `shown`,
    `review` (held for a person), `single` (one tournament: never shown) or
    `hidden`. Only `shown` rows are read. */
export const leagues = sqliteTable("leagues", {
  id: text("id").primaryKey(),
  tag: text("tag").notNull(),
  name: text("name"),
  status: text("status").notNull(),
  mergedInto: text("merged_into"),
});

/** Which league a TOURNAMENT belongs to, keyed like the per-game projection
    rows share it: (`source`, `source_tournament_id`). `flag` is the link's
    standing; only `confirmed` and `corroborated` links are shown. */
export const leagueTournaments = sqliteTable(
  "league_tournaments",
  {
    source: text("source").notNull(),
    sourceTournamentId: text("source_tournament_id").notNull(),
    leagueId: text("league_id"),
    season: text("season"),
    seasonKey: text("season_key"),
    flag: text("flag").notNull(),
  },
  (t) => [primaryKey({ columns: [t.source, t.sourceTournamentId] })],
);

/** Every stored tournament a circuit lists. A stop still belongs to its own
    league (`league_tournaments`); this table never decides that. */
export const circuitStops = sqliteTable(
  "circuit_stops",
  {
    circuitId: text("circuit_id").notNull(),
    source: text("source").notNull(),
    sourceTournamentId: text("source_tournament_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.circuitId, t.source, t.sourceTournamentId] })],
);

/** Other ids a league answers to: a league merged into it, or the id the
    Commons grouped it under before these tables. */
export const leagueAliases = sqliteTable("league_aliases", {
  alias: text("alias").primaryKey(),
  leagueId: text("league_id").notNull(),
});

export const discordEntities = sqliteTable("discord_entities", {
  id: text("id").primaryKey(),
  identityKey: text("identity_key").notNull(),
  tournamentId: text("tournament_id").notNull(),
  sourceChannelId: text("source_channel_id").notNull(),
  dataJson: text("data_json").notNull(),
  fieldTimesJson: text("field_times_json").notNull(),
  lockedAt: integer("locked_at"),
  lastMessageId: text("last_message_id").notNull(),
  // 0017: organizer|year series spine, the program-vs-competition flag, and the
  // first-published timestamp (null while held below the publish bar).
  seriesKey: text("series_key"),
  isLeague: integer("is_league", { mode: "boolean" }).notNull().default(false),
  publishedAt: integer("published_at"),
  updatedAt: integer("updated_at").notNull(),
});
export const discordMessages = sqliteTable("discord_messages", {
  id: text("id").primaryKey(), channelId: text("channel_id").notNull(),
  sourceChannelId: text("source_channel_id").notNull(), sourceMessageId: text("source_message_id").notNull(),
  sourceGuildId: text("source_guild_id"), forwardedBy: text("forwarded_by").notNull(),
  postedAt: integer("posted_at").notNull(), capturedAt: integer("captured_at").notNull(),
  payloadJson: text("payload_json").notNull(), captureHash: text("capture_hash"), duplicateOf: text("duplicate_of"),
  documentText: text("document_text"), status: text("status").notNull(), attempts: integer("attempts").notNull(),
  leaseUntil: integer("lease_until").notNull(), error: text("error"), extractionJson: text("extraction_json"),
  targetOverride: text("target_override"), updatedAt: integer("updated_at").notNull(),
});
