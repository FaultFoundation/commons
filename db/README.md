# website-sql

The Fault Foundation — application database (Cloudflare **D1 / SQLite**).

A single relational database behind the Next.js site: accounts and two-factor
enrollment, collegiate membership & school-email verification, parental consent
for minors, connected platform identities (Discord / Battle.net / Steam), staff
access & moderation, teams with invites and multi-manager deletion, matchmaking
(LFG/LFM), a **Challonge-backed tournament system** (Challonge runs the bracket;
D1 holds identity, sign-ups and a cached render), and the **support-ticket
system mirrored two-way with the Discord bot**. It is
built on a **stable identity core** with **per-program satellite tables** —
adding a new program is a new table, never a change to `user`.

> **Other databases:** two more D1s sit alongside this one, joined to it only in
> application code (D1 can't JOIN across bindings):
> - **`cen-sql`** ([db/cen-schema.ts](cen-schema.ts), migrations in `drizzle-cen/`,
>   bound read-only as `CEN`) — external (start.gg/FACEIT) tournaments; see the
>   `cen-sql` projection section below.
> - **`ow-player-data`** ([db/ow-schema.ts](ow-schema.ts), migrations in
>   `drizzle-ow/`, bound read-write as `OW`) — append-only Overwatch career
>   snapshots plus the cross-provider player data (`pd_*`: external FACEIT/
>   start.gg teams + match history); see the `ow-player-data` store section
>   below.
>
> Everything else here is `website-sql`.

## `cen-sql` projection

`cen-sql` is a separately migrated, read-only projection of public data written
by the sibling `cen-news-notifications` scraper. The Commons never writes it.

| Feature | Relation | Shape |
|---|---|---|
| School identity + icon fallback | `school_favicons` | Hipo-backed school id/name, normalized name, primary domain, and its Google favicon-service URL, plus narrowly curated verified omissions. The scraper resolves an entrant in three passes: a leading canonical school-name phrase, then a source-controlled high-confidence collegiate alias phrase, then completion of a name that TRUNCATES a canonical one with a single generic institution tail ("Mount Vernon Nazarene" → Mount Vernon Nazarene University). Each pass also retries the entrant with unambiguous abbreviations expanded (`uni`/`univ` → university, `coll` → college), since providers write "Manchester Uni." where the seed holds the full name — entrant-side only, so this column stays as generated. Ambiguous acronyms, single-token names, and completions that fit two different schools remain unmatched. `favicon_url` asks Google for the host the institution publishes (usually `www.`), which the bare domain often answers with a generic globe; `domain` stays bare. It stamps the resolved canonical name/domain onto entrant rows even when provider art wins, and uses the favicon only when a provider omits its team logo. Commons never joins this table at render time. Seeded separately with `npm run db:cen:seed:favicons:*`. |
| External tournament catalog | `ext_tournaments` | Source id, name/game, start/end window, location, native URL, `banner_url` (cover art) + `description` (blurb — start.gg's About widgets or FACEIT's description) for the branded tile/detail hero, plus About-panel facts collected from the provider page: `contact`/`contact_type` (start.gg `primaryContact` — a Discord/email/URL), `stream_url` (a watch link — start.gg's first `streams` entry or FACEIT's active stream), `registration_closes_at` (start.gg `registrationClosesAt` / FACEIT `subscription_end`), `prize_pool` (display string — FACEIT `total_prizes` / start.gg cash `payoutTotal`), `video_url` (start.gg VideoWidget), `organizer`/`organizer_url` (start.gg `owner` / FACEIT organizer), `links_json` (JSON `[{label,url}]` — start.gg `links` / FACEIT organizer socials), `images_json` (JSON `[{url,caption}]` — start.gg ImageWidgets), `about_layout` (JSON `[{columns:[[widget,…],…]}]` — start.gg's About-tab layout preserving its 1–3 column rows of markdown/image/video widgets, so the branded view mimics the source; markdown widgets carry inline HTML the renderer folds in), and the upload dates the Weekly Roundup buckets by (scraper migration `0018`): `first_seen_at` (the scrape time of the row's first write — never updated, NULL on rows that predate it) and `source_created_at` (start.gg's own `createdAt`; NULL for FACEIT/LeagueOS). The Commons reads `source_created_at ?? first_seen_at` as the upload date (`uploadedAt`). Scraper migration `0019` adds the refresh bookkeeping: `refreshed_at` (epoch ms of the scraper's last COMPLETE read of the tournament, by the hourly scrape, the refresh pass or an on-open refresh; the detail read carries it as `refreshedAt`, and the view skips its on-open refresh request while it is under two minutes old) and `refresh_attempted_at` (the last attempt, complete or not; the scraper's lease reads it, the Commons mirrors it but does not use it). Both are NULL on a row not read since the migration |
| Provider bracket/event | `ext_events` | Tournament parent, provider event id/state, entrant count |
| Public match calendar + bracket | `ext_matches` | Event parent, provider match id, optional schedule/state/round, `round_order` (signed: +winners/−losers, for column order) + `order_key` (within-round bracket position), two entrant labels + optional provider/fallback logo URLs and their independently resolved canonical `entrant_*_school_name`/`entrant_*_school_domain`, `entrant_1_score`/`entrant_2_score`, `winner` (1/2/null), `forfeit` (scraper migration `0019`: a bitmask, 1 = side one forfeited, 2 = side two, 3 = both, NULL on rows written before it; with it the scores hold the real map count instead of the `-1` older rows carry for a forfeiting side, so the Commons reads a forfeit as **this bit OR a negative score** and prints that side as "FF"), `prereq_1_id`/`prereq_2_id` (source match id feeding each slot — the feed graph for connectors), `prereq_losers` (`0019`: a bitmask, 1 = slot one is fed by the LOSER of `prereq_1_id`, 2 = slot two; such a feed, a third-place match's for instance, is never drawn as an advancement connector; NULL = not recorded, drawn as before), `phase_id`/`phase_name`/`phase_order` (the independent bracket a set belongs to — a start.gg event can hold several, e.g. "Round 1 Bracket" + "Round 2 Bracket"; the branded view groups by phase so each renders separately instead of mashing), `phase_group_id`/`phase_group_name`/`phase_group_order` (the pool one level below the phase — a single phase can run several disjoint pool brackets "A1".."A4" sharing one `phase_id` and identical round names; the view splits a phase into pools by these, or infers them from the feed graph's connected components when null), native match-page URL. **cen-sql's production schema is migrated by the scraper repo's `migrations/` (its `db:migrate:remote`), not the Commons' `drizzle-cen/` — the latter is the local/mirror copy; keep both column-compatible.** |
| Entrant roster + final results | `ext_standings` | Event parent, entrant label, optional provider/fallback `entrant_logo_url`, independently resolved `entrant_school_name`/`entrant_school_domain`, type and placement. Before start.gg publishes standings, attendee rows are stored with a null placement and the Commons labels the view **Entrants**; published or bracket-derived placements take precedence once available. Scraper migration `0019` adds the provider's own record, each an integer that is NULL when the provider gave none: `wins`, `losses`, `draws` (matches), `game_wins`, `game_losses` (maps), `forfeits`, `forfeit_wins`, `no_shows`, `byes`. They are stored as published (LeagueOS today), never derived from `ext_matches`. The Standings table shows W, L and map W–L when any row has them; the rest are read (`ExternalStandingRecord`) but not displayed yet. |

The `drizzle-cen/` mirror declares only the columns the Commons reads. The
scraper's `0019` also adds foreign keys, unique indexes and its run log
(`cen_runs`, `cen_run_errors`); none of those are mirrored here, and the Commons
never reads the run tables.

**Entrant identity.** Scraper migrations 0027 through 0029 provide event-scoped
entrant IDs. Local mirror 0031 reads ext_standings.entrant_id and
ext_matches.entrant_1_id / entrant_2_id. No production cen-sql migration
is needed for those fields. Retain names and logos for display and legacy
rows. Provider IDs outrank names for grouping, placement and progression.
The collector owns ext_entrants and the new tournament_quality table (0042).
The latter describes the latest instrumented snapshot, including adapter
version, per-section state and anomaly flags. No person data is copied there.

Website migration 0029 and player migration 0004 add the FACEIT codmw4 alias.
The LeagueOS spelling is independently scoped. Compare both lists against
the collector using scripts/shared-lists.test.mjs before adding games.

**Scraper migrations `0025` ("tournaments") and `0026` ("evidence"),
December 2026, are not mirrored either.** The first half of step 4 of the same
plan: cen-sql gains a `tournaments` table (one row for each real tournament,
above the per-game `ext_tournaments` rows that the Commons reads; its id is
`<source>:<source_tournament_id>`) and a link to it from each per-game row,
league link, circuit stop and platform league event, and `match_evidence`
becomes `league_tournament_evidence` and `circuit_league_evidence`. All of it
is new columns and new tables. The columns the Commons reads are untouched
until step 5, when the mirror and the reads change together.

**Scraper migration `0024` ("event links", December 2026) is not mirrored
either.** It is step 3 of the same plan: the scraper updates a tournament's
events, matches and standings in place (a row a read still holds keeps its id
and is written over; only the rows a read no longer holds are removed), and
the two people tables the Commons never declares (`ext_participants`,
`ext_people_sync`) are linked to their event and their tournament. No column
the Commons reads changes, and a tournament's stored rows after a write are
the same as before.

**Scraper migration `0023` ("shared lists", December 2026) is not mirrored
either, and the Commons reads none of it yet.** It gives cen-sql its copies of
the platform and game lists (`platforms`, `games`, `game_aliases`, the same ids
as website-sql's), adds `ext_tournaments.game_id` and `league_games.game_id`
beside the game labels, and turns the `source` of organizer accounts, people,
platform leagues, sync state and (optionally) runs into links to `platforms`.
The labels the Commons reads (`ext_tournaments.game`, `source`) are unchanged.
Declare `game_id` in `db/cen-schema.ts` in the change that first reads it.

**Scraper migration `0022` ("declared links", December 2026) declares twenty
more foreign keys and is not mirrored either**: the league tables to `leagues`
(and `league_organizers.organizer_id` to `ext_organizers`), the Discord intake
tables to each other, and `ext_organizers.person_id` / `ext_participants.person_id`
to `ext_people`. It is step 1 of the plan "Database relationships: findings and
plan" (2026-12-23). It changes no column and no row, so every Commons read works
on a cen-sql with or without it. Nothing cascades; the list is in the scraper's
README ("Deploying the declared links").

**Scraper migration `0020` ("page data", December 2026) is mirrored only as
far as a page reads it.** Two columns, `ext_tournaments.entry_requirement` and
`ext_tournaments.forfeits` (drizzle-cen `0018`), and, for the league page
(drizzle-cen `0019`, `lib/league.ts`), the read side of one table:

| Mirrored table | Columns declared | Read for |
| --- | --- | --- |
| `ext_organizers` | `id` (`<source>:<the provider's organizer id>`), `source`, `source_organizer_id`, `name`, `url`, `logo_url`, `banner_url`, `description`, `links_json`, `updated_at`, `number` (scraper migration `0031`: our own permanent number for the account, the id in `/users/<number>/`; unique, given once by a trigger on insert) | A LeagueOS league's own name, art, About text and links (on LeagueOS the organizer account IS the league: `leagueos:<league id>`). **`person_id` is left out on purpose**: it points into `ext_people` |

A cen-sql without the table (it is read in its own `try`) costs only the
league's own text, never the list or a tournament page. `ext_leagues` and
`ext_league_events` are **not** mirrored: start.gg's League records are mostly
circuits, and the Commons does not group by them (CLAUDE.md, "Series
grouping").

**Scraper migration `0021` ("leagues", December 2026): the stored leagues.**
The scraper's hourly league pass decides which tournaments belong to which
league, series or circuit, with a score on every link, and stores it in nine
tables. The Commons reads four (drizzle-cen `0020`, `lib/stored-leagues.ts`,
`tournamentLeague` in `lib/external-tournaments.ts`):

| Mirrored table | Columns declared | Read for |
| --- | --- | --- |
| `leagues` | `id` (permanent, `lg_…`), `tag` (`league`, `series`, `circuit`), `name`, `status`, `merged_into` | The shown leagues: only `status = 'shown'` rows with a name, a known tag and no `merged_into` are used |
| `league_tournaments` | `source`, `source_tournament_id` (the pair every game's row of a tournament shares), `league_id`, `season`, `season_key`, `flag` | Which league a tournament is in. Only `confirmed` and `corroborated` links; a `NULL` league is a person's "in no league" |
| `circuit_stops` | `circuit_id`, `source`, `source_tournament_id` | The tournaments a circuit lists. A stop still belongs to its own league |
| `league_aliases` | `alias`, `league_id` | A league merged into another: its old id opens the one it joined |

The Details panel also reads more of `0020` (drizzle-cen `0021`):
`ext_tournaments.is_online`, `venue_name`, `venue_address`,
`registration_opens_at`, `checkin_starts_at`, `entrant_cap`, `entry_fee`,
`currency`, and `ext_events.entry_fee`, `team_size_min`, `team_size_max`. A
fee of 0 is read as not stated on both platforms that store one
(`zeroFeeUnstated`, lib/tournaments-shared.ts): LeagueOS answers 0 for every
season, the ones that charge included, and start.gg's 0 is what an organizer
who collects at the door leaves in place. The page then shows "Cost not
listed". The stored 0 is left as it is.

Not mirrored, because nothing here reads them: `league_sources` (the platform
records a league is made of), `league_organizers`, `match_evidence` (the
pieces behind every score), `league_games` and `circuit_leagues`. The league
tables are read inside the cached list build, never per request, and every
read degrades: without the tables, or with none shown, the list groups the
way it did before them.

Both columns hold `'site only'` where the provider shows the fact on its
website and its API does not return it (FACEIT: only its keyed API is read).
The Details panel shows "Check on FACEIT ↗" for each; an unknown is never
shown as "free" or as "no forfeits". On a cen-sql without the columns they
read as their own names, which `addedText` treats as no value. The rest of
`0020` exists so the scraper keeps everything a provider's page shows. What is
there for the first page that wants it (declare the column here in that
change, coerced on read):

| Table | Added by `0020` |
| --- | --- |
| `ext_tournaments` | `organizer_id` (the account id at the provider: with `source`, the key of `ext_organizers`), `is_online`, `venue_name`, `venue_address`, `addr_state`, `postal_code`, `lat`, `lng`, `timezone`, `registration_opens_at`, `checkin_starts_at`, `checkin_ends_at`, `entrant_cap` (FACEIT slots, never a head count), `entry_fee` + `currency` (a fee for the whole tournament: LeagueOS team fee), `entry_requirement` and `forfeits` (mirrored, above), `rules`, `streams_json` (every channel), `prizes_json`, `details_json` (the rest of what the provider returns, kept as sent) |
| `organizers`, `organizer_accounts`, `tournament_helpers` (0034) | The organizer above its platform accounts. `organizers`: one real-world organizer, `id` is the public number (/users/; seven digits since scraper migration `0035`, which added 1,000,000 to every number given out before it, so an old four-digit address is answered by adding the same), `kind`, `primary_account_id` (whose name and art a page shows), `status`, `merged_into` (the organizer it became part of; its address redirects). `organizer_accounts`: which organizer an account belongs to (`account_id` is the key, `organizer_id`). `tournament_helpers`: an account the platform lists as staff on a tournament another account created (`id`, `tournament_id` to `tournaments`, `organizer_id` to `ext_organizers`); the creator is only `tournaments.organizer_id`. Mirrored as read (lib/organizers.ts, `listOrganizerHelped`). The scraper's `organizer_identifiers`, `organizer_matches` and `organizer_match_evidence` are not read by a page and not mirrored |
| `ext_rulebooks`, `ext_tournament_rulebooks` (0033) | A platform's rules document with an id of its own (a LeagueOS rulebook: `id` `<source>:<rulebook id>`, `name`, `body` markdown; also `source`, `organizer_id`, `game_id`, `revisions_json`, not mirrored) and the link table saying which tournament rows use it (`id`, `tournament_id`, `rulebook_id`). Every link table-level. Mirrored as far as the Rules tab reads |
| `ext_tournaments` (0032) | `listed_only`: 1 on a row the scraper's history pass stored from an organizer's list of owned tournaments, for one that had already ended (tile data only). Mirrored: the main list leaves these rows out and the organizer's page reads them |
| `ext_events` | `start_at`, `is_online`, `entry_fee` (start.gg charges per event), `team_size_min`, `team_size_max`, `rules`, `prizes_json` (start.gg's per-place payouts), `details_json` (mirrored since drizzle-cen `0030`, read for one key: `matchRulesMarkdown`, a start.gg event's match rules, which the Rules tab shows after the event's own rules; `eventMatchRules` in `lib/external-tournaments.ts`. Nothing else in it is read) |
| `ext_matches` | `started_at`, `finished_at` (the match's own stamps; `scheduled_at` stays where the calendar puts it), `best_of`, `games_json` (`[{n,winner,s1,s2,map}]`: FACEIT and LeagueOS maps; start.gg games are not collected, see the scraper's startgg.ts) |
| `ext_standings` | `seed` (start.gg) |
| `ext_organizers` (new) | One row per organizer account: name, profile link, logo, banner, description, `links_json`, follower count, `stats_json`. Read by the league page for a LeagueOS league (above); the planned organizer page's table |
| `ext_leagues`, `ext_league_events` (new) | start.gg leagues and which events each holds, read from the league's own list (a start.gg event never names its league). `ext_leagues.organizer_id` is the league's owner. Read by the scraper's own league pass (its `0021`), which turns each into a league or a circuit; not read by the Commons |
| `ext_people`, `ext_participants`, `ext_people_sync` (new) | **Personal data, never read by the Commons.** Who entered each event and what their account returns (real name, birthday, pronouns, place, connected accounts). Collected for completeness by the owner's decision (2026-12-22), shown nowhere, and kept in tables of their own so all of it can be deleted in one statement. Do not declare them in `db/cen-schema.ts` |

Three values in the projection are a provider fact read another way, each by
the owner's decision and documented where the scraper computes it. They are
not stand-ins for a missing field: a FACEIT `end_at` is the finish of the
championship's last match (FACEIT has no end date), a FACEIT team size is the
roster size its matches list, and a LeagueOS `country` is the country most of
the season's schools are in (LeagueOS gives a league no region).

**Reading a column the scraper has not added yet.** The two repos deploy
separately, so a new column must read safely before production cen-sql has it.
D1 does not fail such a query: Drizzle double-quotes identifiers, and D1 reads
a double-quoted name that is no column as a string, so each row carries the
column's own name as its value (`forfeit = "forfeit"`). Every `0019` column is
therefore coerced on read (anything but a finite number is NULL), and the
detail read retries without them if the batch throws on a stricter SQLite. The
rule for the next column is the same: coerce it, and never test its raw
truthiness.

`ext_matches.scheduled_at` is nullable by design: start.gg often leaves a
pending set's `startedAt` empty, and a FACEIT match carries only its own
scheduled or start time. Until December 2026 the scraper filled an untimed
FACEIT match from its championship's per-round `schedule`; that was the
round's planned date standing in for the match's, and it was removed with the
other stand-ins, so rows written since hold a time only when the match has
one. Undated rows render under **Date TBD**. `banner_url` comes from FACEIT
(the championship's own `cover_image`, background or avatar; since December
2026 a championship with no art of its own has no banner, where the scraper
used to store the **organizer's** cover/avatar — most championships leave
their own image empty even when the site shows the organizer's banner) or
start.gg's banner image; `description` comes from the FACEIT championship blurb
or start.gg's `rules` field (the organizer's about/details text). The branded
bracket view reads `round_order`/`order_key` to lay matches out in columns
top-to-bottom, `prereq_1_id`/`prereq_2_id` (the source match feeding each slot)
to draw exact feed-forward connectors within a bracket, `entrant_*_score` +
`winner` to show scores beside each name with the winner highlighted, and `url`
as a deep link to that match's own result page (a start.gg set URL / a FACEIT
match room). All ids are deterministic strings from
provider lineage, so projection imports upsert the same logical rows.

A start.gg tournament runs several games as sibling events, and the scraper walks
one game at a time, so it projects **one `ext_tournaments` row per game**
(`id = startgg:<sourceTournamentId>:g<videogameId>`, `num_attendees` the game's
own entrant count) rather than a single row where each game's scrape clobbers the
last. Every one of a tournament's game rows shares the same `source_tournament_id`
— that is the key the Commons uses to regroup them into one series bubble. The
unique index is therefore `(source, source_tournament_id, game)`, not just
`(source, source_tournament_id)`. FACEIT championships are single-game and keep
`id = faceit:<sourceTournamentId>`. Rows written before the per-game id
(`startgg:<sourceTournamentId>`, about 1,200 in December 2026) move to it the
next time the scraper writes them, so an id is stable from then on but not
before: the detail read resolves the old form to the one row sharing its
`source_tournament_id` (`movedStartggId`, lib/external-tournaments.ts).

Relational form:

```text
SCHOOL_FAVICONS(*id, name, normalized_name, domain, favicon_url)
EXT_TOURNAMENTS(*id, source, source_tournament_id, name, slug, game,
                start_at?, end_at?, num_attendees?, city?, country?, url?,
                banner_url?, description?)
EXT_EVENTS(*id, tournament_id→EXT_TOURNAMENTS, source_event_id, name?, state?,
           num_entrants?)
EXT_MATCHES(*id, event_id→EXT_EVENTS, source_match_id, scheduled_at?, state?,
            round?, round_order?, order_key?, entrant_1_name?, entrant_2_name?,
            entrant_1_logo_url?, entrant_2_logo_url?,
            entrant_1_school_name?, entrant_1_school_domain?,
            entrant_2_school_name?, entrant_2_school_domain?, entrant_1_score?,
            entrant_2_score?, winner?, prereq_1_id?,
            prereq_2_id?, url?)
EXT_STANDINGS(*id, event_id→EXT_EVENTS, entrant_name, entrant_logo_url?,
              entrant_school_name?, entrant_school_domain?, is_team, placement?)
```

```mermaid
erDiagram
    EXT_TOURNAMENTS ||--o{ EXT_EVENTS : "tournament_id"
    EXT_EVENTS ||--o{ EXT_MATCHES : "event_id"
    EXT_EVENTS ||--o{ EXT_STANDINGS : "event_id"
```

Its schema is [db/cen-schema.ts](cen-schema.ts), migrations live in
[`drizzle-cen/`](../drizzle-cen), and local/remote migration commands are the
`npm run db:cen:*` scripts. A generated seed imports public rows through
[`scripts/cen-project.mjs`](../scripts/cen-project.mjs).

The live writer, its sync-state table, provider credentials, migrations, and
Cloudflare Cron configuration are owned by the separate
`cen-news-notifications` repository. Commons keeps this schema only as the
read-side contract used by Drizzle.

## `ow-player-data` store

A third D1 ([db/ow-schema.ts](ow-schema.ts), migrations in `drizzle-ow/`, bound
as `OW`) holding an **append-only** time series of members' Overwatch careers,
scraped from public Blizzard career pages via the OverFast API. Unlike `cen-sql`,
the Commons **writes** this one (snapshot on Battle.net connect, lazy refresh on a
Statistics read) — and so does the separate **`ow-data`** Worker (hourly
cron). Two writers are safe because `ow_snapshots` is append-only and both respect
a ~20 h min-interval guard. Joined to `website-sql` only in app code, by `user_id`.

**Inside this database the links are enforced** (drizzle-ow `0002` for `ow_*` and
`pd_*`, ow-data's drizzle-faceit `0004` for `faceit_*`; December 2026, step 1 of
"Database relationships: findings and plan"). Every table below marks its
foreign keys with `→`. Three rules follow, and they bind BOTH writers:

- **Parents are written first and removed last.** D1 always enforces a declared
  foreign key, at each statement of a batch. A snapshot goes in after its
  `ow_players` row, a roster row and a team link after the `pd_teams` row, a
  scoreboard row after its match and its player; unlinking a provider deletes
  the member's matches and team links before the `pd_sync` row.
- **Nothing cascades.** No delete removes a row in another table: deleting a
  row that others still point at is refused.
- **A `user_id` still points across databases** (to `user` in `website-sql`),
  so the database cannot check it. That check, and the link from a member's
  match to a stored team, are later steps of the same plan.

`scripts/ow-links.test.mjs` runs the migration against real SQLite and pins
the write orders.

**It also holds copies of the shared lists** (drizzle-ow `0003`, step 2 of the
same plan): `platforms`, `games` and `game_aliases`, under the same ids as
website-sql's masters (see "Shared lists" under the website-sql sections).
`pd_sync.provider` and `pd_teams.provider` link to `platforms`; `pd_teams`,
`pd_matches`, `faceit_matches` and `faceit_players` carry a `game_id` beside the
provider's own `game`. The id is looked up from `game_aliases` in the write
itself (FACEIT's `ow2` is listed under `overwatch`) and is NULL where the
provider's spelling is not listed: nothing is matched by name. The rows of the
three list tables are written by the migration; a new platform or game is a row
in website-sql first, then here. `scripts/shared-lists.test.mjs` checks the two
databases' lists agree.

```text
PLATFORMS(*id, name)
GAMES(*id, name UNIQUE)
GAME_ALIASES(*(platform_id→PLATFORMS, alias), game_id→GAMES)
```

| Feature | Relation | Shape |
|---|---|---|
| Player registry (who to poll) | `ow_players` | PK `user_id` (the Commons user id), `battletag` + OverFast `player_id`, `platform`, cached `visibility` (`public`/`private`/`not_found`/`unknown`) + `visibility_checked_at`, `poll_chunk` (0–23, `hash(user_id)%24` — the hourly bucket the poller picks it up in), `last_snapshot_at`, `first_connected_at` |
| Career snapshots (append-only history) | `ow_snapshots` | `user_id` + `captured_at` (the composite index), identity (`battletag`/`player_id`/`platform`), summary (`endorsement_level`, `title`, `avatar_url`, `namecard_url`), per-role comp ranks (`{tank,damage,support,open}_division` + `_tier`, `comp_season`), denormalized headline aggregates (`games_played`/`won`/`lost`, `time_played`, `winrate`, `kda`, `total_*` + `avg_*` for elims/assists/deaths/damage/healing) **for cheap charting**, plus `summary_json` + `stats_json` blobs for the full per-role/per-hero detail |

The headline aggregates are columns so the progress charts query a scalar per
snapshot without parsing a blob; the blobs carry the long tail (40+ heroes) so a
new OverFast field is never a migration. Rows are never updated — history is the
point.

Relational form:

```text
OW_PLAYERS(*user_id, battletag, player_id, platform, visibility?,
           visibility_checked_at?, poll_chunk, last_snapshot_at?,
           first_connected_at?)
OW_SNAPSHOTS(*id, user_id→OW_PLAYERS, captured_at, battletag?, player_id?, platform?,
             endorsement_level?, title?, avatar_url?, namecard_url?,
             comp_season?, {tank,damage,support,open}_division?, _tier?,
             games_played?, games_won?, games_lost?, time_played?, winrate?,
             kda?, total_*?, avg_*?, summary_json?, stats_json?)
```

Its migrations live in [`drizzle-ow/`](../drizzle-ow); the `npm run db:ow:*`
scripts generate/apply them. **The Commons owns these migrations**; the
`ow-data` repo keeps a column-compatible copy of `db/ow-schema.ts` +
`lib/overfast.ts` and only reads/writes rows. See the root `CLAUDE.md`
("Overwatch player statistics — the third D1").

### Cross-provider player data (`pd_*`)

The same database also carries the **cross-provider player-data** tables:
external team memberships and full match history pulled from **FACEIT /
start.gg / Challonge** for each member who linked those accounts. The Teams tab
shows `pd_teams` inline with internal teams; the Statistics → Match Data tab
reads `pd_matches`. Same two-writer model as the OW tables (Commons syncs
lazily on page open / refresh icon; the `ow-data` cron syncs a chunk of due
members hourly), with one asymmetry: **Challonge rows sync Commons-side only**,
because they read through the member's OAuth token, which only Better Auth can
mint. Only Challonge contributes no teams — it has no persistent team concept.

| Feature | Relation | Shape |
|---|---|---|
| Sync registry (who/when/where-to) | `pd_sync` | Deterministic PK `user_id:provider`, unique `(user_id, provider)`; mirrors `external_id` + `handle` out of `platform_identities` so the poller runs without a `website-sql` binding; `meta` JSON (start.gg player id, FACEIT games), `poll_chunk` (same `hash(user_id)%24` bucketing), `last_synced_at` (the TTL gate), `backfill_cursor` JSON + `backfill_done` (the unbounded-history walk), `status` (`ok`/`private`/`not_found`/`error` — surfaced to the member) + `status_detail` |
| External teams (shared across members) | `pd_teams` | Deterministic PK `provider:external_team_id` (also the `/teams/<id>/` route id), unique `(provider, external_team_id)`; `name`, `game` (provider's display name), `logo_url`, `url` (provider page), `roster_refreshed_at` (roster rewrites are budgeted per tick) |
| Provider rosters | `pd_team_members` | `team_id` → `pd_teams.id` (enforced); provider handles (`player_external_id`, `handle`, `avatar_url`) and a normalized `role` (`leader`/`captain`/`member`). Rewritten atomically per team in one `db.batch` |
| Member ↔ team links | `pd_team_links` | Deterministic PK `user_id:team_id`; `team_id` → `pd_teams.id` (enforced); the member's membership set per provider, rewritten per sync. Also the **authorization** to open an external team's detail page |
| Match history | `pd_matches` | Upsert key unique `(user_id, provider, external_match_id)`; `(user_id, provider)` → `pd_sync` (enforced: a match belongs to the member's sync row for that provider, so it cannot outlive an unlinked provider); parsed columns only, no raw payload (the backfill is unbounded): `game`, `competition_name`, `round_text`, the member's side (`team_external_id` — attributes a match to a `pd_teams` row when that team is stored; **not** a foreign key, because most matches name a pickup team that is not, 176 of 186 rows in December 2026 — + `team_name`), opponent, `score_for`/`score_against`, `result` (`win`/`loss`/`draw`/null), normalized `status`, `started_at`/`finished_at`, provider `url`. Indexes: `(user_id, started_at)` for the Match Data tab, `(provider, team_external_id, started_at)` for team detail |

Relational form:

```text
PD_SYNC(*id, user_id, provider→PLATFORMS, external_id, handle?, meta?, poll_chunk,
        last_synced_at?, backfill_cursor?, backfill_done, status?,
        status_detail?)
PD_TEAMS(*id, provider→PLATFORMS, external_team_id, name, game?, game_id→GAMES?,
         logo_url?, url?, roster_refreshed_at?)
PD_TEAM_MEMBERS(*id, team_id→PD_TEAMS, player_external_id?, handle?, role?, avatar_url?)
PD_TEAM_LINKS(*id, user_id, team_id→PD_TEAMS, provider)
PD_MATCHES(*id, (user_id, provider)→PD_SYNC, external_match_id, game?, game_id→GAMES?,
           competition_name?,
           round_text?, team_external_id?, team_name?, opponent_team_id?,
           opponent_name?, score_for?, score_against?, result?, status,
           started_at?, finished_at?, url?)
```

Two members on the same external team share one `pd_teams` row (+ roster); two
members in the same match each keep their own `pd_matches` row (reads stay a
single `WHERE user_id = ?`; team views dedupe by `external_match_id` in app
code). The `ow-data` repo's mirror copies now also include
`lib/player-data-shared.ts` + `lib/player-data-sync.ts`. See the root
`CLAUDE.md` ("Cross-provider player data").

### FACEIT scouting (`faceit_*`)

Six more tables in the same database belong to the **`ow-data`** repo (its
`src/faceit-schema.ts` and `drizzle-faceit/` migrations, tracked in
`d1_migrations_faceit`); the Commons only reads them, through the typing mirror
[db/faceit-schema.ts](faceit-schema.ts). Their links, enforced since ow-data's
`0004`:

```text
FACEIT_PLAYERS(*player_id, nickname, game, game_id→GAMES?, …)
FACEIT_MATCHES(*match_id, game?, game_id→GAMES?, …)
FACEIT_MATCH_PLAYERS(*id, match_id→FACEIT_MATCHES, player_id→FACEIT_PLAYERS, …)
FACEIT_MATCH_ROUNDS(*id, match_id→FACEIT_MATCHES, round_index, …)
FACEIT_SCOUT_TEAMS(*team_id, name, …)
FACEIT_SCOUT_TEAM_MATCHES(*id, team_id→FACEIT_SCOUT_TEAMS, match_id→FACEIT_MATCHES)
```

`faceit_scout_team_matches` is the link table of a many-to-many (a team has
many matches, a match two teams). A new `faceit_*` column or link goes in the
ow-data repo first and is mirrored here to read it; never generate a Commons
migration for these tables. `game_id` (ow-data's `0005`) is NOT in the mirror
yet: the Commons reads no `faceit_*` game id, and a mirrored column is named by
every whole-row read, so it is added in the change that first reads it.

The source of truth is the Drizzle schema in [`db/schema.ts`](schema.ts). SQL
migrations are generated by `drizzle-kit` into [`drizzle/`](../drizzle) and
**applied by Wrangler** (which tracks applied migrations in a `d1_migrations`
table); the running app reads D1 per-request through Drizzle (`lib/db.ts`).
Better Auth owns the `user` / `session` / `account` / `verification` /
`two_factor` table shapes.

> **Keep this file in step with the schema.** Every `db/schema.ts` change ships
> with the matching edit here — the feature→schema mapping, the relational form,
> and the graphs below are all hand-maintained and drift silently otherwise. A
> migration in `drizzle/` with no README edit is an incomplete change.

## Setup

Prerequisites: Node 20+, npm. Wrangler ships as a dev dependency. A Cloudflare D1
database is bound in [`wrangler.jsonc`](../wrangler.jsonc) as `DB`:

```jsonc
"d1_databases": [
  { "binding": "DB", "database_name": "website-sql",
    "database_id": "…", "migrations_dir": "drizzle" }
]
```

Runtime secrets live in `.dev.vars` locally / `wrangler secret put` in
production (none are needed just to build or migrate the schema). See
[`.dev.vars.example`](../.dev.vars.example) and [`types/env.d.ts`](../types/env.d.ts)
for the full list with reasoning; the ones that touch data in this database:

```
BETTER_AUTH_SECRET=          # session signing — ALSO encrypts two_factor.secret
                             # and backup_codes: rotating it makes every enrolled
                             # member's 2FA undecryptable, with no reset path
DISCORD_CLIENT_ID=           # Discord OAuth (optional; enables "Sign in with Discord")
DISCORD_CLIENT_SECRET=
DISCORD_STAFF_ROLE_MAP=      # JSON {roleSnowflake: staffRole} -> staff_roles rows
                             # with granted_via = "discord"
BATTLENET_CLIENT_ID=         # Battle.net linking -> platform_identities
BATTLENET_CLIENT_SECRET=
SUPPORT_EMAIL_APP_PASSWORD=  # SMTP app password for school-email codes, account
                             # verification links, 2FA codes and parental-consent
                             # links (omit and the body is logged to the terminal)
BOT_API_SECRET=              # shared with the Discord bot; gates the ticket
                             # bridge (app/api/bot/*) and the bot_outbox queue
```

## Schema, migrations & seeding

**How every table is linked (owner, 2026-12-24: "how all existing databases
and new ones should be built").** Every table has a unique id, everything that
relates is linked by a foreign key, and every foreign key is written as a
table-level clause, `FOREIGN KEY (x) REFERENCES y(id)`, never on the column
(`x TEXT REFERENCES y(id)`). The database enforces both forms the same, but
the Cloudflare dashboard's schema diagram draws a line only for the
table-level one, and that diagram is how the owner checks that tables are
related. The catch: `ALTER TABLE ... ADD COLUMN ... REFERENCES` can only write
the column form (Drizzle generates exactly that for an added column), so a new
link on an existing table means rebuilding the table, and a table can only be
rebuilt together with every table that points at it.

```bash
npm run db:generate         # db/schema.ts change -> new SQL file in drizzle/
npm run db:migrate:local    # apply to the local D1 (.wrangler/state)
npm run db:migrate:remote   # apply to the real D1 (run before `npm run deploy`)

npm run db:seed:generate    # regenerate db/seed/schools.sql from the upstream dataset
                            # (school ids are permanent: see "Permanent school ids")
npm run db:seed:local       # load the ~10k-row university directory
npm run db:seed:remote

# registry rows the app references by stable id (games/programs):
wrangler d1 execute website-sql --local  --file=db/seed/bootstrap.sql
wrangler d1 execute website-sql --remote --file=db/seed/bootstrap.sql

# bootstrap the first staff owner (you must be staff to grant staff):
npm run staff:seed -- --email you@example.com     # add --remote to seed production
```

### One-time legacy bot import

[`scripts/migrate-legacy-bot-data.mjs`](../scripts/migrate-legacy-bot-data.mjs)
maps a sanitized JSON export of the former bot datastore into the existing
identity, registration, platform-identity and support-ticket tables. It is
local-only, deterministic and idempotent: it backs up `.wrangler/state/v3/d1`
before `--apply`, refuses a remote target, and aborts when an email, provider
account, profile, platform identity, college, membership, registration or ticket
is already owned by a different row.

The import is intentionally normalized rather than archival. `VERIFIED` stays
verified; another lifecycle state receives `MANUAL_REVIEW` only when application
data exists; identity-only join/leave rows get no invented membership. It never
imports plaintext verification codes, attempts, code timestamps, kick/ban data,
notes, bot configuration, changelog rows or raw form copies. Historical support
descriptions become opening messages, but Discord remains the only source for
conversation text that never existed in the old ticket sheet.

The input and optional generated SQL contain PII and must live under ignored
`temp/`. `--output-sql temp/<name>.sql` creates the exact reviewable SQL for a
human-run remote upload without giving the importer a remote execution mode. A
manually verified `canonicalDiscordId` can repair a source id damaged by Sheets
number formatting while the original source value remains the stable user key.

**Full reset** (destructive). Migrations are additive; to rebuild from a clean
baseline, drop everything (including Wrangler's `d1_migrations` tracker) and
re-apply. Unlike a re-derivable poller cache, registration, ticket and bracket
data are operational — **back up a populated database first**:

```bash
wrangler d1 execute website-sql --remote --file=db/reset/drop-all.sql
npm run db:migrate:remote && npm run db:seed:remote
wrangler d1 execute website-sql --remote --file=db/seed/bootstrap.sql
```

Inspect any database directly:

```bash
wrangler d1 execute website-sql --local --command "SELECT name FROM sqlite_master WHERE type='table'"
```

---

# Data model

**Thirty-eight relations** across two tiers. **Naming convention:** lean
`snake_case`, and columns are **not** table-prefixed — Better Auth fixes the
`user` / `session` / `account` / `verification` / `two_factor` shapes, and the
app's Drizzle models read the domain tables directly. Primary keys are
application-generated **text UUIDs** (`crypto.randomUUID()`) except `schools.id`,
an integer the seed generator gives out once and keeps, and the shared lists
(`platforms`, `games`), whose ids are short names used in all three databases. Foreign keys are named
`<referenced_table>_id` (`user_id`, `program_id`, `tournament_id`, …), with
role-qualified exceptions where a table references the same parent twice
(`actor_user_id`, `granted_by`, `created_by_user_id`, `requested_by_user_id`,
`registered_by_user_id`, `reported_by_user_id`, `assigned_to_user_id`,
`closed_by_user_id`, `author_user_id`, `participant_a_id` / `participant_b_id`,
`winner_participant_id`, `next_match_id`). Timestamps are **INTEGER Unix
milliseconds, UTC** (Drizzle `timestamp_ms`); booleans are `0/1` integers; JSON
is stored as text (`colleges.domains`, `schools.web_pages`,
`lfg_profiles.positions`, `support_ticket_messages.attachments`,
`bot_outbox.payload`). Most tables carry a `created_at` / `updated_at` pair
(**omitted below for brevity**); domain-meaningful timestamps (`verified_at`,
`expires_at`, `starts_at`, `played_at`, `disbanded_at`, …) are kept.

**Architecture.** Tier 1 is the **identity core**: `user` — with Better Auth's
`session` / `account` / `verification` / `two_factor` — is the immutable anchor,
and every other table hangs off `user.id`. Tier 2 is the **program satellites**:
a small `games` / `programs` registry, a **generic** `program_memberships` join
(a user's status inside a program), and **program-specific detail in its own
table** (`collegiate_registrations` today). The extension rule that shapes the
whole schema: *a new initiative adds one `programs` row and one
`<program>_details` relation FK'd to `program_memberships` (1:1) — the identity
core is never touched.* Cross-cutting concerns are likewise their own tables,
extended by row rather than column: `platform_identities` (a new platform is a
new `provider` value), `staff_roles` (site-wide or program-scoped access), and
`moderation_actions` (append-only; `subject_*` columns outlive account
deletion). `colleges` holds the schools the app actually references — created on
demand and deduped by `primary_domain` — and each links to its row in the
`schools` directory where it has one (`colleges.school_id`, optional, one
college per school). A school that lists two email domains can have two
`colleges` rows from before the link existed (the legacy import made one per
domain; production had one such pair when migration `0026` ran). The migration
links neither, because nothing says which row is the school's college; the
code links whichever is next picked from the directory, and the other stays
unlinked. The two rows are not merged (owner, 2026-12-24): duplicates like
these get relationship associations later, as organizers do. `schools` is the full ~10k-row
directory, with permanent ids since December 2026. Teams carry **no owner column**: permission
lives entirely on `team_members.role`, deleting a team with several managers
goes through a `team_delete_requests` / `team_delete_votes` vote, and disbanding
is a **soft delete** (`teams.disbanded_at`) so team history survives. The
tournament backend is **Challonge** (`lib/challonge.ts`, API v2.1): Challonge
owns bracket generation, seeding, match progression and standings, so there is
no self-hosted match/score model here. D1 keeps only what Challonge doesn't —
the tournament's identity and lifecycle (`tournaments`, with `source =
"challonge"` and `external_id` = the Challonge tournament id), who signed up
through our site mapped to their Challonge participant (`tournament_participants`
with `challonge_participant_id`, a team **or** a solo user — a `CHECK` enforces
the exclusive-or), and a cached JSON render of the live bracket pulled from
Challonge (`tournament_brackets`, refreshed lazily on read). A member's matches
on a **connected external platform** (FACEIT / start.gg / Challonge) for the
personal calendar land in the separate lightweight `external_matches` table,
populated by the lazy schedule sync (`lib/schedule.ts`) and read by `/schedule`. Support tickets are the one surface shared with another
system: D1 is the source of truth and the Discord bot mirrors both ways, pushing
Discord activity into `support_tickets` / `support_ticket_messages` and pulling
site-initiated work out of `bot_outbox`.

**Layers**, as marked in [`db/schema.ts`](schema.ts):

| Layer | Tables |
|---|---|
| 0 — identity core | `user`, `session`, `account`, `verification`, `two_factor` |
| registry | `games`, `programs` |
| shared lists (same ids in all three databases) | `platforms`, `games`, `game_aliases` |
| 1 — person profile | `profiles` |
| 2 — platform identities | `platform_identities` |
| 3 — staff access | `staff_roles` |
| 4 — moderation | `moderation_actions` |
| 5 — program membership + detail | `program_memberships`, `collegiate_registrations` |
| 6 — durable schools | `colleges` |
| 7 — teams & rosters | `teams`, `team_members`, `team_invites`, `team_delete_requests`, `team_delete_votes` |
| 8 — tournaments (Challonge-backed) | `tournaments`, `tournament_participants`, `tournament_brackets`, `tournament_list_cache`, `linked_rulebooks`, `external_matches` |
| 9 — matchmaking | `lfg_profiles`, `team_listings`, `lfg_connections` |
| 10 — support tickets | `support_tickets`, `support_ticket_messages`, `support_ticket_notes`, `bot_outbox` |
| 11 — sign-up forms | `signup_forms`, `signup_form_items`, `signup_responses`, `signup_response_values` |
| registration support | `schools`, `school_email_verifications`, `parental_consents` |

## Feature → schema mapping

### Authentication — Better Auth (`user` / `session` / `account` / `verification` / `two_factor`)

| App concept | Table | Key mappings |
|---|---|---|
| Sign-up / sign-in (email + password, or Discord OAuth) | `user`, `account`, `session` | `user.email` unique; `account.provider_id` ∈ `credential` \| `discord` \| `battlenet`; the credential hash lives in `account.password`; a Discord row's `account.account_id` = the Discord user id |
| Email-change / verification tokens | `verification` | `identifier` + `value`, TTL in `expires_at` |
| Two-factor | `user.two_factor_enabled` + `two_factor` | One switch, two ways to satisfy it: `user.two_factor_enabled` is whether a second factor is *required*; `two_factor.verified` is whether an authenticator app was ever proven — `false` means the sign-in challenge offers **email codes only**. `secret` / `backup_codes` are encrypted with `BETTER_AUTH_SECRET`. `failed_verification_count` + `locked_until` are the account-level lockout (consecutive failures across factors, reset on success) |

### Person profile & platform identities

| App concept | Table | Key mappings |
|---|---|---|
| Cross-program person record | `profiles` | 1:1 with `user`; `country`, `age_range`, `dm_preference`, `density` (`compact` \| `cozy` \| `comfortable` — the dashboard spacing preset; source of truth, cached in the `ff-density` cookie), and `home_layout` (JSON array of Home-tab widget ids — the member's customizable dashboard arrangement; NULL = the default set. See `lib/home-shared.ts`) |
| Connected accounts | `platform_identities` | one row per `provider`, mirrored from the Better-Auth account-created hook via `mirrorPlatformIdentity`: `discord` → `external_id` = Discord id + `handle` = display name; `battlenet` → `external_id` = Blizzard account id + `handle` = BattleTag; `steam` → `handle` = friend code; the esports connects (`faceit` / `startgg` / `challonge`) → `external_id` = provider user id + `handle` = gamertag, connect-only generic-OAuth links whose optional profile extras (avatar, country, rank) ride the JSON `metadata` column. `refreshed_at` records the last provider re-read (see `loadDiscordIntegration`) — Blizzard is never re-read, since it issues no refresh token. `UNIQUE(user_id, provider)` and `UNIQUE(provider, external_id)`. **This is the join key to the Discord bot**: `getUserIdByDiscordId` resolves a Discord id to a site account here |

### Collegiate registration, verification & minors

| App concept | Table | Key mappings |
|---|---|---|
| Membership + review state | `program_memberships` | `status` ∈ `EMAIL_SENT` \| `CONSENT_PENDING` \| `MANUAL_REVIEW` \| `VERIFIED` \| `INELIGIBLE` (`lib/registration-shared.ts`; the vocabulary matches the bot's legacy sheet so it can consume D1 rows without translation); `UNIQUE(user_id, program_id)` |
| Program-specific detail | `collegiate_registrations` | 1:1 with the membership; `user_type` (University student \| University alumnus \| High school student \| None of the above), `school_email`, `graduation_date`, `domain_matched` (recorded at submission — **not** a gate; the admin queue reviews the `false` rows), `referrer`/`circumstances` (the "none of the above" path), `college_id` |
| Durable school | `colleges` | resolved via `getOrCreateCollege`, deduped by `primary_domain`; `domains`/`web_pages` JSON; `school_id` → `schools.id` (optional, unique: a college picked from the directory carries its row's id, a hand-typed one has none) |
| Typeahead + domain validation | `schools` | ~10k-row directory with **permanent ids** (see "Permanent school ids" below): the seed upserts by id and deletes nothing, so `colleges.school_id` and cen-sql's `school_favicons` (same ids) can point at a row durably |
| Verification codes | `school_email_verifications` | one active code per user; stores `sha256(userId:code)` only, plus throttle counters (24h TTL, 5-attempt cap, 60s/5-per-24h sends). A **manual-entry** school never auto-verifies — it routes to `MANUAL_REVIEW`; only a dataset-selected school issues a code, and alumni additionally require a domain match |
| Minors (13–17) | `parental_consents` | age-driven, not user-type-driven: under-13 is refused outright (no row written at all), 13–17 lands in `CONSENT_PENDING` until a parent clicks the emailed link. Stores `sha256(token)` only — the raw token exists solely in the emailed URL — plus `consented_at` / `consent_ip` as the audit trail |

### Shared lists (platforms, games)

A foreign key cannot cross databases, so the three D1s use the **same ids**
for the things they all name, and website-sql holds the **master** list of each
(drizzle `0026`, step 2 of "Database relationships: findings and plan",
December 2026). cen-sql and ow-player-data hold copies (id and name) so their
own foreign keys can be enforced.

| List | Table | Shape |
|---|---|---|
| Platforms | `platforms` | `id` = the short name `provider` / `source` columns already wrote: `startgg`, `faceit`, `leagueos`, `challonge`, `discord`, `battlenet`, `steam`. `name` = how the site spells it. `platform_identities.provider` and `external_matches.provider` are foreign keys to it. `tournaments.source` is not yet (its table has children a rebuild would take with it; a later step) |
| Games | `games` | 43 rows. `id` = the scraper's key (`overwatch`, `smash-ultimate`, `cs2`); `slug` = the game's public page address (`?game=<slug>`, exactly what `gameSlug()` makes from the name, so 33 of 43 differ from the id); `name` = the label tournaments carry; `logo_url` = its art, where it has any |
| What a platform calls a game | `game_aliases` | PK `(platform_id, alias)` → `game_id`. `alias` is the platform's OWN id for the game: start.gg's videogame id (`44087`), a FACEIT game id (`ow2`), a LeagueOS activity (`overwatch`). 82 rows; one spelling names one game, a game can have several (League of Legends has eight FACEIT ids) |

- **The rows come from the scraper's game catalog** (`cen-news-notifications`,
  `worker/src/config.ts` + `additional-games.ts`), whose per-platform ids were
  checked against the providers. Nothing is made up, and nothing is matched by
  name: a `game_id` elsewhere is filled only from a listed spelling.
- **A new platform or game is a row here first** (a migration), then in the
  copies (the scraper keeps cen-sql's in step from its catalog on every run;
  ow-player-data's is a drizzle-ow migration). A `provider` that is not in
  `platforms` is refused by the database, so a new connect needs its row
  before its first link.
- **The team game dropdown lists the games that have art** (`logo_url`,
  `lib/games.ts` `listGames`), not every game: `games` used to hold only what a
  team could pick, and now holds the whole list. Art is given by
  `db/seed/bootstrap.sql`.
- `scripts/shared-lists.test.mjs` runs both migrations against real SQLite and
  checks the master and ow-player-data's copy hold the same rows.
- **Applied to production 2026-12-24, migrations before code** (website-sql
  `0026`, ow-player-data `drizzle-ow/0003`). Code that was live before a
  migration leaves `game_id` empty on the rows it inserts, so once the new
  code is deployed the same fill the migration ran is run once more for
  `pd_matches` and `pd_teams` (and the scraper's and ow-data's tables): the
  commands are in the ow-data and scraper READMEs. A row whose spelling is not
  in `game_aliases` stays empty, by rule.

### Permanent school ids

`schools.id` is given out once and kept (December 2026). Before that it was a
record's position in the upstream dataset, so every regeneration renumbered
the directory and nothing could store one.

- **The registry**, `db/seed/school-ids.json`, maps every key a school has ever
  had (`<country code>|<normalized name>|<primary domain>`) to its id. The
  generator (`scripts/gen-schools-seed.mjs`, rules in `scripts/school-ids.mjs`)
  finds a school by its key, else by its domain alone or its country and name
  alone when that names exactly one school it has not placed, else gives it the
  next number. A found school gains its new key; no key is ever removed and no
  id is ever given to another school.
- **The seeds upsert and delete nothing** (`ON CONFLICT(id) DO UPDATE`): a
  school that leaves the dataset keeps its row and only stops being offered in
  the search (`public/schools.json`).
- **cen-sql's `school_favicons` holds the same ids** (written by the same run),
  so website-sql's `schools` is the master list of schools for both.
- A trial regeneration from the dataset as it stood on 2026-12-24 kept all
  10,268 ids still listed, left the 2 that had gone, and numbered 22 new
  schools from 10,271. `scripts/school-ids.test.mjs` pins the rules and that
  the committed registry, directory and seeds agree.

### Staff & moderation

| App concept | Table | Key mappings |
|---|---|---|
| Extra website access | `staff_roles` | `role` ∈ `owner` \| `admin` \| `moderator` \| `tournament_admin`; `program_id` null = site-wide; `granted_via` ∈ `discord` \| `manual` (NULL = legacy/manual) — `discord` rows are reconciled against the linked Discord role and removed when it is lost, `manual` rows are dashboard-managed and never touched by the sync. Kept separate from `granted_by` because that is a FK to `user.id`: it can't hold a sentinel and goes NULL when the granting account is deleted |
| Discipline history | `moderation_actions` | `action` ∈ `note` \| `warn` \| `kick` \| `ban`; `subject_discord_id` / `subject_email` retain anti-abuse keys after the user row is deleted |

### Teams & rosters

| App concept | Table | Key mappings |
|---|---|---|
| Roster unit | `teams` | college-affiliated (`college_id`) or ad-hoc; `game_id` is the game the team competes in (the card's corner mark); `color` is the member-chosen accent hex (card/hero stripe + logo ring; NULL = brand default — see `lib/teams-shared.ts` `teamColor`); `region`/`timezone` prefilled at creation from the creator's verified college and browser zone; `logo_url` is the `/api/avatars/…` path rather than an absolute URL, so it survives the domain cutover; `disbanded_at` is a **soft delete** — every team query filters `disbanded_at IS NULL`, which also frees the name (hence no unique index on `name`) |
| Membership + permissions | `team_members` | `role` ∈ `manager` \| `captain` \| `coach` \| `player` — the capability tiers in `lib/teams-shared.ts`, distinct from `position` (the in-game role). Leaving flips `status` to `inactive` rather than deleting, so `UNIQUE(team_id, user_id)` turns a rejoin into a reactivation. `sort_order` is that member's own ordering of their teams. `skill_rating` is the member's Overwatch SR (shown on the roster, averaged on the team card); `skill_rating_by` is the reporter's user id (plain text, no FK — compared against this row's `user_id` for self- vs manager-reported, so a player can report their own SR and a manager can report for the team), `skill_rating_at` timestamps the last report |
| Join links | `team_invites` | one reusable `kind = 'link'` per team (its newest non-revoked row is *the* link; rotating revokes and re-inserts) plus single-use `kind = 'targeted'` invites carrying a role; `token` unique, `max_uses` NULL = unlimited |
| Multi-manager deletion | `team_delete_requests` + `team_delete_votes` | a sole manager disbands outright; with several, every *current* manager must approve and one decline cancels — so promoting someone mid-vote correctly re-blocks it. `UNIQUE(request_id, user_id)` = one vote each |

### Tournaments (Challonge-backed) & matchmaking

Challonge runs the bracket (`lib/challonge.ts`, v2.1). These tables are the D1
side of that: identity/lifecycle, our sign-ups mapped to Challonge participants,
and a cached render. Seeds, matches, scores and standings are **not** modeled
here — they live on Challonge and are pulled into `tournament_brackets`.

| App concept | Table | Key mappings |
|---|---|---|
| Tournament | `tournaments` | 6-digit `id` (public identifier; no slug — the URL name segment is derived from `name`); `format` ∈ `single_elim` \| `double_elim` \| `round_robin` \| `swiss` (maps to Challonge `tournament_type`); `status` ∈ `draft` \| `registration` \| `seeding` \| `active` \| `completed` \| `cancelled` (our lifecycle, mapped to Challonge start/finalize/reset in the admin actions); `source = "challonge"` with `external_id` = the Challonge tournament id and `external_url` the deep link, `UNIQUE(source, external_id)`; `max_participants`, `best_of`, `swiss_rounds`, `third_place_match`, `academic_verification_required` (default 1 — every roster member must be VERIFIED to enter), `description` + `banner_url` (the hero blurb + an `/api/avatars/tournament/…` R2 path), registration/roster-lock timestamps, `featured` (boolean — at most one is set; the big hero at the top of the Tournaments tab, cleared on every other row when a new one is featured; falls back to soonest-upcoming when none is set), `version` (bumped on every mutation → forces a snapshot rebuild), `provider_synced_at` (daily lazy Challonge metadata/deletion reconciliation lease), `bracket_generated_at` (set on Start) |
| Competitor | `tournament_participants` | team **XOR** solo user (`CHECK`); `challonge_participant_id` maps our row to the Challonge participant; `seed`; `withdrawn_at` keeps the row but drops it out of every "who is entered" query, including the one-team-per-tournament conflict check. Two `UNIQUE(tournament_id, team_id)` / `(tournament_id, user_id)` indexes close the enter race. No standings columns — Challonge is the scorer |
| Cached bracket | `tournament_brackets` | one row per tournament (`tournament_id` PK): `payload` (the JSON `SnapshotPayload` `lib/challonge.ts` builds and `BracketView` renders), `version` (the tournament version it was built at) and `fetched_at`. Rebuilt from Challonge lazily on read past a status TTL, or immediately when `version` moves (an admin mutation). Workers has no cron — this is the "refresh on read" cache |
| Cached tournament LIST | `tournament_list_cache` | The `default` row holds either the full payload or a length marker for `default:part:0`, `default:part:1` and subsequent rows. The parts and marker are replaced atomically. Fields include `payload` (the enriched `TournamentListEntry[]` the Tournaments tab, the Series tab and the Home board all render, stored as brotli in base64), `built_at`, and `lease_until` (the rebuild lease). One level up from `tournament_brackets` and the same seam: built live the list costs ~2.4k `ext_tournaments` rows (growing ~250 a week since the scraper's upload sweep, 2026-12) incl. ~1.4MB of description prose, an `ext_events` group-by, a ~32k-row aggregate join over `ext_matches` and a full pass of the discovery classifier's regexes — per request, on `/home/` (the landing page), `/tournaments/` and `/series/`. The output is identical for every member (`enrichDiscovery` reads only the global `discovery_*` overlay; the per-member `follows` is a separate query), so it is built once and shared. Rebuilt lazily past a 10-minute TTL by whichever reader wins `lease_until` — the rest serve the stale copy rather than stampeding cen-sql — and dropped immediately by the admin tournament actions. Every failure (no row, bad JSON, D1 error) degrades to building live |
| Linked rules document | `linked_rulebooks` | the text of a document a tournament's rules link to (Google Doc, PDF, Word file, FACEIT rules document), one row per DOCUMENT however many tournaments link it. `id` names it (`gdoc:<id>`, `gpub:<id>`, `drive:<id>`, `faceit:<id>`, `file:<address>`; `lib/rulebooks/address.ts`), `title` is the file's own name, `body` the text as markdown, `pictures` how many pictures were left out, `fingerprint` (reader version + hash of the file) and `etag` tell an unchanged file, `changed_at` is when `body` last became a different text, `read_at` when the file last matched it, `checked_at` when it was last asked for, `last_error` why the last check got no text, `lease_until` who is reading it now. A failed check never touches `body` or `read_at`. **No link to a tournament**: those are in cen-sql, another database, and which documents a tournament links is read from its own rules each time. Written only by `lib/rulebooks/store.ts` when a tournament page opens. Migration `0028`; every read degrades to "nothing saved" without the table |
| External match (connected platform) | `external_matches` | a member's FACEIT / start.gg / Challonge matches for the personal calendar — flat per-user schedule rows: `provider`, `external_id`, `title` (event/tournament name, since external events get no `tournaments` row), `opponent_name`, `round`, `status` ∈ `scheduled` \| `live` \| `finished` \| `cancelled`, `scheduled_at`, optional `tournament_id`. `UNIQUE(user_id, provider, external_id)` (idempotent sync); indexed `(user_id, scheduled_at)` |
| Player advertising themselves | `lfg_profiles` | `status` ∈ `open` \| `paused` \| `placed`; `skill_rating`/`peak_rating` matched against a listing's range; `positions`/`availability` are JSON whose shape is owned by `lib/lfg-shared.ts` — parse through those helpers, never ad hoc. `UNIQUE(user_id, program_id, game_id)` |
| Team advertising open slots | `team_listings` | the mirror shape of the above, plus `skill_min`/`skill_max`, `slots_open`, and a `contact_url` that overrides `teams.discord_invite_url` for this listing only |
| The handshake | `lfg_connections` | `direction` ∈ `player_to_team` \| `team_to_player`; both `listing_id` and `profile_id` are nullable because either side can approach the other cold. `UNIQUE(listing_id, user_id)` — re-approaching updates the row |

### Support tickets (shared with the Discord bot)

D1 is the source of truth; the bot mirrors. `docs/WEBSITE_TICKET_BRIDGE.md` in
the bot repo is the other half of this contract.

| App concept | Table | Key mappings |
|---|---|---|
| The ticket | `support_tickets` | `ticket_number` is the human-facing 4-digit number (unique; bot parity with `ticket-name-0007`) while `id` stays the real key. `user_id` is nullable — the Discord id/name are always captured, so a ticket from someone with no site account still works. `discord_channel_id` is **uniquely indexed**: one channel maps to exactly one ticket, and that is what keeps the two-way mirror aligned. `status` ∈ `open` \| `closed`, `priority` ∈ `low` \| `normal` \| `high` \| `urgent` (NULL = unset), `close_reason` ∈ `manual` \| `inactivity` \| `discord` |
| The conversation | `support_ticket_messages` | `author_type` ∈ `user` \| `staff` \| `system`; `source` ∈ `discord` \| `website` — which side authored it, and the signal that stops a staff reply the bot just posted from round-tripping back in. `discord_message_id` is unique, so replaying a Discord event never duplicates a row. `attachments` is a JSON array of `{url, name}` |
| Staff-only notes | `support_ticket_notes` | never shown to the opener and never mirrored to Discord |
| Outbound work queue | `bot_outbox` | the bot can only make outbound calls, so site→Discord effects are enqueued here and polled: `kind` ∈ `post_message` \| `close_channel` \| `send_transcript` \| `create_ticket`, `status` ∈ `pending` \| `claimed` \| `done` \| `failed`. A claimed-but-un-acked job (bot crashed mid-run) is re-offered after a 60s visibility timeout |

## Relational function form

Relations (PK marked `*`, foreign keys marked `→` and named after the parent they
reference, `?` nullable, `UNIQUE`/`CHECK` inline). Every table also carries
`created_at`; most also `updated_at`; a few carry a single domain timestamp
instead — these bookkeeping columns are omitted below for brevity.

```
-- Tier 1 — identity core (Better Auth)
USER(            *id, name, email UNIQUE, email_verified, image?, two_factor_enabled )
SESSION(         *id, user_id→USER, token UNIQUE, expires_at, ip_address?, user_agent? )
ACCOUNT(         *id, user_id→USER, provider_id, account_id, password?,
                 access_token?, refresh_token?, id_token?, scope?,
                 access_token_expires_at?, refresh_token_expires_at? )
VERIFICATION(    *id, identifier, value, expires_at )
TWO_FACTOR(      *id, user_id→USER, secret, backup_codes, verified,
                 failed_verification_count, locked_until? )

-- Registry and shared lists (the same ids in cen-sql and ow-player-data)
PLATFORMS(       *id, name )
GAMES(           *id, slug UNIQUE, name, logo_url? )
GAME_ALIASES(    *(platform_id→PLATFORMS, alias), game_id→GAMES )
PROGRAMS(        *id, slug UNIQUE, name, description?, game_id→GAMES?, active )

-- Tier 2 — person + cross-cutting satellites (all hang off USER)
PROFILES(        *id, user_id→USER UNIQUE, country?, age_range?, dm_preference?, density,
                 home_layout? )
PLATFORM_IDENTITIES( *id, user_id→USER, provider→PLATFORMS, external_id?, handle?, verified,
                 connected_at?, refreshed_at?,
                 UNIQUE(user_id, provider), UNIQUE(provider, external_id) )
STAFF_ROLES(     *id, user_id→USER, role, program_id→PROGRAMS?, granted_by→USER?,
                 granted_via?, granted_at,
                 UNIQUE(user_id, role, program_id) )
MODERATION_ACTIONS( *id, user_id→USER?, program_id→PROGRAMS?, action, reason?, notes?,
                 subject_discord_id?, subject_email?, actor_user_id→USER?, expires_at? )

-- Program membership + program-specific detail (the extension pattern)
PROGRAM_MEMBERSHIPS( *id, user_id→USER, program_id→PROGRAMS, status?, joined_at, verified_at?,
                 UNIQUE(user_id, program_id) )
COLLEGIATE_REGISTRATIONS( *id, membership_id→PROGRAM_MEMBERSHIPS UNIQUE, college_id→COLLEGES?,
                 user_type?, school_email?, graduation_date?, domain_matched?,
                 referrer?, circumstances? )
COLLEGES(        *id, name, primary_domain? UNIQUE, country?, alpha_two_code?, state_province?,
                 domains?, web_pages?, school_id→SCHOOLS? UNIQUE )

-- Teams & rosters
TEAMS(           *id, program_id→PROGRAMS, game_id→GAMES?, college_id→COLLEGES?,
                 name, tag?, description?, color?, region?, timezone?,
                 discord_invite_url?, logo_url?, created_by_user_id→USER?,
                 disbanded_at? )
TEAM_MEMBERS(    *id, team_id→TEAMS, user_id→USER, role, position?, status, sort_order?,
                 skill_rating?, skill_rating_by?, skill_rating_at?, joined_at, left_at?,
                 UNIQUE(team_id, user_id) )
TEAM_INVITES(    *id, team_id→TEAMS, token UNIQUE, kind, role, note?,
                 created_by_user_id→USER?, max_uses?, use_count, expires_at?, revoked_at? )
TEAM_DELETE_REQUESTS( *id, team_id→TEAMS, requested_by_user_id→USER?, reason?, status,
                 expires_at?, resolved_at? )
TEAM_DELETE_VOTES( *id, request_id→TEAM_DELETE_REQUESTS, user_id→USER, decision,
                 UNIQUE(request_id, user_id) )

-- Tournaments (Challonge-backed; Challonge owns bracket/matches/standings)
TOURNAMENTS(     *id, program_id→PROGRAMS, game_id→GAMES?, source, external_id?, external_url?,
                 name, format, status, max_participants?, best_of, swiss_rounds?,
                 third_place_match, academic_verification_required, starts_at?,
                 ends_at?, registration_opens_at?, registration_closes_at?,
                 roster_lock_at?, rules_url?, featured, version, provider_synced_at?,
                 bracket_generated_at?,
                 UNIQUE(source, external_id) )
TOURNAMENT_PARTICIPANTS( *id, tournament_id→TOURNAMENTS, team_id→TEAMS?, user_id→USER?,
                 registered_by_user_id→USER?, challonge_participant_id?, seed?,
                 checked_in_at?, withdrawn_at?,
                 CHECK( team_id XOR user_id ),
                 UNIQUE(tournament_id, team_id), UNIQUE(tournament_id, user_id) )
TOURNAMENT_BRACKETS( *tournament_id→TOURNAMENTS, payload, version, fetched_at )

-- Matchmaking (LFG / LFT / LFM)
LFG_PROFILES(    *id, user_id→USER, program_id→PROGRAMS, game_id→GAMES?, status,
                 skill_rating?, peak_rating?, positions?, availability?, timezone?,
                 region?, description?, contact_preference?, bumped_at?,
                 UNIQUE(user_id, program_id, game_id) )
TEAM_LISTINGS(   *id, team_id→TEAMS, created_by_user_id→USER?, program_id→PROGRAMS,
                 game_id→GAMES?, status, positions?, skill_min?, skill_max?, slots_open?,
                 availability?, timezone?, region?, description?, contact_url?,
                 expires_at?, bumped_at? )
LFG_CONNECTIONS( *id, listing_id→TEAM_LISTINGS?, profile_id→LFG_PROFILES?, team_id→TEAMS,
                 user_id→USER, direction, status, message?, responded_at?,
                 UNIQUE(listing_id, user_id) )

-- Support tickets (two-way mirror with the Discord bot)
SUPPORT_TICKETS( *id, ticket_number UNIQUE, user_id→USER?, discord_user_id?, discord_username?,
                 discord_channel_id? UNIQUE, discord_channel_name?, category?, subject?,
                 status, priority?, assigned_to_user_id→USER?, close_reason?,
                 closed_by_user_id→USER?, warning_sent, last_activity_at, closed_at? )
SUPPORT_TICKET_MESSAGES( *id, ticket_id→SUPPORT_TICKETS, author_type, author_user_id→USER?,
                 author_discord_id?, author_name, content, attachments?, source,
                 discord_message_id? UNIQUE )
SUPPORT_TICKET_NOTES( *id, ticket_id→SUPPORT_TICKETS, author_user_id→USER?, body )
BOT_OUTBOX(      *id, kind, ticket_id→SUPPORT_TICKETS?, payload, status, attempts, claimed_at? )

-- Reference / registration support
SCHOOLS(         *id, name, country, alpha_two_code, state_province?, domains, web_pages )
SCHOOL_EMAIL_VERIFICATIONS( *id, user_id→USER UNIQUE, email, code_hash, expires_at,
                 attempts, send_count, first_sent_at, last_sent_at, verified_at? )
PARENTAL_CONSENTS( *id, user_id→USER UNIQUE, parent_email, token_hash, status,
                 consented_at?, consent_ip?, expires_at,
                 send_count, first_sent_at, last_sent_at )
```

Functional dependencies (identity + natural / unique keys):

```
id                                            → all attributes of its relation   (every table)
user.email                                    → user.id           (UNIQUE)
session.token                                 → session.id        (UNIQUE)
programs.slug / games.slug                    → that relation's id (UNIQUE)
(tournaments.source, external_id)             → tournaments.id    (UNIQUE; draft rows null external_id)
profiles.user_id                              → profiles.id       (1:1 with user)
(platform_identities.user_id, provider)       → platform_identities.id
(platform_identities.provider, external_id)   → platform_identities.id
(program_memberships.user_id, program_id)     → program_memberships.id
collegiate_registrations.membership_id        → collegiate_registrations.id   (1:1 with membership)
school_email_verifications.user_id            → school_email_verifications.id (one active code / user)
parental_consents.user_id                     → parental_consents.id          (one active request / user)
colleges.primary_domain                       → colleges.id
(team_members.team_id, user_id)               → team_members.id
team_invites.token                            → team_invites.id
(team_delete_votes.request_id, user_id)       → team_delete_votes.id
(lfg_profiles.user_id, program_id, game_id)   → lfg_profiles.id
(lfg_connections.listing_id, user_id)         → lfg_connections.id
(tournament_participants.tournament_id, team_id) → tournament_participants.id
(tournament_participants.tournament_id, user_id) → tournament_participants.id
(external_matches.user_id, provider, external_id) → external_matches.id
support_tickets.ticket_number                 → support_tickets.id
support_tickets.discord_channel_id            → support_tickets.id   (the mirror's alignment key)
support_ticket_messages.discord_message_id    → support_ticket_messages.id (mirror idempotency)
```

Entity navigation as total (→) / partial (⇀) functions, plus relations (⊆) and
one exclusive-or (⊕):

```
owner      : PROFILES / PLATFORM_IDENTITIES / PROGRAM_MEMBERSHIPS / STAFF_ROLES /
             TEAM_MEMBERS / SCHOOL_EMAIL_VERIFICATIONS / PARENTAL_CONSENTS /
             TWO_FACTOR / LFG_PROFILES → USER
program    : PROGRAM_MEMBERSHIPS / TEAMS / TOURNAMENTS / LFG_PROFILES /
             TEAM_LISTINGS → PROGRAMS                       (STAFF_ROLES ⇀ PROGRAMS)
game       : PROGRAMS / TEAMS / TOURNAMENTS / LFG_PROFILES / TEAM_LISTINGS ⇀ GAMES
detail     : PROGRAM_MEMBERSHIPS ↔ COLLEGIATE_REGISTRATIONS (1:1 — the program-specific extension)
college    : COLLEGIATE_REGISTRATIONS / TEAMS ⇀ COLLEGES
team       : TEAM_MEMBERS / TEAM_INVITES / TEAM_DELETE_REQUESTS / TEAM_LISTINGS → TEAMS
vote       : TEAM_DELETE_VOTES → TEAM_DELETE_REQUESTS × USER  (unanimity judged vs the CURRENT managers)
tournament : TOURNAMENT_PARTICIPANTS / TOURNAMENT_BRACKETS → TOURNAMENTS
competitor : TOURNAMENT_PARTICIPANTS → TEAMS ⊕ USER                        (exactly one; CHECK)
bracket    : TOURNAMENT_BRACKETS ⇀ TOURNAMENTS  (1:1 cached Challonge render)
roster     ⊆ TEAMS × USER                                                  (many-to-many via TEAM_MEMBERS)
market     : LFG_CONNECTIONS → TEAMS × USER, ⇀ TEAM_LISTINGS, ⇀ LFG_PROFILES
ticket     : SUPPORT_TICKET_MESSAGES / SUPPORT_TICKET_NOTES → SUPPORT_TICKETS
             (BOT_OUTBOX ⇀ SUPPORT_TICKETS)
opener     : SUPPORT_TICKETS ⇀ USER          (NULL when only a Discord id is known)
discord    : USER ⇀ PLATFORM_IDENTITIES[provider='discord']   -- the bot's join key

-- a member's full record is the fan-out from USER; a new program P adds a row to
-- PROGRAMS and a relation  P_DETAILS → PROGRAM_MEMBERSHIPS (1:1), exactly as
-- COLLEGIATE_REGISTRATIONS does, without touching USER or its other satellites.
```

## Graph view

Entity-relationship graph (Mermaid):

```mermaid
erDiagram
    USER                    ||--o| PROFILES                : "user_id"
    USER                    ||--o| TWO_FACTOR              : "user_id"
    USER                    ||--o{ PLATFORM_IDENTITIES     : "user_id"
    USER                    ||--o{ STAFF_ROLES             : "user_id"
    USER                    ||--o{ MODERATION_ACTIONS      : "user_id"
    USER                    ||--o{ PROGRAM_MEMBERSHIPS     : "user_id"
    USER                    ||--o{ TEAM_MEMBERS            : "user_id"
    USER                    ||--o| SCHOOL_EMAIL_VERIFICATIONS : "user_id"
    USER                    ||--o| PARENTAL_CONSENTS       : "user_id"
    USER                    ||--o{ LFG_PROFILES            : "user_id"
    USER                    ||--o{ SUPPORT_TICKETS         : "user_id"
    GAMES                   |o--o{ PROGRAMS                : "game_id"
    PLATFORMS               ||--o{ PLATFORM_IDENTITIES     : "provider"
    PLATFORMS               ||--o{ EXTERNAL_MATCHES        : "provider"
    PLATFORMS               ||--o{ GAME_ALIASES            : "platform_id"
    GAMES                   ||--o{ GAME_ALIASES            : "game_id"
    SCHOOLS                 |o--o| COLLEGES                : "school_id"
    PROGRAMS                ||--o{ PROGRAM_MEMBERSHIPS     : "program_id"
    PROGRAMS                ||--o{ TEAMS                   : "program_id"
    PROGRAMS                ||--o{ TOURNAMENTS             : "program_id"
    PROGRAM_MEMBERSHIPS     ||--o| COLLEGIATE_REGISTRATIONS : "membership_id"
    COLLEGES                |o--o{ COLLEGIATE_REGISTRATIONS : "college_id"
    COLLEGES                |o--o{ TEAMS                   : "college_id"
    TEAMS                   ||--o{ TEAM_MEMBERS            : "team_id"
    TEAMS                   ||--o{ TEAM_INVITES            : "team_id"
    TEAMS                   ||--o{ TEAM_DELETE_REQUESTS    : "team_id"
    TEAMS                   ||--o{ TEAM_LISTINGS           : "team_id"
    TEAM_DELETE_REQUESTS    ||--o{ TEAM_DELETE_VOTES       : "request_id"
    TEAMS                   |o--o{ TOURNAMENT_PARTICIPANTS : "team_id"
    TEAM_LISTINGS           |o--o{ LFG_CONNECTIONS         : "listing_id"
    LFG_PROFILES            |o--o{ LFG_CONNECTIONS         : "profile_id"
    TOURNAMENTS             ||--o{ TOURNAMENT_PARTICIPANTS : "tournament_id"
    TOURNAMENTS             ||--|| TOURNAMENT_BRACKETS      : "tournament_id"
    SUPPORT_TICKETS         ||--o{ SUPPORT_TICKET_MESSAGES : "ticket_id"
    SUPPORT_TICKETS         ||--o{ SUPPORT_TICKET_NOTES    : "ticket_id"
    SUPPORT_TICKETS         |o--o{ BOT_OUTBOX              : "ticket_id"

    PLATFORM_IDENTITIES {
        text id PK
        text user_id FK
        text provider
        text external_id
        text handle
        int  verified
    }
    PROGRAM_MEMBERSHIPS {
        text id PK
        text user_id FK
        text program_id FK
        text status
        int  verified_at
    }
    COLLEGIATE_REGISTRATIONS {
        text id PK
        text membership_id FK
        text college_id FK
        text user_type
        text school_email
        int  domain_matched
    }
    TEAMS {
        text id PK
        text program_id FK
        text college_id FK
        text name
        text logo_url
        int  disbanded_at
    }
    TOURNAMENT_PARTICIPANTS {
        text id PK
        text tournament_id FK
        text team_id FK
        text user_id FK
        text challonge_participant_id
        int  seed
        int  withdrawn_at
    }
    TOURNAMENT_BRACKETS {
        text tournament_id PK
        text payload
        int  version
        int  fetched_at
    }
    SUPPORT_TICKETS {
        text id PK
        int  ticket_number
        text user_id FK
        text discord_channel_id
        text status
        text priority
    }
    SUPPORT_TICKET_MESSAGES {
        text id PK
        text ticket_id FK
        text author_type
        text source
        text discord_message_id
    }
```

Data-flow graph — how the app's surfaces write into the shared schema:

```mermaid
flowchart LR
    subgraph acct["Accounts & registration"]
        SU[sign up] --> U[(user)]
        U --> AC[(account / session)]
        TF[enroll 2FA] --> TWO[(two_factor)]
        DL[link Discord] --> PI[(platform_identities)]
        REG[register] --> PR[(profiles)]
        REG --> PM[(program_memberships)]
        REG --> CR[(collegiate_registrations)]
        CR --> COL[(colleges)]
        REG --> SEV[(school_email_verifications)]
        SEV -. verify code .-> PM
        REG -. "minor 13-17" .-> PC[(parental_consents)]
        PC -. parent confirms .-> PM
    end
    subgraph brk["Teams & tournaments (Challonge-backed)"]
        PROG[(programs)] --> T[(tournaments)]
        GM[(games)] --> T
        T -. "challonge v2.1" .-> CH{{Challonge}}
        CH -. snapshot .-> TB[("tournament_brackets — cached bracket")]
        T --> TB
        TM[(teams)] --> TP[(tournament_participants)]
        U --> TP
        TP -. "challonge_participant_id" .-> CH
        T --> EM[("external_matches — connected sites")]
        U --> EM
        TM --> RM[(team_members)]
        U --> RM
        TM --> TI[(team_invites)]
        TI -. redeem .-> RM
        TM --> TDR[(team_delete_requests)] --> TDV[(team_delete_votes)]
        TDV -. unanimous .-> TM
    end
    subgraph sup["Support tickets — two-way with the bot"]
        DISC["Discord bot"] -- "POST /api/bot/* (HMAC)" --> SUP[(support_tickets)]
        SUP --> SMSG[(support_ticket_messages)]
        DASH["staff dashboard"] --> SMSG
        DASH --> SNOTE[(support_ticket_notes)]
        DASH --> OUT[(bot_outbox)]
        OUT -- "GET /api/bot/outbox — poll + ack" --> DISC
        PI -. "discord id -> account" .-> SUP
        PM -. MANUAL_REVIEW .-> OUT
    end
```

## Hierarchical views

A member's record — everything fans out from one `user` row:

```
User  (Better Auth: + session, account, verification, two_factor)
├─ Profile             country, age range, dm pref, density, home layout    1:1
├─ Platform Identity   discord / battlenet / faceit / startgg / challonge / steam  0..n
├─ Staff Role          owner / admin / moderator / tournament_admin        0..n
├─ Program Membership  status (per program)                                0..n
│  └─ Collegiate Registration  school email, grad date ─→ College          1:1 detail
├─ Parental Consent    minors 13-17; pending until a parent confirms       0..1
├─ Team Membership     role, position ─→ Team ─→ College                   0..n
├─ LFG Profile         one advertisement per program + game                0..n
├─ Sign-Up Form        built by the member (owner) ─→ Items             0..n
├─ Sign-Up Response    one per form; snapshot values per item            0..n
├─ Support Ticket      opened from Discord or the site                     0..n
└─ Moderation Action   note / warn / kick / ban                            0..n
```

A tournament — a Challonge-backed shell in D1 (the bracket itself is on Challonge):

```
Program  (+ Game)
└─ Tournament   format, status, best_of; source="challonge", external_id
   ├─ Participant   team XOR solo user; seed, challonge_participant_id
   │  └─ Team ─→ Roster  (Team Members ─→ Users)
   └─ Cached bracket   tournament_brackets.payload  ◀── pulled from Challonge (v2.1)
```

A support ticket — one thread, two front ends:

```
Support Ticket   number, status, priority, assignee, discord_channel_id
├─ Message       author_type (user/staff/system) × source (discord/website)   0..n
├─ Note          staff-only, never mirrored                                   0..n
└─ Outbox Job    post_message / close_channel / send_transcript / create_ticket
                 — polled and executed by the bot, then acked                 0..n
```

---

## Surface & status

| Area | Tables | Status |
|---|---|---|
| Accounts & auth | `user`, `session`, `account`, `verification` | **Live** — email/password + Discord OAuth; Battle.net is link-only (Blizzard returns no email) |
| Two-factor | `two_factor` | **Live** — TOTP + email codes, backup codes, account lockout |
| Profile & identities | `profiles`, `platform_identities` | **Live** — Discord and Battle.net mirrored; FACEIT / start.gg / Challonge connect-only (OAuth + schema wired, cards under Integrations); Steam schema-ready |
| Collegiate registration | `program_memberships`, `collegiate_registrations`, `colleges`, `schools`, `school_email_verifications` | **Live** — school-email verification; the manual path routes to the staff queue |
| Parental consent | `parental_consents` | **Live** — under-13 refused, 13–17 double-opt-in by email |
| Staff access | `staff_roles` | **Live** — admin dashboard grants/revokes, plus the Discord-role sync |
| Moderation | `moderation_actions` | Schema-ready — **no code writes it yet** |
| Teams & rosters | `teams`, `team_members`, `team_invites`, `team_delete_requests`, `team_delete_votes` | **Live** — create, invite links, roster management, multi-manager delete vote, soft disband, staff team editing |
| Tournaments (Challonge) | `tournaments`, `tournament_participants`, `tournament_brackets` | **Live** — staff create/configure/seed/start/finalize/reset/delete against Challonge v2.1 (`lib/challonge.ts`); teams self-register (adds a Challonge participant, linking the captain's connected Challonge account); the branded public bracket at `/t/<id>/` (the internal tournament's canonical, indexed URL) renders the cached snapshot. Needs `CHALLONGE_API_V1_KEY`; degrades cleanly without it. Staff enter results; captain self-reporting is deferred |
| Cross-site schedule & calendar | `external_matches`, `tournament_participants` | The connect OAuth (FACEIT / start.gg / Challonge) is live; the lazy sync (`lib/schedule.ts`) pulls each connected member's matches/tournaments into `external_matches` on read, and `/schedule` renders them. Live-verified for Challonge; FACEIT/start.gg adapters are code-complete against documented shapes, pending live tokens |
| Matchmaking (LFG/LFM) | `lfg_profiles`, `team_listings`, `lfg_connections` | Schema-ready — `team_listings` is written by the team actions; `lfg_profiles` / `lfg_connections` have no code yet and the browse/apply UI is WIP |
| Support tickets | `support_tickets`, `support_ticket_messages`, `support_ticket_notes`, `bot_outbox` | **Live** — staff queue, two-way Discord mirror, outbox bridge |
| Sign-up forms | `signup_forms`, `signup_form_items`, `signup_responses`, `signup_response_values` | **Built** — any member builds a form from requirement buckets + questions and shares `/f/<id>/`; per-person entries, CSV/PDF export and per-platform handle lists. Team entries deferred to the team revamp (see "Sign-up forms" below) |
| Reference data | `games`, `programs` | `games` is the shared list of every game (43 rows, seeded by migration `0026`: see "Shared lists"). `db/seed/bootstrap.sql` seeds the program `collegiate-overwatch` and gives **five games their art** — `overwatch`, `valorant`, `cs2`, `league-of-legends`, `rocket-league` — a `logo_url` pointing at a file under `public/brand/games/`. A game with art is one a team can pick. `logo_url` is the brand art for the game mark: a `/public` path (drop the file at `public/brand/games/<slug>.svg`) or absolute URL. The games that have art are read by `lib/games.ts` (`listGames`) to populate the **team game dropdown** ("what are you competing in", on team creation and settings — `teams.game_id`); the game supplies the card's corner **mark** (`components/brand/GameLogo`), while the card's **colour** is the member-chosen `teams.color` (not game-derived). Tournament creation is still hardcoded to Overwatch (`GAME_OVERWATCH_ID` in `app/admin/tournaments/actions.ts`); add a game by adding a row here plus its SVG. External (cen-sql-scraped) tournaments have no `games` row at all, so `components/brand/GameLogo` also matches their free-text game name against a `KNOWN_GAME_LOGOS` table (normalized, so "CS2" / "Counter-Strike 2" resolve alike) before falling back to a name monogram; `public/brand/games/` has ready-to-use art for `cs2`, `valorant`, `league-of-legends` and `rocket-league` this way even though only Overwatch has a D1 row. Source/platform marks (top-left) are inline in `components/brand/SourceLogo`, sharing real art with `components/brand/ProviderMark` for challonge/faceit/startgg; the Commons mark is real org art at `public/brand/sources/commons.svg` |

Schema source of truth: [`db/schema.ts`](schema.ts). Migrations:
[`drizzle/`](../drizzle). Full rebuild: [`db/reset/drop-all.sql`](reset/drop-all.sql)
+ [`db/seed/bootstrap.sql`](seed/bootstrap.sql).

## Sign-up forms

Migration `0025_fair_kulan_gath.sql` adds four **website-sql** tables (Layer 11 in
`db/schema.ts`). The Overfault checklist, generalized: a form is a set of
requirement buckets plus organizer questions, shared as `/f/<id>/`.

| Feature | Table | Relationship / retained state |
| --- | --- | --- |
| The form | `signup_forms` | `id` PK is a random 10-char base62 string and also the public id in `/f/<id>/` (unguessable, so a draft can't be reached by counting). `owner_user_id → user.id` **cascade** (nobody else may read the responses, so they go with the owner). `status` ∈ `draft` \| `open` \| `closed`, optional `closes_at`; `host_name` (free-text "Hosted by" — there is no organization model yet), Markdown `description`, and `event_url` + `event_platform` ∈ `challonge` \| `startgg` \| `faceit` \| `leagueos` \| `other` — a pointer only, since we host no brackets for organizers |
| Requirements **and** questions | `signup_form_items` | `form_id → signup_forms.id` cascade. `kind` is the registry key in `lib/signup-forms-shared.ts`: requirement kinds (`account_email`, `academic`, `discord`, `discord_server`, `battlenet`, `ow_public`, `ow_rank`, `faceit`, `startgg`, `challonge`) appear at most once per form; question kinds (`short_text`, `long_text`, `single_choice`, `multi_choice`, `checkbox`) repeat and are ordered by `position`. `required` (an optional requirement is shared when met and never blocks). `config` JSON per kind — `academic {domains}`, `discord_server {guildId, inviteUrl, serverName}`, choice questions `{options}` — normalized on every write and every read. **A new bucket is a new `kind` value, never a migration** — the `platform_identities` rule applied to forms |
| A member's entry | `signup_responses` | `form_id` + `user_id → user.id` (both cascade), `UNIQUE(form_id, user_id)` — re-submitting updates the one row; `status` ∈ `submitted` \| `withdrawn` (withdrawn rows drop out of every export), `submitted_at` (first) + `updated_at` (latest) |
| What the entry shared | `signup_response_values` | `response_id` + `item_id` (both cascade — removing a question removes its answers), `UNIQUE(response_id, item_id)`. `value` JSON is a question's answer or a requirement's **evidence as submitted**: `{email}`, `{school, memberType, emailDomain}`, `{handle, id}` per linked platform, `{battletag}`, `{public}`, `{season, tank, damage, support, open, capturedAt}` for rank. `met` is set for requirements only (NULL for questions). A submit replaces the whole set in one `db.batch` |

**Verification is per person, evidence is per form.** The checks read the
member's existing records (`collegiate_registrations` via the collegiate
membership, `account` + `platform_identities`, the OW registry in
`ow-player-data`), so a member verifies once and every form — and Overfault —
reuses it. What a form stores is a *snapshot* of exactly what each item shared at
submission, so the organizer's export doesn't drift when a handle changes later,
and nothing the form didn't ask for is ever readable by its owner. The academic
record still lives under the `collegiate-overwatch` program membership; that is
where Overfault and `/verify/academic/` both write it.

**Importable to any supported site.** None of start.gg, FACEIT or LeagueOS
accepts an organizer's roster over an API (start.gg's public mutations cover
seeding/brackets/reporting only and its Bulk Add tool is singles-only, 50 per
paste; FACEIT's Data API is read-only and teams join by invite; LeagueOS exposes
only anonymous public reads). Challonge does (`participants/bulk_add`), but only
into tournaments the caller can write. So the portable form of a roster is each
platform's **own handle**, snapshotted per provider in `signup_response_values`
and laid out by `PLATFORM_LISTS` the way that platform's admin tools take it.
Team entries are deferred to the team revamp; they will hang off
`signup_responses` with the same per-provider snapshots, and a per-provider link
table (entry → provider participant id + reconcile state) is the planned home
for reading a platform's entrant list back and matching it to our rosters.

```mermaid
erDiagram
  user ||--o{ signup_forms : owns
  signup_forms ||--o{ signup_form_items : asks
  signup_forms ||--o{ signup_responses : receives
  user ||--o{ signup_responses : submits
  signup_responses ||--o{ signup_response_values : shares
  signup_form_items ||--o{ signup_response_values : answers
```

## Tournament discovery overlays

Migration `0023_pale_hex.sql` adds five **website-sql** tables. Provider projection
records remain read-only to Commons; these relationships are joined by stable
string IDs in application code.

| Feature | Table | Relationship / retained state |
| --- | --- | --- |
| Organization and series profiles | `discovery_profiles` | `id` PK; `kind`, name, description, website; optional `owner_id → user.id` is a reviewed claim, never inferred ownership |
| Reviewed tournament labels and memberships | `discovery_overrides` | `tournament_id` PK → either provider ID or internal tournament ID by application lookup; JSON audience/venue/competition/organization/series/featured facts, reviewer FK, monotonic revision time |
| Source-account turnover | `discovery_identities` | `id` PK is approval submission ID; exact source identity indexed with `valid_from`; organization ID, exclusive `valid_to`; future rules cannot rewrite prior starts |
| Corrections, claims and reversible review | `discovery_submissions` | Submitter/reviewer FKs; target ID, evidence, proposed/reviewed JSON, pending/approved/rejected/reverted status; `previous_data` records previous override data, reviewer and timestamp for ordered undo |
| Followed organizations/series | `discovery_follows` | User FK plus target ID; unique `(user_id, target_id)` prevents duplicate follows |

```mermaid
erDiagram
  user ||--o{ discovery_follows : follows
  user ||--o{ discovery_submissions : submits
  user o|--o{ discovery_profiles : verified_owner
  user o|--o{ discovery_overrides : reviews
  discovery_profiles ||..o{ discovery_follows : target
  discovery_profiles ||..o{ discovery_identities : organization
  discovery_profiles ||..o{ discovery_overrides : organization_or_series
  discovery_submissions ||..o| discovery_identities : learns
```

Dotted relationships are application-level references, not database foreign keys:
profile IDs can initially be computed from source records. A follow or approved
assignment materializes the profile for URL stability. JSON override references
must name a catalog profile of the correct kind. User deletion cascades personal
follows/submissions and clears profile ownership/reviewer references; it does not
remove the provider's tournament.

Review transitions and their before-images use one atomic D1 batch. Unique
transient reservation statuses are visible only inside that transaction;
failures roll back all effects. Undo restores the previous revision timestamp as
well as data, allowing multiple approvals to be unwound newest-first. Core reset
inventory includes all five tables. See the [discovery guide and checklist](../docs/dashboard-guide.md#tournament-discovery)
for classification boundaries and the source-data audit.
