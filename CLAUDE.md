# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

The Commons — the member-facing side of The Fault Foundation. Next.js 15 (App
Router) running **on Cloudflare Workers** via `@opennextjs/cloudflare`, with
Cloudflare D1 + Drizzle and Better Auth. Ships to `commons.fault.foundation` as
the `commons` Worker. The public marketing site is a separate repo and a
separate Worker (`website`) — never deploy this repo under that name.

Existing docs are detailed and current; read them before changing the areas they
cover rather than re-deriving:

- [README.md](README.md) — stack, file map, deploy
- [docs/dashboard-guide.md](docs/dashboard-guide.md) — **the portal's UI
  conventions and backend rules**; the single most useful file before touching
  anything under `app/` or `components/dashboard/`
- [db/README.md](db/README.md) — full data model, table-by-table
- [docs/cloudflare-setup.md](docs/cloudflare-setup.md), [docs/oauth-setup.md](docs/oauth-setup.md) — account-side setup

Member routes and their actions live under `app/(dashboard)/`; the route group
preserves public URLs. Its layout owns the persistent `DashboardShell` and its
loading boundary replaces only the right-hand content. The tournament pages and
the Weekly Roundup in it render signed out; everything else is member-only (see
"Public tournament pages, indexing and analytics"). Keep slow page reads
below that boundary. See the dashboard guide for navigation conventions.

**Sign-up asks for nothing beyond an account.** A new member lands on `/home/`
with the whole portal open. School verification, Discord + Blizzard linking and
a team are **Overfault** (collegiate league) registration. They live under the
Overfault rail tab, under the Experimental group with Home and Teams since 2026-12-21 and no longer outlined (`app/(dashboard)/overfault/`, formerly the
`/account/setup/*` sign-up wizard, which middleware still 308s). There is no
site-wide "action required" banner or Getting Started popup to bring back.
The server-side verification gates on creating/joining a team are unchanged.
See "Overfault registration" in the dashboard guide.

## Keeping the docs current

**Documentation updates are part of the change, not a follow-up.** Any change
that alters what these files describe must update them in the same piece of
work:

- **This file** — whenever a command, an architectural rule, a trust boundary,
  or a convention changes. If you had to read three files to work something out,
  that's the kind of thing that belongs here.
- **[db/README.md](db/README.md)** — whenever `db/schema.ts` changes. A new
  table, column, index, or status value means updating the data model there:
  the feature→schema mapping, the relational form, and the Mermaid graphs are
  all hand-maintained and go stale silently. A migration in `drizzle/` with no
  matching README edit is an incomplete change.
- The **existing** docs in [docs/](docs/) and [README.md](README.md) — portal
  conventions belong in `docs/dashboard-guide.md`, account/provider setup in
  `docs/cloudflare-setup.md` / `docs/oauth-setup.md`, stack and file map in the
  root README.

**Do not create new README or doc files.** There is one root README, one
database README, and the `docs/` folder — that is the whole documentation
surface. A new `README.md` in a component or lib folder fragments the docs and
guarantees drift; put the explanation in the file that already owns the topic,
or in a comment next to the code. Add a file to `docs/` only when a genuinely
new subsystem appears, and link it from the list above.

Docs here carry *reasoning*, not just description — the "why" behind a
constraint is what stops it being undone later. Match that when editing, and
correct anything you find that has already drifted rather than working around it.

## Commands

```sh
npm run dev             # Next dev server on :3000 (local D1 via initOpenNextCloudflareForDev)
npm run preview         # OpenNext build + real workerd runtime on :3999
npm run build           # OpenNext build (what Workers Builds runs)
npm run deploy          # build + deploy the commons Worker
npx tsc --noEmit        # the typecheck — run this after any change
npm run cf-typegen      # regenerate cloudflare-env.d.ts after editing wrangler.jsonc/.dev.vars
```

**`build` / `preview` / `deploy` pass `--dangerouslyUseUnsupportedNextVersion`.**
OpenNext hard-codes each Next major's release date and exits the build once it
is two years old; Next 15's window closed 2026-10-21, which broke Workers Builds
at the "Next.js version" line. Next still ships 15.5.x security backports, so
the mitigation for that flag is to stay on the **latest 15.5 patch** (with the
`@opennextjs/cloudflare` release whose `next` peer range covers it — currently
15.5.28 / 1.20.13 / wrangler 4.152). The real fix is the Next 16 upgrade
(middleware → proxy, Turbopack builds); drop the flag in the same change.
`allowScripts` in package.json pins the exact esbuild/workerd versions whose
install scripts may run — bump it with them, or npm 11 skips the native install.

**There is no working linter.** Focused regression tests live in `scripts/` and
run with `node --test scripts/*.test.mjs` (Node 22.13+ for `node:sqlite`); they
execute the real Drizzle queries against real SQLite with mocked provider I/O —
`server-efficiency`, `discovery` (and with it the league page's three views and card order), `statistics-formats`, `faceit-scouting`,
`signup-forms`, `swiss` (the Swiss view's records, byes, forfeits in both the
forms the projection stores them, draws and layout), `external-tournaments`
(what a forfeit prints as, loser feeds kept off the bracket connectors, the
tournament detail read on a cen-sql with and without the scraper's newest
columns, a LeagueOS tournament's link back to its league, a start.gg tournament still opening at the id it had before the
scraper moved it, a public schedule entry's two links, and the session-less refresh route: same-origin only, no crawlers,
`busy` as "not refreshed"; the Rules tab's sections: tournament, event and
match rules in order with repeats left out, a rulebook, the read on a
cen-sql from before the match rules column, each bubble's title, and which
texts open folded; rules links and rules pictures from the page's own text:
typed rules, the pictures bubble, both through the outbound rules, a link the platform
already gives left out, "asked" by platform, and a tournament's first read,
an organizer's edit and the links taken away), `rules-links` (the reader
itself on the shapes stored About text has: a link by its own words or its
line's, an address under a "Ruleset:" line, a picture by its caption, its
box title or a lone row title, and what it must leave: forms, waivers,
sign-ups, chat and video sites, "format" links, hidden HTML comments,
uncaptioned pictures, and every rule written out as text), `rules-from-about` (the reader of typed rules: a titled
box copied whole, which sections count as titled, a rules title over something
else, stage lists, other languages, a FACEIT description), `markdown` (the Markdown renderer on the shapes stored
rules text has: a list under the line that introduces it, lists nested by
tabs and spaces, tables with a heading row or a heading column, a table
pasted as HTML, stars that are not italics, a 76 KB rulebook's render
time), `seo` (readable tournament URLs, list filter presets and their
indexing rules, a page of the list as an address of its own and the links
the pager renders to it, the breadcrumb a page shows and the BreadcrumbList made from
it, a venue's street address and the sign-up offer in a tournament's Event
markup, the "Sign Up" title and description of a tournament that is open, a
history-only tile's noindex, the site's name last in every public page title but the home page's, which league pages are indexable and what their
description says, a list page's description counted from the list by the stage tags' rule, the sitemap's three files and its escaped XML, the first view the list page is rendered with, which clients
count as crawlers and when a tournament URL is a 404), `analytics` (what Google Analytics may be sent, and the sender
driven against a fake window and a fake Google tag), `short-links` (every form of `/go/` link, the tags
each one resolves to as the analytics rules read them, and that none can fail or lead off the site), `weekly` (the Weekly Roundup's upload-date bucketing on Eastern
days and the `/weekly/` public-path entry), `tournament-status` (external status
derivation, including the Cancelled state, upload-date precedence, and a
missing tournament told apart from an unreachable cen-sql), `rulebooks` (linked rules documents: which links are documents, what each kind of
file becomes, which part of a web page is its rules, the direct connection's answers, misplaced list numbers, why a read has no text, redirects kept
off private addresses, disguised text, one read for many visitors, the last
good text kept, and where the text lands on the tab), `outbound-links`
(a link's standing as listed, unlisted or blocked: lookalike domains,
credentials in an address, shorteners; what the Markdown renderer does with
each, including the description that was live; and which clicks the
leaving-the-site warning holds), `ow-links` (the migration that declares the
links inside ow-player-data: every row, column and index kept, a row that
points at nothing stops it, and the order the two writers must write in),
`shared-lists` (the migrations that add the platform and game lists to
website-sql and ow-player-data: rows kept through the rebuilds, a value that
is not listed stops them, and the two databases' lists agree), `school-ids`
(an id follows its school through a reorder, a rename and a new domain, a
number is never given out twice, and the committed registry, directory and
seeds agree), and the
legacy import's own
`migrate-legacy-bot-data`. The
`leagueos` suite also renders the Series tab (which leagues it lists under a
filter in each view, that the view counts add up, that one tournament is
never listed as a league, and the League, Series and Circuit cards made from
the scraper's stored leagues). `stored-leagues` covers what those stored
leagues do to the list, the read against a cen-sql with and without the league
tables, an old league address opening the league its tournaments are in now,
a circuit's page, and league counts being in tournaments. Its "screenshot leagues group…" case already fails
on the Oct 7 2026 `main`; it is not a regression signal for unrelated work. `scripts/ga-check.mjs`
is not part of that run: it drives headless Chrome against `npm run dev` and
the real Google tag (see "Public tournament pages, indexing and analytics"). `npm run lint` runs the
deprecated `next lint`, and ESLint isn't installed — it drops into an
interactive "configure ESLint?" prompt and fails. Verification is
`npx tsc --noEmit` + `npm run build`, then exercising the change on :3000 or
:3999. The `/verify` skill (`.claude/skills/verify/SKILL.md`) describes how to
drive the app locally; Playwright is not a project dependency.

Database:

```sh
npm run db:generate       # db/schema.ts change -> new SQL file in drizzle/
npm run db:migrate:local  # apply to local D1 (.wrangler/state)
npm run db:migrate:remote # apply to real D1 — run BEFORE npm run deploy
npm run db:cen:generate   # db/cen-schema.ts -> migration in drizzle-cen/
npm run db:cen:seed:favicons:local / :remote
                          # load the Hipo-backed + curated school favicon/university lookup into cen-sql
npm run db:ow:generate    # db/ow-schema.ts -> migration in drizzle-ow/ (also
                          # db:ow:migrate:local / :remote). The Commons owns the
                          # ow-player-data schema; the ow-data repo only
                          # reads/writes rows.
npm run db:import:legacy -- --input temp/legacy-bot-data.json [--apply]
                          # normalized legacy bot import; local only, backs up first
npm run staff:seed        # bootstrap the first staff owner (--email / --discord, --remote)
wrangler d1 execute website-sql --local --command "SELECT …"   # inspect
```

Migrations are **generated** by drizzle-kit and **applied by wrangler**
(`migrations_dir` in wrangler.jsonc points at `drizzle/`). Seeding, resets, and
the bootstrap registry rows are in [db/README.md](db/README.md) — which is also
the file to update in the same commit as any `db/generate` run (see above).

## Runtime model — the constraint behind most of the code

Cloudflare bindings (`DB`, `CEN`, `OW`, `AVATARS`) and secrets only exist on the
**request** context. Nothing that touches them may be built at module scope:

- `getDb()` ([lib/db.ts](lib/db.ts)) and `getAuth()` ([lib/auth.ts](lib/auth.ts))
  construct fresh per request, off `getCloudflareContext()`. Both use React
  `cache()` so repeated callers in one request share the stateless wrapper;
  never hoist either into a module-level constant or add cross-request caching.
  `getCenDb()` and `getOwDb()` also memoize per render; their SQL-builder-only
  clients omit relational schema extraction. The main DB retains its schema
  because the Better Auth adapter needs it.
- Per-request work that several components repeat is memoized with React
  `cache` instead — `getSessionCached` ([lib/session.ts](lib/session.ts)),
  `getStaffRoles` ([lib/staff.ts](lib/staff.ts)). The Worker's CPU budget is
  real; rebuilding the Better Auth instance per component was a measurable cost.
  `getAuth()` itself is now wrapped in React `cache` for the same reason, so the
  several callers in one render share one construction. **Read the session with
  `getSessionCached()`, never `getAuth().api.getSession()`** in a page/component —
  a page that reads it directly re-validates the session a second time on top of
  the shell's read. Better Auth's signed cookie cache keeps repeat validations
  off D1 for 60 seconds. Server-component reads explicitly disable renewal:
  they cannot send Set-Cookie, so renewing D1 there strands the browser on its
  original expiry. HeaderAuthButton's browser session request renews both; the
  last auth plugin, nextCookies(), forwards cookies from server actions.
  The September host-only → `.fault.foundation` cookie migration needs explicit
  cleanup: browsers can send both same-name tokens, and Better Auth picks the
  first while its 60-second cache can temporarily mask a revoked token.
  `session-cookie-migration.ts` validates duplicate candidates through Better
  Auth with the cache/renewal disabled and selects the newest live session.
  Both shared page reads and the auth router normalize these headers; the router
  preserves the validated parent-domain token and expires old host-only cookies
  when issuing a replacement or explicitly signing out/starting a 2FA challenge.
  No token values are logged, and normal
  single-cookie requests keep the fast path. Auth responses are private/no-store.
  That cache is only identity/session convenience, never
  a substitute for the D1-backed staff capability checks or admin unlock gate.
- **CPU budget still matters, but we're on Workers _Paid_ now.** Paid raises the
  CPU ceiling to **30 s/request** (from Free's 10 ms) and removes the
  100k-requests/day cap. This does not prove an idle-start error is fixed:
  confirm the error code and CPU/wall-time metrics in production logs. The discipline that fixed it
  stays worth keeping — memoize per-request work, don't rebuild auth, prefer
  client-side work — because CPU is billed and a runaway render is now a cost, not
  just a cap. Paid also unlocks Cron Triggers, but the Commons OpenNext Worker
  still hosts no `scheduled` handler (see below); scheduled work lives in separate
  Workers (`cen-scraper`, `ow-data`).
- Pages that read the session or D1 set `export const dynamic = "force-dynamic"`
  — member pages and the public portal pages alike — and so does
  `app/sitemap/[file]/route.ts`, which reads D1.
- **A mutation is one round trip.** A server action that calls
  `revalidatePath()` returns the re-rendered page in its own response; a client
  that then calls `router.refresh()` pays a second full render (layout + page,
  every D1 read again). Keep `router.refresh()` for `authClient` calls and
  action paths that return without revalidating. Inside an action, start
  independent reads together (`Promise.all`) and put a bookkeeping write such as
  an `updatedAt` touch in the same `db.batch` as the write it records — each
  awaited D1 call is a separate network hop from the Worker.
- **D1 has no interactive transactions.** Drizzle's `transaction()` emits `BEGIN`,
  which D1 rejects — use `db.batch([...])` for writes that must land together.
- Wrangler D1 also rejects `CREATE TEMP TABLE` with `SQLITE_AUTH`. One-shot
  scripts that need a fail-closed guard must use a uniquely named normal table
  and drop it in the same file, as the legacy bot importer does.
- There is no `scheduled` handler in this Worker: OpenNext generates
  `.open-next/worker.js`, so cron work has nowhere to hang without a wrapper.
  Cron Triggers are available (we're on Paid), but the deliberate pattern is to
  keep scheduled work in **separate** Workers (`cen-scraper`, `ow-data`)
  and read what they write. In-Worker refresh is done lazily on read (see the TTL
  in [lib/integrations.ts](lib/integrations.ts)).
- Node built-ins are limited to `nodejs_compat`. SMTP is hand-rolled on
  `node:tls` ([lib/smtp.ts](lib/smtp.ts)) because esbuild can't resolve a
  plain import of `cloudflare:sockets` during the OpenNext bundle (the way
  around it is in [lib/rulebooks/direct.ts](lib/rulebooks/direct.ts)).
- Trailing slashes: `trailingSlash: true` + `skipTrailingSlashRedirect`, with
  the redirect done in [middleware.ts](middleware.ts) so `/api/*` is exempt
  (Better Auth's router 404s trailing-slash API URLs). If auth breaks on :3000,
  check those two files first.

## Architecture

### Schema layering (`db/schema.ts`)

A stable **identity core** (Better Auth's `user`/`session`/`account`/
`verification`, which own their shapes) with everything else hanging off
`user.id` as satellites. The extension rule that shapes the whole schema: a new
initiative adds one `programs` row and one `<program>_details` table FK'd 1:1 to
`program_memberships` — the identity core is never touched. Cross-cutting
concerns (`platform_identities`, `staff_roles`, `moderation_actions`) extend by
row, not by column. Layer comments in the file mark the tiers.

### Shared lists — the same ids in three databases

A foreign key cannot cross databases (D1 can't JOIN across bindings either),
so the three D1s use the **same ids** for the things they all name. website-sql
holds the **master** list of each and the others hold a copy, so each
database's own foreign keys can be enforced (step 2 of "Database
relationships: findings and plan", December 2026; the rules, with the
reasoning, are in [db/README.md](db/README.md), "Shared lists" and "Permanent
school ids").

- **`platforms`**: the id is the short name `provider` / `source` columns
  always wrote (`startgg`, `faceit`, `leagueos`, `challonge`, `discord`,
  `battlenet`, `steam`). Where a column already held that id, the column
  itself became the foreign key (`platform_identities.provider`,
  `external_matches.provider`, `pd_sync.provider`, `pd_teams.provider`): no
  second copy of the value, and no code changed. **A new provider needs its
  `platforms` row (a migration) before its first account links**, or the
  database refuses the write.
- **`games`**: the id is the SCRAPER's key (`overwatch`, `smash-ultimate`,
  `cs2`), not the public slug. `games.slug` is the page address
  (`?game=<slug>`, exactly `gameSlug(name)`), and 33 of the 43 differ from the
  id. Never build a URL from a game id or look a game up by slug where an id
  is meant.
- **`game_aliases`**: what each PLATFORM calls a game (start.gg's videogame
  id, FACEIT's game ids, LeagueOS's activity). A `game_id` beside a
  provider's own `game` text (`pd_teams`, `pd_matches`, ow-data's
  `faceit_matches` / `faceit_players`, the scraper's `ext_tournaments`) is
  **looked up from this table inside the write** and is NULL when the spelling
  is not listed. **Nothing is matched by name**, and the text column stays
  until the plan's last step.
- **`games` is no longer "the games a team can pick".** The team dropdown
  (`listGames`, `isValidGameId` in [lib/games.ts](lib/games.ts)) offers the
  games that have art (`logo_url`), which is what the table used to hold. A
  game's name by id, pickable or not, is `getGameName`.
- **Who writes each copy.** website-sql: a migration (the rows come from the
  scraper's game catalog, whose platform ids were checked against the
  providers). ow-player-data: a drizzle-ow migration. cen-sql: the scraper
  itself, from its catalog, on every scheduled run, because the Commons never
  writes cen-sql.
- **School ids are permanent.** `scripts/gen-schools-seed.mjs` keeps every id
  it has given out in `db/seed/school-ids.json` and the seeds upsert by id and
  delete nothing, so `colleges.school_id` (optional, one college per school;
  set by `getOrCreateCollege` when a school is picked from the directory) and
  cen-sql's `school_favicons` (same ids) can point at a school durably. Do not
  bring back a `DELETE FROM schools` or a position-based id.
- **Deploy order for these: the migration first, then the code.** The new code
  names the new columns (`colleges.school_id`, `pd_*.game_id`), so it cannot
  run on a database without them; the code that was live before runs fine on
  the migrated one. This is the opposite of a migration that only declares
  links (code first: see the ow-player-data section).
- `tournaments.source` (website-sql) is not linked to `platforms` yet: that
  table has cascade children, and rebuilding a parent on D1 takes its children
  with it unless they are rebuilt alongside (see the scraper's migrations 0019,
  0022, 0023 for the pattern). A parent can not be swapped under a child even
  with `PRAGMA defer_foreign_keys`.

### The `*-shared.ts` convention

`lib/teams-shared.ts`, `staff-shared.ts`, `tickets-shared.ts`,
`registration-shared.ts`, `lfg-shared.ts`, `integrations-shared.ts`,
`signup-forms-shared.ts`, `analytics-shared.ts`, `seo-shared.ts`,
`weekly-shared.ts`, `tournament-list-shared.ts`, `regions-shared.ts`, `nav-shared.ts`, `stored-leagues-shared.ts` are importable from **client**
components: they must stay free of server-only imports (db, cloudflare context).
`next-path.ts`, `public-paths.ts`, `short-links.ts`, `crawlers.ts` and
`outbound-links.ts` follow the same rule without the suffix (`crawlers.ts` is
also imported by `next.config.ts`, so it must not import anything at all, and
neither does `outbound-links.ts`; `short-links.ts` ships in the middleware
bundle, so it imports only `tournaments-shared.ts`, which imports only
`outbound-links.ts`).
Constants, enums, labels, and pure validators live there; the server-only
counterpart (`teams.ts`, `staff.ts`, `tickets.ts`) does the D1 work.

### Sign-up forms — organizer-built registration links

The Overfault checklist generalized: any signed-in member (no organizer role
yet, by decision) builds a form at `/forms/` by switching on requirement
buckets — verified account email, academic verification (optionally limited to
listed school email domains), Discord account, Discord server membership,
Blizzard account, public Overwatch profile, Overwatch rank, FACEIT / start.gg /
Challonge accounts — plus their own questions, and shares `/f/<id>/`. Details:
[docs/dashboard-guide.md](docs/dashboard-guide.md#sign-up-forms) and the
"Sign-up forms" section of [db/README.md](db/README.md).

- **Buckets and questions are rows** (`signup_form_items.kind`); the registry is
  `lib/signup-forms-shared.ts`. A new bucket is a registry entry plus a
  `checkRequirements` case, never a migration.
- **Verification belongs to the person; a form stores evidence.** Checks read
  the existing records (the collegiate registration, `account` +
  `platform_identities`, the OW registry), so verifying once serves every form
  and Overfault. A submit snapshots exactly what each item found into
  `signup_response_values` — the organizer can read nothing the form didn't
  ask for, and the member is shown that list before submitting.
- **The submit is the gate, and the only place OverFast is called.** Page
  renders run `checkRequirements({ live: false })` (cached state); the submit
  action re-checks everything live. Never move the OverFast read into a render.
- **Trust boundary.** `/f/<id>/` is public (signed-out-safe, like `/join/`);
  a draft reads as missing to anyone but its owner. Every owner action and
  `GET /api/forms/<id>/export` re-reads the form and checks
  `owner_user_id` — a non-owner gets the same 404 as a missing form. Form ids are
  random 10-char base62, so drafts can't be enumerated. CSV cells are
  formula-defused (answers are member input).
- **Import to tournament platforms is handles, not an API push.** start.gg,
  FACEIT and LeagueOS accept no organizer roster writes; Challonge does
  (`participants/bulk_add`) but only into tournaments the caller can write, and
  our member Challonge OAuth requests read scopes only. So the Responses page
  emits per-platform handle lists (start.gg Bulk Add in 50s, FACEIT invite
  nicknames, Challonge usernames). Entries are per person; team entries wait on
  the team revamp.

### Remembered view state — `localStorage`, not cookies

Which tab, view, filter set or page a member last had open survives leaving and
re-entering the page. [lib/view-state.ts](lib/view-state.ts) is the one
mechanism: `usePersistentState(key, fallback, revive)`, a client-only hook
(`"use client"`, like `lib/auth-client.ts`) storing JSON under an `ff-view:`
prefix, capped at 60 keys (oldest evicted) and wrapped so a blocked store just
means "no memory".

**The rule for choosing between the two stores.** A cookie is for state the
**server renders from**; `localStorage` is for state the **browser applies**. The
tournament card/table layout is a cookie (`TOURNAMENT_LAYOUT_COOKIE`) because the
markup differs on first paint. Everything else here — the list's view, filters,
games, page, page size; the tournament / stage / bracket / statistics tabs — only
decides which already-sent data is shown or which already-rendered node is
mounted, so it stays out of the cookie jar: cookies ride along on *every* request
to the Worker (assets, the bracket poll route, Better Auth) forever, and the
per-tournament keys are unbounded.

The cost is one frame, and only on a page LOAD: the render that hydrates the
server's HTML must reproduce it, so there a stored value is applied in an
effect right after hydration. Pass the same `fallback` the server rendered, and
never persist anything a page's *content* depends on.

**A component mounted in the browser reads its stored value in its first
render** (a click on a rail tab, any client-side navigation: there is no
server HTML to match). `usePersistentState` tells the two apart with
`useSyncExternalStore`, whose server snapshot React uses exactly while it is
hydrating that component, however late its part of the page streams in. Until
2026-12-26 both cases waited for the effect, so coming back to the
Tournaments tab showed the unfiltered list for a moment before the remembered
filters applied (owner: "make sure this visual glitch doesn't occur"). Do not
replace it with a module-level "has hydrated" flag: a late-streamed part of
the page hydrates after other components' effects have run. A full page
reload still shows the server's unfiltered HTML until the script starts: the
server cannot see `localStorage`, and that is the rule above, not a bug to
patch with a cookie.

Two things every caller owes:

- **A `revive` that validates.** Stored state can be stale or hand-edited, and
  returning `undefined` from `revive` keeps the fallback. Filters go through
  `asDiscoveryFilters` ([lib/discovery-shared.ts](lib/discovery-shared.ts)); a
  list of choices is checked against that list.
- **Persist an identity, not an index.** `StageTabs`, `ExternalBracket` and
  `TournamentChrome` remember a tab's *key/id*, because a re-scrape can add,
  drop or reorder stages and pools — a stored index would silently select a
  different bracket than the member left open.

`usePersistentState` also returns whether the restore has happened; gate
anything EXPENSIVE the restored value decides on it. `StatisticsView` does —
its fallback tab is Player Data, so without the gate every member whose
remembered tab is Match Data would still pay one OverFast round trip per visit.

An explicit URL wins over memory: `?tab=` in `TournamentChrome` and
`?tab=`/`?team=` on `/statistics` are applied in an effect declared *after* the
hook, and become the remembered tab from then on.

**The one filter that lives in the URL.** `/tournaments/?game=<slug>` and
`?region=<code>` exist so search engines can index a per-game and per-region
list (see "Public tournament pages, indexing and analytics"), which means the
SERVER renders from them — so, by the rule above, they can't be localStorage
alone. The page resolves them (`resolveListPreset`,
[lib/seo-shared.ts](lib/seo-shared.ts)) and hands `TournamentList` a `preset`
that is its `fallback`, so the HTML is the filtered list. On mount an effect
declared after the hook lays the URL's games/countries over the remembered
state — only those facets, so a member's other filters survive following a game
link — and remembers the result; because it runs in the same effect pass as the
restore, React batches the two and the filter never flickers out. The other way
round, once restored the list `history.replaceState`s the address bar to name
the shown game/region (a parameter only when exactly one is selected), with no
server render. Only the `/tournaments/` page passes `syncUrl`: the pinned Home
tile shares `tournaments:list` and must never rewrite `/home/`'s URL. Every
other facet — venue, search, view, page size — stays out of the URL.

**…and the page number, for the same reason.** `?page=<n>` is page n of the
view the URL names (the Active view, 12 a page), rendered on the server:
`resolveListPreset` reads it, the page derives its first view for
`fallbackListState(preset, page)`, and `TournamentList` gets the page that was
rendered as `urlPage`. It is in the URL because the page numbers under the
list must be real links. A crawler follows the `href` of an `<a>` and never
presses a button, so while the pager was buttons the list linked the first
twelve tournaments of each view and nothing else: on 2026-12-26 the Smash
Ultimate view matched 160 tournaments and linked about 20. Now each control is an
`<a href>` to that page's address (`PagerControl`); an ordinary click is still
answered in place, as a breadcrumb step is, so paging costs no server render.
The rules are the filter's, extended:

- **An explicit page wins over memory, and no page says nothing.** A URL with
  `?page=3` opens on page 3 over whatever was remembered, keeping every
  remembered filter (`withUrlState`). A URL with no page leaves the remembered
  page alone on the bare list and starts a filter link at page 1, both as
  before.
- **The address bar names the page shown** when it is past the first, in the
  same `replaceState` as the game and region. Once the list is in the browser
  that is the page actually shown, so a remembered page past the end of a
  shrunken list is not written.
- **A page number means "of the list the server renders"** only for a visitor
  in that state. A member on the Concluded view at 48 a page has `?page=2` in
  the bar for their own list, and the same address shows someone else page 2
  of the Active view. That is the same trade the game and region already
  make (the address never named a venue filter or a search either), and it is
  why the page's title, description and canonical come from the URL alone.
- **Only the page that owns its URL has page links** (`syncUrl`). The Home
  tile and an organizer's page keep buttons: neither has an address per page,
  and whether organizer pages should be found by search engines at all is an
  open question.

`TournamentList` keeps its whole head-bar state in ONE persisted object
(`ListState`, in [lib/tournament-list-shared.ts](lib/tournament-list-shared.ts))
rather than six `useState`s — restoring is then one atomic change,
and "a filter changed, go back to page 1" is a property of the two setters
(`refine` resets the page, `patch` doesn't) instead of an effect that would fight
the restore.

### The tournaments page carries its first view, not the list

The whole list is about 7,000 tournaments and 5 MB. Until December 2026 the
`/tournaments/` page sent all of it inside its HTML for the browser to filter,
which made every list URL a 5.4 MB page: Google reads only the first 2 MB of a
page's HTML, so it never reached the title, the canonical tag or a single
tournament link (they came after the data), and each render cost seconds of
Worker CPU serializing it. **The size of that page must not depend on the size
of the catalog.**

- **One function decides what the list shows.** `deriveListView`
  ([lib/tournament-list-shared.ts](lib/tournament-list-shared.ts)) turns (the
  list, a `ListState`, the layout) into the hero, one page of cards, the
  "Ongoing" section and every number around them. The page runs it on the
  server for `fallbackListState(preset)`, the state every visitor starts in,
  and passes that `ListView` as `initial`: about 220 KB of HTML at production
  scale. `TournamentList` runs the same function in the browser once it holds
  the list. One function, so what a search engine reads and what a visitor
  filters cannot disagree. `firstPaintView` caps the unpaged ongoing section
  (60) so the bound holds as leagues accumulate; the toggle still names the
  real total.
- **The list itself is fetched**: `GET /api/tournaments/list?v=<version>`
  ([lib/tournament-list-client.ts](lib/tournament-list-client.ts)), public like
  the page, without Discord-sourced tournaments, in the same packed form
  (`lib/tournament-wire.ts`). `version` is when the cached list was built
  (`loadTournamentList()`); the browser keeps the list for the document's life
  and reuses it while what it holds is at least the version the page was
  rendered from, so list → tournament → back costs no second download. The
  response is cacheable (five minutes) only when the URL names the build it
  returns; anything else is `no-store`, because a response cached under a URL
  that means a different build could hand a later page an older list than its
  HTML. `/api/` is disallowed in robots.txt, so a crawler renders the first
  view and never downloads the list.
- **Until the list arrives the server's view stands in, but only for the
  state it was rendered for.** While the state is still the fallback (a
  first-time or signed-out visitor, a crawler) that view is exactly right and
  nothing shows a loading state. When the state differs (a remembered filter
  restored, a control used before the fetch lands), **empty tiles of the same
  shape stand in** (`TournamentTilesSkeleton`, `aria-busy`), never the first
  view: it is the unfiltered list, and showing it for a moment read as the
  filter being lost (owner, 2026-12-26; it used to stay in place, dimmed).
  The Filter popover says its options are loading instead of counting over
  nothing. A failed fetch is silent on the fallback state (the page is a
  healthy first page); otherwise the first page stays, dimmed
  (`.ff-list-results--waiting`), under one line with a retry, and any new
  action retries by itself.
- **A list already in memory is shown while a newer build is fetched**
  (`heldTournamentList`, lib/tournament-list-client.ts). The list is rebuilt
  every ten minutes, so a visitor coming back to the tab often holds an older
  build than the page was rendered from; their own filtered list, a few
  minutes old, shows at once and is swapped when the new one lands.
- **Two sources, one component** (`TournamentListSource`). The Home board's
  pinned tile and the Series tab still get the whole list from their server
  render (`tournaments`): they are member-only pages nothing crawls. Moving
  them to the fetch is possible, but is a cost question, not an indexing one.
- **"Today" on the server is Eastern** (`startOfDayIn(ORG_TIME_ZONE)`); the
  Worker's clock is UTC, where the day turns over mid-evening in North
  America. The browser re-derives with the visitor's own midnight once it has
  the list, so a tournament starting today can move between "upcoming" and
  "ongoing" at that moment for a visitor far from Eastern time.
- `next dev` is misleading about this page's size: React's development build
  can serialize the awaited D1 row (all 5 MB) into the page as debug
  information. Measure with `npm run preview`.

### The Home board is made of the site's real bubbles

`/home/` is a board the member arranges, and the tiles on it are **the portal's
own bubbles, not condensed copies**. Two rules hold it together:

- **The panel contract.** A pinnable bubble renders its OWN `Bubble` and takes a
  `chrome` prop — the host's bubble-level props
  ([components/dashboard/bubbles/PanelChrome.tsx](components/dashboard/bubbles/PanelChrome.tsx),
  merged with `mergeChrome`). Its tab renders it bare; the Home board renders the
  identical component with the span, drag grip and reorder buttons supplied. So
  there is one copy of the markup, and a change to a tab's card lands on Home for
  free. Panels live beside their tab (`AccountPanels.tsx`, `CalendarPanel` /
  `ResultsPanel` in `ScheduleView.tsx`, `TournamentsPanel`, `TeamsPanel`,
  `OverwatchPanel`, `MatchPanel`).
- **The row rhythm.** The board alternates one full-width row with a two-column
  row (`isFullWidthAt` in [lib/home-shared.ts](lib/home-shared.ts): full when
  `index % 3 === 0`, plus a trailing lone tile that stretches). **Position
  decides width, not the panel** — which is why chrome's `span` overrides the
  panel's own preference.

[lib/home-shared.ts](lib/home-shared.ts) is the registry (every pinnable bubble,
its customize-popup `group`, and the `sources` it needs);
[components/dashboard/home/HomeWidgets.tsx](components/dashboard/home/HomeWidgets.tsx)
maps an id to the real panel; [lib/home.ts](lib/home.ts) loads **only the sources
the enabled widgets declare** — the board can hold any bubble on the site, so
fetching every tab's data up front is no longer affordable. `HomeBoard` is a
CLIENT component, so a panel must be client-bundle-safe: that is why
`discordServerNote` sits in `integrations-shared.ts`, not `integrations.ts`.

Adding a bubble a member should be able to pin means: make it a panel, add a
`HOME_WIDGETS` entry, load its source in `lib/home.ts`, render it in
`HomeWidgets.tsx`. See [docs/dashboard-guide.md](docs/dashboard-guide.md).

### Two parallel capability models

Team permissions in [lib/teams-shared.ts](lib/teams-shared.ts) (`manager |
captain | coach | player`) and site-wide staff permissions in
[lib/staff-shared.ts](lib/staff-shared.ts) (`owner | admin | moderator |
tournament_admin`). Both work the same way, and the rule is the same in both:

**Never compare a role name inline** (`role === "admin"`). Gate on
`can(role, capability)` / `canAny(roles, capability)`. A new capability is an
entry in the capability map plus the action and the UI that honor it. Server
actions open by re-deriving authorization from D1
(`requireTeamCapability` / `requireStaffCapability`) — a client that forges its
way to a view still cannot read or mutate.

### The admin gate is three layers

[components/dashboard/admin/AdminGate.tsx](components/dashboard/admin/AdminGate.tsx)
wraps every admin page: authenticated → holds a staff capability (re-read from
D1) → **re-verified with 2FA in the last 15 minutes**. That last layer is a
signed cookie bound to the user id ([lib/admin-unlock.ts](lib/admin-unlock.ts)),
deliberately separate from the Better Auth session. Every admin server action
re-checks all three; admin JSON endpoints under `app/api/admin/*` use
`requireStaffApi` ([lib/admin-api.ts](lib/admin-api.ts)) for the identical gate.
Discord staff roles are synced into `staff_roles` (`granted_via = "discord"`) on
entry/unlock, mapped by the `DISCORD_STAFF_ROLE_MAP` env var.

**Every failure redirects; the gate never renders a page in place.** Not signed
in → `/login/`. Not staff → `/home/`, with no prompt at all, because offering to
verify would confirm there is an admin area to unlock. Staff without a current
unlock → `/home/?unlock=1&next=<the admin URL>`, where
[DashboardNav](components/dashboard/DashboardNav.tsx) opens the 2FA step-up as a
modal ([AdminUnlockDialog](components/dashboard/admin/AdminUnlockDialog.tsx)),
scrubs the query, and on success resumes `next` (re-sanitized with
`sanitizeNextPath`). The rail opens the same dialog when the Admin group is
clicked, *before* the sub-tabs drop open — `DashboardShell` passes `adminLocked`,
which is a cookie read with no D1 cost. The rail now holds a second group
(**Experimental**: Home, Teams, Overfault, Series, Statistics, Scouting, Sign-Up Forms), so that prompt is keyed on
`item.key === "admin"`, never on "this item has children" — a group is a UI
shape, not a permission boundary. That flag is UX only; the boundary is still
AdminGate plus `requireAdminUnlock` inside every privileged action.

Two things are load-bearing in that flow. `AdminGate` learns its own URL from
the `x-ff-pathname` request header set in [middleware.ts](middleware.ts) —
server components can't see their URL, and threading a prop through every admin
page is something the next new admin page would forget. (The `(dashboard)`
layout reads the same header to let the public portal paths (lib/public-paths.ts)
through signed out.
It is absent wherever middleware doesn't run, so it is a hint, never a gate.) And the dialog fetches
its 2FA details (`getUnlockPrompt`) only when it *opens*, never from the shell:
`DashboardShell` renders on every portal page, and the 2FA row read there would
be a per-page D1 query for staff who are already unlocked.

### Tournaments run on Challonge

The tournament backend is **Challonge (API v2.1)**, not a self-hosted bracket
engine — Challonge owns bracket generation, seeding, match progression and
standings, and the Commons is a **branded front-end** over it. (An earlier
self-hosted engine — `lib/brackets*.ts`, `lib/scoring.ts`, `stages`/`matches`/
`match_games` — was removed when we moved to Challonge; don't reintroduce that
shape.)

- **[lib/challonge.ts](lib/challonge.ts) is the only module that talks to
  Challonge.** It authenticates with the org account's **personal API key**
  (`CHALLONGE_API_V1_KEY`), sent as `Authorization-Type: v1` against the v2.1
  base URL — the key is a *credential type*, not the deprecated v1 API. v2.1
  speaks JSON:API, so the client wraps/unwraps the `{ data: { type, attributes } }`
  envelope. Server-only. **Degrades**: unset key → admin actions return "not
  configured" and public pages render an empty bracket, never a 500. This is
  distinct from the member `CHALLONGE_CLIENT_*` OAuth (a profile read used only
  to link a member's entry to their Challonge account).
- **The snapshot seam.** [lib/tournaments.ts](lib/tournaments.ts) pulls Challonge
  participants+matches into a `SnapshotPayload` (defined in
  [lib/tournaments-shared.ts](lib/tournaments-shared.ts)), cached as one JSON row
  in `tournament_brackets`. `BracketView` and the poll route
  (`app/api/tournaments/[id]/bracket`) consume that shape and never touch
  Challonge — the cache decouples viewer count from Challonge's metered API. It
  refreshes **lazily on read** past a status-scaled TTL (`SNAPSHOT_TTL_MS`):
  **10 min while seeding/active** so opening a live bracket shows a recent state
  even for results entered straight on Challonge, 30 min during registration,
  12 h for a draft, 30 days for an archive (Workers has no cron). It also rebuilds
  **immediately** after any admin mutation (which bumps `tournaments.version`;
  `getOrRefreshSnapshot` rebuilds when the cache is behind that version). Because
  it's one shared cached row, the active TTL is at most one refresh per window no
  matter how many people watch. The poll route short-circuits unchanged polls on
  the ETag, so the only paths that actually re-hit Challonge are a page open past
  the TTL and an admin write.
- **Provider metadata reconciles once daily on signed-in list access** (the
  after-paint refresh is member-only, so anonymous visitors and crawlers never
  reach Challonge's listing). One paginated org
  tournament read refreshes names, formats, descriptions, start times, URLs and
  lifecycle states for every linked D1 row. `provider_synced_at` is the global
  lazy-sync lease, so traffic cannot multiply API calls. A linked D1 row absent
  from the complete Challonge listing is deleted locally; an API or pagination
  failure never deletes anything.
- **Admin lifecycle → Challonge.** Our status
  (`draft→registration→seeding→active→completed`) is richer than Challonge's;
  the mapping lives in [app/admin/tournaments/actions.ts](app/admin/tournaments/actions.ts):
  Start = `change_state("start")`, Complete = `finalize`, reset = `reset`. Every
  action re-derives the `manageTournaments` staff capability + admin unlock, same
  three-layer gate as every other admin surface.
- **Registration is teams-only** today (the schema keeps solo a migration-free
  future). Entering adds a Challonge participant named for the team, passing the
  registering captain's connected Challonge handle when present so the event also
  lands in their Challonge history. Results are entered staff-side; captain
  self-reporting is deferred.

The public bracket is at `/t/<id>/`. The id is the whole lookup, with no name
segment, so a rename never orphans a link. It is the short, shell-less share
link and the **canonical (indexed) URL** for an internal tournament;
`/tournaments/<id>/` is the same tournament inside the portal rail, also public
(next section).

### Public tournament pages, indexing and analytics

The tournament pages, the Weekly Roundup and the Schedule are the portal's only
signed-out surface: `/tournaments/`, every `/tournaments/<id>/`, the league
pages under `/tournaments/discovery/`, `/weekly/` and `/schedule/`. Signed out,
`/schedule/` is the All Matches calendar alone (the cached, global scraped
list): a member's own matches and results, their connected accounts and the
after-paint provider sync are read only with a session, and "Your Matches" is
replaced by a sign-in link. It is indexed, in the sitemap, and measured as the
bare path.
[lib/public-paths.ts](lib/public-paths.ts) `isPublicPortalPath` is the one
definition — exactly `/tournaments` or `/tournaments/…`, plus `/weekly/` itself
(no sub-paths: its weeks are `#fragments`), never `/admin/tournaments/` — and it
is pure, because the dashboard layout (server) and the analytics allowlist
(client) both import it. Middleware doesn't call it (its cookie gate covers only
`/home`), but it must RUN on every public path to set the pathname header: its
main matcher skips any path containing a dot, so a public area whose URLs can
hold one needs its own matcher entry, as `/tournaments/:path*` does. `/weekly/`
has no dotted URL, so the main matcher covers it.

- **Three layers, and only the last one is the gate.** [middleware.ts](middleware.ts)
  no longer cookie-gates `/tournaments` (`/home` still is).
  [app/(dashboard)/layout.tsx](app/(dashboard)/layout.tsx) redirects a
  signed-out request to `/login/` unless its `x-ff-pathname` header is a public
  path. But a layout is not re-rendered on client navigation, and middleware does
  not run on every path — its first matcher skips any path containing a dot,
  which is why a second entry, `/tournaments/:path*`, exists: series ids embed
  organizer URLs. So a missing header reads as "not public", and **every member
  page keeps its own `redirect("/login/")` (or AdminGate).** A new member page
  without one is reachable signed out by clicking to it from a tournament page.
- **Signed out: the same data, without the member pieces.** The pages take a
  nullable `userId`; with none they skip follows, registerable teams and the
  list's after-paint refresh (`DashboardDataRefresh`: its route is member-only
  and drives provider calls, so a signed-out visit never starts the list-wide
  Challonge reconciliation). **An external tournament's own top-up refresh is
  the exception: `ExternalTournamentRefresh` mounts for every visitor**, signed
  in or not, so a shared link opens on a current bracket; why that is safe with
  no session is under "On-demand top-up refresh" below.
  An internal tournament's view still rebuilds that one tournament's cached
  Challonge snapshot on read for any viewer, crawlers included — once per
  `SNAPSHOT_TTL_MS` window on one shared row, exactly as `/t/<id>/` and its poll
  route always have. Register becomes "Sign in to register"
  (only while registration is open), Follow becomes "Sign in to follow", and the
  rail's foot is empty. Both links are one client
  [SignInLink](components/auth/SignInLink.tsx), which returns to `usePathname()`
  through `withNext` — client-side because the shell doesn't re-render on
  navigation, so a server-built `next` would go stale. Claim, Edit,
  the "?" correction buttons and the "Only followed" filter are hidden rather
  than offered as dead ends. Following, registering, corrections and refreshes
  re-check the session on the server, exactly as before.
- **A public page publishes nothing about members.** Team "Avg SR" (averaged
  from members' skill ratings) renders only for members. The league page's view gets
  the profile without `ownerId` — a claimant's user id — plus `claimable` /
  `canEdit` booleans; `canEdit` is `userId !== null && ownerId === userId`,
  because an unclaimed profile's `ownerId` is null too and `null === null` would
  hand every visitor the edit form. The shell writes the density cookie only for
  members: writing the default for a visitor would mask a member's saved
  `profiles.density` after they sign in, since the cookie is read first.
- **Indexing.** robots.txt no longer disallows `/tournaments/`. What it does
  disallow is every member tab (each is linked from the rail on every public
  page, and left crawlable each costs a Worker request to answer with a
  redirect to `/login/`), `/api/` and Cloudflare's `/cdn-cgi/`; `/admin/` is
  deliberately not named there. The vocabulary
  (site name, titles, descriptions, filter URLs, region labels) is
  [lib/seo-shared.ts](lib/seo-shared.ts); JSON-LD and the per-tournament metadata
  both tournament routes share are [lib/seo.ts](lib/seo.ts).
  - **Crawlers get the `<head>` whole, and a real status code.** Next streams
    `<title>`, the canonical and the robots tag into the body once
    `generateMetadata` resolves, for every client it believes runs JavaScript,
    Googlebot included. Google reads the raw HTML first and may disregard a
    canonical outside `<head>`. `htmlLimitedBots` in `next.config.ts` is
    [lib/crawlers.ts](lib/crawlers.ts) `HEAD_FIRST_CLIENTS`: Next's own list
    (which setting the option REPLACES; `scripts/seo.test.mjs` fails if an
    upgrade adds to it) plus Googlebot and anything calling itself a bot,
    crawler or spider. Those clients wait for the metadata and get it in
    `<head>`; browsers keep the streamed shell.
  - **A tournament URL that names nothing is a 404, for those same clients.**
    A page below the dashboard loading boundary cannot change the status: the
    shell has already gone out with a 200, so its `notFound()` only swaps the
    content, and a deleted tournament's address kept answering 200 (a "soft
    404" a search engine keeps). So [app/(dashboard)/layout.tsx](app/(dashboard)/layout.tsx),
    the last place the status can still be chosen, calls `notFound()` when
    `tournamentPageIsMissing` (lib/seo.ts) says so, only for
    `isHeadFirstClient` user agents. Those requests already wait on the same
    React-`cache`d tournament read for their metadata, so it costs them
    nothing; for a browser it would hold back the shell on every tournament
    page, so a person still gets the not-found content with a 200. **Only a
    definite "no such row" is a 404**: `readExternalTournament` tells
    `"missing"` from `"unavailable"` (no binding, a failed query), and a
    database hiccup must never tell a search engine to drop a real page.
  - **The list page is bounded in size** (previous section, "The tournaments
    page carries its first view, not the list"): Google reads 2 MB of a page.
  - **Titles say what the page is about first and the site's name last, and
    are absolute** (owner, 2026-12-27: "Go with the game or tournament first
    and "Esports Commons" last in page titles, except on the home page"):
    "Overwatch – {Tournament} Results and Bracket | Esports Commons", "{Game}
    Tournaments: Upcoming Brackets and Results | Esports Commons", "Esports
    Tournaments in {Region}: Upcoming Brackets and Results | Esports
    Commons", "{League} | Esports Commons", "{Organizer} Tournaments |
    Esports Commons", "Weekly Tournament Roundup | Esports Commons", "Esports
    Match Schedule: Upcoming Tournament Matches | Esports Commons". `pageTitle`
    (lib/seo-shared.ts) is the one function that puts the name there; build a
    new public page's title with it. A search result shows about the first
    sixty characters, so the name is what gets cut. They began "Esports
    Commons |" until that day. **The home page is the one exception**:
    "Esports Commons: Every Tournament in One Place" (`HOME_TITLE`). A link
    preview's title is the same text on the list, the schedule and the
    roundup; a tournament's and a league's preview title is its name alone,
    with the site named in `og:site_name`, as before. `title: { absolute }`
    keeps the root layout's " - The Fault Foundation" template off them.
    **A provider tournament that can still be signed up for has a different
    title and description** (decision 2026-12-27): "{Game} – {Tournament}
    Sign Up, {City, ST}, {Mon D} | Esports Commons" (`openTournamentTitle`;
    "Sign Up" follows the name, where "Results and Bracket" sits, so the game
    still comes first; the place only for an in-person
    venue, the day only when known) and a description that opens
    "Registration is open until {date}." It goes back to the "Results and
    Bracket" title by itself when registration closes: `externalTournamentSeo`
    asks `isRegistrationOpen`, the same rule as the Event's offer and the
    sitemap's `open` file, so the three never disagree. Commons-hosted
    `/t/` pages keep the one title. Descriptions are built only from structured
    facts — game, Eastern date, venue, organizer, platform, entrants — never the
    provider's description prose, which is organizer-written markdown/HTML we
    don't vouch for. `tournamentVenue` says "in {city}" only when start.gg gave a
    city (its city/country come from the venue address), "online" for FACEIT,
    LeagueOS and our own events, and nothing it can't support. **A list
    page's description leads with live counts** (decision 2026-12-27): "229
    Super Smash Bros. Ultimate tournaments open for sign-ups, 164 in person.
    Dates, brackets and links to register on start.gg. Updated daily."
    `listDescriptionLead` counts them from the list on each request: open for
    sign-ups is `isRegistrationOpen`, which is the stage tags' rule (so a
    tournament nothing shows to be open is not counted, and a view with none
    open says "N upcoming ... tournaments" instead), in person is a stored
    city, and the platforms are the ones the counted tournaments are on. List
    titles did not change.
  - **Readable tournament URLs.** An external tournament lives at
    `/tournaments/<name>-<game>-<source>_<rest>/`
    (`/tournaments/winter-clash-overwatch-startgg_956899_g44087/`):
    `tournamentPagePath` swaps the id's colons for `_`, which no id contains and
    `slugifyName` never emits, so `tournamentIdFromParam` can read the id back
    from the first `_` and ignores the slug — a rename never orphans a link, and
    the canonical names the current slug. Always pass the name and game when
    building one; without them you get the bare id form, which works but isn't
    canonical. The old percent-encoded form (`startgg%3A…`) 308s to the id form
    in [middleware.ts](middleware.ts) (`legacyTournamentPath`) — it has to be
    middleware, because below the dashboard loading boundary a page's
    `redirect()` is a client-side hop, not a status code. Internal tournaments
    keep `/t/<id>/` (and `/tournaments/<id>/` in the rail).
  - **A start.gg id can change once, and the old address keeps working.**
    Before the scraper gave start.gg one row per game, a tournament was a
    single `startgg:<id>` row; about 1,200 were still stored in December 2026,
    each with an indexed page. The scraper moves a row to
    `startgg:<id>:g<videogameId>` the next time it writes it and deletes the
    old one in the same batch, and its refresh pass now reaches all of them.
    So when `readExternalTournament` finds no row for a bare `startgg:<id>`,
    `movedStartggId` looks for the one row sharing that `source_tournament_id`
    and reads that instead. The page then carries the NEW id (canonical tag,
    share link, refresh request), which is how a search engine follows the
    move. It is the same tournament at its new id, not a stand-in, and it is
    deliberately not guessed: two games' rows under one provider id means the
    old address is a 404.
  - **The list and its filter views.** `/tournaments/` is indexable (canonical
    itself) — it is the hub that links into every tournament, so it was
    deliberately NOT made noindex. `?game=<slug>` and `?region=<code>` are the
    same page with one filter preset, rendered filtered on the server (see
    "Remembered view state"), each with its own title, description and
    self-canonical. **Regions are groups** ([lib/regions-shared.ts](lib/regions-shared.ts)):
    the stored `country` mixes start.gg's ISO countries with FACEIT's server
    regions, and six region groups (North America, Europe, South America,
    Asia, Oceania, Middle East and Africa) hold both by a fixed table, nothing
    inferred. `?region=north-america` lists the United States, Canada, Mexico
    and FACEIT's NA together; a country page (`?region=us`) sits beneath its
    group; FACEIT's whole-group codes (`?region=na`) resolve to the group,
    whose address is the canonical. EMEA, LATAM, APAC and GLOBAL span groups
    and stay their own pages. NA / SA / ME are FACEIT regions only when FACEIT
    stored them; from start.gg they are Namibia, Saudi Arabia and Montenegro
    (`readRegion` takes the source). The Region filter stores region KEYS
    (`regionKeys`: the group and the narrower place), so a group matches every
    member and the counts agree. **A game inside a region GROUP is indexable**
    (`?game=overwatch&region=north-america`, decided 2026-12-21) while it has
    something upcoming; a game inside one country stays noindex.
    `listViewIndexable` is the one rule behind the robots tag and the sitemap
    (`openListViews`). The list page shows no rows of region and game links
    (tried and removed 2026-12-21: they repeat the Filter menu); region and
    game-in-region pages are linked from every tournament's breadcrumb and
    listed in the sitemap. **The breadcrumb is its own bar above the page's
    bubble** (`.ff-crumbs`, current step white, the steps above it dim), never inside it: the list
    renders its bubble through `frame` so the trail, which follows the list's
    filter state, sits outside. Its steps are real links answered in place
    (`showView` in `TournamentList`): the list stays mounted across its own
    URLs, so a navigation would change the address and not the filter.
    **Each page of a view is a page of its own** (`?page=2`, and
    `?game=overwatch&page=2`): the page numbers under the list are links,
    which is how a crawler reaches the tournaments past the first twelve
    (see "Remembered view state"). A page carries its view's title and
    description unchanged (Google's guidance for a paginated list allows
    that, and the four title formats are the owner's), is indexed exactly
    when its view is (`listViewIndexable`, so one answer still covers the
    view and all its pages), and is canonical to ITSELF: pointing page 3 at
    page 1 tells a search engine to ignore the links only page 3 has. A page
    number the view does not have (`?page=99`, `?page=x`) is noindex with no
    canonical, like a slug that matches nothing; the page shows the last
    page. Paged addresses are not in the sitemap: what is on page 3 changes
    every day, so they are paths to tournaments, not places to land.
    A game's slug spells out "+" (`project-plus` for Project+;
    it was `project`, which read as a typo beside `project-m`), and an old slug
    still resolves, so its canonical names the new one. Exactly one filter with something upcoming is indexable
    (`listPageSeo`), and so is a game inside a region group; a game inside a
    country, a filter with nothing upcoming, and `GLOBAL` are noindex; a slug that matches nothing listed is noindex with
    no canonical. Region codes mix start.gg's ISO countries with FACEIT's server
    regions, and `regionLabel` spells both out (FACEIT's reading wins NA/SA).
  - **Canonicals come from `canonicalTournamentPath`**
    ([lib/tournaments-shared.ts](lib/tournaments-shared.ts)): an internal
    tournament is canonical at `/t/<id>/`, an external one at its readable
    portal page. The sitemap
    ([app/sitemap/[file]/route.ts](app/sitemap/[file]/route.ts)) uses the same
    builder over
    `loadTournamentEntries()` minus Discord-sourced entries — every one, since
    the list's page links reach only what is upcoming, and the sitemap is how
    crawlers find a concluded tournament (only the protocol's 50,000-URL limit
    trims, with a warning) — and
    lists exactly the filter views `listPageSeo` calls indexable, so the sitemap,
    the canonical tags and the robots tags cannot disagree. `lastModified` is set
    only for concluded tournaments (their end date); live ones have no honest
    per-row time on the list. It is `force-dynamic`: a static sitemap would be
    built without the D1 binding and silently ship its two-page fallback forever.
  - **The sitemap is three files under one index.** `/sitemap.xml`
    ([app/sitemap.xml/route.ts](app/sitemap.xml/route.ts)) is the index, at the
    address robots.txt and Search Console already had, and names
    `/sitemap/pages.xml` (the fixed pages, the indexable filter views and
    the indexable league pages),
    `/sitemap/open.xml` (listed tournaments that can still be signed up for) and
    `/sitemap/closed.xml` (every other listed tournament). The names, and which
    file a tournament is in (`sitemapFileOf`), are
    [lib/seo-shared.ts](lib/seo-shared.ts); robots.txt names all four. It is
    split so Search Console's page report, which filters by submitted sitemap,
    can say how many of the open tournaments are indexed: in one file they were
    about 5% of the URLs. "Open" is `isRegistrationOpen`, the same rule that
    decides whether a tournament's Event data carries a registration offer, so
    a tournament moves to `closed` by itself when its registration closes.
    **The XML is written by `sitemapXml`, not by Next's `app/sitemap.ts`
    convention**, which writes each URL as it is: a filter view with two
    parameters (`?game=…&region=…`) put a bare `&` in the file, and that is
    not XML (a parser stops at the first one, and the filter views come before
    every tournament). `xmlText` escapes it; keep any new sitemap value going
    through it. If the list cannot be read, `pages` answers with its fixed
    pages and the two tournament files answer 503, never an empty file.
  - **Links in.** The header (`MainNav`), footer and homepage link
    `/tournaments/`; the homepage's "Find a tournament" bubble links the
    `FEATURED_GAMES` filter views (a fixed list, because the homepage reads no
    data and stays static); every external tournament's Game and Location facts
    link their filter views. Without these the tournament pages were reachable
    only through the sitemap.
  - **Link previews and JSON-LD.** Every public page sets Open Graph + Twitter
    through `previewMetadata` — all of it each time, because Next replaces a
    parent's `openGraph` rather than merging it. A tournament uses its provider
    banner, anything else the 1200×630 `public/og/tournaments.jpg`, and its
    Event JSON-LD names the same picture (Google flags an Event without an
    image). The homepage
    carries Organization (NGO) + WebSite (site name "Esports Commons") JSON-LD;
    every tournament carries Event + BreadcrumbList (next bullet) — on
    `/t/<id>/` for an internal one, since that is its canonical.
    Online events get `VirtualLocation`; Google gives Event rich results only to
    physical venues, so expect understanding, not a rich result.
    **An in-person tournament gives the venue's street address**, which is
    what Google's Event guidelines ask for (a city alone is their "not
    recommended" example): start.gg's `venue_address` is one line
    ("6210 200th St SW, Lynnwood, WA 98036, USA"), and `venueAddressParts`
    (lib/seo.ts) cuts it only where it repeats the stored city and state
    exactly, into `streetAddress` and `postalCode`. A line that does not read
    that way (the city spelled another way, a postal code before the city)
    is given whole as the `streetAddress`, never split by guess. The place
    is named for the venue where the platform stores a name, else for the
    city as before. **While registration is open the Event carries an
    `offers` entry** (`registrationOffer`): the provider's page, where
    signing up happens, `InStock` only while the stored closing time is
    ahead, and a price only when the provider states a fee AND its currency
    (the lowest of its events' fees, the figure the Details panel shows). An
    unknown fee is never 0, and a tournament that is over, called off or
    closed to registration has no offer.
    [components/JsonLd.tsx](components/JsonLd.tsx) escapes `<` so organizer text
    can't close the script element.
  - **Breadcrumbs: one trail, shown and structured.** Every public page says
    where it sits in the site tree: `Esports Commons › Tournaments › {Region} ›
    {Game} › {Tournament}`, the region before the game (decided 2026-12-21).
    The trail is built once, in [lib/seo-shared.ts](lib/seo-shared.ts)
    (`tournamentCrumbs`, `listCrumbs`, `pageCrumbs`), and both readers take
    that list: [components/Breadcrumbs.tsx](components/Breadcrumbs.tsx) renders
    it above the tournament hero, the list's head bar and the roundup, and
    `breadcrumbJsonLd` turns it into the page's BreadcrumbList. A tournament
    page gets both from one `TournamentSeo.crumbs`, so they cannot disagree.
    - The region is the region GROUP the tournament's stored `country` falls
      in (North America for a US venue and for FACEIT's NA); a FACEIT region
      spanning groups is its own step.
      **The step is left out when the data has none** (LeagueOS, our own
      tournaments, many online start.gg events) and for `GLOBAL`, which is not
      a place. Nothing stands in for a missing region.
    - Every step links a page that exists by itself: the region its
      `?region=` view, and the game step under a region group links that game
      inside the group, an indexable page. Under a place in no group the game
      step links the game's own `?game=` view. A country's list page has both
      steps (North America › United States).
    - The first step is the site's name, not "Home": in the portal "Home" is
      the member's board (`/home/`), and this step is the public front page.
    - On `/tournaments/` the visible trail is the list's own (client), by the
      same rule as its address bar: a game or region is a step only when
      exactly one is selected, so it follows the filters. The JSON-LD is the
      server's, from the URL as requested, and is left out for a slug that
      names nothing. Only the page that owns its URL shows one, so the pinned
      Home tile does not.
    - A league page has its own short trail, `Esports Commons › Tournaments ›
      {League}` (`leagueCrumbs`), in the same bar. It sits under the list it
      gathers from, not under a region or a game: one league runs several
      games, often in several places. Shown only, not structured data: the
      page is noindex.
  - Each tournament page's visible title is its one `<h1>` (the hero), and so
    is a league page's.
  - Missing or draft → `{ title, robots: noindex }` and no canonical (the
    `/t/[id]` pattern), and a 404 for crawlers (above). Discord-sourced and test-named tournaments are noindex,
    and so is a history-only tile (`listed_only`, decision 2026-12-27:
    `ExternalTournamentDetail.listedOnly`; it has a name and a date but is
    on no list and in no sitemap file, and the list's own tournaments are
    where a new site's crawl should go. Its links are still followed),
    and so is a tournament its platform has deleted (owner, 2026-12-30:
    `offSearch`; it leaves the sitemap too, and stays on the site as
    Cancelled), unless it was played, which keeps its results in search,
    but other cancelled tournaments and ones that ended with no entrants are NOT, by
    decision (2026-12-18): they stay indexed and in the sitemap as part of the
    record. (Taking them out was tried, about 1,200 of 7,300 pages, to spend a
    new site's crawl on pages with results; it was declined.)
    and so are the series pages — which must stay crawlable, because a crawler
    only reads a noindex on a page it is allowed to fetch.
  - A page can't export both `metadata` and `generateMetadata`; `next build`
    catches that, `tsc` does not.
  - `getExternalTournament` is React-`cache`d so the metadata and the page share
    one cen-sql batch. The cache key is the decoded id, so both go through
    `tournamentIdFromParam` (and so does the layout's 404 check, through
    `readExternalTournament`, which `getExternalTournament` reads through). The
    list's metadata and page share `loadTournamentList()` the same way.
  - **Outside this repo:** Cloudflare's managed robots.txt prepends its own
    `User-agent: *` group (Content-Signal + AI-bot blocks) above `app/robots.ts`'s.
    Compliant crawlers merge same-agent groups, so it's harmless, but it lives
    in the Cloudflare dashboard, not here.
- **Google Analytics measures the public pages and nothing else.**
  [components/Analytics.tsx](components/Analytics.tsx), mounted once in
  `app/layout.tsx`, reports each page to
  [lib/analytics-client.ts](lib/analytics-client.ts): the one module that loads
  the Google tag, and the only sender. It replaced the WordPress Site Kit
  snippet, which sent every page's full URL to Google — member pages, `?next=`
  queries, and the `/join/<token>/`, `/consent/<token>/` and `/f/<id>/` links
  that are credentials in themselves.
  [lib/analytics-shared.ts](lib/analytics-shared.ts) holds every rule about
  WHAT may be sent, pure and covered by `scripts/analytics.test.mjs`;
  `isTrackedPath` is an allowlist: `/`, `/login/`, `/signup/`, `/t/…` and the
  public portal paths (the tournament pages and `/weekly/`).
  - The tag (`GA_MEASUREMENT_ID`; `""` turns it off) loads only on
    `commons.fault.foundation`, only without Do Not Track (gtag ignores DNT
    itself), and only once a tracked page is reached.
  - `send_page_view: false`; each page view is sent by hand with the bare path
    as `page_location`, a per-kind title — never `document.title`, which during
    a client navigation can still be the previous member page's — and a
    referrer that is never `document.referrer`: another site's origin on entry
    (`landingReferrer`), else our own previous public page or root. A same-site
    `document.referrer` is the full URL: after `/join/<token>/` → `/login/`, it
    is the invite link. A sign-in provider is not reported either, or every
    Discord login would read as a referral from Discord.
  - **Of the query string, only campaign tags are sent, and only once.**
    `campaignFromSearch` reads `utm_source`, `utm_medium`, `utm_campaign` and
    `utm_content`, each accepted only as a short lowercase slug (a tag's value
    is whatever the link's author typed; `gclid` and everything else is
    dropped), and they ride on the one page view that LANDS the tagged link,
    which is where Google reads a session's source. The tags are then taken out
    of the address bar (`history.replaceState`, a tick after mount so Next has
    taken over history first), so a visitor who copies the URL doesn't pass
    "from Discord" on to wherever they paste it. That clean-up runs for every
    visitor, measured or not (Do Not Track, another host, an unmeasured page):
    it is scheduled on a document's first `pageView` call, before the
    `active()` check. The link format the posts use
    is in [docs/dashboard-guide.md](docs/dashboard-guide.md#google-analytics).
  - **Posts use short links, `/go/<where>[/<what>]`**
    ([lib/short-links.ts](lib/short-links.ts)). A tagged URL is about 130
    characters of `utm_` parameters: too long for a bio, and what link-cleaning
    bots cut out of a post. A short link says where it was posted in its PATH,
    and [middleware.ts](middleware.ts) answers it with one 302 to the tagged
    URL: `/go/x/2026-w50` is that week tagged as X, `/go/ig` the roundup with
    its newest week open (a bio link that never changes), `/go/ig/bio` the same
    with a label, `/go/x/t/<tournament>` a tournament page. **There is no table
    of links to maintain**: the target is computed from the path, so next
    week's link works before next week exists. Two rules: a short link never
    fails (an unknown place redirects anyway, reported under the name as
    typed; an unreadable destination lands on the roundup), and its target is
    a path on this site assembled from pieces that each match a pattern, with
    the request's own query dropped, so it can't be used to redirect anywhere
    else. It is handled before the slash redirect (one hop, not two), is a 302
    so what a link opens stays ours to change, and `/go/` is deliberately NOT
    in robots.txt: a link-preview crawler that obeys robots.txt (X's does)
    would post a disallowed short link with no card. Adding a place is one
    `SHORT_LINK_PLACES` entry; `scripts/short-links.test.mjs` checks each one
    against `classifyEntry`.
  - **Every event also says where the visit came from**: `entry_channel`
    (`discord | social | search | website | share | email | campaign |
    referral | direct`) and `entry_source`, from `readLanding`. Google's own
    source can't answer the question this was built for: a Discord click has no
    referrer, Google files a tagged Discord link under "Organic Social" with
    every other network, and a hop from the marketing site continues its
    session instead of naming a source. The entry is decided on a document's
    first measured page and kept in `localStorage` (`ff-ga-entry`) for 30
    sliding minutes, so a tournament opened in a new tab, or the page after a
    sign-in round trip, keeps the source the visit arrived with. It is two
    short slugs. **Nothing identifies the visitor**: no member id, no signed-in
    flag, no User-ID. Who clicked is not something this measures.
  - **One function reads a document load** (`readLanding`): the visit's entry,
    the referrer its page view may report, and whether the load is a link
    `followed` from somewhere else. A tagged link always is one. A referrer on
    this site never is: it is a step inside a visit and continues the
    remembered entry. A referrer a visitor comes BACK from (`RETURN_HOSTS`:
    the sign-in providers and the platforms our tournament pages link out to;
    `RETURN_APPS`: the Discord Android app, which answers a Discord sign-in
    and hands the browser back with the same referrer as a link tapped in a
    channel) is read by whether a visit is under way: with a fresh entry it is
    the way back, with none it is a link from there. Decided together so the
    source and the arrival count can't disagree: before this, signing in from
    the roundup (`/login/` and back is two full navigations) counted one
    Discord click twice.
  - **The events** (`AnalyticsEvent`): `roundup_arrival` (a document that lands
    on `/weekly/` — a click on a link to it — with the week the link named; not
    a reload, not a visit that walked there from another page, and not a load
    `readLanding` calls a step inside a visit),
    `tournament_click` (a tournament link in the roundup: id, name, game,
    organizer, platform, week, position), `roundup_more_click`,
    `tournament_view` (a tournament page opened, however it was reached; the
    page view knows only the path, this names the organizer), `outbound_click`
    (a link out of a tournament page to the organizer's page, stream, rules or
    a match: its kind and DOMAIN, never the URL, and nothing for a `mailto:`)
    and `share`. `trackEvent` is a no-op wherever the page isn't measured, and
    an event raised before its page's view (a mount effect) waits for it.
    [TournamentLinkTracker](components/dashboard/tournaments/TournamentLinkTracker.tsx)
    reports the tournament-page ones from one document listener, because those
    links live in server components and in organizer-written About text; a
    link says what it is with `data-ga-link`, a share control with
    `data-share`. It counts clicks inside `.ff-tview` or `[data-ga-scope]`,
    and is mounted by both tournament views and `/t/<id>/`
    (the canonical URL of an internal tournament, so the one a shared link
    lands on; its `<main>` carries `data-ga-scope` because `.ff-tview` is
    styled). Nothing pins an event's parameters the way the page fields
    are pinned: **never put a URL of this site, an address or visitor-typed
    text in one.**
  - A tracked path is still not measured when its `?next=` points at an
    untracked page (`/login/?next=/join/<token>/`): the URL in the bar then
    carries a private link.
  - **The off switch is shut except around our own calls.** The tag reads
    `window["ga-disable-<id>"]` when an event is handed to it, not when the hit
    leaves, so `emit` opens it for one `gtag("event")` and shuts it behind it.
    Whatever the tag would send by itself is dropped, on public pages too:
    Enhanced measurement's history-change page views (the real URL of every
    client-side navigation, with the previous URL — an invite link, say — as
    its referrer; found live in December 2026, when Enhanced measurement
    turned out to be on), its form events
    (`form_destination` is the form's full action URL, `?next=` included), its
    outbound clicks (`link_url`) and scrolls.
    - **Shut from before the tag exists.** The tag works through the commands
      queued for it shortly AFTER its script's `load` event, with the switch as
      it stands then, so there is no moment to open it for a queued event of
      ours without opening it for the tag's own. Nothing of ours is queued:
      events wait in `held` (emptied on an untracked page, like `pending`), and
      one marker event (`ff_tag_ready`) is queued behind the `config`. The tag
      drops it (the switch is shut) but still calls its `event_callback`, which
      is how the sender learns the tag has caught up; the held events go out a
      task later, each through `emit`. A page view sent that way still starts
      the session and carries the campaign tags. If the callback never comes,
      a timer three seconds after the script loads does the same, so a missing
      callback means late counting, never an open switch.
    - **The one automatic event kept is engagement time**, which GA reports as
      a page is hidden or left. A capture-phase listener registered before the
      tag opens the switch for it, only when the address bar still shows the
      measured page; `shut`, kept the LAST listener for those events
      (`shutLast`, re-added after each hand-over because the tag may not listen
      until its first hit, and never from inside the event: Chrome runs a
      window event's listeners in the order added and skips any added during
      it), closes it within the same event. Not on a timer: a hidden tab holds
      timers back for a second, long enough for a navigation in flight to land
      on a member page. `page_location` / `page_title` / `page_referrer` are
      pinned with `gtag("set")` so the event names the last public page.
    - These are OBSERVED behaviours of the tag, not documented ones.
      `node scripts/ga-check.mjs` re-checks them in headless Chrome against the
      real tag (every request to Google is intercepted, read and failed, so
      nothing reaches Analytics) — run it after touching the sender. If Google
      changes one, the failure is silence, not a leak: nothing here opens the
      switch on a guess.
  - **One property, two data streams, and the Commons reports to its own.**
    `GA_MEASUREMENT_ID` is the Commons' stream (`G-30LNQEGVTY`); the
    marketing site's is `G-Z2WXL1G9FP`. Until December 2026 this code had
    them the other way round. The marketing site's Google tag delivers to
    BOTH streams, so loading it by the marketing ID put every Commons page
    view in the property twice: ours in the marketing stream, and in the
    Commons' stream the one the tag sends by itself, with the real URL,
    because it ignores the page's `config` (`send_page_view: false` included;
    the shut switch is what drops it). Loaded by its own ID the tag has one
    destination. The marketing stream stays on `GA_BLOCKED_DESTINATION_IDS`,
    its off switch held on everywhere, as the guard against it being added
    back in Google's admin, where a tag's destinations are set. For anyone
    reading the numbers: custom dimensions belong to the property, so they
    cover both streams; the Commons is told from the marketing site by stream
    (or hostname); and the marketing site's own page views are counted in
    both streams until the Commons' stream is taken off its tag in Google's
    admin. Our own events come only from the Commons. Nothing here depends on
    a stream's Enhanced measurement setting.
  - Analytics.tsx reads only `usePathname()`: `headers()` in the root layout
    would make every route dynamic.

### The Weekly Roundup (`/weekly/`)

A top-level rail tab, beside Tournaments, and the page the weekly "come join"
post links to. For each of the last five weeks it lists the tournaments
**uploaded** that week, per game, plus how many were already underway.
Upcoming-by-start is the Schedule calendar's job, so the roundup is only about
what's new. Public and indexed like the tournament pages. It has no table and
no cache of its own: [lib/weekly-shared.ts](lib/weekly-shared.ts)
`buildWeeklyRoundup` is one pure pass over `loadTournamentEntries()` (minus
Discord-sourced), run in the page's server render and covered by
`scripts/weekly.test.mjs`.

- **"Uploaded" is `TournamentListEntry.addedAt`.** For an internal tournament
  that's `tournaments.created_at`. For an external one it's `uploadedAt`
  ([lib/external-tournaments.ts](lib/external-tournaments.ts)): the provider's
  own creation date (`ext_tournaments.source_created_at`, start.gg
  `createdAt`), else the scraper's first sighting (`first_seen_at`; FACEIT and
  LeagueOS have no creation date). Both columns are **scraper-owned** (its
  migration `0018`) and read in their own try/catch, so an un-migrated cen-sql
  costs only the roundup's lists, never the tournament list.
- **Why the scraper sweeps for uploads.** Its hourly scrape is round-robin (one
  game a run) and walks upcoming tournaments soonest-start first, so on its own
  it first saw a busy game's event a day or two before it began. That made
  "new" mean "starting soon". Its upload sweep (`cen-news-notifications`
  `worker/src/upload-sweep.ts`, a `10 * * * *` cron) inserts every roundup
  game's new uploads within the hour. Overwatch, LoL and Rocket League take
  everything; the Smash family takes US venues plus online events (decided
  2026-12-13: ~200 a week of Ultimate's ~340 worldwide).
- **Never new:** a row with no upload date (predates the columns, so its
  sighting is unknown), or one that had already started when it was added (the
  scraper's history backfill, or an event first met after its start). Each card
  is that week's uploads, so last week's card is what last week's post covered,
  and nothing uploaded earlier ever counts as new this week.

- **Weeks run Friday → Thursday on Eastern days** (`ORG_TIME_ZONE`). Bucketing on
  the Worker's UTC would move a Thursday-evening upload into the next week. A day
  is an integer (the Eastern calendar date as days since 1970), so week edges
  never involve offset arithmetic across DST. A week's id is the ISO week of its
  Friday (`2026-w50`), and that id is the share link's fragment.
- **A fixed list of games** (`ROUNDUP_GAMES`: Overwatch, League of Legends,
  Rocket League, Smash). It's an editorial page about the scenes the Foundation
  follows. Listing every game would bury them in near-empty cards. Smash is the
  discovery `gameFamily` (Melee, Ultimate, Project+, HDR…), each title tagged
  with the label players use. Adding a game is one entry.
- **One game can't bury the others.** A game lists every new tournament up to
  `LIST_ALL_UP_TO` (15), soonest start first, each with when it starts, when
  sign-ups close (if the provider says, and it isn't the start day) and its
  entrants. Past 15 (Smash, about 200 a week even limited to US + online) it
  lists the `OVERFLOW_LISTED` (8) with the most entrants, biggest first
  (decided 2026-12-21; it was the 8 soonest-starting). Fresh uploads often have
  no entrants yet, so equal counts fall back to the soonest start. It links the
  rest: `?game=<slug>` when they're one title, plain `/tournaments/` for a
  family, which has no single `?game=`.
- **"Ongoing"** means it started before the week and was still running when the
  week began. With no end date, an open tournament counts as running for at
  most 30 days (the projection's own fallback) and a finished one as a one-day
  event, so stale rows can't pile up as ongoing forever.
- **A tournament counts once per game.** start.gg projects one row per game, so a
  major running Ultimate and Melee is two rows; within a card they fold back
  into one item (keyed `${source}:${sourceTournamentId}`) carrying both title
  tags, represented by its biggest event. A tournament running two of the
  roundup's games counts once in each, since it is new in both scenes.
- **Cancelled tournaments are left out**: internal ones, and external ones
  whose every event the provider called off (`deriveStatus`, "External
  tournaments" below). They carry the Cancelled tag on the list and their own
  page instead.
- **Worker cost.** The page wraps the build in React `cache`, so
  `generateMetadata` and the page share one pass, and a millisecond pre-filter
  drops rows far outside the window (by upload and by run) before any Intl day
  lookup. A non-finite timestamp (a CSV round-trip can leave text in a numeric
  column) is skipped rather than allowed to throw. Every link in it is
  `prefetch={false}`, like every dense list in the portal: an open week holds
  dozens, and each prefetch is a Worker render.
- **Share links are fragments** (`/weekly/#2026-w50`), so the server never sees
  them. It renders the default (newest week open), and the client then opens
  that week instead, marks it and scrolls to it. Which weeks are open is
  deliberately **not** remembered with `usePersistentState`: weeks roll over
  every Friday, and a remembered set would reopen old weeks and leave the new
  one shut. Closed weeks still render their lists behind `hidden`, so the HTML a
  crawler reads holds every listed tournament.
- **Each week shares through `ShareButton`**
  ([ShareBar.tsx](components/dashboard/tournaments/ShareBar.tsx)). It is the
  bar's Share action on its own: the OS share sheet, falling back to copying
  message + link with "Link copied". It shares the bar's code, so the two
  can't drift. A page with several shareable items gets one button each, not a
  platform row each.
- **Arrivals and clicks are measured** (Google Analytics, previous section).
  The link a week's Share button hands out is `weeklyShareUrl`: the short link
  `/go/share/<week>` (lib/short-links.ts), which redirects to
  `/weekly/?utm_source=share&utm_medium=referral&utm_campaign=weekly-roundup&utm_content=<week>#<week>`,
  the query BEFORE the fragment or it would be part of the fragment. A shared
  link pasted into Discord or a group chat arrives with no referrer, so the
  tag is the only way a click on it is told from a typed address; the posts'
  own links name their platform the same way. Each landing on the page sends
  `roundup_arrival` with the week the link named, and each tournament link,
  "+N more" and "See ongoing" reports its click. That is why a listed
  tournament carries its `game` and `organizer` (`WeeklyTournament`): they are
  not shown, they name the tournament in the click, which is the number an
  organizer is shown.

### The tabbed tournament view (both internal and external)

The internal `/tournaments/[id]` page and the external
[ExternalTournamentView](components/dashboard/tournaments/ExternalTournamentView.tsx)
render through **one shared client shell**,
[TournamentChrome](components/dashboard/tournaments/TournamentChrome.tsx), so a
Challonge-backed and a scraped tournament look identical. A hero header (banner
behind the **title only**, stopping below it — the deliberate brand treatment,
not a full-height hero) stays visible; under it, browser-style in-page tabs
**Overview / Bracket / Standings / Rules** show one panel at a time. Only the
active panel is mounted, so the polling `BracketView` and the measured
`ExternalBracket` do no work while hidden. A small React context
(`useTournamentTabs`) lets a control deep in a panel switch tabs — that's how
"Full standings →" on the Overview jumps to the Standings tab. Tabs honour a
`?tab=` deep link on mount but keep no server state; `BracketView` takes
`showBracket`/`showStandings` so the Bracket and Standings tabs each mount it
with one half (shared snapshot, one instance live at a time).

**Format recognition → per-format views.** The bracket tab isn't always a
bracket. [lib/tournament-format.ts](lib/tournament-format.ts) is the one place
that resolves a tournament's **format** (`single_elim | double_elim |
round_robin | swiss`, the canonical vocabulary from
[tournaments-shared.ts](lib/tournaments-shared.ts)) for BOTH sources, and
`FORMAT_VIEW` maps each format to a view `{ kind }` — the **dispatch
registry**. (The section tab itself is always labelled **"Bracket"** now, so the
registry no longer carries a per-format tab label; a round robin's matrix view
still lives under that "Bracket" tab.) The internal view resolves off the explicit `tournaments.format`;
the external view has no format column in the projection, so
`classifyExternalFormat` **infers** it from the scraped matches (losers bracket →
double-elim; an internal feed graph with no losers → single-elim; otherwise
per-**entrant-component** pairing coverage separates a round robin (fills the
matrix) from swiss (sparse) — classified per component so a multi-GROUP round
robin, each group a clique disconnected from the others, isn't diluted into
"swiss"). Both views then switch on `kind`: `roundrobin` renders
[RoundRobinView](components/dashboard/tournaments/RoundRobinView.tsx), an
external `swiss` stage renders [SwissView](components/dashboard/tournaments/SwissView.tsx)
(below); everything else keeps the existing `BracketView` / `ExternalBracket`.
An internal (Challonge) Swiss still renders through `BracketView`: the record
flow has only been checked against scraped Swiss data, and how a Challonge
snapshot carries a Swiss bye is unverified. **Adding a new
per-format view is: build the component, flip that format's `kind`, add one
dispatch `case`** — detection and routing don't change.
The graph/pool primitives those consumers share (`hasFeedGraph`,
`connectedComponents`, `entrantComponents`, `splitPools`, `compareOrderKeys`) live
in [lib/bracket-graph-shared.ts](lib/bracket-graph-shared.ts) (was duplicated in
`ExternalBracket`/`ExternalTournamentView`). **Recommended follow-up**
(cross-repo): a scraper-written `format` column on the cen-sql projection makes
external detection authoritative; the inference stays as the fallback.

- **The round-robin view** ([RoundRobinView](components/dashboard/tournaments/RoundRobinView.tsx),
  client) renders a round robin inside the **"Bracket"** tab. It's fed one plain `RRGroup[]` by
  [lib/round-robin-shared.ts](lib/round-robin-shared.ts)'s per-source normalisers
  (`rrGroupsFromExternal` off the projection, `rrGroupsFromSnapshot` off the
  Challonge snapshot), the same shared-shape pattern as `TopFinishers` /
  `RecentResults`. Three linked pieces: a full-width **Round Robin Matrix** (rows/cols
  = entrants, each cell the row team's result vs the column team, **shaded by
  round** with the round number "R1/R2/…" in the cell corner, click → a
  match-detail popup over the shared `ff-daypop` overlay), then
  a two-up row of the **Complete Graph** (entrants on a circle, every
  matchup a client-computed **straight** SVG edge; the current round incl. live
  emphasised, the next lighter, the rest dashed) and the **rounds schedule**
  (RecentResults idiom).
  **Stage/pool layout is the host's job, not this view's.** The external view
  splits a tournament into a **flat strip of stage tabs**
  ([StageTabs](components/dashboard/tournaments/StageTabs.tsx)) under the "Bracket"
  tab — the elimination **Finals** first, then each round-robin pool as its own
  tab ("Pool 1", "Pool 2", …), then any swiss/unconfirmed rounds — so RoundRobinView
  is now handed **one group at a time** (its own multi-group tab fallback stays for
  a future Challonge group-stage snapshot, but isn't exercised today). A
  bracket stage's per-stage title moves INTO its bubble ("Top 4 · Single
  Elimination Bracket"); a single-stage tournament shows one titled bubble with no
  strip. Standings: external takes a W–L–Pts table from `computeRRStandings`; internal
  keeps `BracketView`'s own round-robin table. A round robin has no single final,
  so `deriveBracketResults` is skipped and Overview finishers only show once
  completed. (Today the RR view renders from a server-built snapshot and doesn't
  self-poll like `BracketView` — it refreshes on navigation/reload; giving it the
  poll route is a possible follow-up.)

- **Forfeits: one rule for every scraped score.** The projection holds two
  generations of forfeit. Until scraper migration 0019 a forfeiting side was a
  **negative score** (the scraper wrote -1 over a LeagueOS forfeit, losing the
  maps played before it; start.gg still sends -1 for a DQ). Since then the
  score is the real map count and `ext_matches.forfeit` is a bitmask (1 = side
  one forfeited, 2 = side two, 3 = both). A row is only rewritten when its
  tournament is next scraped, so both forms are live at once, possibly in one
  bracket. `forfeitBits` and `externalScoreLabels`
  ([tournament-view-shared.ts](components/dashboard/tournaments/tournament-view-shared.ts))
  are the one reading of both: **a side forfeited when its bit is set OR its
  score is negative**, and wherever a scraped score is printed (bracket slots,
  Recent Results, the round-robin rows, matrix and popup, the Swiss pills) that
  side reads **"FF"**, never the number and never a dash. A raw `-1`, or a
  line like "3--", is a bug. A side that won by forfeit with no maps recorded
  reads "W" so the pair is "W–FF"; with no winner recorded it stays a dash,
  because nothing says who won. The real score beside a forfeit flag is not
  shown and not counted: Swiss and round-robin map differentials leave
  forfeits out, since maps from an abandoned match would rank a team on games
  nobody finished. `RRMatch.aForfeit`/`bForfeit` come from the same function,
  so the Swiss record flow reads an old row and a rewritten one identically
  (`scripts/swiss.test.mjs`). Print a scraped score through
  `externalScoreLabels`, never with a local `score ?? "–"`.

- **The Swiss view** ([SwissView](components/dashboard/tournaments/SwissView.tsx),
  client) is the round-robin view's sibling, fed the same `RRGroup` (one per
  tab: the external host gives each Swiss pool its own stage tab, as it does
  round-robin pools). Three bubbles: **Record Flow** (a column per round, a box
  per record holding the entrants on it, green ribbons carrying each box's
  winners up and red its losers down; boxes of more than two fold behind a
  header with a chevron, the Start box stays open up to
  `SWISS_START_OPEN_MAX` entrants; clicking an entrant traces their path, each
  step green for a win and red for a loss, with a result pill), **Map
  Differential** (maps won minus lost, best first, one zero line) and the round
  robin's own **Rounds and Matches** list, unchanged except that it outlines the
  traced entrant's matches. The model and the pixel layout are pure,
  [lib/swiss-shared.ts](lib/swiss-shared.ts), covered by `scripts/swiss.test.mjs`.
  What the data means there: an empty side is a bye and a bye is a win (FACEIT
  writes its byes as an opponent named "bye", which counts as empty); a forfeit
  (the provider's flag, or a negative score on rows from before the flag: see
  "Forfeits" below) is decided but carries no maps, even when the row holds the
  maps played before it; level scores with no winner are
  a draw (records then read W–L–D); a finished match with neither is "no
  result" and moves nobody; a round a player has no decided match in, before a
  later one they do, is "no result" too, and after their last decided round
  their path ends. Byes and forfeits are left out of the map differential.
  Final placements show on the last column only when the event has one stage
  (the provider's standings belong to the whole event) and every match is done.
  No legend and no helper text, by decision: the colours are the whole key.

- **Overview** leads with a **Top Finishers** row —
  [TopFinishers](components/dashboard/tournaments/TopFinishers.tsx) with
  gold/silver/bronze [TrophyIcon](components/dashboard/tournaments/TrophyIcon.tsx)
  marks (inline SVG, no image assets) — then About + a Details facts panel
  (external) or the Participants grid (internal). On the **external** view the
  Details rail also carries the **Recent Results** card beneath the facts:
  [TournamentOverview](components/dashboard/tournaments/TournamentOverview.tsx)
  (client) ResizeObserves the About and Details bubbles and caps the card's
  `max-height` so Details + card stops at the About bubble's bottom, its list
  scrolling inside (CSS can't — a grid `stretch` sizes to the TALLER child). "Show
  all N matches" opens `RecentResultsPopup` (the shared `ff-daypop` overlay, a
  grid of every scoreboard card) rather than expanding the rail past About.
- **Recent Results** ([RecentResults](components/dashboard/tournaments/RecentResults.tsx))
  is a controlled presentational card — broadcast-style scoreboard cards (on the
  same surface + shadow as a tournament list card: header round + date/time
  ("Sep 4, 2026, @ 5:00 pm EST", server-rendered in the org's ET zone so the
  labelled clock time isn't a bare Worker-UTC one) over a hairline, a "Final"
  status, the two entrants with scores and, only when they have one, a logo;
  latest decided matches, finals first). The host caps its height and supplies the
  footer button, so the same card serves the external Overview rail (button → the
  popup) and the **internal** Bracket tab, where it stays a **sidebar**
  ([BracketWithSidebar](components/dashboard/tournaments/BracketWithSidebar.tsx)
  measures the bracket bubble and caps the card to it; the internal Overview has
  no Details rail to host the card, so it keeps the sidebar and its in-place
  "Show fewer"/"Show all" expand). The external Bracket tab is therefore just the
  bracket, full width.
- Both views carry the **same header share affordance** — the
  [ShareBar](components/dashboard/tournaments/ShareBar.tsx) (the external branch
  is passed a Commons `shareUrl`). An earlier per-tournament "known links" icon
  row was dropped in favour of this consistency; the tournament's own
  links (stream/Discord/organizer/socials) still live in the Overview Details
  panel.
- The start.gg **About section headers** ("Format" / "Prizing" — start.gg's
  `widgetTitle`) are carried on each `AboutRow.title` and rendered by
  [AboutLayout](components/dashboard/tournaments/AboutLayout.tsx). The scraper
  reads them from the layout API's `widget.config.title`, taken only from a
  CONTENT widget (Markdown/Image/Video — never a dropped view widget like the
  Events/Rules/Prizing overviews, whose titles would leak) and only when
  `config.showTitle` isn't false — verified against the live
  `profileWidgetPageLayout`. A Markdown section with no title (e.g. the CRL,
  which puts `# Welcome…` headings in the body) simply has none; the header only
  appears for tournaments whose organizer titled the markdown sections. Existing
  `about_layout` rows predate this and read `title: null` until re-scraped.
- **Small entrant marks everywhere.** 18–22px favicons/logos sit beside team
  names in the bracket slots, standings, top finishers and recent results.
  External favicons come from cen-sql (`ext_matches.entrant_{1,2}_logo_url`,
  `ext_standings.entrant_logo_url` — Google s2 favicons the scraper resolves via
  `school_favicons`); their canonical school name/domain is carried separately
  as `entrant_*_school_name`/`entrant_*_school_domain`. Internal marks are the
  team `logoUrl`, now carried through the bracket snapshot (`SnapshotParticipant.logoUrl`, joined by
  `challonge_participant_id` in `getOrRefreshSnapshot`; snapshots cached before
  this field read as null). The shared shapes/components live in
  [tournament-view-shared.ts](components/dashboard/tournaments/tournament-view-shared.ts).
- **Standings/finishers for external fall back to the bracket.** The scraper
  lands many bracket tournaments with matches but an empty `ext_standings`, which
  left the Standings tab and top-finishers blank. start.gg events with no
  published standings instead project their `event.entrants` roster into
  `ext_standings` with null placements; the tab is then labelled **Entrants**.
  When no placed standings exist, `deriveBracketResults` (in
  `ExternalTournamentView`) reconstructs placements from a **completed** bracket:
  champion + runner-up from the highest winners-side match, the rest by
  elimination stage (later losers-bracket exit places higher), ties shared. It is
  **pool-aware** — it splits into pools EXACTLY the way `ExternalBracket` does
  (prefer `phaseGroupId`, else the weakly-connected components of the feed graph,
  so a CRL-style A1–A4 qualifier with prereq edges but no phase-group labels
  still splits into 4) and ranks each pool on its own. A single bracket shows a
  podium (top-3); a pool stage shows the **advancing** entrants — each pool's
  top-`POOL_ADVANCE_DEFAULT` (1 until the scraper collects start.gg's real
  progression count), labelled and sorted by pool, both in the Overview finishers
  row and as per-pool sections (with an "Advancing" tag) in the Standings tab.
- **Pool inference needs a feed graph to exist.** Both `ExternalBracket` and
  `deriveBracketResults` infer pools as weakly-connected components ONLY when the
  set actually has an internal prereq edge (`hasFeedGraph`). Without one — FACEIT
  ships no prereqs, and a start.gg bracket scraped before its sets carry them —
  every match is its own singleton component, which would render one bogus "Pool"
  tab (and one derived pool) PER MATCH. So a phase with no feed graph stays a
  single bracket / single ranking. This is why an ordinary FACEIT event shows one
  bracket, not N pools.
- **The external Standings tab is a grouped-tie table.**
  [StandingsTable](components/dashboard/tournaments/StandingsTable.tsx) (shared by
  the placed, derived-single and derived-pool paths) renders **ordinal** ranks and
  collapses **ties into one range cell** — the four entrants sharing 5th place
  become a single "5th – 8th" cell spanning their rows (a `rowSpan`; range end =
  `place + tieSize − 1`, standard competition ranking). Every entrant carries a
  circular avatar — its favicon/logo, or a neutral person placeholder when it has
  none. **When the provider publishes records, W, L and Maps columns follow the
  entrant** (`ext_standings.wins`/`losses`/`game_wins`/`game_losses`, scraper
  migration 0019; LeagueOS in full, and start.gg wins and losses since the
  scraper began asking for them in December 2026). They are the provider's own numbers and are
  never counted from the matches here: a league's table can include results
  the projection does not hold, and its tie-breaks are its own. Each column
  shows only when some row has a value for it (no column of dashes beside a
  start.gg bracket), a row without one reads "—", and a null placement stays
  unranked exactly as before. The same row also carries draws, forfeits,
  forfeit wins, no-shows and byes (`ExternalStandingRecord`), read but not yet
  shown. (The **internal** Standings still renders through `BracketView`'s own
  W–L/Pts table, which is richer for the team-based Challonge events; it wasn't
  folded into this.)

**Liquipedia portability (structure only).**
[lib/liquipedia.ts](lib/liquipedia.ts) maps a tournament onto Liquipedia's
`{{Infobox league}}` parameter names and records every param we **can't** fill
(`LIQUIPEDIA_UNMAPPED` + a per-tournament `missing[]`) — the "note any missing
fields" checklist for a future porting project. It is pure and **unwired**: no
page, endpoint, or export UI imports it yet. The wikitext emitter and its
surface get built on top of this later.

### Esports connects and the personal schedule

Members link **FACEIT / start.gg / Challonge** as connect-only OAuth (never a
sign-in: `disableSignUp`) alongside Discord/Battle.net. The configs live in
[lib/auth.ts](lib/auth.ts) (`genericOAuth`), the profile fetchers and the
`platform_identities` mirror in [lib/platform-identities.ts](lib/platform-identities.ts),
the client-safe registry in [lib/integrations-shared.ts](lib/integrations-shared.ts).
Each card degrades to disabled when its OAuth secrets are unset. This member
`CHALLONGE_CLIENT_*` OAuth is distinct from the org `CHALLONGE_API_V1_KEY` that
runs the tournament backend (above).

**The connect flow runs in a popup, and three rules keep it working.** They are
written down because breaking any one of them looks identical from the outside —
"the FACEIT window opens, I click connect, it closes, nothing happens" — and that
symptom cost weeks once already.

- **FACEIT needs `redirect_popup=true` on the authorize URL.** FACEIT's
  authorize page chooses WHICH window it returns to the redirect_uri: by default
  it drives `window.opener` and closes itself; with the flag it redirects the
  auth window itself. `LinkProviderButton` runs the flow in a popup, and
  accounts.faceit.com serves `Cross-Origin-Opener-Policy: same-origin` (as does
  the Cloudflare interstitial in front of it), which severs `window.opener` the
  instant the popup lands there — so the default has nothing left to redirect and
  the flow dies silently. The flag is passed as `authorizationUrlParams` in
  [lib/auth.ts](lib/auth.ts). FACEIT's endpoints are **pinned, not discovered**:
  `discoveryUrl` made the Worker fetch FACEIT's OIDC document on every connect
  click *and* every callback, and one hiccup there 400s the link before the
  member ever reaches FACEIT. The pinned values are exactly what
  `https://api.faceit.com/auth/v1/openid_configuration` returns.
- **[OAuthPopupBridge](components/dashboard/accounts/OAuthPopupBridge.tsx) must
  broadcast before it checks `window.opener`, and it belongs to the connect
  cards, not to a page.** BroadcastChannel is same-ORIGIN, not same-window, so it
  still reaches the opening tab after COOP has severed the opener — gating the
  signal on `opener` (as it was) meant a severed popup told nobody anything.
  `IntegrationsPanel` mounts it, so it travels wherever the panel is hosted:
  `callbackURL` is the page the card was clicked on, and the Home board pins that
  panel. Mounting it on the Settings page alone left every connect started from
  Home with a popup that never closed and an opener that never refreshed.
- **Failures come back to our own page, not Better Auth's.** `LinkProviderButton`
  passes `errorCallbackURL` alongside `callbackURL`; Better Auth appends
  `?error=<code>`, and the bridge renders it. Left at the default, failures land
  on `/api/auth/error` inside a popup nobody reads while the opener is told
  nothing — a broken connect and a working one are indistinguishable. Relatedly,
  `advanced.cookies.state` widens the OAuth `state` cookie from Better Auth's
  5-minute default to the 10 minutes the matching `verification` row actually
  lives; the callback checks both, so the default failed anyone who spent longer
  than five minutes on a provider's login.

**A re-link takes a different code path than a first link.** Better Auth's
generic-OAuth callback, finding an existing `account` row, only refreshes its
tokens — `databaseHooks.account.create.after` never fires, so the
`platform_identities` mirror is not written. Since `linked` is read off the
`account` row while every downstream feature (schedule sync, player data, team
data) is keyed on the mirror, that combination reports a successful connect that
does nothing. `databaseHooks.account.update.after` repairs it, gated on the
mirror actually being missing or stale so an ordinary token refresh costs one
indexed D1 read and no provider call.

For a linked FACEIT/start.gg account, `loadConnectIntegrations`
([lib/integrations.ts](lib/integrations.ts)) also **tests public reachability**:
it reads the member back through the server key by their stored external id (the
same path the schedule sync uses), lazily past a 30-min TTL cached in
`platform_identities.metadata`. Only a *definitive* negative from a successful
call flags the account as private — the card then shows a "set your profile to
public to sync" hint — so an outage/timeout/missing key stays `null` (no hint)
and never cries wolf. Challonge is read via the member's own OAuth token, so it
has no such check. The Integrations bubble has a reload control
(`recheckConnections` → `recheckConnectHealth`) that forces a fresh test past
the TTL on demand.

`/schedule` is the payoff: [lib/schedule.ts](lib/schedule.ts) pulls each
connected member's matches/tournaments into `external_matches` and the page
renders them as one calendar. Same Workers-shaped constraints as everything
else — **the page reads D1 first, then DashboardDataRefresh POSTs to
`/api/dashboard/refresh` after paint**, past a 15-min per-provider TTL
(atomically claimed in `platform_identities.metadata` before provider I/O), every provider call is best-effort
(4s timeout, never throws, `[]` on failure), and writes go through `db.batch`. Identical match rows are not rewritten.
The refresh route requires a same-origin authenticated request, accepts only
source flags (no target user or TTL bypass), and re-renders only after a refresh.
Tournament lists use the same after-paint path (members only: a signed-out list
view doesn't mount it) with a global D1 lease; a fresh
lease reads just one id/timestamp, not every full tournament. Pagination has a
20-second total network budget and failed listings retain local data with a
five-minute retry backoff.
Provider auth differs: FACEIT and start.gg read **server-side keys**
(`FACEIT_API_KEY`, `STARTGG_API_KEY`) keyed by the member's stored external id —
no per-member OAuth token — while Challonge uses the member's OAuth token
(`Authorization-Type: v2`, the act-on-behalf path, vs the org key's `v1`) because
it has no server-side "this member's tournaments" read. OAuth still runs the
*connect* (capturing the external id); the server keys do the data reads.
Live-verified for Challonge only; the FACEIT/start.gg adapters are written
against documented shapes and parse defensively pending a live key.

### External tournaments — the second D1 (`cen-sql`)

The Tournaments tab unifies **internal** Challonge-backed tournaments (in
`website-sql`) with **external** ones scraped from start.gg/FACEIT. The external
data lives in a **separate D1 database, `cen-sql`**, bound read-only to the
Commons as `CEN` — deliberately not joined to `website-sql` at the DB level
(D1 can't JOIN across bindings; join in app code by external id, like the bot's
Sheets↔D1 split). It is a lean **projection** ([db/cen-schema.ts](db/cen-schema.ts):
`ext_tournaments`/`ext_events`/`ext_matches`/`ext_standings`), not the scraper's full
normalized model.

**The live cen-sql schema is owned by the SCRAPER, not this repo.** Production
cen-sql is migrated by `cen-news-notifications/migrations/` (its
`db:migrate:remote`, latest `0038_source_missing`); the Commons
`drizzle-cen/` (`npm run db:cen:*`) is a **read-side mirror** — it shapes the
LOCAL dev DB and lets the Drizzle schema in `db/cen-schema.ts` typecheck, nothing
more. The two histories share only `0000`/`0001` then diverge, so **never run
`npm run db:cen:migrate:remote` against production** — it would replay the Commons
history onto prod (whose `d1_migrations` has none of those names) and collide with
columns that already exist. Verify with `wrangler d1 execute cen-sql --remote
--command "SELECT name FROM d1_migrations"` (prod shows the scraper's names;
`--local` shows the Commons names — they are NOT the same DB state). A NEW cen-sql
column therefore goes in the **scraper's** `migrations/` + is added to
`db/cen-schema.ts` here only to READ it (with a matching drizzle-cen migration for
local dev). The mirror declares only what the Commons reads: the scraper's
foreign keys, unique indexes and its run log (`cen_runs`, `cen_run_errors`) are
not in it.

**Every link is written table-level, in every database, existing or new**
(owner, 2026-12-24: "how all existing databases and new ones should be
built"): every table has a unique id, everything that relates is linked by a
foreign key, and the key is `FOREIGN KEY (x) REFERENCES y(id)` as its own
clause, never `x TEXT REFERENCES y(id)` on the column. The database enforces both the same,
but the Cloudflare dashboard's schema diagram draws a line only for the
table-level form, and that diagram is how the owner checks that tables are
related. cen-sql's 58 column-form links were restated on 2026-12-24 (a staged
rebuild with the scraper paused; the scraper's README has the method and why
it could not be one migration). Drizzle writes table-level by itself in a
CREATE TABLE, but **`ALTER TABLE ... ADD ... REFERENCES` is the column form**:
a link added to an existing table needs a rebuild, written as a custom
migration (`drizzle-kit generate --custom`), together with every table that
points at it. The last four column-form links are restated by
`drizzle/0027_table_level_links.sql` (website-sql: `colleges.school_id`,
`tournament_participants.registered_by_user_id`; 12 tables rebuilt) and
ow-data's `drizzle-faceit/0006_table_level_links.sql` (`faceit_matches.game_id`,
`faceit_players.game_id`; 5 tables). Neither changes a column, row or index,
and no code goes with them. One thing to know when writing such a rebuild: a
CHECK that names its own table (`"t"."col"`) cannot be created under the
temporary name, so it is written with the column alone.

**Scraper migration `0020` ("page data", December 2026) is mirrored only as
far as it is read**: two `ext_tournaments` columns (`entry_requirement` and
`forfeits`, below), and the part of `ext_organizers` the league page reads
(lib/league.ts; without its `person_id`, on purpose). It makes the
scraper keep everything a provider's page shows: more
columns on the four projection tables (venue, online flag, entry fee, team
size, registration and check-in times, stream and prize lists, a match's
start, finish and games, seeds), one profile per organizer account
(`ext_organizers`, id `<source>:<the provider's organizer id>`; a tournament's
`organizer_id` holds the provider's id alone), and start.gg leagues
(`ext_leagues`, `ext_league_events`). The list is in [db/README.md](db/README.md). Declare a
column in `db/cen-schema.ts` in the change that first reads it, coerced like
any other new column. **`ext_people` and `ext_participants` are personal data
(names, birthdays, places, connected accounts) the owner chose to collect for
completeness and never show (2026-12-22): never declare them in the mirror,
read them, or return them from a route.** What a page may show about an
organizer is on `ext_organizers`; the person behind a start.gg account is not.

**Round of 2026-12-25 (owner), reads of what the scraper already stores:**

- **Organizer numbers are seven digits** (owner, 2026-12-26; scraper
  migration `0035`). Every number given out before then gained 1,000,000
  (1492 is 1001492) and new ones carry on from the highest. An old four-digit
  address opens the new one: `resolveOrganizerAddress` (lib/organizers.ts)
  tries the number as written first, then the number plus 1,000,000, so the
  Commons is right on a cen-sql from before the migration and after it. The
  migration went onto live cen-sql on 2026-12-26 at 03:06 UTC, after the
  Commons that does this was live (that order matters: the other way round,
  old addresses are 404s in between).
- **A location names its state** (owner, 2026-12-26: "Troy, US ... isn't
  helpful, we should be showing the state"). `ext_tournaments.addr_state`
  (drizzle-cen `0029`) is start.gg's own text ("MO"), read through
  `addedText`, and `placeText` (lib/seo-shared.ts) joins it to the city in
  the Details panel's Location line, the page's description and its Event
  JSON-LD (`addressRegion`). Never worked out from the city. It is null on a
  tournament not read whole since 2026-12-23 and on tiles stored from a
  listing before 2026-12-26 (the scraper's listings did not ask for it);
  opening the tournament's page reads it.
- **A card says where the tournament is** (owner, 2026-12-27, on a call: "we
  should have the city and state or city and country. If it's
  international"). `cardPlace` (lib/seo-shared.ts) is the one rule: "Akron,
  OH" in the United States, "Toronto, Canada" anywhere else, the city alone
  where no state is stored. **No city is no place**: a country or FACEIT's
  server region alone shows nothing, and so does a tournament the platform
  says is played online (142 of those have a city on file, an address and not
  a venue). On 2026-12-28 it covered every upcoming tournament with a city
  but three, whose state is not stored yet. It sits in front of the entrants
  on the card's one line ("Akron, OH · 24 entrants", `CardMeta`), so a row
  of cards lines up whether or not a tournament has one, and a long place
  gives way to the count. On a phone tile it is a line of its own under
  "time · game". A league tile keeps its region count: its tournaments are in
  several places. The list carries `state` and `online` for it (list cache
  version 10); the compact table does not show it.
- **An organizer's page is `/users/<number>/`** (owner: "we should use
  /users/OURID as a URL for organizers, not this random string"). The number
  is the scraper's, kept in cen-sql beside the rows tournaments already link
  to, because a table in website-sql could not be linked to them. It was
  first on the account (`ext_organizers.number`, migration `0031`) and now
  belongs to the organizer above it (next bullet). `app/(dashboard)/users/[id]/`
  resolves the number to its accounts' profile ids (`resolveOrganizer`,
  lib/organizers.ts) and renders the same page (components/dashboard/series/ProfilePage.tsx,
  shared with the league route). The old address redirects to the number
  when the account has one and keeps working when it has none: only accounts
  the scraper has profiled have a row, so until the full rescrape about half
  of the start.gg organizers stay at the old address. A tournament finds its
  organizer's row by `organizer_id`, else by the account's page address
  (`ext_organizers.url` = `organizer_url`: the same key, never the name).
  When one organizer's accounts are linked across platforms later, each
  account keeps its number and the others redirect. `/users` is a public
  portal path (lib/public-paths.ts), noindex like a league page.
- **The number names the ORGANIZER, above its accounts**
  ([lib/organizers.ts](lib/organizers.ts); scraper migration `0034`, mirrored
  in drizzle-cen `0028`). `ext_organizers` is one row per platform account;
  `organizers` is the real-world organizer those accounts belong to, its id
  is the /users/ number, and `organizer_accounts` says which organizer each
  account is under. Every account starts as its own organizer. When the
  scraper's matching finds two accounts to be one organizer, the account
  moves under the older number and the other number points at it
  (`merged_into`): `resolveOrganizer` follows that and the page redirects, so
  no address stops working. A page then gathers every account's tournaments.
  **The creator and the helpers of a tournament point at accounts, never at
  organizers**, so a merge rewrites no tournament. Reads degrade: without
  the tables the number is the copy still on the account
  (`ext_organizers.number`), as before; `organizerNumberOf` is the one place
  that decides. Only a Confirmed match joins accounts on the site (the
  scraper applies it; the Commons shows what `organizer_accounts` holds).
- **An organizer's page has two lists and refreshes itself**
  ([OrganizerView](components/dashboard/series/OrganizerView.tsx)).
  "Organized" is what its accounts created; "Helped run" is what another
  account created where the platform lists it as staff (`tournament_helpers`,
  read by `listOrganizerHelped`), shown only when there is any. On open,
  [OrganizerRefresh](components/dashboard/series/OrganizerRefresh.tsx) POSTs
  `/api/organizers/<number>/refresh` for each start.gg account, the scraper
  checks that account on start.gg (profile, created and helped tournaments,
  a bounded amount per round) and the page re-renders after a round that
  changed something, up to four rounds a visit. This is how an organizer's
  history and helper roles fill in: there is no pull of every organizer
  (owner, 2026-12-25). A helper shows only once the HELPER's own page has
  been opened, because start.gg does not return a tournament's staff list.
  The route is session-less like the tournament refresh and checked the same
  way (`refreshRequestCheck`); see "Security across the seams".
- **A start.gg tile's entrants are its own game's** (`rowEntrants`,
  lib/external-tournaments.ts). `num_attendees` is everyone registered for
  the whole tournament, and a start.gg tournament is one row per game, so
  every game's tile printed the same number (Midwest Battleground 2027: 71
  on five games, 67 of them in a sixth). A per-game row (`startgg:<id>:g<n>`)
  adds up its events' `num_entrants` and has no count when no event states
  one; every other row keeps the provider's tournament count.
- **The hero's dates are the visitor's days** (`LocalDateRange`,
  components/LocalDateTime.tsx), like the tiles and the Details times. It
  was `toLocaleDateString` in a server component, which on a Worker is UTC.
- **The organizer bubble runs from the top of the status tag to the bottom
  of the title** on tablet and desktop (it was title height). The tag and
  the title share a column (`.ff-thero__titlecol`) and the row stretches the
  bubble beside it.
- **The Rules tab shows the provider's rules text** (`tournamentRules`):
  `ext_tournaments.rules`, then each event's `ext_events.rules` that is not
  the same text again (drizzle-cen `0025`), then each event's match rules
  (next bullet), through the Markdown renderer. A section that is only an
  address is a link. With no text the tab links to the provider's page as
  before. Rows the scraper wrote while rules stood in for a missing
  description hold the rules as the description; that text is kept out of
  About.
- **Match rules are a start.gg event's second rules field**
  (`matchRulesMarkdown`: how a set is played, what the first is not). The
  scraper keeps it inside `ext_events.details_json` with the rest of the
  provider's event record, which the Commons now declares (`extEvents.details`,
  drizzle-cen `0030`) and reads for that one key (`eventMatchRules`). No
  scraper migration goes with it: the column has been in live cen-sql since
  the scraper's `0020`. Organizers often paste the same text into both
  fields, so a text already shown is left out (`tournamentRules` compares
  trimmed text across all three levels).
- **One bubble for each set of rules** (`RuleSection`, its `kind` is
  `tournament | event | match | rulebook | page | document`; the title is `ruleSectionTitle`,
  [tournament-view-shared.ts](components/dashboard/tournaments/tournament-view-shared.ts)).
  A page with one set has one bubble titled "Rules"; with several they are
  "Tournament Rules", "Rules: {event}", "Match Rules" (with the event's name
  only when more than one event has them), and a rulebook under its own
  name. It was one bubble with a small heading over each part, which a long
  rulebook buried. A bubble title follows the two-row rule (`fitScale` on a
  phone, then the clamp).
- **Rules links and rules pictures on the tournament's own page are read
  when the page is drawn** ([lib/rules-links.ts](lib/rules-links.ts), pure
  and import-free; `pageRules` in `lib/external-tournaments.ts`; since
  2026-12-27). Organizers point to their rules from the start.gg Details
  page and from a FACEIT description far more often than they fill the
  platform's rules field, and that text is already stored (`about_layout`,
  else `description`). Nothing is written to the database and no AI is
  involved: it is plain matching, so a new tournament has it from its first
  read and an organizer's edit shows after the next refresh. It takes three
  things:
  - **a link whose own text, or whose own line, names rules** (rules,
    ruleset, rulebook, stage list, code of conduct, and the same in the
    pages' other languages), as a card in a "Linked Rules" bubble
    (`RuleLink`), through `outboundLink` like every other link; a blocked
    one is dropped. Never a form, a waiver, a sign-up, results, or a chat,
    video, social, payment or bracket site. A link's line speaks for it only
    when it has no words of its own (a bare address, "here") and is the only
    link there: in "[Rules](a) | [Merch](b)" only the first is rules. When
    the line is nothing but that link, the line above speaks for it if it is
    a heading, bold from end to end, or ends in a colon; with nothing above,
    the box's title does. (2026-12-30, measured on the 3,489 stored pages
    that have a link and a rules word: 15 more addresses on 31 pages, all
    rules, none lost.)
    Measured on about 7,600 stored pages (2026-12-28): 865 links, the five that
    were a schedule, a draft sheet or a store page gone, and two real
    rulesets whose own words name only the game missed. A link to a
    document is also opened, and its text shown in the link's place (next
    bullet), an ordinary web page's too when the reader can tell its rules from
    the rest of the page.
  - **a picture whose own caption names rules** (or its box's title, or the
    row's title when the picture is alone in the row): the stage list or
    ruleset graphic, drawn under its caption through `outboundImage` in one
    bubble, `RuleSection.kind` `page` ("Rules" when it is the only set,
    else "Rules Pictures"). An uncaptioned picture is left, even under a
    rules heading.
  - **Rules typed out as text on the page** ([lib/rules-from-about.ts](lib/rules-from-about.ts),
    pure and import-free; since 2026-12-30), under the organizer's own
    headings in the same `page` bubble ("Rules" when it is the only set,
    else "Rules on the Tournament Page"). **Only a section the organizer
    titled as rules is shown** (`titled`: the box, row, heading or label
    says rules in its own words), and it is **copied whole**, so prizes, fees
    or times inside it show too (owner: "I'd copy it as a whole").
    The sections right below it in the same box (its stage list, its
    counterpicks) come with it. Checked 2026-12-30 on 300 random start.gg
    pages it had not been tested on: 6 wrong, three of them a section that
    lost its last lines (two of the others were then fixed).
    **Not shown yet: rules with no title, and sections titled "Format",
    "Stages" and the like.** The reader finds them, and `pageRules` leaves
    out everything without `titled`. About 5 in 100 of them are wrong: half a
    sentence, a list without its start, talk beside a rule. Counts by hand,
    each round on start.gg pages whose text was unlike any used before:

    | Version | Pages | Showed rules | Wrong |
    | --- | --- | --- | --- |
    | 62 | 616 | 273 | 9 |
    | 63 | 400 | 172 | 9 |
    | 64 | 526 | 213 | 7 |
    | 66 | 500 | 223 | 7 |
    | 67 | 559 | 236 | about 10 |
    | 69 | 550 | 228 | 9 |
    | 70 | 475 | 224 | 7 |

    Each round's mistakes were fixed and the next round had new ones, so more
    patterns alone have not brought it down. **The bar for showing more**
    (owner: "We really shouldn't be pushing anything that isn't near 100%"):
    a new sample of unseen pages at least 95% right at 95% confidence (0
    wrong in 59, 1 in 93, 8 in 300), and nothing built for one organizer.
    On FACEIT too few descriptions hold rules to prove a rate.
    A passage the platform's rules field already holds is not shown twice.
    Pictures inside a passage follow the caption rule above: one uncaptioned
    picture under a "Ruleset" title in the test pages was an event banner.
    The About section still shows the whole page.
  - A miss shows nothing, which is the safe side.
- **An empty Rules tab never says that no rules were posted.** The rules
  fields being empty does not mean the organizer has none: many write them
  out on the page in a way the reader above leaves. A start.gg
  or LeagueOS tournament that was asked (`rulesWereAsked`: `details_json` is
  stored, and the rules fields come in that same read) says "No rules to show
  here. Any the organizer posted are on the start.gg page", with the link. A
  row not yet read whole says the rules "have not been read yet" with the
  link; FACEIT says "Check on FACEIT" unless its description linked its
  rules.
- **Each About box shows its own title** ([AboutLayout](components/dashboard/tournaments/AboutLayout.tsx))
  when the scraper stored one (`AboutWidget.title`), except the one already
  drawn as the row's heading (`titleFrom === "box"`).
- **A long ruleset opens folded** ([RulesFold](components/dashboard/tournaments/RulesFold.tsx),
  the tab's only client code). `rulesTextIsLong` (over 1,400 characters or
  22 lines) decides on the server, so the first HTML is already folded and
  nothing jumps; the browser then measures the text and drops the fold when
  what it hides is under 140px. Folded text is clipped by height with a
  fade, never cut: **the whole ruleset is in the HTML either way**, which is
  what a search engine reads. The button says "Show all rules" / "Show
  less"; folding again scrolls the bubble's top back into view. The link to the
  source ("Posted on {platform} ↗", "Open the original on {site} ↗") is above
  the text on every rules bubble (owner, 2026-12-30: "keep the links at the
  top of each page"). Why 68 characters wide and not the
  full bubble: rules are reading text, and a full-width line on desktop runs
  past 150 characters.
- **An organizer's page also lists the account's history**
  (`loadOrganizerHistoryEntries`, lib/tournament-entries.ts). The scraper's
  history pass (its migration `0032`) stores every tournament a start.gg
  account owns as a tile: name, dates, place, banner, each event's entrants,
  no bracket. A tile for a tournament that had ended is marked
  `ext_tournaments.listed_only = 1` (drizzle-cen `0026`). **Those rows are
  kept off the main list** (`listExternalTournaments` filters them): the list
  is sent whole to the browser and built every ten minutes, and the accounts
  stored on 2026-12-25 own about 73,000 tournaments against the list's 7,000.
  So they are not on `/tournaments/`, in search, the roundup, the calendar or
  the sitemap. The organizer's page reads its own account's tiles per view
  (by `organizer_id`, indexed; newest `ORGANIZER_HISTORY_MAX`), and a tile
  opens the tournament's ordinary page, whose on-open refresh then reads the
  bracket for the first time. Both filters are written `"listed_only" IS NOT
  1` / `= 1`, unqualified and double-quoted, so a cen-sql without the column
  keeps every row on the list and finds no history (checked on live D1).
- **A LeagueOS season's rules are its league's rulebook** (scraper migration
  `0033`: `ext_rulebooks`, one row per rulebook, and
  `ext_tournament_rulebooks`, which tournaments use it; mirrored as far as
  read in drizzle-cen `0027`). `tournamentRulebooks` reads them outside the
  detail batch and adds them to the Rules tab under the rulebook's own name.
  `league.rules` on LeagueOS is a conduct notice, not rules, and is not
  shown. A league's DEFAULT rulebook is not shown on a season that names
  none: that would be a stand-in.
- **The Markdown renderer reads a line at a time, and has lists inside
  lists and tables** ([Markdown](components/dashboard/tournaments/Markdown.tsx),
  since 2026-12-26; `scripts/markdown.test.mjs`). It used to read a
  blank-line-separated chunk at a time, so "Game Rules:" with a list on the
  next line printed as one paragraph with the dashes showing, and every
  rulebook's table of contents was flat. What it now holds, each found in
  stored rules text:
  - a list starts on any line, nests by its indent (tabs or spaces), keeps
    its numbering after an interruption (`<ol start>`), and takes "1)" as a
    number; a line numbered by section ("3.11.1.") stays text;
  - a pipe table (`| a | b |` over `|---|---|`), with alignment; an EMPTY
    header row means labels and values, so the first column becomes the row
    headings; a table scrolls sideways inside its own box on a phone
    (`.ff-md__tablewrap`) and never widens the page;
  - a table pasted as HTML from a document editor (Google Docs wraps every
    cell in styled spans) is folded to the same table, and HTML lists and
    headings keep their shape;
  - `__bold__`, `***both***`, and stars or underscores that are not emphasis
    ("Hybrid*, Control* (*if necessary)", `team_name`) stay as typed;
  - a backslash escapes a mark, and a backslash at a line's end is a line
    break and prints nothing.
  **It still builds React nodes and never sets HTML**, and every link, in a
  table cell or a list item too, goes through `outboundLink` exactly as
  before (`scripts/outbound-links.test.mjs`). The About section, organizer
  taglines and form descriptions use the same renderer, so they gain all of
  this. Bold is drawn at weight 700 in rules text only (`.ff-rules__text
  strong`): the body is weight 300 and the browser's "bolder" over that is
  invisible; About was left as it was.
- **Linked rules documents and web pages are read and shown on the Rules tab**
  ([lib/rulebooks/](lib/rulebooks/), owner, 2026-12-30: "what we want is the
  text and the formatting", and "it's really the on-demand page click for
  live, up-to-date information that's most important"). A Google Doc, a
  Google Drive file, a PDF, a Word file and a FACEIT rules document
  (`details_json.rules_id`, FACEIT's public rules address, no key) are turned
  into markdown by plain code, no AI, and drawn by the Markdown renderer.
  - **The check runs when the page opens, never on a timer.** The page draws
    at once from the saved copy; `RulebookCheck` then POSTs
    `/api/tournaments/external/<id>/rulebooks`, the loading bar shows, and the
    page is drawn again only when the saved text is now different.
  - **One row per document** (`linked_rulebooks`, website-sql), read at most
    once in 30 seconds however many visitors or tournaments ask (a lease in
    the row). **A failed read keeps the last good text.** A document never read stays the link it was.
  - **Which documents** is one pure function, `ruleDocuments`
    (lib/rulebooks/tournament-rules.ts), used by the page and by the route, so
    the route can only read what a stored tournament names. The request never
    carries an address.
  - **The files are strangers'.** Redirects are followed by hand and every
    step goes through the outbound link rules; time, size and length are
    capped; the result is text for a renderer that sets no HTML. A document
    whose words mix two alphabets' letters is not copied (`isDisguised`): one
    FACEIT rules document was a phishing text written that way.
  - **An ordinary web page** goes through
    [web-page.ts](lib/rulebooks/web-page.ts): the box that holds most of the
    page's own words, without its menus, footers, banners and forms. A name
    like "alert" or "social" counts as furniture only outside that box, and a
    heading is never dropped for its id, because rules were lost that way. The
    page's own CSS grid decides the order of its boxes, and a tab's name goes
    over the part it opens (page builders store both apart from the text).
    **When unsure it gives nothing and the link stays**: the page must be
    named for rules, else only its parts headed as rules are taken, with their
    neighbours named for what rules hold (format, eligibility, penalties), and
    only if nothing left out looks like rules (half a rulebook reads as the whole
    of it); there must be real sentences; and a page whose parts nothing tells
    apart stays a link, as does a "rules" address that
    opens a page with nothing a rule would say. A page's
    saved copy is compared by its text, since its bytes differ every visit.
  - **Some sites answer our domain's `fetch` with 525** (github.com,
    imgur.com and about one linked site in ten; not on workers.dev). The
    reader then asks over a socket of its own
    ([direct.ts](lib/rulebooks/direct.ts), certificate still checked). Its
    `import("cloudflare:sockets")` needs the `webpackIgnore` comment and the
    `.catch` right behind it, or the OpenNext bundle stops.
  - **No handling for one organizer or site** (owner, 2026-12-30). A rule here is about
    a kind of file. Raise `READER_VERSION` (read.ts) when a reader's output
    changes, or saved copies keep the old text until their file changes.
  - **Pictures stand where they stood** (owner, 2026-12-30: "I want to show
    the photos on our site too"; [pictures.ts](lib/rulebooks/pictures.ts)).
    Their bytes are kept in the `AVATARS` bucket under their own hash
    (`rules/<hash>`, served by `/api/avatars/`), because a Google Doc's and a
    Word file's have no address, Google's web addresses stop working within
    hours, and about one web picture in ten will not load on another site.
    Only PNG, JPEG, GIF, WebP and AVIF by their first bytes; an SVG diagram is never kept,
    only shown from its own address, where a picture can run no script. One that is
    not there is left out, one whose site fails is asked for again on the next
    visit; one past the size limits loads from its own
    address through `outboundImage`. **Pictures of the site and not of the
    rules are left out** (`isFurniture`, web-page.ts): adverts, buttons,
    avatars, backdrops, icons by their real size unless they are named or stand
    beside a rule (a penalty's sign, a flag), and logos unless they are among a
    row of game titles. Google's markdown lacks some of a document's pictures, so
    those are taken from its web page and put in after the same words, at about
    the same place. When Google is too slow for that, the next visit reads again.
    While a page is read a picture is one mark in the text, so the trimming
    rules see words only. A link straight to a picture shows the picture.
    A PDF's pictures are not read.
  - No notes above the text, and every link on the tab is the brand yellow
    (owner, 2026-12-30).
  - Multi-level numbers ("1.1", "a.") in Google Docs come as nested 1, 2, 3.
- **The Rules tab on a FACEIT tournament says "Check on FACEIT"** only while
  its rules document has not been read. The keyed API has no rules text
  (`/rules/{rules_id}` is 404; checked 2026-12-25).
- **A prize pool is never read from a title or a description.** "$1000 Pot
  Bonus" in a name is not start.gg's prize field (which that organizer left
  off), and a title's "$5 entry" would read as a prize.

**Scraper migration `0021` ("leagues", December 2026) is the scraper's stored
leagues**, and four of its nine tables are mirrored: `leagues`,
`league_tournaments`, `circuit_stops` and `league_aliases`. The scraper's
hourly league pass decides which tournaments belong to which league, series
or circuit from scored evidence and keeps each under a permanent id (`lg_…`);
the Commons reads the result instead of inferring a series from every title
(see "Series grouping" under "Tournament discovery overlays"). The other five
(`league_sources`, `league_organizers`, `match_evidence`, `league_games`,
`circuit_leagues`) are not read and so not declared. **The Commons can ship
before the migration**: with no tables the read throws and is caught, with
empty ones it returns nothing, and either way the list groups as it did.

**Scraper migration `0022` ("declared links", December 2026) changes nothing
the Commons reads.** It is step 1 of the approved plan "Database
relationships: findings and plan" (2026-12-23; the order of work and the
table map are in that document): the columns that already held another
table's key, with every stored row matching, became enforced foreign keys.
In cen-sql that is twenty links (the league tables to `leagues`, the Discord
intake tables to each other, organizer accounts and entries to `ext_people`).
No column and no row changed, so nothing is mirrored and every read here
works on a cen-sql with or without it. **Scraper migration `0023` ("shared
lists") is step 2**: cen-sql's copies of the platform and game lists,
`ext_tournaments.game_id` and `league_games.game_id` beside the game labels,
and the `source` of organizer accounts, people, platform leagues, sync state
and runs linked to `platforms`. Again nothing the Commons reads changes (the
labels stay), and nothing is mirrored; declare `game_id` in
`db/cen-schema.ts` in the change that first reads it. **Scraper migration
`0024` ("event links") is step 3**: the scraper now updates a tournament's
events, matches and standings in place (each row written over its own row,
only the rows a read no longer holds removed) instead of deleting and writing
them again, and with that an event's entries and its people-read record
(`ext_participants`, `ext_people_sync`, never mirrored here) are linked to the
event and its tournament. What is stored after a write is the same as before,
so again nothing the Commons reads changes and nothing is mirrored.
**Scraper migrations `0025` ("tournaments") and `0026` ("evidence") are the
first half of step 4.** cen-sql gains `tournaments`, one row for each real
tournament above its per-game rows (id `<source>:<source_tournament_id>`,
holding the name, dates, venue and organizer link), and every per-game row
points at it (`ext_tournaments.tournament_id`); the league links, circuit
stops and platform league events gain a `tournament_id` link to it, and
`match_evidence` is split into a table for each kind of link. Every one is a
new column or a new table: **the per-game rows keep all their columns and
values, so the Commons reads exactly what it read**, and nothing is mirrored.
**Scraper migrations `0027` to `0029` ("entrants") are the second half.**
cen-sql gains `ext_entrants`, one row for each team or player entered in an
event (id `<event row id>:<the platform's entrant id>`, with its name, logo
and school), and a link to it from each standing (`entrant_id`), each entry,
and each side of a match (`entrant_1_id`, `entrant_2_id`); a match also gains
a link to the stored match that feeds each slot (`prereq_1_match_id`,
`prereq_2_match_id`) beside the platform's id for it. Again all new columns
and one new table, and again nothing is mirrored: the names, logos and school
text on `ext_matches` and `ext_standings`, and `prereq_1_id` / `prereq_2_id`,
which is what the bracket and the standings read, are untouched. **A match
side's link is empty on every match stored before this step** (a match only
ever held the side's name, and nothing is matched by name) and fills as each
tournament is next read, so do not read `ext_entrants` for a match until
step 5 says the rescrape is done.
The Commons changes its reads in step 5, when the copied text columns are
removed (the parent's name and dates instead of each game row's, an
`ext_entrants` table instead of the names copied onto matches and standings).
It was moved there from step 4 on purpose: an existing match only gets its
entrant link when the scraper next reads it, so a page reading entrants
before the full rescrape would show blanks.

**The Details panel's page facts** (`ExternalTournamentDetail.facts`,
`tournamentFacts` in lib/external-tournaments.ts) are more of `0020`, mirrored
in drizzle-cen `0021`: played online or in person, venue, team size, entrant
cap, entry fee, and when registration and check-in open. Each line shows only
when the provider gave a value. **An entry fee is never "Free" from a stored
0** (2026-12-27, under the rule that an unknown is never shown as free). A stored 0 is not a fee on either platform
that stores one: LeagueOS answers 0 for every season (all 360 stored with a
fee that day, leagues reported to charge among them), and start.gg's 0 is what
an organizer who collects at the door leaves in place (of 180 zero-fee
start.gg tournaments read by hand, 22% stated a real charge in their text).
`zeroFeeUnstated` (lib/tournaments-shared.ts) is the one rule, applied at the
read: `tournamentFacts` leaves a 0 out, the Event data gives no price for it,
and `getLeagueMoney` does not count it toward a league's Entry fee stat. The
**Entry fee** line is then the platform's amount above 0 (start.gg states it
per event and without a currency: the range across events and the bare number
with "currency on start.gg", never a guessed "$"), and otherwise "Cost not
listed" (`facts.costNotListed`). Where some events state a fee and others
state none or 0, the amount is followed by "; other events not listed"
(`facts.feeOtherEventsNotListed`), so one event's price is not read as the
price of all. No table, column or scraper change is behind
it. FACEIT stores no fee and shows no Entry fee line; its
"Check on FACEIT" lines are the separate **Entry** and **Forfeits** facts. The
stored values are untouched: this is a reading.

The same panel lists **prizes by place** as each event states them
(`ext_events.prizes_json`, drizzle-cen `0022`): an amount in the provider's
own unit, or only the share where that is all it gives; nothing is converted
or summed. **A league page's Entry fee and Prize pools stats**
(`getLeagueMoney`, lib/league.ts, one read per page for the league's own
tournaments) follow two rules: a figure that does not cover every tournament
says how many it covers ("5 to 10 (12 of 30 tournaments)"), and prize
pools are added only when all are plain amounts in ONE unit; otherwise the
stat is just how many tournaments state one.

**Round of 2026-12-22 (owner), all in the Commons:**

- **Follow and Claim are off the site** ("features for a very far future
  update"). The league page renders no `ProfileActions`, and the Filter's
  "Only followed" toggle is offered only to switch off a state that still has
  it on. The tables, the API route and `DiscoveryActions.tsx` are left as
  they are; do not put the buttons back without being asked.
- **One Details panel** ([DetailsPanel](components/dashboard/tournaments/DetailsPanel.tsx))
  for a tournament page and a league page. A league's facts (type, organizer,
  tournaments, games, regions, dates, entry fee, prizes, source) are in it,
  on the right of the cards; the banner card holds only the status, the name,
  View on {platform} and the share bar.
- **A thin white outline marks a league, series or circuit**: its page's
  banner card, its tile on the main list (`.ff-tcard--league`) and its Series
  card. Subtle on purpose.
- **The league page's two rows read left to right, then top to bottom**: the
  first half of the cards is the top row (`TournamentCardRows` hands the
  column-filled track its cards a column at a time).
- **A league tile counts the league's CURRENT tournaments** (not over), out
  of the whole league and not only what a filter left, so it matches the open
  cards on the league's page; with nothing open it counts all. (It used to
  count the filtered rows, so a tile said "2 games" beside three open ones.)
- **The share bar's social icons are the tournament's or league's own
  accounts** ([ShareBar](components/dashboard/tournaments/ShareBar.tsx)):
  one icon per platform (Discord, Instagram, X, Twitch, YouTube, TikTok,
  Bluesky, LinkedIn, Facebook) that has a STORED link (through `outboundLink`), never
  a guessed address or our own account. They used to share our page to each
  platform. With no stored link the bar is the Share button alone.
- **The organizer bubble in a tournament's banner** (`.ff-orgcard` in
  ExternalTournamentView): the organizer's logo, "Organized by" and the name,
  nothing else (the tournament and game counts were removed by the owner).
  **Symmetry decides its size.** On tablet and desktop it sits on the banner
  art in one row with the title (`.ff-thero__titlerow`), so it is exactly as
  tall as the title's text, one row or two, and its right edge is the
  content's right edge. On a phone it is the first thing under the art, edge
  to edge with the button below, and exactly as tall as one stat block. The
  markup holds both copies and CSS shows one. It links to the organizer's page on this site (next bullet). **It is the
  only place a page says who runs it**: the Details panel's "Organized by"
  line, and a league page's "Organizer" fact, were removed (owner,
  2026-12-26: "We don't need to 'organized by' in the details anymore"). The
  bubble shows on every page that has an organizer at all, so nothing is
  lost. The logo is the platform's upload on the
  organizer's profile (`ext_organizers.logo_url`, found by
  `ext_tournaments.organizer_id`, drizzle-cen `0023`); with none stored it is
  the organizer page design's default, the name's initials on the brand
  yellow. `tournamentOrganizer` (lib/external-tournaments.ts) reads the logo
  outside the detail batch. Symmetry as a site-wide rule is in
  [docs/dashboard-guide.md](docs/dashboard-guide.md#symmetry).
- **An organizer has a page on this site, and the organizer bubble links to
  it** (owner, 2026-12-22: "the organizer link should link to our own
  organizer page"). It is the profile route with an organization id
  (`/tournaments/discovery/organization:<source>:<account page>/`), rendered
  by [OrganizerView](components/dashboard/series/OrganizerView.tsx):
  - **One page per organizer ACCOUNT on a platform, never per name.** The key
    is the address of the account's page on the platform
    (`organizerIdentity`), the same key the list build groups by, so the link
    a tournament carries (`organizerPagePath`, lib/external-tournaments.ts)
    and the page's membership cannot disagree. Matching one organizer across
    platforms is not approved: start.gg and FACEIT are two pages. On LeagueOS
    the organizer is the league, so the bubble opens the league page. A
    tournament with no organizer account stored has a bubble that is not a
    link.
  - **Built to the approved "Organizer page" drawing** (owner, 2026-12-22:
    "make it largely 1:1"). The header is one bubble: a banner (the
    organizer's own, else the default wave art, `OrganizerDefaultBanner`,
    which is the default for organizers and nothing else), the logo
    overlapping the banner's lower left edge (the initials default when none
    is stored), the name with the organizer's description under it as a
    tagline, and on the right the share button and the organizer's own
    social icons. The last icon is the account's page on its platform
    (`ShareBar`'s `platform`): the way out, kept small. No Follow, no Claim,
    no Details panel, nothing about the person behind the account
    (`person_id` is not read).
  - **The tagline is at most two rows**; a long description gets "Read
    more", which opens the whole text in place. With none stored there is no
    tagline. An About bubble beside a Details panel was considered and not
    used: on live data 47% of stored organizer profiles had a description
    and 32 of 669 ran past a line, under the owner's "more than half" bar.
  - **Its tournaments are the main list itself** (`TournamentList` with
    `stateKey={null}` and `noHero`: the tiles, search bar, view pills and
    Filter, no featured tile), so a league of theirs is one tile, with the
    whole league's counts and how many organizers run it (`leagueTotals`;
    "A league several organizers run", under "Series grouping"). The state
    is not remembered and not shared with the main list; with nothing
    running it opens on All.
  - The logo, banner, description and social links are the platform's record
    of the account (`getOrganizerRecord`, lib/league.ts, found by
    `ext_tournaments.organizer_id`). Stored profiles cover only part of the
    organizer accounts, so many pages show the defaults.
  - Public and noindex, like a league page.
- **Under the banner art, tablet and desktop get exactly two rows**: one line
  of facts, then "View on …" with the icons. The facts never wrap: one that
  does not fit is clipped off the end of the line, and every fact is also in
  the Details panel (Source was added there for this).
- **The two-row rule, site-wide** (owner: "anything more than 2 rows of text
  is usually too much information"). A name, heading or label takes at most
  two lines. [TwoRows](components/TwoRows.tsx) is the one component: it sets a
  long title smaller from its LENGTH (worked out where it is rendered, so the
  first HTML is already the right size and nothing jumps), down to 64%, then
  an ellipsis, with the whole text in `title`. The three page heroes use it.
  Tile names, the organizer bubble's name, banner facts and Details labels
  keep one size and only the two-line clamp (one rule in theme.css), so a
  grid of tiles stays even. Reading text (descriptions, rules, About) is not
  shortened. Use `TwoRows` for a new page title; do not hand-roll a clamp.
  The rule, with what to do for each kind of text, is in
  [docs/dashboard-guide.md](docs/dashboard-guide.md#the-two-row-rule).
- **Breadcrumbs are one row at every width**
  ([Breadcrumbs](components/Breadcrumbs.tsx), now a client component). The
  most recent steps that fit are shown; the earlier ones fold into a "…" menu
  in front (a native `<details>`: click, tap or keyboard; Escape or a click
  elsewhere closes it). The page's own name shortens with an ellipsis. Every
  step stays in the markup, and the BreadcrumbList JSON-LD is separate, so
  search engines still read the whole trail. The bar has `contain:
  inline-size`: without it the unwrapped line set the bar's width and pushed
  the whole page wide on a phone.
- **Details times are the visitor's own**
  ([LocalDateTime](components/LocalDateTime.tsx)): the server's HTML carries
  the time in Eastern with its label, and the browser swaps in local time
  after mount. Before this the panel printed the Worker's UTC with no label
  (a tile said 11:01 AM, Details 6:01 PM).

**"Site only" is not "none".** Only FACEIT's keyed API is read; nothing is
collected from FACEIT's website (owner, 2026-12-22). That API has no forfeit
flag and does not say when a championship needs a paid pass, so the scraper
stores `ext_tournaments.entry_requirement` and `ext_tournaments.forfeits` as
`'site only'` (`SITE_ONLY`, [lib/tournaments-shared.ts](lib/tournaments-shared.ts))
for FACEIT, and the Details panel shows **"Check on FACEIT ↗"** to the event
page for each. **Never print an unknown as "free" or as "no forfeits"**, here
or on any page built later: a null entry fee is not a free event, and a FACEIT
match without a forfeit flag is not a match that was played. A pass the API
does name reads "Requires a FACEIT pass": the requirement, never a price.

**The site's own answer may be stored, and is still not shown** (owner,
2026-12-26: "We don't need it in the UI, let's just implement it as a just in
case for the db"). Scraper migration `0036` adds `site_entry_json`,
`site_details_json` and `site_read_at` to `ext_tournaments`: what FACEIT's
site says a player must hold to join, read by a scraper pass the owner
switched on that day (live cen-sql has the columns since 03:07 UTC), for new
and refreshed championships only. **They are not mirrored and no page reads
them**; `entry_requirement` and `forfeits` stay `'site only'`, so the panel
above is unchanged. Forfeits are not in them: FACEIT's match pages refuse a
script, and nothing is built to get past that.

**Scraper migration `0037` ("platform profiles") is the same kind of
column**: `profile_json` and `profile_read_at` on `ext_people` and on
`ext_entrants`, FACEIT's own record of a player (their Steam and in-game
accounts) and of a team (its website and social links), read a few an hour
for linking players and teams across platforms later. A player's record is
personal data like the rest of `ext_people`. **Neither is mirrored and no
page reads them**; when step 5 has the Commons read `ext_entrants`, it reads
the name, logo and school, not this column, until the owner asks for it.
Live cen-sql has the columns since 2026-12-27, 02:37 UTC.

**Scraper migration `0038` ("missing tournaments") says what a platform has
deleted**: `source_missing_count` and `source_missing_since` on
`ext_tournaments` count the times a platform has answered "no such
tournament", so the refresh pass checks a deleted one once a day instead of
every pass. The stored row is never removed or changed by it. **Neither is
mirrored.** A tournament its platform has deleted (a count of 3, the
scraper's own rule) stays on the site with the **Cancelled** tag (owner,
2026-12-29: never delete one, and no tag of its own), unless it was played
and is over, which stays Concluded. `readDeleted` and `listedStatus` in
[lib/external-tournaments.ts](lib/external-tournaments.ts) do it. Live cen-sql has the columns
since 2026-12-27, 02:38 UTC.

Data changes that came with it and need no code here, but explain what a
page now shows: a FACEIT championship has an `end_at` (the finish of its last
match) and a null `start_at` where FACEIT sent 0 (it used to be stored as
1970); a FACEIT championship with no art of its own is read with no banner (the
organizer's cover used to stand in), and a read with no banner keeps the
banner the row already holds, on every platform (the owner's choice,
2026-12-27: a tile with art is preferred to one without), so a banner is
replaced by a new one and never by nothing; a FACEIT match with no time of its own
has none (the round's planned date used to stand in); the FACEIT organizer
link carries the organizer's name, without which FACEIT answers "Page Not
Found"; a LeagueOS season has a `country` (the one most of its schools are
in), so it now appears under the Region filter; and start.gg standings carry
wins and losses, so the Standings table shows W and L for them.

**A column the Commons reads may not exist yet, and D1 does not say so.** The
Commons and the scraper deploy separately, so a read of a new column has to
work on a cen-sql the scraper has not migrated. Drizzle double-quotes every
identifier, and D1 (checked on production and on local workerd, December 2026)
treats a double-quoted name that is no column as a **string**: the query
succeeds and every row carries the column's own name (`"forfeit"`, `"wins"`,
`"refreshed_at"`) as its value. So nothing fails and nothing is empty, but the
value is text. Every new column is therefore read through a coercion that
turns anything but a real number into null (`toNum`, `toBits`, a valid-date
check in [lib/external-tournaments.ts](lib/external-tournaments.ts)): never
branch on a projection column's raw truthiness. The detail read also retries
without the newest columns when its batch throws, for a SQLite that is strict
about names (the tests' `node:sqlite`, or D1 if it ever tightens).
`scripts/external-tournaments.test.mjs` runs both.

- **The Commons app never writes `cen-sql`.** The writer and all scraping APIs
  live in the separate `cen-news-notifications` repository, whose plain
  TypeScript Worker deploys independently as `cen-scraper` and owns the hourly
  UTC Cron Trigger. Keep this boundary strict: the Commons OpenNext Worker must
  not import provider scraping code or host `scheduled`. `scripts/cen-project.mjs`
  + `cen-seed.sql` remain a local/emergency compatibility import only.
- **Reads degrade** ([lib/external-tournaments.ts](lib/external-tournaments.ts),
  over [lib/cen-db.ts](lib/cen-db.ts) `getCenDb()`): no `CEN` binding, an
  empty table, or a query error returns nothing, so the tab renders the internal
  tournaments alone. Tournament `status` is **derived**, never written: terminal
  event states first, then the end date, then, only when the provider omitted
  an end date, **30 days after the last match played, on every platform with no
  exceptions** (owner, 2026-12-29; from the first match or the start while
  nothing has been played). A match still on the schedule does not keep a
  tournament Live: FACEIT organizers leave unplayed ones dated months ahead.
  `readPlay` is the one reading of the matches for the list, the organizer
  tiles and the tournament's page, so they cannot disagree. This keeps stale rows out of Active without
  mutating the scraper's source data. A tournament whose **every** known event
  state is cancelled (FACEIT writes its championship status into
  `ext_events.state`) is `"cancelled"` rather than `"completed"`. That gives it
  the red **Cancelled** tag (`.ff-tcard__status--cancelled`,
  `.ff-thero__status--cancelled`, `.ff-badge--cancelled`), files it under
  Concluded, emits `EventCancelled` in its JSON-LD, and keeps it off the calendar
  and out of the Weekly Roundup. A mix of cancelled and finished events stays
  "completed". `scripts/tournament-status.test.mjs` covers it.
  **The tag is the STAGE, not the status**
  ([lib/tournament-stage.ts](lib/tournament-stage.ts), owner, 2026-12-27):
  Announced, Sign Up, Sign Up Closed, Live, Concluded (or Cancelled).
  `status` stays `"registration"` for everything before the start, and
  `tournamentStage` splits that time: an opening time ahead is Announced; a
  closing time passed is Sign Up Closed; then the platform's own answer
  (`signUps`, from `readSignUps`: start.gg's `isRegistrationOpen`, FACEIT's
  championship status, which takes entries while `join` or `checkin` unless
  `full` or an invite-only `join_policy`); then a closing time ahead is Sign Up. Where the
  platform says "not open", someone entered means closed early and nobody
  entered means not open yet, because start.gg gives no opening time. Where
  start.gg's answer was not read, someone entered is Sign Up and nobody
  entered is Announced. **start.gg answers for the tournament AND for each event**: Sign Up needs
  both, because an organizer can close or never open an event while the
  tournament still says open (17 of 95 tags were wrong that way on
  2026-12-28). The events' answers (`isRegistrationOpen`,
  `registrationDeadline` in `ext_events.details_json`) come from start.gg's
  own page request, which the scraper already made; the keyed API does not
  have them. A game read in full with no event has nothing to enter. Never
  guess it from an event's own start time: organizers leave old dates there
  while sign-ups are open. **Live needs start.gg's bracket to have started**:
  `deriveStatus` keeps a start.gg tournament at `"registration"` past its
  start time when a read at least an hour later still found every event
  CREATED. Before such a read the start time decides, since rows are re-read
  hours apart.
  **Never read FACEIT's `subscriptions_locked` as closed**: 13 of 187 locked
  tournaments gained entrants within hours on 2026-12-29.
  Nothing known is Announced, never Sign Up. The closing time used is the
  earlier of start.gg's tournament and event times. Never label a tournament
  from `status` on a public page, and never test `status ===
  "registration"` to mean "open": ask `tournamentStage` or `signUpsOpen`.
  `TOURNAMENT_STATUS_LABELS` is for the staff pages. **Templates are not
  listed** (owner, 2026-12-27): `isTemplateTournament`
  (`lib/discovery-audience.ts`) takes the word "template" in the name AND
  nobody entered, drops it where test names are dropped (`enrichDiscovery`),
  and its page stays reachable but noindex. List enrichment reads the indexed event
  projection and grouped match timestamps directly; never expand the full
  tournament catalog into a D1 `IN (...)` clause, which exceeds D1's bind limit
  as the scraper projection grows and causes the degraded empty-list fallback.
- The 30-day derived fallback applies to **external scraped tournaments only**.
  Native Challonge lifecycle comes from explicit provider state during the
  daily metadata reconciliation; its snapshot `fetchedAt` is cache freshness,
  not evidence that a match happened. Never guess lifecycle from fetch time or
  parse every bracket payload on the list path.
- **The list is built once and cached, not per request.**
  [lib/tournament-entries.ts](lib/tournament-entries.ts) `loadTournamentEntries()`
  is the ONE way to get the unified list — the Tournaments tab, the Series tab,
  `lib/home.ts` and the sitemap route all go through it, and `/home/` is the portal's landing
  page, so this is the hottest read in the app. Built live it costs ~2.4k
  `ext_tournaments` rows (including ~1.4MB of description prose), an
  `ext_events` group-by, a ~32k-row aggregate join over `ext_matches`, and a
  full pass of the discovery classifier's regexes over that prose. Its output is
  IDENTICAL for every viewer, signed in or not — `enrichDiscovery` reads only the global
  `discovery_*` overlay, and the per-member `follows` is a separate query — so it
  is cached as one row in `tournament_list_cache` (website-sql) and rebuilt
  lazily past a 10-minute TTL, the same seam as `tournament_brackets` one level
  up. The row is brotli in base64 (`storedPayload`): as plain JSON it
  outgrew what D1 takes in one value on 2026-12-30, every write failed, and the
  site showed an hours-old list. Keep it well under D1's published 2 MB.
  A build that lost a cen-sql read (D1 answers "overloaded" when too much is
  asked in 10 seconds) is marked `partial`: it never replaces a whole copy less
  than an hour old, and lasts a minute instead of ten. A new read in the build
  must report its failure through `onMissing`, and take only listed rows.
  `loadTournamentList()` is the same read plus the row's `built_at` as a
  `version`, for the `/tournaments/` page and the list API (see "The
  tournaments page carries its first view, not the list"). Whichever reader claims `lease_until` rebuilds, after its own
  response is sent (`waitUntil`), so nobody waits 7 to 11 seconds for it; a
  reader waits only with no copy, after a staff edit, or past an hour old. The
  rest serve the stale copy rather than stampeding cen-sql (the `claimSync` idiom in
  [lib/schedule.ts](lib/schedule.ts)). Admin tournament mutations call
  `invalidateTournamentEntries()` so a staff edit doesn't wait out the TTL —
  Next's `revalidatePath` only invalidates rendered output, and this cache sits
  BEHIND it. Every failure degrades to building live. **A new caller wanting the
  list calls `loadTournamentEntries()`; never re-derive it from
  `listExternalTournaments()` directly**, or that surface silently reintroduces
  the per-request cost.
- The list ([app/(dashboard)/tournaments/page.tsx](app/(dashboard)/tournaments/page.tsx)) merges both
  into one `TournamentListEntry[]`; external cards carry a `source`, show the
  scraped `banner_url`, and link **into** the branded Commons view (not out).
  Their ids carry a `source:` prefix, so the card links use the readable
  `tournamentPagePath` form (colons → `_`, behind a name+game slug — see
  "Indexing" above) and
  [app/(dashboard)/tournaments/[id]/page.tsx](app/(dashboard)/tournaments/[id]/page.tsx)
  reads the id back with `tournamentIdFromParam` and branches: `isTournamentId`
  (6-digit) → internal; otherwise external. A start.gg tournament runs several games as sibling events, so it
  projects to one external row **per game** (`startgg:<id>:g<videogameId>`) —
  each is its own card and its own detail page; they share `source_tournament_id`
  and are regrouped into one series (see the discovery section). It routes via
  `getExternalTournament` → [ExternalTournamentView](components/dashboard/tournaments/ExternalTournamentView.tsx),
  which reuses the internal hero template plus an "About" bubble that renders the
  provider blurb as markdown ([Markdown](components/dashboard/tournaments/Markdown.tsx)
  — a dependency-free, XSS-safe subset that builds React nodes, never
  `dangerouslySetInnerHTML`; a link's label never becomes a second link, since
  organizers often link a URL to itself and an anchor inside an anchor breaks
  React's hydration of the whole page) and final standings, and keeps a "View on
  start.gg/FACEIT" out-link. **A start.gg tournament's real "About" lives in its
  internal widget layout, not the public API.** On `gql/alpha` the tournament
  `rules`/`customMarkdown`/`details` are a bare link or empty; the rich content
  (the Welcome / Format / Schedule / Prizes markdown widgets on the Details tab)
  is served only by the undocumented `profileWidgetPageLayout(profileType,
  profileId, page:"details")` query on `www.start.gg/api/-/gql` (no auth, just a
  `client-version` header). The scraper (`fetchWidgetContent` in its `startgg.ts`)
  pulls that best-effort and **preserves the layout**: the response `rows` are
  sections → columns → widgets, and we keep that structure (a row's 1–3 column
  split, each column's markdown/image/video widgets in order) as
  `about_layout` JSON, dropping only the *view* widgets (Events/Attendees/Rules/
  Prizing/…) that we render from our own projection. ImageWidgets reference their
  image by `config.imageId`, resolved through the layout's `images` list where
  each image's `type` **is** that widget image id. The flattened markdown is also
  kept as `description` (for `pickDescription`'s prose-vs-link choice and as a
  fallback); it degrades to `rules` if the endpoint/version ever changes.
  Rendering: [AboutLayout](components/dashboard/tournaments/AboutLayout.tsx)
  mirrors start.gg — each row a CSS grid of its own column count (collapsing to
  one column under 782px), markdown via the `Markdown` renderer, images as linked
  `<img>`, videos as YouTube embeds (else a link). **start.gg's MarkdownWidget
  content is markdown MIXED with raw HTML** (`<div style>` wrappers, styled `<a>`,
  `<img>`); the `Markdown` renderer folds the common tags into markdown
  (`htmlToMarkdown`: `<a>`→link, `<img>`→image, `<br>`/`<hr>`, `<b>`/`<i>`) and
  strips the rest with their inline CSS, so nothing renders as literal `<div…>`
  text. When there's no layout (FACEIT, or a start.gg tournament with none), the
  `description` renders as single-column markdown instead. Beside the About
  bubble, the Overview tab carries a **Details** panel (`.ff-tfacts`, a
  single-column key/value list) of our structured facts — game, location,
  start/end, entrants, plus extras the projection collects: **registration
  close** (start.gg
  `registrationClosesAt` / FACEIT `subscription_end`, shown only while ahead), a
  **stream** link (start.gg's first `streams` → `twitch.tv/<name>`, or FACEIT's
  active `stream`), **contact** (start.gg `primaryContact` + type), **prize pool**
  (FACEIT `total_prizes` / start.gg cash `payoutTotal`), **organizer** (start.gg
  `owner`, named by its handle `player.gamerTag` only / FACEIT organizer, name →
  link; the provider's own organizer and nothing else, so a missing one is a
  scraper bug to fix, never a gap to fill from Discord or another field), **social links** (start.gg `links` /
  FACEIT organizer socials, `links_json`), and a "Rules" link when the description
  is only a bare URL. `about_layout`/`links_json`/`images_json` are parsed
  defensively on read (`parseAboutLayout`/`parseLinkList`/`parseImageList`,
  http(s)-only). The start.gg extras come from two places: the public API deep
  query (`owner`/`links`/`streams`/`primaryContact`/event `prizingInfo`) and the
  internal widget-layout fetch. The hero banner is a real `<img>` layer (like the
  list cards), not a CSS background, so a valid URL always paints.
  The bracket is
  [ExternalBracket](components/dashboard/tournaments/ExternalBracket.tsx) (a
  client component): it reuses the internal `BracketView`'s `ff-bracket__*`
  card/column **and connector** CSS and is driven by the scraped matches — the
  round headers are the provider's own names ("Winners Round 1", "Grand Final",
  "Losers Semi-Final"; a FACEIT double-elim splits on its `group` field into
  "Winners/Losers Round N", other FACEIT formats stay "Round N"), each
  side shows its score with the winner highlighted, and every card deep-links to
  the provider's own match/result page (start.gg set URLs are built from the
  event slug; FACEIT uses the match room URL). Columns are ordered by
  `round_order` (signed: +winners/−losers) and matches within a column by
  `order_key` (start.gg's set identifier), both now carried in the projection.
  [getExternalTournament](lib/external-tournaments.ts) funnels every numeric
  match field (`round_order`, scores, `winner`) through a `toNum` coercion,
  because the projection can be (re)loaded by tools other than the scraper — a
  CSV/export round-trip can leave a numeric column holding a string, or even the
  column NAME from a header row, and reading those verbatim used to leak
  "entrant_1_score" into a slot and collapse every match into one column
  (`Math.abs("round_order")` is NaN). Junk now degrades to null. The bracket
  splits matches into **sub-brackets** two levels deep, each its own
  **browser-style tab** (`.ff-bracket__tab*`, one visible at a time) — stacking
  them mashed unrelated rounds into one column set with connectors crossing
  between brackets. First by **phase** (`phase_id`/`phase_name`/`phase_order`) —
  a start.gg event can hold several independent brackets ("Round 1 Bracket" +
  "Round 2 Bracket"). Then each phase splits into **pools** (phase groups): a
  single phase can run several disjoint pool brackets ("A1".."A4") that share one
  `phase_id` **and identical round names**, so without splitting them the four
  pools stacked into shared columns (the "ugly" bracket). The view prefers the
  explicit `phase_group_id`/`phase_group_name`/`phase_group_order` the projection
  carries (labels the tab "Pool A1"); when that's absent — data scraped before
  the phase-group columns existed, or a provider without pools — it **infers
  pools as the weakly-connected components of the feed graph**, since disjoint
  pools share no prereq edges (a single bracket, winners+losers joined by
  loser-drop prereqs, is one component → one tab, unchanged). That inference is
  **gated on a feed graph existing** (`hasFeedGraph`): with no prereq edge at all
  — FACEIT ships none, and a start.gg bracket scraped before its sets carry them —
  every match would be its own singleton component (one "Pool" tab per match), so
  such a phase stays a single bracket. Tabs are labelled
  by pool, by phase, or `phase · Pool` when both split. Within a sub-bracket it
  groups columns by round NAME (robust when `round_order` is absent),
  and a missing score renders as a dash, never a blank cell; a forfeit renders
  as "FF" (see "Forfeits" below).
  Feed-forward connectors prefer the **true feed graph**, not guessed
  geometry: every set stores the source-set id feeding each slot
  (`prereq_1_id`/`prereq_2_id`, from start.gg's `prereqId` where
  `prereqType = "set"`), and the view draws a measured elbow from a feeder's
  right-edge **centre** to the target's left-edge **centre** — so both feeders of
  a match converge on the box's single mid-point (never a slot) — **only when the
  feeder is in the same section** (winners or losers). That single rule reproduces
  exactly what start.gg itself draws: within a bracket you only advance by
  winning, while a loser always drops to the OTHER bracket, so the cross-bracket
  loser-drops and the Losers-Final→Grand-Final feed are intentionally omitted
  (they'd clutter the tree). **A feed the provider marks as the LOSER's is never
  drawn either, in any section**: `ext_matches.prereq_losers` is a bitmask
  (1 = slot one is fed by the loser of `prereq_1_id`, 2 = slot two), which is
  how a third-place match in the same section as the final is told from the
  final. Both semifinals feed both matches, and an advancement line into the
  third-place match would say the semifinal winners play there. The flag is
  applied as a filter over the finished edge list (`advancementEdges`,
  [tournament-view-shared.ts](components/dashboard/tournaments/tournament-view-shared.ts)),
  not by blanking the prereq: with the prereq gone, the connector code's
  fallback of pairing matches by entrant would find the semifinal losers in the
  third-place match and draw the same line back. Rows from before the flag
  (null) draw as they always did. This captures the shapes ⌊m/2⌋ geometry can't —
  play-ins, byes, losers-bracket cross-feeds, grand-final resets. When a
  section carries no feed graph (a start.gg event scraped before its sets have
  prereqs, or FACEIT which ships none), it falls back to geometric column
  adjacency (column c match i → column c+1 match ⌊i/2⌋) so the bracket still shows
  lines. That fallback runs for **start.gg**, for **any event with a losers
  bracket** (double-elim — incl. FACEIT, whose `group` field is split into
  winners/losers upstream in the scraper), and — per section — for **any section
  whose columns form an elimination tree** (`looksLikeElimTree`: strictly
  decreasing sizes, 8→4→2→1), which is what recovers connectors for a FACEIT
  **single-elim** (no losers section, no feed graph). A FACEIT **swiss/league**
  event has equal-sized columns and recurring teams — neither a losers bracket nor
  a decreasing tree — so it stays plain columns, where tree connectors would lie.
- **External team icons are resolved by the scraper, not at render time.**
  start.gg's entrant `team.images` (the data behind `/attendees/teams`) and
  FACEIT championship subscriptions/team records supply provider logos.
  FACEIT's canonical participant page is
  `/championship/<id>/<encoded name>/teams`; the stable Data API equivalent is
  `/championships/<id>/subscriptions`, with a small bounded number of
  `/teams/<id>` lookups for premade teams. When those provider objects omit an
  icon (their default-avatar state), the scraper resolves the name against
  `school_favicons` in three passes: a leading canonical phrase, then its
  source-controlled high-confidence alias phrases (for example `UTD Black` →
  University of Texas at Dallas), then **completion of a name that TRUNCATES a
  canonical one** by a single generic institution tail (`Mount Vernon Nazarene`
  → Mount Vernon Nazarene University) — the reverse of the leading-phrase match,
  which only allows extra TEAM words *after* the school name. Every pass also
  retries the entrant with unambiguous abbreviations expanded (`uni`/`univ` →
  university, `coll` → college), because providers write `Manchester Uni.` and
  `Uni. of Mount Union` where the seed holds the full name. Expansion is
  **entrant-side only**, so the stored `normalized_name` column needs no reseed
  to stay in step, and the literal form is always tried first so expanding can
  only ADD matches. `tech` and `st` have more than one reading and are
  deliberately NOT expanded — `Indiana Tech` / `Lawrence Tech` are aliases, where
  a human picked the school. Generic acronyms such as `ASU`, `USC`, and `WSU`
  deliberately stay unresolved unless a longer team phrase identifies one school;
  a single token is never completed (`Indiana` is not Indiana University); and a
  name that completes to two different schools (`Manchester` → both Manchester
  University and Manchester Community College) stays unresolved rather than
  guessing. Provider art
  always wins, but the resolved canonical name + domain are still stamped into
  `ext_matches.entrant_*_school_*` and `ext_standings.entrant_school_*`; this is
  the durable affiliation, while the favicon is a display fallback. The lookup
  is generated from the Hipo directory plus
  [scripts/supplemental-schools.mjs](scripts/supplemental-schools.mjs) by
  `npm run db:seed:generate` and seeded into `cen-sql` separately, keeping
  Commons reads flat and cross-D1-free. That file carries two lists: schools
  absent from Hipo, and `SCHOOL_CORRECTIONS`, which rewrite an upstream record
  whose name or domain went stale (Hipo still calls Mount Union "Mount Union
  College" on the retired `muc.edu`). A correction edits the record **in place**
  so one institution never appears twice, and the generator **throws** when a
  correction stops matching — an upstream fix becomes a build failure rather than
  silent dead config. `favicon_url` asks Google for the host the institution
  itself publishes (`www.iwu.edu`), because the bare domain is often answered
  with the generic globe; the `domain` column stays bare, since that is the
  durable affiliation, and the www form is used only when it is the SAME domain
  (a dataset typo — Purdue Fort Wayne's `www.pdfw.edu` against `pfw.edu` — must
  not repoint the icon at a host that doesn't exist).
  **School identity is resolved when the scraper WRITES a tournament**, so a
  matching or seed fix reaches existing rows only as each tournament is
  re-scraped or opened (the on-demand `/refresh`) — never retroactively.
- **The dashboard shell for the whole tab comes from
  [app/(dashboard)/layout.tsx](app/(dashboard)/layout.tsx)**, not the pages, so
  `loading.tsx` skeletons and `[id]/error.tsx` render inside the content area
  beside the rail (the rail stays mounted across list↔detail and reloads)
  instead of the whole page being replaced by a centered skeleton that then
  jumps into place. New pages under `/tournaments` should return content only.
- **On-demand top-up refresh.** The branded view renders from the cached
  projection first (never blank), then [ExternalTournamentRefresh](components/dashboard/tournaments/ExternalTournamentRefresh.tsx)
  (client) POSTs `app/api/tournaments/external/[id]/refresh` on open, **for
  every visitor, signed in or not** (the tournament view mounts it);
  [lib/external-refresh.ts](lib/external-refresh.ts) asks the **cen-scraper**
  Worker (`CEN_SCRAPER_URL` + shared `CEN_REFRESH_SECRET`) to re-pull just that
  tournament, and only a real change triggers a `router.refresh()`. The Commons
  still never writes `cen-sql`: the scraper owns the write. Every hop degrades:
  no secret, no scraper URL, a timeout, an error, or the scraper answering
  `fresh` or `busy` just leaves the cached view in place.
  - **Why the route needs no session.** Until December 2026 it required one, so
    that provider calls could not be driven anonymously. The tournament pages
    are public and are what a shared link lands on, so that left exactly the
    visitors the pages are for reading an older bracket than a member. What
    bounds the cost now is not who is asking:
    - *The request must come from a page of this site.* `refreshRequestCheck`
      (lib/external-refresh.ts) requires the `Origin` header to equal the
      request's own origin, the same check as `/api/dashboard/refresh`, and
      `Sec-Fetch-Site`, where the browser sends it, to say `same-origin`.
      Another site cannot make its visitors' browsers start refreshes, and a
      plain `curl` with no Origin gets a 403.
    - *Crawlers are refused.* `isHeadFirstClient` (lib/crawlers.ts), the same
      pattern that decides who gets a real 404: a search engine that renders
      the page would otherwise run the script and spend a provider read per
      page it crawls, across thousands of pages. The component checks
      `navigator.userAgent` too, which saves the request.
    - *The scraper bounds everything else*, including a script that forges
      both headers. It refreshes only a tournament already in the projection
      (an id is the only input, so there is nothing to make it fetch); at most
      once per tournament per lease, counted from the last complete read or
      attempt (2 minutes while it is running or within a week of ending, 24
      hours after that); and at most `OPEN_REFRESH_MAX_PER_HOUR` (default 300)
      provider reads in any trailing hour across every tournament, answering
      `busy` past that. So the worst a flood can do is spend that hour's
      allowance, and the hourly scrape and the refresh pass are unaffected.
    - *Nothing comes back but whether the projection changed*, and nothing
      about a member is read or written. Responses are `no-store`.
  - **The view skips the request when it would be answered "fresh".** The
    detail read carries `ext_tournaments.refreshed_at` (the scraper's last
    complete read), and `ExternalTournamentView` does not mount the refresh
    when that is under two minutes old, the scraper's shortest lease. A link
    posted to a busy channel then costs one refresh request, not one per
    visitor.
  - **It runs on every open; going back must not reload the list.** The redraw
    is `pageRedraw` ([lib/page-redraw.ts](lib/page-redraw.ts)), never
    `router.refresh()`: that empties the whole client router cache, so going
    back to the list loaded it again behind its skeleton and lost the scroll
    position (owner, 2026-12-31: "very interruptive"). `pageRedraw` replaces
    the page with itself, which fetches only that page, and does nothing once a
    link out has been clicked (a newer navigation would cancel that click).
    `RulebookCheck` and `OrganizerRefresh` use it too. The owner asked for a
    limit on the main pages only, not on individual tournaments. Tournaments
    and Schedule therefore stay as they were left for 5 minutes; a visitor who
    goes back to one later sees it at once and it is redrawn in place behind
    that ([MainPageRedraw](components/dashboard/MainPageRedraw.tsx)).
  - **The loading message is never in the server's HTML.** The bubble under the
    site header (`PageLoading`) appears in the component's effect. The page is indexed, and
    rendered on the server the words would be part of every external tournament's indexed text.
  - The LIST's after-paint refresh (`/api/dashboard/refresh`) is asked for at
    most once in 5 minutes per loaded page, and is still member-only: it starts the org-wide Challonge reconciliation and a
    member's own schedule sync, neither of which has a per-item lease like
    this one.
- **Reload consistency (the framework for when this data becomes writable).**
  Today the projection is read-only from the Commons, but reads and writes are
  already structured so a reader never catches cen-sql mid-reload: the scraper
  writes a tournament as a single atomic `db.batch` (`replaceTournament` —
  since December 2026 in place: each row a read holds is written over its own
  row and only the rows it no longer holds are removed, all-or-nothing), and
  the Commons reads the whole
  detail as a single atomic `db.batch` snapshot (`getExternalTournament` — the
  tournament plus its events/standings/matches, children keyed off a
  tournament-id subquery, which also sidesteps D1's bind limit). So a scrape or
  on-demand refresh landing between reads can't produce a half-updated view.
  On top of that: the refresh write is idempotent + TTL-bounded (safe under
  concurrent opens), reads degrade rather than throw (missing binding/row →
  empty/`notFound`), the `/tournaments` routes have `loading.tsx` skeleton
  screens for the reload window, and `app/(dashboard)/tournaments/[id]/error.tsx` catches
  any unexpected throw with a retryable card. Keep new writers atomic-batched
  and new multi-table reads snapshot-batched to preserve this.
- `/schedule` reads `ext_matches` for its **All Matches** calendar. FACEIT rows
  come from a championship-matches request the scraper already makes for roster
  data; start.gg set page 1 rides the existing deep query and only additional
  pages cost extra calls. start.gg frequently leaves `startedAt` null before a
  set begins, so those rows deliberately render under Date TBD.
  `listUpcomingExternalScheduleEntries` **merges two layers**: the matches from
  `ext_matches`, PLUS a single start-date entry for every upcoming tournament
  that has *no matches at all* yet (deduped by tournament id). Every match that
  exists is placed on the grid: a timed match on its own day, an **untimed
  bracket set on its tournament's start day** — via `ScheduleEntry.dayAt` (the
  calendar POSITION), which is separate from `scheduledAt` (the DISPLAYED time,
  still "Time TBD" when null). So untimed sets no longer disappear into "Date
  TBD"; a tournament shows one grouped chip on its start day that expands to all
  its matches. This is what keeps the calendar in step with the Tournaments tab —
  it uses the existing projection, never a re-scrape.
- The calendar ([ScheduleView](components/dashboard/schedule/ScheduleView.tsx))
  keeps every day cell a fixed-height square. A tournament's many matches
  collapse into ONE chip (via `ScheduleEntry.groupKey`/`groupTitle`, set to the
  tournament in `listUpcomingExternalScheduleEntries`); a day shows at most
  `MAX_DAY_CHIPS`, then a "+N more". A multi-match chip or "+N more" opens a
  per-day popup that expands every tournament's matches in chronological order.
  Cells never scroll — overflow lives in the popup.
- **A public calendar entry carries two links**: `url`, the provider's page
  as before, and `tournamentHref`, the tournament's own page on the Commons
  (`canonicalTournamentPath`, set in `listUpcomingExternalScheduleEntries`
  for every tournament the list shows; a history-only tile gets none). A
  single-entry chip is one link, and it is the Commons page: `/schedule/` is
  indexed, and its chips used to lead only off the site, so the page gave a
  search engine no path to a tournament. In the day popup the tournament's
  name is the Commons link and each row keeps the provider's. The provider is
  one click further from a chip than it was (the tournament page's own
  button). Only the chips a day shows are in the HTML; what sits behind "+N
  more" is rendered on click, so it is still not a path for a crawler.

### Overwatch player statistics — the third D1 (`ow-player-data`)

The **Statistics** page (`/statistics/`, a sub-tab of the **Experimental** rail
group — see [docs/dashboard-guide.md](docs/dashboard-guide.md)) shows a member's Overwatch career, sourced
from the unofficial **OverFast
API** (`https://overfast-api.tekrop.fr`, which scrapes a player's public Blizzard
career page by BattleTag). The **Player Data / Match Data** split is **browser-style
tabs inside the page**, under a shared profile header (`.ff-owtab*`) — the rail
carries the page, never that split. "By game" is the intended shape; Overwatch is
the only game today; Match Data is the cross-provider match history (next section).

- **A THIRD D1, `ow-player-data`**, bound as **`OW`** ([db/ow-schema.ts](db/ow-schema.ts),
  migrations in `drizzle-ow/`, [lib/ow-db.ts](lib/ow-db.ts) `getOwDb()` degrades to
  null when unbound). The OW tables: `ow_players` (a small mutable registry — battletag,
  the OverFast `player_id`, the cached public/private `visibility`, and `poll_chunk`
  0–23 = `chunkForUser`) and **`ow_snapshots` (APPEND-ONLY** — one career snapshot per
  player per day, never overwritten, so members can see improvement over time). The
  same database also carries the `pd_*` cross-provider player-data tables (next
  section). It's
  joined to `website-sql` only in app code by `user_id` (D1 can't JOIN across
  bindings), exactly like cen-sql.
- **Two writers, unlike cen-sql** (which the Commons reads read-only). The Commons
  ([lib/ow-stats.ts](lib/ow-stats.ts)) snapshots on **Battle.net connect** (the
  account-created hook in [lib/auth.ts](lib/auth.ts) calls `snapshotOnConnect`) and
  **lazily on a Statistics read** past a TTL; the separate **`ow-data`
  Worker** (its own repo, like cen-scraper) snapshots a chunk of due players every
  hour by cron. Both are safe together because snapshots are append-only and both
  respect `MIN_SNAPSHOT_INTERVAL_MS` (~20 h), so a connect + a page open + a cron
  tick in one day produce ONE row. The **Commons owns the schema/migrations**; the
  poller keeps a **column-compatible copy** of `db/ow-schema.ts` + `lib/overfast.ts`
  (+ the player-data mirrors, next section) and only reads/writes rows.
- **The links inside this database are enforced, so write order is
  load-bearing** (drizzle-ow `0002` for `ow_*` / `pd_*`, ow-data's
  drizzle-faceit `0004` for `faceit_*`; December 2026). A snapshot belongs to
  an `ow_players` row, a roster row and a team link to a `pd_teams` row, a
  member's match to that member's `pd_sync` row for the provider, a FACEIT
  scoreboard row to its match and its player. D1 checks a foreign key at each
  statement of a batch, so **the parent is written first and removed last**:
  `captureSnapshot` upserts the registry row before the snapshot, and
  unlinking a provider deletes the matches and team links before the sync
  row. The orders used before are ones the database now refuses.
  **Nothing cascades**: no delete removes a row in another table, it is
  refused while a row still points at it. A new write to these tables has to
  keep the order; `scripts/ow-links.test.mjs` (and the ow-data repo's tests)
  pin it. `pd_matches.team_external_id` is deliberately NOT a foreign key:
  most matches name a pickup team that is not a stored team. A `user_id`
  still crosses to website-sql, which no foreign key can check.
  **Deploy order for a link migration: the code first, then the migration.**
  Code that writes parents first works with or without the links; the old
  order does not work with them.
- **The public-profile gate.** OverFast only reads a career profile set to public.
  `getOwVisibility` (TTL-cached in the registry, mirroring `connectReachability`)
  classifies `public | private | not_found | unknown` from `/stats/summary`; the
  Player Data page renders a clear error for private/not-found instead of empty
  charts. OverFast caches player **career for 1 hour** (its *search* cache is 10 min —
  a different thing), so the "already public?" copy says it can take **up to an
  hour** to catch up. Only a definitive answer is trusted — an outage stays
  `unknown` and never cries "private."
- **[lib/overfast.ts](lib/overfast.ts) is the only module that talks to OverFast**,
  and is **pure** (base-url arg + global `fetch`, no `getCloudflareContext`) so the
  poller imports it unchanged. Best-effort like the schedule adapters: a timeout,
  never throws. `OVERFAST_API_URL` overrides the base (self-hosting); the poller's
  manual-run endpoint is gated by its own `OW_POLLER_SECRET` (not a Commons var).
- **Client-loaded behind a loading bar, not an SSR freeze.** `app/statistics/page.tsx`
  renders the shell instantly (passing only `linked`/`enabled`/`battletag`);
  [StatisticsView](components/dashboard/statistics/StatisticsView.tsx) (client) then
  fetches [`GET /api/statistics/player`](app/api/statistics/player/route.ts) →
  `getStatisticsData` (visibility + snapshot refresh + history + the OverFast
  `/heroes` roster for portraits, in parallel). While that multi-second round-trip
  runs, [StatLoading](components/dashboard/statistics/StatLoading.tsx) shows a
  climbing progress bar — the OverFast API gives no real progress, so it eases toward
  ~92 % and the parent unmounts it on arrival. **Never do the OverFast fetch in the
  page's server render** — that's what froze the tab before.
- **Accurate ranks, everything else gated.** Blizzard's public OW data has been
  inaccurate since the OW2 launch (2023) — only the **competitive ranks** (division
  + tier; there is **no SR number** in the public data) are trustworthy. So the
  profile header ([StatisticsView](components/dashboard/statistics/StatisticsView.tsx)
  `HeaderRanks`) surfaces the per-role ranks under the endorsement row as the
  headline, and the whole stats **dashboard is wrapped in `LockedStats`** — a
  **blur + warning overlay** (`.ff-owlocked*`) that explains the inaccuracy, links
  to the Blizzard OW feedback forum (`BLIZZARD_FEEDBACK_URL` in
  [PlayerDashboard](components/dashboard/statistics/PlayerDashboard.tsx)), and only
  un-blurs on an explicit "View your inaccurate statistics" click. Don't present the
  non-rank numbers as fact — they're kept (they become correct if Blizzard ever fixes
  the dataset) but never shown un-gated.
- **The dashboard** ([PlayerDashboard](components/dashboard/statistics/PlayerDashboard.tsx),
  client, behind the gate) is modeled on Blizzard's own career screen, in our
  bubbles: a three-column layout (`.ff-owcols`) — **Time Played** (total + per-role
  bars), **Most Played Heroes** (top-3 with OverFast portraits) + a per-role stats
  table (games / won / win %), and **Hero Comparison** (a metric-select bar list,
  leader in OW orange) — then our own **Progress Over Time** single-series inline-SVG
  charts underneath (no chart lib; hover crosshair; meaningful only past 2 snapshots).
  Headline scalars are denormalized columns so the charts query without parsing a
  blob per point; the full per-hero/role detail comes from the
  `summary_json`/`stats_json` blobs. Live-verified for the public path; the
  private-profile branch is written against the observed shape and wants one
  live-verify against a genuinely private account (like the FACEIT/start.gg adapters).

### Cross-provider player data — external teams + match history (`pd_*`)

A member's **FACEIT / start.gg teams** and their **full match history across
FACEIT / start.gg / Challonge**, pulled by the external ids captured at OAuth
link time, shown in two places: external teams render **inline in the Teams tab**
(provider glyph in the card corner, opening a branded `/teams/<provider:id>/`
detail view with roster + that team's matches) and the member's matches fill the
**Statistics → Match Data tab**. Lives in the **same third D1**
(`ow-player-data`) as tables prefixed `pd_*` ([db/ow-schema.ts](db/ow-schema.ts),
documented in [db/README.md](db/README.md)); the same `ow-data` Worker crons it.

- **The split**: [lib/player-data-sync.ts](lib/player-data-sync.ts) is the
  **pure sync core** (fetch + parse + apply against a passed-in Drizzle handle —
  no cloudflare context, no Better Auth) and is **mirror-copied into the
  `ow-data` repo** (like `overfast.ts`; only its two import paths differ).
  [lib/player-data.ts](lib/player-data.ts) is the Commons wrapper: it mirrors
  `platform_identities` into the `pd_sync` registry (so the poller never needs a
  website-sql binding — the `ow_players` battletag rule again), runs the lazy
  TTL-gated sync, and owns every page read.
  [lib/player-data-shared.ts](lib/player-data-shared.ts) is the client-safe half.
- **Sync cadence** (all writers respect `pd_sync.last_synced_at` + the shared
  1 h TTL, so they never duplicate work): page open fires
  `POST /api/player-data/refresh` after paint (the ExternalTournamentRefresh
  pattern — `PlayerDataAutoRefresh`, only a `changed: true` re-renders); the
  refresh icon sends `force: true`, which drops the gate to a 2 min floor; and
  the `ow-data` cron syncs the `poll_chunk == UTC hour` bucket hourly (~once a
  day per member) plus a stale catch-up. **Challonge rows are cron-exempt**: they
  read via the member's OAuth token (`getAuth().api.getAccessToken`, the
  lib/schedule.ts path), which only exists Commons-side.
- **Unbounded backfill, bounded ticks.** Full history was the requirement, so
  each tick advances `pd_sync.backfill_cursor` by a budgeted number of API calls
  (FACEIT 4×100-match pages; start.gg 4×20-set pages; Challonge 2 tournaments)
  until the provider is exhausted (`backfill_done`), after which ticks are one
  cheap incremental page. Matches upsert on `(user, provider, external_match_id)`
  so overlap is idempotent; a failed tick leaves the cursor unadvanced and
  resumes. No raw payload blobs are stored — parsed columns only, because a
  veteran account runs to thousands of matches.
- **Provider reads** (server keys for FACEIT/start.gg, member token for
  Challonge): FACEIT teams are the documented `/players/{id}/teams` +
  `/teams/{id}` (history factions carry `players`, though docs say `roster` —
  both parsed; pickup "teams" have the player's own guid as `team_id`, which is
  why only ids present in `pd_teams` attribute to team pages). **start.gg
  user→teams exists only on the internal endpoint** (`www.start.gg/api/-/gql`,
  `client-version` header, no auth — the cen-scraper widget-layout precedent);
  its `user.teams` nodes are **EventTeams**, normalized to their `globalTeam`
  and deduped, which is also why `pd_matches.team_external_id` stores the
  **GlobalTeam** id from the sets query's
  `team { ... on EventTeam { globalTeam { id } } }`. start.gg sets come from the
  documented `player(id){sets}` (player id resolved once from the stored user id
  and cached in `pd_sync.meta`). Challonge shapes match the org-key reads in
  [lib/challonge.ts](lib/challonge.ts) (same v2.1 API, member-token auth);
  its cursor keeps a `seen` map of tournament→state so completed tournaments are
  never re-pulled. Live-verified end-to-end for FACEIT + start.gg (cursor
  resume and TTL dedupe included); the Challonge path is code-complete but
  unverified against a member token, same status as the schedule adapters.
- **Errors are a member-visible state, not silence**: `pd_sync.status`
  (`ok`/`private`/`not_found`/`error`) surfaces on the Match Data tab per
  provider (`PD_STATUS_MESSAGES`), with the connectReachability rule — only a
  definitive provider answer sets `private`/`not_found`; outages stay `error`
  ("usually temporary"). Every read degrades to empty when `OW` is unbound.
- **UI**: [MatchPanel](components/dashboard/statistics/MatchPanel.tsx) (client)
  reuses `StatLoading` and caches its last response in **sessionStorage**
  (`ff-matchdata-v1`, stale-while-revalidate — paint cached instantly, refetch in
  background) so tab-hopping never re-waits; `StatisticsView`'s Battle.net gates
  were moved INTO the Player Data panel so Match Data stays reachable for members
  without Battle.net. [MatchList](components/dashboard/statistics/MatchList.tsx)
  is shared (no directive) between that tab and the server-rendered
  [ExternalTeamView](components/dashboard/teams/ExternalTeamView.tsx). Opening an
  external team requires a `pd_team_links` row — a team you're not linked to is
  a 404, matching the internal-team rule.

### FACEIT scouting — search any player's match history (`faceit_*`)

The **Scouting** tab (`/scouting/`, a sub-tab of the **Experimental** rail group)
looks up **any** FACEIT Overwatch player by nickname — opponents, not the linked
member — and renders a **tournament-view-style profile** of them: a hero header,
**Overview / Matches** tabs, a two-column Overview (analytics graph cards + win
rate by map on the left, a Details facts rail on the right), and an expandable
match history with per-round scoreboards. It lives in the **same third D1**
(`ow-player-data`) as the `ow_*`/`pd_*` tables, in tables prefixed `faceit_*`, but
the ownership is **the reverse of everything else here**.

- **Two search depths (Quick / Deep).** A **quick** search pulls the recent ~50
  games fast (approximate, shown as they land); a **deep** search opens a load
  screen and waits until the player's **whole** history is collected, so the stats
  are exact. Because a Worker can't collect a veteran's thousands of matches (two
  API calls each) in one request, deep is **driven to completion by the Commons**:
  after the trigger it loops `POST /api/scouting/advance` (each call advances the
  Worker's bounded, resumable collection by one synchronous chunk and returns
  progress counts) until the history is fully detailed. `finishDeepScout` in
  `lib/scouting-request.ts` automatically retries transient failures and unchanged
  progress with capped backoff, including the initial lookup; chunks have no
  history/request cap. Browser requests time out after 45 seconds to allow retry.
  HTTP 401 is shown as a sign-in failure, never as FACEIT unavailability. Failed
  advances return 503 so the retry loop sees them. The load bar counts fully
  collected matches (overview, scoreboard, rounds, and voting), not just stats. The switch sits left of the Scout button
  (`ScoutModeToggle`); a quick result also offers a "Deep scan" upgrade in the
  header.

- **The ow-data Worker OWNS the `faceit_*` schema + migrations**, not the Commons.
  Unlike `ow_*`/`pd_*` (Commons-owned, migrated via `drizzle.ow.config.ts`), the
  `faceit_*` tables are the ow-data repo's (`src/faceit-schema.ts` + its
  `drizzle-faceit/` migrations, tracked in a separate `d1_migrations_faceit`
  table on the shared DB). The Commons keeps a **column-compatible TYPING MIRROR**
  at [db/faceit-schema.ts](db/faceit-schema.ts), deliberately kept OUT of
  `drizzle.ow.config.ts` (which globs the single file `./db/ow-schema.ts`) so
  `npm run db:ow:*` never migrates it. **A new `faceit_*` column goes in the
  ow-data repo, then is mirrored here to READ it** — never generate a Commons
  migration for these tables. (The local dev DB gets the tables by applying the
  ow-data repo's `drizzle-faceit/*.sql` once; prod already has them.) A schema
  change there therefore ships as: migrate the shared D1 from the ow-data repo,
  deploy `ow-data`, then deploy the Commons — the mirror only types reads, so the
  Commons cannot create what it is missing. (The one exception so far is
  ow-data's `0004`, which adds no column, only enforced links: there the
  Worker that writes players before their scoreboard rows deploys first, and
  the migration follows.) The mirror declares those links too, so it says what
  the database holds.
- **Read directly, trigger over HTTP.** The Commons reads `faceit_*` straight off
  the OW binding ([lib/faceit-scouting.ts](lib/faceit-scouting.ts) over
  `getOwDb()`) — the same "read the rows the Worker wrote" relationship the
  Statistics/Teams tabs have to `pd_*`. But the *collection* engine
  (`faceit-collect.ts`, three Data API calls per match: history LIST →
  `/matches/{id}` overview → `/matches/{id}/stats` scoreboard) exists ONLY on the
  ow-data Worker. So a search is an authenticated server-to-server POST to that
  Worker's `/faceit/search` (`requestFaceitSearch`), and a deep search's
  continuation is `POST /faceit/advance` (`advanceFaceitSearch` — same shape, a
  bounded synchronous chunk per call), both mirroring
  [lib/external-refresh.ts](lib/external-refresh.ts) (best-effort, scheme-tolerant,
  bounded timeout) and gated by the shared **`OW_POLLER_SECRET`** with the Worker
  base at **`OW_DATA_URL`**. Both unset → the tab still reads already-cached players
  but can't collect a new one (and can't deepen); the search box shows a soft note.
  **`/faceit/advance` is worker-owned like the schema** — the endpoint + the
  quick/deep budgets live in the ow-data repo's `src/index.ts`; adding one there
  means a redeploy of `ow-data`, never a Commons migration.
- **A page-level FORMAT filter shapes every number.** FACEIT reports a match's
  team size as `game_mode` and segments its own statistics by it; a 1v1 "Tank
  Duel" on Lijiang Tower says nothing about 5v5 map strength, and merging the two
  is what put our win rates above the player's own FACEIT profile. So the tab
  carries a filter (`SCOUT_GAME_MODES` = 1v1 / 3v3 / 5v5 / 6v6, **5v5 by default**,
  remembered as `scouting:format`) in the tournament list's head-bar idiom
  (`.ff-ticket-views` pills), and `getScoutingData(query, gameMode)` applies it in
  **SQL** — the map win rates and both records are aggregates over the whole
  collected history, so narrowing them is a re-read (`game_mode=` on all three
  scouting routes), never a client-side re-filter. Collection is deliberately
  NOT filtered: the Worker always collects everything, and `progress` plus the
  ready/collecting status read the unfiltered counts (`totalAll`/`detailedAll`,
  computed in the same aggregate), or a mid-backfill 5v5 view would report itself
  finished. FACEIT may emit modes beyond these four — the list is meant to grow
  (adding one is the `SCOUT_GAME_MODES` array and nothing else), and a format with
  no matches renders a "no matches in this format" panel rather than a page of
  zeroes.
- **A match is a SERIES; a map is a round. Never confuse the two.** An Overwatch
  FACEIT match is a Bo3/Bo5 across several maps, and two API shapes follow from
  that — both of which silently produced numbers that disagreed with the player's
  own FACEIT profile, and both of which are easy to reintroduce:
  - `faceit_matches.map_name` is only the **first map of the veto**
    (`voting.map.pick[0]`), which in the OW competitive format is nearly always
    the Control map. Map statistics therefore aggregate **`faceit_match_rounds`**
    — one row per map actually played — attributing a map to a player by matching
    its `winner_team_id` against `faceit_match_players.team_id`. Group by map
    **name only**: the mode is a property of the map (`max()`), and having it in
    the key split one map into two bars whenever a veto shipped untagged
    entities.
  - `faceit_match_players.result` is the **series** result, written during DETAIL
    from `/matches/{id}`. The match LIST's `results` reports only the first map's
    winner (a 3–2 win is listed as `winner: <map-1 winner>, score 1–2`), so it is
    never the last word on a match; ~1 in 8 flips once DETAIL lands.
  Because the two units genuinely differ, `ScoutSummary` carries **both** — the
  top-level record is per series, `maps` is per map — and `ScoutFacts` labels them,
  since faceit.com's own "Matches"/"Win rate %" count MAPS and an unlabelled
  single number reads as a bug to anyone comparing. The map totals are summed from
  the same rows the chart draws, so headline and bars cannot disagree.
- **Accuracy comes from SQL aggregates, not the row window.** `getScoutingData`
  pulls a bounded window (~300 newest) of full match rows for the graphs + list,
  but computes the **overall record, win rate, and per-map win rates via SQL
  `COUNT`/`GROUP BY` over EVERY collected match** — so a Deep result is exact no
  matter how deep the history runs. `detailed` (rows with a synced scoreboard) also
  drives the deep progress bar, and a **quick** search is reported "ready" for
  display once its recent window (`QUICK_READY_MATCHES`) is detailed, rather than
  waiting on a full backfill it never asked for.
  `node --test scripts/faceit-scouting.test.mjs` runs the map/series aggregates
  through real Drizzle + SQLite (the ow-data repo's `npm test` covers the parsers).
- **The read/trigger split → four API routes**, all returning one `ScoutResponse`
  (or `ScoutMatchDetail`) and degrading to a member-visible status
  (`collecting` | `ready` | `not_found` | `error` | `not_configured`) like the
  Match Data tab. `POST /api/scouting/search` (session + same-origin) triggers a
  collection and reads back; `POST /api/scouting/advance` (session + same-origin)
  is the deep loop's per-chunk driver; `GET /api/scouting/player` is the cache-only
  read (Refresh + background poll); `GET /api/scouting/match?match_id=&player=` is
  the **on-demand match detail** a match row fetches when it expands (both teams'
  scoreboards + overview — a pure read of rows the Worker already wrote, so no
  outbound trigger).
- **The view** ([ScoutingView](components/dashboard/scouting/ScoutingView.tsx),
  client) mirrors `ExternalTournamentView`: a hero header, `ff-owtabs`
  Overview/Matches tabs, and an `ff-toverview` two-column Overview. Opening the tab
  does **no network read** — it repaints any sessionStorage-cached result and only
  collects on an explicit search. A quick search re-reads a few times
  (`POLL_MS`/`MAX_POLLS`) as detail lands; a deep search stays behind
  `ScoutDeepLoading` until the loop finishes. `usePersistentState` remembers the
  query, the **depth**, and the active tab. The client-safe half —
  types, the pure analytics derivations, and formatters — is
  [lib/faceit-scouting-shared.ts](lib/faceit-scouting-shared.ts).
- **Overview left column — analytics graph cards** ([ScoutAnalytics](components/dashboard/scouting/ScoutAnalytics.tsx),
  a stack of collapsible [ScoutGraphCard](components/dashboard/scouting/ScoutGraphCard.tsx)
  `<details>` cards): **Win Rate by Map** first and `defaultOpen` — the headline
  scouting read, in the stack rather than its own bubble so every graph on the
  page collapses the same way (its bubble-action counter became the card's
  caption) — then **K/D over time** (line + least-squares trend), **win/loss
  strip** (+ current streak), **damage vs healing** (paired bars), **performance
  anomalies** (matches ≥2 SD from the player's own mean), **consistency by stat**
  (CV, lower is steadier). All are **pure derivations** in the shared module
  (`computeKdOverTime`/`computeWinLossStrip`/`computeDamageHealing`/
  `computePerformanceAnomalies`/`computeConsistency` + `mean`/`stddev`/
  `linearRegression`) over the windowed matches, rendered as inline-SVG/CSS-track
  charts (no chart lib — the `ff-owchart*` idiom).
  [MapWinrateChart](components/dashboard/scouting/MapWinrateChart.tsx) draws the
  win-rate-by-map bars inside that first card. The **right rail** is
  [ScoutFacts](components/dashboard/scouting/ScoutFacts.tsx) — the `ff-tfacts`
  Details panel carrying the map and series records (labelled — see the units
  rule above), Matches, Maps Played, ELO and **Blizzard ID**
  (`game_player_name`).
- **Matches tab — expandable rows.** [FaceitMatchList](components/dashboard/scouting/FaceitMatchList.tsx)
  renders [ScoutMatchRow](components/dashboard/scouting/ScoutMatchRow.tsx): a
  summary row (result, map, score, own K/D/A, date) that opens to
  [ScoutMatchScoreboard](components/dashboard/scouting/ScoutMatchScoreboard.tsx) —
  **both teams' scoreboards** (K/D/A, KD, DMG, HEAL, MIT; the scouted player
  highlighted) + a match-overview panel + hero bans. When a match carries more than
  one FACEIT round (a control map / Bo>1 collected as one match), **per-round tabs**
  (`Overall` + `Round N`) switch the scoreboard — parsed from each participant's
  `stats_json`. Detail is fetched lazily on first expand (client-controlled open,
  not native `<details>`), so a long list carries no per-player payload up front; an
  undetailed match (common on Quick) prompts a Deep scan.

### The phone layout (767.98px and below)

One UI: phone styles on the components every other width uses, not a second
set of screens. Laptop and tablet are untouched. Built 2026-12-21 from Oscar's
approved drawings, first for the header, the menu and the Tournaments list; the
Schedule, the Weekly Roundup, the tournament tabs and the tablet come later.
The full description is in
[docs/dashboard-guide.md](docs/dashboard-guide.md#on-a-phone-76798px-and-below);
what will bite:

- **The site header owns navigation on a phone.** The bar is the logo, the
  page's name as the menu button and, signed in, the avatar; the menu is one bubble
  under it (`PhoneMenu` in [components/MainNav.tsx](components/MainNav.tsx)).
  The portal's tab list is `PORTAL_NAV` in
  [lib/nav-shared.ts](lib/nav-shared.ts), read by both the rail
  (`DashboardShell`) and that menu, so a tab is added once. The rail's own
  drawer and "Menu" button are gone.
- **The rail is hidden, not unmounted.** `DashboardNav` owns the admin
  two-factor dialog, so on a phone the rail is zero-size and
  `visibility: hidden` and the dialog resets its visibility. Never
  `display: none` it.
- **Admin crosses from the shell to the header through
  [lib/phone-menu.ts](lib/phone-menu.ts)**, browser-only module state the rail
  publishes and the menu reads. The header is rendered by the root layout for
  every page and must never read the session or D1 itself (`headers()` there
  would make every route dynamic). It is UX only, like `adminLocked`.
- **CSS for layout, `usePhone()` for content**
  ([lib/use-phone.ts](lib/use-phone.ts)). The hook is false on the server and
  during hydration, so the HTML is always the wide layout: anything that must
  be right before a script runs (a control's shape, what is hidden) goes in
  the stylesheet's "Phone layout" section, which is the last in the file.
- **The phone list has no hero, and that is a derivation, not a style.**
  `deriveListView({ hero: false })` keeps that tournament in the list. Hiding
  the featured card with CSS alone would drop the top result of every search.
  The list's phone layout applies only on the page that owns its URL
  (`syncUrl`, `.ff-tlist--page`), not to the pinned Home tile.
- **`MainNav.tsx` is no longer a straight mirror of the website repo's.** The
  phone bar and menu are Commons-only (the website has no portal tabs), so the
  website's copy keeps its hamburger until its own phone header is designed.

### Styling

**No CSS framework.** `styles/theme.css` is the design system (every selector
prefixed `ff-`) layered over `styles/wp-globals.css`, which carries the brand
tokens and is WordPress-emitted GPL output — **do not edit it**. theme.css must
be imported last. Inside the dashboard, font sizes and spacing come from the
`--ff-dash-text-*` / density tokens on `.ff-dash`; never hardcode either. The
bubble/row component vocabulary, the "blue commits a change, outline doesn't"
button rule, and the density system are all specified in
[docs/dashboard-guide.md](docs/dashboard-guide.md).

## The Discord bot and the D1 boundary

The Python bot lives at
`/Users/oscar/Desktop/Code Projects/Fault Foundation DC Bot` (discord.py; its
`docs/WEBSITE_TICKET_BRIDGE.md` is the other half of the bridge contract).

### One operational datastore

Commons D1 `website-sql` is the sole operational datastore for member identity,
registration and support. The bot has no Google Sheets, Google Forms, Apps
Script or local-database runtime; its retained surfaces are WordPress news,
Givebutter notifications and support. Configuration comes from environment
variables. Compact Discord channel-topic metadata is only enough to operate a
ticket channel while Commons is unavailable; it is not a second source of truth.

The bot still holds no D1 credential, no Cloudflare API token, and issues no
SQL. The only channel is the HTTP bridge below. Keep it that way: handing the bot
direct D1 access would put a full-database credential on managed third-party
hosting.

The systems join by **Discord user ID**. The bot sends that id; Commons resolves
`platform_identities` (`provider = 'discord'`, `external_id`) through
`getUserIdByDiscordId` ([lib/tickets.ts](lib/tickets.ts)). Tickets carry a second
key, `support_tickets.discord_channel_id`, uniquely indexed so one Discord
channel maps to one D1 ticket. Attribution degrades rather than fails:
`support_tickets.user_id` is nullable and the Discord id/name are always
captured, so a ticket from someone with no site account still works.

**Rule for new work:** add persistent state to `db/schema.ts` and expose it
through a narrow bridge route when the bot needs it. Do not add another bot-side
datastore or move registration, verification or moderation logic back into the
bot.

### Historical Google migration

The old Google workbook remains untouched as historical source material; the
bot no longer reads it. `scripts/migrate-legacy-bot-data.mjs` consumes a
sanitized, untracked JSON export and maps normalized users, registrations,
platform handles and ticket metadata into existing D1 tables. IDs are
deterministic, ownership conflicts fail closed, `--apply` backs up local D1, and
there is deliberately no remote execution mode. `--output-sql` writes only
below ignored `temp/` for a human-reviewed remote upload.

The migration never carries plaintext verification codes, attempts, code
timestamps, kick/ban data, notes, secrets, bot config, changelog rows or raw form
copies into D1. `VERIFIED` remains verified; non-verified application rows go to
`MANUAL_REVIEW`; lifecycle-only rows receive identity records without an
invented membership. Pre-created Discord `account` rows are claimed by Better
Auth on first OAuth login, when fresh tokens replace their intentionally empty
token fields.

### The bridge

**D1 is the source of truth.** The bot can only make outbound calls (managed
hosting, no public port), so the two directions are asymmetric:

- **Discord → site** is push: the bot POSTs to `app/api/bot/*`, HMAC-SHA256
  signing the raw body with `BOT_API_SECRET` in `X-Signature`
  ([lib/bot-auth.ts](lib/bot-auth.ts), [lib/hmac.ts](lib/hmac.ts)). The
  body-less outbox poll bears the same secret as a bearer token.
- **Site → Discord** is pull: dashboard actions `enqueueBotJob` into the
  `bot_outbox` table ([lib/bot-outbox.ts](lib/bot-outbox.ts)); the bot polls
  `GET /api/bot/outbox` every ~5s and acks. Claimed-but-un-acked jobs are
  re-offered after a 60s visibility timeout. Enqueueing **never throws** — a
  queue failure must not fail the D1 write it accompanies.

Both sides funnel through the same writers in [lib/tickets.ts](lib/tickets.ts),
so a ticket opened in Discord and one touched on the website obey identical
rules. Authorization is the caller's job (staff capability or the bot secret),
never the writer's. Message mirroring is idempotent on `discordMessageId`, and
`source` (`discord` | `website`) stops a staff reply the bot just posted from
round-tripping back in.

Both ends are best-effort by design: the bot logs and returns `None` rather than
raising into a Discord flow, and an unconfigured bridge silently no-ops on the
bot side while the site's routes return 503. Discord keeps working when the site
is unreachable, and vice versa.

## Links that leave the site: listed, behind a warning, or blocked

The portal shows text and links it did not write: descriptions and organizer
links scraped from start.gg, FACEIT and LeagueOS, and links members type into
teams and sign-up forms. Anyone can open an organizer account on those
platforms. In December 2026 twenty-one FACEIT championships were found whose
descriptions carried a "JOIN TOURNAMENT" picture and an "Official FACEIT
verification" link, both on a lookalike domain, and the Commons had been
rendering both under its own name (and loading the picture from that domain
on every page view).

**The rule (owner, 2026-12-22).** [lib/outbound-links.ts](lib/outbound-links.ts)
is the one place that decides, and it gives every address that leaves the
site one of three standings (`linkStanding`):

- **Listed** (`OUTBOUND_LINK_DOMAINS`): an ordinary link.
- **Unlisted** (any other site): still a link, but a click first opens a
  warning that names the site, says it is not on our list and to use caution,
  and continues only on "I understand".
- **Blocked** (`OUTBOUND_BLOCKED_DOMAINS`, and any address `outboundHost`
  refuses): never a link and never a picture, with no way through.

The first version that day was a strict allowlist that removed every link off
the list. On the stored data that was 3,712 links to 813 sites, nearly all of
them real (venues, hotels, sponsors, an organizer's own site), so the owner
changed it the same day: the list decides whether a link carries the warning,
not whether it exists. **Do not turn it back into a removal rule, and do not
take the warning off to save a click**: it is what lets a page say which links
the Commons stands behind.

- **Both lists are the owner's to approve.** Each entry covers the domain and
  its subdomains, never a domain that merely contains it. Adding a site is one
  line with a comment saying why. **No link shorteners on the listed sites**
  (bit.ly, tinyurl.com, goo.gl, t.co) and no hosting that hands out subdomains
  to anyone (github.io, cloudfront.net, pages.dev): listing one would take the
  warning off every link through it, and the test fails if one is added. A
  site our own pages link to (the news site in the header) is listed, or its
  link would open the warning.
- **A blocklist only knows what has been reported.** The blocked list holds
  the fakes found in stored text: seven "join the match" and "verification"
  pages from FACEIT descriptions, and one misspelling of start.gg. A new fake
  is unlisted until someone adds it, so its link carries the warning and its
  picture loads. That is the accepted cost of keeping every other site
  reachable.
- **The host is what the browser will open, not what the text looks like.**
  `outboundHost` parses with `URL`, and refuses (so: blocked) anything that is
  not http(s), has a username or password (`https://faceit.com@evil.example/`),
  has a port, or is an IP address. An internationalised lookalike comes back
  in its `xn--` form, which is the name the warning shows.
- **Every `href` that comes from data goes through `outboundLink()`** and is
  rendered only when it comes back (null is a blocked address). For the
  scraped projection that happens once, at the read
  ([lib/external-tournaments.ts](lib/external-tournaments.ts): the
  tournament's page, organizer, stream, video, contact and social links, each
  match's page, the About layout's pictures and videos, the list and the
  calendar), so the cards, the Details panel, the bracket and anything built
  later get an address that was already checked, or null. Links from
  website-sql and ow-player-data (a team's Discord, a tournament's rules, a
  sign-up form's event link, a member's match pages, FACEIT profile links in
  Scouting) are checked where they are rendered.
- **The warning is one component,
  [OutboundLinkGuard](components/OutboundLinkGuard.tsx), mounted by the root
  layout.** One click listener on the document (the `TournamentLinkTracker`
  pattern) reads the address the browser would open and holds a click on an
  unlisted site's link. Nothing marks a link as needing the warning and none
  can opt out, so a link added later, or one inside organizer text, is covered
  without anyone remembering to wrap it. "I understand" clicks the original
  link, so it opens with its own `target` and `rel`, and that is the click
  `TournamentLinkTracker` counts as `outbound_click`: a visitor who goes back
  is not counted. A blocked address that reaches the page anyway is refused
  there. Its one gap is the moment before hydration, when a click goes
  straight through; a blocked address is never in the HTML, so that moment
  can only skip the warning.
- **An unlisted link is not our recommendation, and says so to search
  engines.** `outboundRel()` gives it `nofollow ugc` (the Markdown renderer,
  the About layout, a sign-up form's event link), and a tournament's JSON-LD
  names an organizer's page only on a listed site (`isListedLink`): structured
  data is the Commons stating a fact.
- **Pictures inside scraped text load from any site that is not blocked**
  (owner, same day; the first version had a list of picture hosts). A picture
  cannot be put behind a click, so there is no warning step for one.
- **The Markdown renderer** (provider descriptions, start.gg About text, and a
  sign-up form's description) links to and loads nothing blocked: a link to a
  blocked site becomes its label as plain text, or "[link removed]" when the
  label is itself the address; a bare blocked address becomes "[link
  removed]"; a picture on a blocked host is not rendered at all, alt text
  included (the alt of a lure is part of the lure). A relative address is not
  a link either: one written on start.gg never meant a page of ours, and
  `//host` reads as relative while leaving the site.
- **A member is told when a link is saved, not left to find a missing
  button**: a sign-up form's event link and a tournament's rules link are
  refused only when they would not be rendered (a blocked site, or an address
  with a sign-in or a port in it). Any other site is accepted and opens behind
  the warning. A team's Discord link must be a Discord address.
- A tournament's banner and team logos are NOT checked: they come from the
  provider's own upload fields, on the provider's CDN, not from text anyone
  can type. Plain text is not rewritten either: a description that spells out
  a blocked domain without a link still shows those words.

## Security across the seams

The three trust boundaries, and what holds at each:

**1. Browser → site.** Better Auth session. Admin surfaces add a staff
capability re-read from D1 plus a fresh 2FA unlock (above). Every action
re-derives authorization server-side; nothing trusts a client claim. The public
tournament pages and the Weekly Roundup render with no session at all; they are
read-only, and every
write behind them still requires one. Three API routes behind them are
session-less. `GET /api/tournaments/list` returns the same list the public
page shows (it used to be embedded in that page), takes no input but a cache
version, and reads only the cached row. `POST
/api/tournaments/external/<id>/refresh` asks the scraper to re-read one
tournament it already holds: it writes nothing in the Commons, takes no input
but the id, returns only whether anything changed, accepts only a same-origin
request from a client that is not a crawler, and is bounded by the scraper's
per-tournament lease and hourly cap whoever calls it (see "On-demand top-up
refresh"). `POST /api/organizers/<number>/refresh` is the same thing for one
organizer account: same-origin, no crawlers, the account must belong to the
numbered organizer, it answers only whether anything changed, and the scraper
bounds it (an account with everything stored is left for six hours, one round
at a time across all organizers, a cap per hour). Every other refresh route
still requires a session. The site → Google Analytics
flow carries only allowlisted public paths, validated campaign tags and the
events lib/analytics-shared.ts builds, and never anything that identifies a
member (see "Public tournament pages, indexing and analytics").

**2. Bot → site (`app/api/bot/*`).** These are the **only routes with no user
session behind them** — they authenticate a *machine*, not a person. Whoever
holds `BOT_API_SECRET` can call them, so:

- Keep them narrow, keyed by Discord ids, and idempotent.
- They must never accept a site user id, a staff role, or a privileged action
  from the bot. Identity is *resolved* site-side from the Discord id
  (`getUserIdByDiscordId`), never asserted by the caller.
- An unset secret returns 503. **Never** fall back to accepting unsigned calls.
- Signature comparison is constant-time on both ends (`safeEqualHex` here,
  `hmac.compare_digest` in Python).
- Sign and verify the **exact raw bytes**. The bot serializes with
  `json.dumps(separators=(",", ":"))`; the site hashes `await request.text()`
  and parses that same string. Re-serializing or normalizing on either side
  breaks every signature — this is why `readSignedBotBody` returns the parsed
  body instead of handlers calling `request.json()`.

**3. Site → bot (`bot_outbox`).** The bot has no inbound listener at all — that
is a security property worth preserving, not merely a hosting constraint. It
also means outbox rows are effectively a **command channel**: the bot executes
what it finds there. Only enqueue from staff-gated actions, keep payloads to
plain data the bot interprets, and never place anything in a payload that came
straight from user input without going through the same escaping the dashboard
would apply.

### Secrets

Non-secret runtime vars live in `wrangler.jsonc`; secrets go in `.dev.vars`
locally and `wrangler secret put` in production. Optional bindings are declared
by hand in [types/env.d.ts](types/env.d.ts) (with the reasoning for each) since
`wrangler types` can't see unset ones. Integrations degrade rather than break
when absent: no `SUPPORT_EMAIL_APP_PASSWORD` logs the email body instead of
sending, no `BATTLENET_CLIENT_*` leaves Battle.net dark, no `BOT_API_SECRET`
makes the bot routes 503.

- `BETTER_AUTH_SECRET` encrypts TOTP secrets and backup codes and signs the
  admin unlock cookie. **Rotating it breaks every enrolled member's 2FA, with
  no reset path.**
- `BOT_API_SECRET` must match on both sides. The site stores it as a Wrangler
  secret; the bot reads it from its process environment (`.env` only for local
  development). Rotate both environment values together or the bridge goes dark.
- `.dev.vars` still carries `BOT_BRIDGE_SECRET` / `BOT_BRIDGE_URL` from the
  removed inbound-server design. Nothing in either repo reads them — dead keys,
  safe to drop.

## Open-source readiness

Both repos are intended to be publishable, and both are currently clean: no
secret file is tracked or anywhere in git history (checked across all local refs
for `.dev.vars`, `.env`, and `service_account.json`). Keeping that true:

- `.gitignore` already covers `.dev.vars` here and `.env` +
  `service_account.json` in the bot. `.dev.vars.example` and
  [types/env.d.ts](types/env.d.ts) are the documented surface — add new config
  there, never a real value.
- Some real values are **public by design and shouldn't be scrubbed**:
  `DISCORD_GUILD_ID`, the D1 `database_id` in `wrangler.jsonc`, the
  workers.dev hostname, and the Google Analytics measurement IDs in
  `lib/analytics-shared.ts` are identifiers, not credentials.
- **PII is the bigger hazard than keys.** The historical Google workbook and
  local migration exports contain real member and ticket data. Never copy sheet
  rows, exports, transcripts, generated migration SQL or D1 dumps into either
  repo — not as fixtures, tests, seed files, or doc examples. The importer
  enforces generated SQL under ignored `temp/`; seed data is the public schools
  dataset plus bootstrap registry rows, nothing else.
- `service_account.json` remains an untracked historical-export credential in
  the bot working tree, not a runtime dependency. It is clean in history today;
  re-check before publication and rotate or remove the local credential then.
- Licensing/provenance is tracked in [README.md](README.md) — `wp-globals.css`
  is GPL-2.0+ WordPress output, the Manrope fonts are OFL, the schools dataset
  is MIT, and site content isn't implicitly licensed. Keep that list accurate as
  vendored files are added.

## Tournament discovery overlays

Discovery rules and filters are in `lib/discovery-shared.ts`; server enrichment
is in `lib/discovery.ts`.

**Filter counts share the filter's own predicate.** Every Filter option shows
how many results picking it would give, with every other facet as set, and only
options the current view has data for are offered. `discoveryFacetCounts`
computes all of them in one pass (a row failing one facet counts toward that
facet alone; failing two, nowhere), over `facetPasses`/`facetValues` — the same
per-facet checks `matchesDiscovery` runs. A new facet is an entry in
`DISCOVERY_FACETS` plus a case in both of those functions, never a separate
counting rule, or the numbers drift from the list. Games of one franchise fold
into one entry from three titles (`GAME_FAMILIES`, `groupGames`). Popover layout
and the reasoning are in
[docs/dashboard-guide.md](docs/dashboard-guide.md#tournament-discovery). The `discovery_*` tables live in website-sql, never in
the collector-owned projection. `lib/discovery-review.ts` performs atomic D1
approval/undo with unique transient reservation statuses and before-images.
`/api/tournaments/discovery/` checks origin/session and uses the existing staff
capability + unlock gate for reviews; claims only grant profile editing. Source
identity grouping is not ownership proof. Future identity rules are time-bounded,
and explicit tournament corrections take precedence over inference. Do not infer
an official season length, qualification path, or prize sum from partial imports.

**Series grouping: the scraper's stored leagues first, the Commons' own
inference where there are none.** Which tournaments belong together is
decided by the scraper's league pass and stored (cen-sql `leagues`,
`league_tournaments`, `circuit_stops`; its migration 0021 and its README have
the evidence and the scores). The list build reads them once
([lib/stored-leagues.ts](lib/stored-leagues.ts), inside the cached build, so
never per request) and `applyStoredLeagues`
([lib/stored-leagues-shared.ts](lib/stored-leagues-shared.ts)) puts them on
the entries after `enrichDiscovery`:

- **A start.gg or FACEIT tournament takes its series from the league stored
  for it** (`discovery.seriesId = "league:<lg id>"`, the league's name, and
  `leagueTag` league or series), **and none when it is in no shown league.**
  One tournament is not a league, and the title inference below is what split
  leagues apart (Bay State Beatdown was 18 groups). The id it had before
  stays on the entry as `legacySeriesId`, so an old link opens the league its
  tournaments are in now (`successorId` in lib/series-profile.ts) and a
  follow made then still counts (`isFollowed`).
- **A LeagueOS tournament keeps its group**: the stored league and the
  Commons' group are the same thing (the league's site), under an id that is
  already in links and follows (`series:leagueos:<site>`). It only gains the
  tag.
- **A circuit takes nothing out of a league.** start.gg's own League records
  are mostly circuits, lists of other organizers' events (SWT Ultimate 2022
  lists 968 tournaments), and treating one as "the tournament's league" pulls
  a FragFest out of FragFest (built once, 2026-12-22, and removed the same
  night). The scraper tells a circuit from a league; here a circuit only
  marks its stops (`discovery.circuits`), which stay in their own series. The
  Commons still does not read `ext_leagues` itself.
- **A classification a person reviewed is left as reviewed**, and our own
  tournaments and Discord-sourced ones are untouched: the scraper matches
  start.gg, FACEIT and LeagueOS only.
- **With nothing stored the list is exactly what it was.** No binding, no
  tables yet, tables the first pass has not filled, or no shown league all
  mean `null`, and the two rules below are the grouping again. That is what
  lets the Commons ship before the scraper's migration.
- Only **shown** leagues and links at **Confirmed or Corroborated** are read.
  A league held for review, a hidden one, one merged into another and a
  Probable link do not exist as far as a page is concerned.
- **The main list shows one tile per stored league** (owner, 2026-12-22: "if
  something is in a league, we should be showing those as one tile with the
  game logo replaced with a region count and game count"). `collapseLeagues`
  ([lib/tournament-list-shared.ts](lib/tournament-list-shared.ts)) runs inside
  `deriveListView`, after the filters: the listed tournaments of one stored
  league fold into a tile that is the league's current tournament (its
  banner, date and status), named for the league, with "N regions · N games"
  where a tournament shows its game logo, and it opens the league page. Only
  stored leagues fold, never a group inferred from titles; a league with one
  listed tournament stays that tournament's tile; and a search lists
  tournaments one by one. The list's counts are then of tiles.
- **A league several organizers run says so, and they are found through
  it** (owner-approved drawing "Organizer page", 2026-12-26; owner: people
  who run events together show through the leagues they share, with no
  separate group pages or links).
  - **The tile**: "N tournaments · N organizers" when two or more organizer
    ACCOUNTS created the league's tournaments (`LeagueTotals.organizers`,
    counted by account page address through `organizerIdentity`, never by
    name; a tournament that names no account counts nobody).
  - **An organizer's page** lists only that organizer's part of a shared
    league, so the server gives the list the totals of the WHOLE league
    (`leagueTotalsOf(await loadTournamentEntries())` in ProfilePage, passed
    as `leagueTotals`). With them `collapseLeagues` folds the league into one
    tile even when this organizer ran ONE of its tournaments, as long as the
    league itself has two; the tile carries the league's own counts and
    opens the league page. On the main list the rule is unchanged (two
    listed). Both of an organizer's lists, Organized and Helped run, fold
    the same way. History tiles (`listed_only`) carry no league and stay
    their own tiles.
  - **The league's page**: when two or more accounts run it, the organizer
    bubble is a button, "Organized by {the one that runs most of it} +N",
    that opens the list of all of them
    ([OrganizerMenu](components/dashboard/tournaments/OrganizerMenu.tsx)),
    each a link to that organizer's page. The Details panel says nothing
    about organizers, not even a count: the bubble is the one place (the
    drawing had an "Organizers N" line; it was taken out the same day).
    `leagueOrganizers` (lib/league-shared.ts) is the one grouping. The stored profile (logo, number) is read for the first 8
    (`ORGANIZER_PROFILES_READ`: each is a few cen-sql reads); the rest show
    the default logo and the address that moves to their number. The list
    is drawn in a portal, fixed under the bubble, because the banner clips
    what hangs out of it. One organizer keeps the plain bubble.
  - Circuits are not tiles on an organizer's page: a circuit's stops stay in
    their own league, so the league is what folds.
- **A league's regions are the stored place, else the region its titles
  name** (`regionsOf` / `titleRegion`, [lib/regions-shared.ts](lib/regions-shared.ts)).
  An online league's regional editions store no place ("Club Championship -
  Asia-Pacific Club League Open"), so the tile's region count and the league
  page's Regions stat read the title for those rows only. The Region
  filter and its `?region=` pages use it too, through `regionKeys` (owner,
  2026-12-22): a tournament with no stored place is listed under the region
  its title names, and a stored place always wins. A tournament's own
  breadcrumb and Location line still show only a stored place.
- **League counts are in tournaments, not list rows**
  (`tournamentCount`, [lib/series-status.ts](lib/series-status.ts)). A
  tournament that runs three games is three cards and one tournament: it
  counts once on a card, on the league page, and toward the two-tournament
  rule.

Where nothing is stored, `enrichDiscovery` groups a tournament two ways, in
precedence order. **(1) One tournament, several games.** A start.gg
tournament runs several games as sibling events and the scraper projects one
external row PER GAME (`startgg:<id>:g<videogameId>`), all sharing one
`source_tournament_id`. Rows sharing `${source}:${sourceTournamentId}` are that
one tournament's games — grouped **deterministically** as a series
(`series:multigame:<source>:<sourceTournamentId>`), independent of the
organizer/name inference (which fails on older events that carry no organizer).
This is why the read model exposes `sourceTournamentId` on the list item and
carries it through `TournamentListEntry`. **(2) Same organizer + season name,
across games.** The recurring-series key is `${organizationId}|${seriesName}` —
**game is deliberately NOT in the key**, because a program that runs the same
season across several games (or several per-game tournaments) is one series.
`seriesName` still keeps the season/year and division, so different seasons stay
distinct series (per-season, not a cross-year franchise). `SeriesList`
("Series & Leagues", [components/dashboard/series/SeriesList.tsx](components/dashboard/series/SeriesList.tsx))
groups LeagueOS by `providerParentId` and other sources by `seriesId` on its **own tab** — `/series/`, under Experimental —
rather than as a rail above the list; the individual tournaments stay as
ordinary cards in the `/tournaments/` grid, which grouping never collapses. Each
series renders as a **tournament-style card** (the `.ff-tcard` shell: the first
member tournament's banner, the platform/game marks in the usual corner, a stage
line + progress bar at the foot, and a **League / Series / Circuit** tag: the
stored league's own tag where the group comes from one, else read from its
tournaments as before) in a **single horizontal scroller**
(`.ff-scardrow`, arrow buttons) that folds behind its heading (`series:open`).
Its filters are **the Tournaments tab's own universal set** — `SeriesList` reads
and writes the same `tournaments:list` state and renders the same view pills +
`DiscoveryFilters` popover, whose counts there are of series (`groupKey`), not
tournaments. Two rules decide which groups it lists (owner, 2026-12-22), and
neither touches how tournaments are grouped:

- **A league is judged by what matches the filter.** Filters select a series
  through its matching members, and the series takes the standing of THOSE
  members: under "Overwatch", a league whose Overwatch tournaments are over is
  not an active Overwatch league, even while its Valorant season still runs.
  It leaves the Active view and shows under Concluded, with the status and
  progress of its Overwatch tournaments. With nothing filtered the matching
  members are all of them, so a league reads whole. This REPLACED the opposite
  rule (standing always from the complete membership, so that hiding a live
  game could not conclude a season), which is what kept a finished game's
  league on screen. `seriesStatus` and `eventConcluded`
  ([lib/series-status.ts](lib/series-status.ts)) are the one reading of "over".
- **The counts keep that rule exactly.** Active is "has a matching tournament
  still running", a test of one row, so it is an ordinary `inView` scope.
  Concluded is "no matching tournament still running", which no per-row test
  can say, so it is counted as every matching league less those with a running
  matching row (`exceptGroupsWith` in `discoveryFacetCounts`). All, Active and
  Concluded therefore always partition, filtered or not.
- **Circuits are cards of their own, in a second row under the leagues.** A
  circuit's stops stay in their own series, so a circuit is not one of the
  groups the pills and the Filter count: it has its own row, shown by the
  same two rules (judged by the stops that match the filter, and never for
  one stop), and its card says how many leagues it holds.
- **One tournament is not a league.** A group needs two member tournaments to
  be listed (`MIN_TOURNAMENTS`), whatever kind it is: a LeagueOS league and a
  season-named series used to be listed with one. Two TOURNAMENTS, not two
  rows: one tournament that runs two games is not a league either. The same rule keeps the
  **League** row off a tournament that is alone in its league
  (`tournamentLeague`). The tournament itself shows on the
  Tournaments tab like any other, and the league's page still answers at its
  address.

LeagueOS is included. Past external end dates conclude stale snapshot entries. A filter changed
here also applies on the Tournaments tab. That tab also carries a
**Discord Tournaments** bubble (`source === "discord"` — the cen-scraper's
Discord ingestion, `discord_entities`/`discord_messages` in
[db/cen-schema.ts](db/cen-schema.ts)), and it is the ONLY surface that shows
them: `withoutDiscordSourced` ([lib/tournaments-shared.ts](lib/tournaments-shared.ts))
strips them from the general list at both of its sources — the tournaments page
and `lib/home.ts`'s `tournaments` source, which feeds the pinned tile and At a
Glance. `listUpcomingExternalScheduleEntries` in
[lib/external-tournaments.ts](lib/external-tournaments.ts) used to let `discord`
past its `SCHEDULE_PROVIDERS` check explicitly on both layers (match rows and
start-date entries); those escape hatches are gone, so the calendar excludes
them too, and so does the sitemap. Only a **league page** still shows one: a
Discord tournament in a series is part of that series. League pages are public
by URL (noindex, except a stored league with registration open, which is
judged without its Discord tournaments), linked from the Series tab and from the Details panel of the
tournaments in a league (next paragraph); a Discord tournament's own detail
page is likewise reachable by URL but noindex.

**A league page lists its tournaments; it does not show one** (owner,
2026-12-19: "one page per league"). `/tournaments/discovery/<id>/` is the page
of a league, a series or an organizer profile, and it has three parts with
nothing between them (no captions, no section subheadings, by decision):

- **The header** is the tournament hero (`.ff-thero`) for the league itself:
  its banner, its name as the page's one `<h1>`, and the stat row (its type:
  League, Series, Circuit or Organization; who runs it; how many tournaments
  and games; its dates; its platform).
- **A circuit is the same page with leagues underneath it.** Its cards are
  its stops, and a row of links over them names the leagues it holds, each
  with how many of the stops are its own. A league that is part of a circuit
  links back the same way ("Circuit: SWT Ultimate 2022"). Both are derived
  from the cached list's entries: the page makes no extra read for them.
- **The tournaments** are the tournament list's own cards
  (`TournamentCardRows` in `TournamentList.tsx`, so a change to the card lands
  here too) in the `.ff-scardrow` scroller, two rows deep, with half a card
  always showing at the edge. **A card opens that tournament's own page.**
- **About** is what the league says about itself, once: its description, then
  its links.

The page it replaced was the other way round: a tournament page framed by its
series, with a strip to switch tournaments (`SeriesChrome`, a route layout, a
`[tid]` child and an `embedded` mode on both tournament views). That is the
idea the owner turned down, and all of it is gone: **a tournament page has no
league view of its own**. To pick another tournament a visitor goes back to the
league page, which is why a tournament carries a **League** row in its
Details panel linking there: a LeagueOS tournament by its own id, a start.gg
or FACEIT one from the league the scraper stored for it (`tournamentLeague`
in lib/external-tournaments.ts; never a circuit, a league held for review,
or a Probable link). Old `…/discovery/<series>/<tid>/`
addresses 308 to the tournament in middleware (`legacySeriesTournamentPath`).

- **Where a league's own words come from**
  ([lib/league.ts](lib/league.ts) `getLeagueRecord`): the platform's record of
  the league, never a tournament's text. A LeagueOS league is its organizer
  account, an `ext_organizers` row (on LeagueOS the organizer IS the league). A stored start.gg or FACEIT league, an inferred series or an
  organizer page has no record: its header is built from its tournaments and
  it has no About. (Its NAME is the scraper's, copied from a record or from
  the words its titles share, never made up: the scraper's README.) A claimed profile's own description comes first. The banner
  falls back to the newest tournament's, as the Series tab's card does.
- **Three views, not seasons** ([lib/league-shared.ts](lib/league-shared.ts)
  `leagueViews`). Over the cards are the tournament list's own pills, All,
  Active and Concluded (owner, 2026-12-25: "3 buttons instead of by year for
  leagues, the same as for tournaments"), on every league, series and
  circuit. A tournament is over by the one reading the Series tab uses
  (`eventConcluded`); everything else is Active, one still to come included.
  The page opens on Active while anything is running and on All for a league
  that is over, works the views out on the server so "now" is read once, and
  does not remember the choice. They replaced a row of school-year pills
  (a season by start date, "2026–27"), which said nothing about what was
  running.
- **Card order** within a view: live, then open for sign-ups soonest first,
  then the rest of what is to come (announced, or sign-ups closed), then finished newest first, then called off. A scraped row still marked
  running whose end date has passed is ordered with what is over.
- **Who runs it is the organizer bubble in the banner**
  ([OrganizerBubble](components/dashboard/tournaments/OrganizerBubble.tsx),
  the one a tournament page has; owner, 2026-12-25: "organizers aren't
  appearing on the league page"). The organizer was only a line in the
  Details panel, linking out to the platform. The bubble links to the
  organizer's page on this site, found through one of the league's own
  tournaments that names the account (`getOrganizerRecord`); the Details
  line is gone (2026-12-26), and a league several accounts run has the
  bubble open the list of them (above, "A league several organizers run"). A
  league that is its own organizer (LeagueOS) and a circuit have none.
- **About does not repeat the banner's social icons.** The share bar already
  shows one icon per platform it knows (`socialLinks`); About lists only the
  links it does not, and is left out when nothing remains.
- **Indexed only while it is a stored league with registration open**
  (decision 2026-12-27). `openLeagues` (lib/tournament-list-shared.ts) is the
  one rule: a league the scraper stored or a LeagueOS league
  (`storedLeagueOf`), with two or more tournaments, at least one of which
  `isRegistrationOpen`. Such a page gets a description built from counts
  (`leagueDescription`), a canonical to its own address and a line in
  `/sitemap/pages.xml`; `profileMetadata` and the sitemap route both call the
  rule. It goes back to noindex when its last registration closes. A group
  inferred from titles, a circuit and an organizer page are always noindex
  (the last two are decisions still to make).
- **Public, and the same for every viewer.** A session adds the
  follow state, the edit rights (`canEdit` is `userId !== null && ownerId ===
  userId`; the profile crosses to the client without `ownerId`) and the cards'
  "?" button. Whether to index the kind that is the platform's own object
  (a LeagueOS league) is undecided, not a limit.

Run `node --test scripts/discovery.test.mjs` for classification, API authorization,
concurrent review and rollback tests. The data audit and manual checklist are in
`docs/dashboard-guide.md#tournament-discovery`. Migration `0023_pale_hex.sql` must
be applied to website-sql before deploying. Production projection coverage was
not verified in this change (Cloudflare account query authorization failed).

Development auth uses host-only cookies (`crossSubDomainCookies.enabled = !isDev`)
because browsers reject `.fault.foundation` cookies on localhost. Auth forms use
POST even before hydration so a premature native submission does not place
credentials in a query string.

A LeagueOS league profile is a league page like any other: its tournaments are
the cards, under the same All, Active and Concluded views. (The season/program → game accordions
`LeagueCompetitions` / `leagueosSections` used to render went long ago;
`leagueosGroup` still scopes a league by provider identity.) Formats and
Club/JV/Varsity tiers are presentation subgroups, not new top-level cards;
provider identity scopes each league. Existing season identities remain
unchanged.
