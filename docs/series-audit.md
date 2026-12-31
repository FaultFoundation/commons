# Tournament source readiness — December 31, 2026

**Proceed with a pilot source. Hold bulk onboarding until identity, replay and
coverage checks work across providers.** The catalog is a strong base for
listing events. Team histories, cross-platform identities and inferred league
membership need different guarantees. A source can qualify for listing while
its results remain unavailable for statistics.

Read-only production checks around 00:35–00:41 UTC against cen-sql through
migration 0041, website-sql and ow-player-data. The collector continued writing
during the checks. Counts below are individual snapshots. The scope was the
tournament pipeline and shared reference data. No independent crawl, manual
truth set, or review of member records was performed.

## Implementation since the audit

These measurements precede the branch changes. The Commons now projects
match and standing entrant IDs. Names stay on screen. Links use provider
IDs even if their cosmetic title changes. The collector now looks up
start.gg by ID on deep reads. The local mirror migration 0031 must stay
local. Website 0029 and player 0004 add the missing FACEIT mapping.
The shared-list suite checks a sibling collector checkout automatically.
Set CEN_REPO to require an explicit checkout in CI.

The collector branch adds 0042 and a per-provider capabilities registry.
Migrate before enabling SOURCE_QUALITY. Its README covers previewing
repair-entrants. This targeted repair fills historical competitor links
without rewriting results, and depends on the provider still serving
those records. It does not recreate unavailable provider history.

Recomputing 37,346 automatic links found zero flag or score discrepancies.
Only 1,424 links had tier-one evidence. The last query in the audit SQL
samples up to 50 per source, flag and evidence class. Blind the reviewer
to scores, compare against independent schedules and keep the review
outside the repository. Add verdict (correct, incorrect or uncertain)
to each sampled row and run `node scripts/validate-league-links.mjs reviews.json`.
Wilson intervals describe adjudicated links in each stratum. Results can
be correlated within organizers. Do not pool raw counts or use this sample
to claim recall. No independently labeled review has been completed.

The list cache splits above 1,500,000 ASCII characters per row. The local
24,000-listing stress test checks a multi-row round trip, rollback on write
failure and cleanup after shrinking. Measure latency and memory on Cloudflare
before expanding collection. The LeagueOS regression now runs against the
current All, Active and Concluded views.

## What we can rely on

One snapshot contained 52,789 game listings under 42,774 provider tournament
IDs, including 41,914 start.gg history tiles. A tournament covering several
games contributes several listings. These IDs do not deduplicate real events
advertised on multiple sites. All game IDs were populated and a separate
check found zero broken or mismatched parent keys.

| Excluding history tiles | Listings | Parents | Full read recorded | Start known | End known | Organizer ID |
|---|---:|---:|---:|---:|---:|---:|
| start.gg | 7,957 | 5,897 | 7,756 | 7,957 | 7,957 | 7,017 |
| FACEIT | 1,708 | 1,708 | 1,704 | 1,539 | 404 | 1,280 |
| LeagueOS | 1,204 | 1,204 | 1,202 | 1,203 | 1,121 | 873 |
| Discord | 6 | 6 | 0 | 0 | 0 | 0 |

All non-history rows had names and HTTPS URLs. Treat Discord announcements
separately. A full read means the collector recorded a successful refresh at
some point. It does not establish that every field exists or remains current.
In particular, 169 undated FACEIT listings had a past signup deadline.
Keep unknown dates unknown.

Of 1,384 future-dated listings, 1,366 had a full read and none of those reads
was over a day old. The 18 exceptions were all start.gg, including four with
at least three source misses. Of 22 future start.gg listings without events,
four had a full read. Check whether their selected game was removed before
retrying. The provider may legitimately return no event for a game.

These figures measure stored coverage. The latest coverage reports for
start.gg and FACEIT each found one missing listing and neither was overdue.
Only one coverage run for each was recorded in the seven-day window.
LeagueOS had two runs and 27 writes. Compare complete provider enumerations
for the same games, regions and date range over successive days before
claiming recall. Preserve excluded categories and incomplete pages separately.

## Highest priorities

### 1. Use entrant IDs throughout results

In the checked sample all 225,076 standings and 484,858 participant rows linked
to an entrant in the right event. Yet 13,457 start.gg participant rows lacked
a person link, and LeagueOS had no participant rows. An entrant need not be a
known person. Among non-history events reporting positive attendance, 203 of
1,023 FACEIT, 167 of 8,265 start.gg and one of 5,675 LeagueOS events had no
entrant rows. Check roster availability and event stage before treating this
as lost data.

For decided matches with two nonblank names, excluding bye and TBD, **every
match in the older or unknown refresh cohort lacked at least one entrant ID**.
The recent cohort was substantially better. All apparent recent FACEIT gaps
before filtering were byes. Prioritize replay of the older listings and check
recent exceptions on LeagueOS and start.gg separately. Refresh age is the
tournament's, not the time the match was played.

The collector's `worker/src/db.ts` deliberately leaves unknown IDs unresolved.
Keep that rule. The Commons currently uses normalized names in
`lib/tournament-format.ts`, `lib/round-robin-shared.ts` and bracket logic.
Distinct IDs shared a trimmed, lowercased match label in 126 LeagueOS,
71 start.gg and six FACEIT events. This demonstrates ambiguity, without
establishing that every affected page shows an error. Project both entrant IDs
through `db/cen-schema.ts` and `lib/external-tournaments.ts`. Use them for
grouping, standings and connectors. Where IDs are absent, show labels and
avoid assigning ambiguous results. Test duplicate names, renames, byes,
forfeits and placeholders. Investigate two raw LeagueOS self-pairings and
three start.gg finishes before starts before using them for records.

### 2. Make shared reference data verifiable

All three live lists agreed on 43 game IDs and seven platform IDs. Comparing
all (platform_id, alias, game_id) triples exposed one difference. Only cen-sql
had FACEIT `codmw4` mapping to `cod-modern-warfare-iv`. LeagueOS has a separate
alias with the same spelling. Six FACEIT listings used this game. The checked
player tables currently had no null game IDs. Correct the two missing copies
through reviewed migrations and generate future updates from one catalog.
Compare the actual triples on all three targets before enabling a provider.
The current shared-list test compares two migrations and passes despite this drift.

Only 457 of 1,838 platform school records mapped to a master school, covering
7,045 of 15,944 entrant-school links. Of those 457, 454 used exact name,
two name and state, one alias. Separate out-of-scope schools from unresolved
ones, prioritize frequent schools, and review campus, state and domain
conflicts. Keep the platform school even when no master ID exists.

### 3. Separate evidence from accuracy

All 36,797 confirmed or corroborated league links checked had evidence and
consistent parent keys. All were automatic. Another 549 were probable and
held back. The collector's `league-match.ts` describes uncalibrated weights.
The display threshold of 70 is a score, not a probability. Keep platform
declarations separate from inferred links. Organizer matching is deliberately
disabled in `organizer-match.ts`. No candidate rows existed. Do not infer
cross-platform identity from an account mapping. Seven non-history start.gg
listings referenced an unresolved organizer account, six of them upcoming.

Before automating further, independently label a stratified sample by provider,
evidence type and score band, including unlinked candidates, near-threshold
cases and same-name organizers. Hold out entire organizers when tuning.
Report precision with confidence intervals for displayed links and missed
links against independently enumerated league schedules. Keep the planned
300-link organizer review separate. Preserve manual decisions through replay.

### 4. Validate dates, recovery and capacity

Eight FACEIT and four LeagueOS listings ended before starting, all historical.
One FACEIT signup interval ran backwards. Raw signup deadlines exceeded the
end for 1,303 start.gg and 30 LeagueOS listings, including 163 future start.gg
listings. The Commons takes the earlier event and tournament close and also
reads signup state. Compare the effective answer against the provider before
changing public status. Retain raw values, flag contradictions and withhold
unsupported registration claims. Do not silently swap dates or invent an end.

Over seven days 289 of 334 start.gg refresh runs and 95 of 166 FACEIT runs
were partial. The latest linked refresh errors affected only 30 and 33
distinct listings respectively. Four upcoming start.gg listings lacked a
later full refresh after an error. Monitor unresolved IDs, age and consecutive
misses alongside run status. The collector deliberately omits first_seen_at
on older imports. Use a separate ingestion timestamp for age monitoring.

The default list cache in website-sql measured 1,444,942 bytes in a single
value. The project records a previous size-related failure. Test with twice
the current listing volume before expansion. Split the payload if necessary,
publish a version only after all parts are saved, and verify that a failed
refresh leaves the previous complete version readable.

## Admission checks for each new source

1. **Declare capabilities once.** Extend the collector's NormalizedTournament
   and source registry with explicit support for schedules, rules, fees,
   registration, events, entrants, people, matches and results. Record units,
   time zones, pagination, limits and stable ID scope. Distinguish unsupported,
   absent, withheld, incomplete and stale from zero or false. Exercise a
   fourth provider through coverage, refresh, organizer routing, league display
   and signup logic. Source-specific branches still exist in those paths.
2. **Make corrections replayable.** Retain permitted, minimized source facts
   with source ID, observation time, run ID, adapter version and completeness
   per section. Keep restricted personal data out of fixtures and logs.
   Re-normalize a saved example twice with stable IDs and no duplicate children.
   Simulate a truncated page, outage, explicit removal, restoration and manual
   correction. A partial read must never clear a known-good section.
3. **Run in shadow first.** Compare provider IDs against stored IDs over two
   complete discovery cycles. Resolve unexplained omissions over 24 hours,
   broken parents, unknown game mappings and contradictory published dates.
   Verify the same listing on list, detail, schedule and bracket views. Enable
   results independently once real sides resolve uniquely or are explicitly
   withheld. These are proposed release criteria.
4. **Repeat the audit.** Run [the read-only checks](../scripts/audit-source-quality.sql)
   individually on cen-sql. Record UTC time and compare by source and cohort.
   On each database compare the ordered results of
   `SELECT platform_id, alias, game_id FROM game_aliases ORDER BY 1,2,3`
   and the sorted IDs from games and platforms. On website-sql measure
   `SELECT id, length(CAST(payload AS BLOB)), built_at FROM tournament_list_cache`.

Local verification ran the shared-lists, external-tournaments, stored-leagues,
discovery, tournament-status, statistics-formats and leagueos Node suites.
116 of 117 passed. The LeagueOS screenshot fixture calls the removed
`leagueosSections` helper. Port its Ohio and Indiana assertions to the current
profile grouping path before relying on season regression coverage.

---

# Historical series layer audit — September 10, 2026

The provider parent is retained in `providerParentId` / `providerParentName`. `organizationId` remains available for reviewed organization identities. `seriesId` now identifies a competition within that parent. Historical parent profile links resolve as organizer pages.

Series grouping normalizes explicit seasons, academic years, game labels and installments. It preserves named competitions and distinct programs. Dates never manufacture a season; uncertain records keep their parent and remain unassigned to a series.

## Current data

Read-only audit of 4,716 live rows (2,437 start.gg, 1,179 FACEIT and 1,100 LeagueOS), before correcting the five missing Lalter organizer names.

| Provider | Rows | Parent linked | Series assigned | Distinct series |
|---|---:|---:|---:|---:|
| faceit | 1179 | 252 | 200 | 157 |
| leagueos | 1100 | 1100 | 954 | 365 |
| startgg | 2437 | 1194 | 577 | 388 |

These are classification counts, not a claim that every inferred singleton is a league. The UI shows recurring groups and explicit named seasons for other providers. LeagueOS now shows one card per provider league, with its seasons/programs and games nested on the league profile. The classification counts below remain season identities, not top-level card counts.

## NECC

318 stored tournaments retain one parent. 312 classify into the following 12 series; six undated game signup records retain their parent without a guessed season.

| Series | Tournaments |
|---|---:|
| NECC · Fall 2023 | 33 |
| NECC · Fall 2023 · Samsung Fall Open | 3 |
| NECC · Fall 2024 | 48 |
| NECC · Fall 2024 · Mashup Tournament | 1 |
| NECC · Fall 2025 | 61 |
| NECC · Spring 2024 | 37 |
| NECC · Spring 2024 · Promotion Tournament | 4 |
| NECC · Spring 2025 | 54 |
| NECC · Spring 2026 | 68 |
| NECC · Spring 2026 · Invitational | 1 |
| NECC · Summer 2025 · Summer Tournament | 1 |
| NECC · Summer 2026 · Summer Tournament | 1 |

## Verification

- Regression fixtures cover 4,710 previously imported rows; the additional six live rows are included in the repeatable audit above.
- Tests cover parent preservation, cross-game season grouping, separate years/programs/brands, unknown signups, concluded rendering, valid profile links, cache version upgrades and staff corrections.
- The reported start.gg account `user/8763a415` was verified through the source API: `name` is null and `player.gamerTag` is `Lalter`. Five missing organizer names were corrected in cen-sql. Future imports use the public gamer tag when the name is absent.
- Remaining unknown organizer display names use a neutral label; account IDs are never substituted for series titles.

Re-run against fixtures: `node scripts/audit-series.mjs`. Pass a D1 JSON export and an output filename to audit a newer snapshot.
