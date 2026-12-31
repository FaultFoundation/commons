# Dashboard Guide

How the member portal is built and how to extend it without breaking
anything.

## Routes

The portal lives at the top level (it used to sit under `/dashboard`, which
now 308s via `middleware.ts`). `/` stays the public Commons landing page.

| Route                          | Tab         | What                         |
| ------------------------------ | ----------- | ---------------------------- |
| `/home/`                       | Home                | The member's board of pinned bubbles (top-level: sign-in lands here) |
| `/schedule/`                   | Schedule    | All/public + personal match calendar |
| `/tournaments/`                | Tournaments | List of open/live/finished tournaments (public, indexed) |
| `/tournaments/<id>/`           | Tournaments | One tournament, internal or external (public, indexed) |
| `/weekly/`                     | Weekly Roundup | What was uploaded each week, per game, plus what was underway (public, indexed; `#2026-w50` opens one week) |
| `/series/`                     | Experimental › Series | Series & leagues + Discord-sourced tournaments |
| `/t/<id>/`                     | —           | Public branded bracket (signed-out-safe); an internal tournament's canonical URL |
| `/admin/tournaments/`          | Admin       | Create + manage (Challonge-backed) |
| `/teams/`                      | Teams       | Your teams + create          |
| `/teams/<teamId>/`             | Teams       | One team: roster, invites, settings, tournaments. External (`provider:id`) ids render the read-only synced view |
| `/statistics/`                 | Experimental › Statistics | Player Data (Overwatch) + Match Data (cross-provider) tabs |
| `/tournaments/discovery/<id>/` | —           | One series / organization profile — the shell, showing whatever tournament is current (public; noindex unless it is a stored league with registration open) |
| `/tournaments/discovery/<id>/<tid>/` | —     | One of that series' tournaments, inside the shell (public, noindex) |
| `/join/<token>/`               | —           | Invite landing (join a team) |
| `/account/`                    | Account     | Profile / integrations       |
| `/overfault/`                  | Overfault   | League registration checklist (status + next step) |
| `/overfault/academic/`         | Overfault   | Step 1                       |
| `/overfault/code/`             | Overfault   | Code entry (part of step 1)  |
| `/overfault/integrations/`     | Overfault   | Step 2 (Discord + Blizzard)  |
| `/overfault/team/`             | Overfault   | Step 3                       |
| `/verify/academic/`, `/verify/code/` | —     | Academic verification outside Overfault; returns to `?next=` (a sign-up form) |
| `/forms/`                      | Experimental › Sign-Up Forms | Your sign-up forms + New Form |
| `/forms/<id>/`                 | Experimental › Sign-Up Forms | Builder: header card + Questions / Verification / Responses tabs (`?tab=` deep-links one) |
| `/f/<id>/`                     | —           | The public sign-up form (signed-out-safe, like `/join/`) |

Sign-up and sign-in both land on `/home/`. An account is all the portal needs:
nothing pushes a new member through verification, account linking or a team.
Those are **Overfault** (the collegiate league) registration, which a member
opts into from the Overfault tab. The steps used to be the sign-up flow at
`/account/setup/*`; middleware 308s those URLs to `/overfault/*` so bookmarks
and in-flight OAuth popups still land.

Member tabs live under `app/(dashboard)/` (the group does not change URLs).
Its shared `layout.tsx` owns `DashboardShell`, so the sidebar stays mounted
across Home, Schedule, Teams, Settings, Experimental, and Admin navigation.
`loading.tsx` renders the tournament-style `DashboardLoading` skeleton only in
`.ff-dash__content`. The nav and admin surface styling follow the pathname on
the client; default Link prefetching can fetch the loading boundary ahead of
a click. Keep page data and setup prompts below this layout so slow reads
cannot block the sidebar. Pages retain their own session/capability checks —
the layout lets the public portal paths (the tournament pages and `/weekly/`)
through signed out, and it does not re-run on client navigation (see "Public,
indexed and measured routes" below).
Public invite pages keep their standalone shell. Client-side
requests and page changes show one shared bubble between the site header and the
page: the Statistics loader's bar in the breadcrumb's bubble, with no visible
text. Render `<PageLoading label="…" />`
([PageLoading.tsx](../components/PageLoading.tsx)) for as long as something
loads, with a label that tells screen readers what, and don't add an indicator
beside the button that started it. Statistics keeps its loading card. Tournament details keep their more
specific skeleton.

The core ideas:

- **Everything is a bubble.** Tabs have no page titles — each tab is a
  `.ff-bubble-grid` of `Bubble` cards (plus an invisible
  `screen-reader-text` h1 for accessibility). Think CarPlay: each tab is
  its own thing; the Home tab will eventually show condensed widget views
  of the other tabs.
- **The top bubble always stretches.** The first `Bubble` in a
  `.ff-bubble-grid` gets `span="full"`, on every page, always. A tab opens
  on one thing, not on two half things — the first card is what the tab *is*,
  and everything under it is detail. This is a convention, not a CSS
  `:first-child` rule, so a page can still opt out deliberately; if you find
  yourself opting out, the page probably wants a different first card.
- **Two clicks max.** Any action is reachable as: nav tab click → bubble
  control click. If a flow needs more, redesign it.
- **Title Case headers.** Every heading — nav items, bubble titles —
  is authored in Title Case in the JSX ("My Bracket", "Danger Zone").
  Field labels and body copy stay sentence case ("New username").
- **App-scale type.** The dashboard opts out of the marketing site's fluid
  clamp scale. Use the tokens below; never hardcode a font-size in dashboard
  CSS.

### Public, indexed and measured routes

The tournament routes and the Weekly Roundup render for signed-out visitors.
Everything else in the portal is member-only, and only some public pages are
indexed or measured:

| Route | Signed out | Indexed | Google Analytics |
| ----- | ---------- | ------- | ---------------- |
| `/` | yes | yes | yes |
| `/login/`, `/signup/` | yes | no | yes (bare path, never `?next=`) |
| `/t/<id>/` | yes | yes — the internal tournament's canonical URL | yes |
| `/tournaments/` | yes | yes, canonical `/tournaments/` | yes |
| `/tournaments/?game=<slug>`, `?region=<code>` | yes | yes when exactly one filter has something upcoming (self-canonical); a game+region combination, an empty filter, `GLOBAL` or an unknown slug is noindex | yes (bare path — the filter is dropped) |
| `/tournaments/<name>-<game>-<source>_<rest>/` | yes | yes; canonical is itself (external) or `/t/<id>/` (internal); Discord-sourced, test-named, history-only (`listed_only`), missing and draft are noindex. One that can still be signed up for is titled "{Game} – {Tournament} Sign Up, … \| Esports Commons" until registration closes. Cancelled ones and ones that ended with no entrants stay indexable, by decision. The old `/tournaments/startgg%3A…/` form 308s here | yes |
| `/tournaments/discovery/…` | yes | only a stored league of two or more tournaments with registration open (self-canonical, in `/sitemap/pages.xml`); every other series, circuit and organizer page is noindex, but not disallowed | yes |
| `/weekly/` | yes | yes, canonical `/weekly/` (weeks are `#fragments`, one URL) | yes (title "Weekly Roundup"), plus arrivals and every click out of a week |
| `/join/<token>/`, `/consent/<token>/`, `/f/<id>/` | yes | no | **never** |
| Every member tab | no | no | **never** |

- **One definition of "public".** `isPublicPortalPath` (`lib/public-paths.ts`)
  is exactly `/tournaments` or `/tournaments/…`, plus `/weekly/` itself.
  Middleware's cookie gate covers only `/home`, so it never blocks them, and the
  `(dashboard)` layout lets a signed-out request through only when the
  `x-ff-pathname` header middleware sets is one of them. Middleware has to run
  on a public path for that header to exist, and its main matcher skips any path
  containing a dot. Series ids contain dots, hence the extra
  `/tournaments/:path*` matcher entry; a new public area whose URLs can hold a
  dot needs one too (`/weekly/` has none).
- **The layout is a convenience; the page check is the gate.** A shared layout
  is not re-rendered on client navigation, so a visitor who clicks from
  `/tournaments/` to Schedule is stopped only by Schedule's own
  `redirect("/login/")`. Middleware also doesn't run on every path, so a missing
  header reads as "not public". Every member page keeps its own session check —
  the recipe below still starts with one.
- **Signed out, the same page minus the member pieces.** The rail's foot,
  Sign out for a member, is not rendered, and neither the site header nor the
  homepage offers a sign-in: nothing a visitor comes for needs an account
  (Oscar, December 2026). Members sign in at `/login/`. Register becomes **Sign in to register** (only
  while registration is open), Follow becomes **Sign in to follow**; both are
  `SignInLink` (`components/auth/SignInLink.tsx`), an outline link back to the
  current page through `?next=`. Claim, Edit, the "?" correction buttons and the
  "Only followed" filter are not rendered, and follows, registerable teams and the
  list's after-paint refresh (`/api/dashboard/refresh`) are never read. The one
  refresh a visitor does start is an external tournament's own top-up
  (`ExternalTournamentRefresh`): its route takes a same-origin request from
  anyone but a crawler, and the scraper's per-tournament lease and hourly cap
  bound what that can cost (CLAUDE.md, "On-demand top-up refresh").
  Member-derived data (team "Avg SR", a
  claimant's user id) stays off the page. The actions and APIs behind every
  hidden control re-check the session themselves.
- **Every public page carries a breadcrumb.** `Esports Commons › Tournaments ›
  United States › Overwatch › Winter Clash`: the region before the game, and
  no region step when the tournament's data has none. Render
  `<Breadcrumbs items={…} />` (`components/Breadcrumbs.tsx`) above the page's
  first bubble or hero, with a trail from `lib/seo-shared.ts`
  (`tournamentCrumbs`, `listCrumbs`, or `pageCrumbs` for a top-level page), and
  give the same list to `breadcrumbJsonLd` so the structured data matches what
  is shown. The last step is the page itself and is not a link. A new public
  page gets one; a member tab does not (the rail already says where it is).
  Styles are `.ff-crumbs*`, sized by the dashboard tokens. The bar is a thin
  strip (about 25px, the smallest text size), not a bubble-sized row. Its steps
  are bare text with one gap between each word and each arrow, so the arrows
  sit evenly. No step has a box: the steps above the page are the dim text
  colour and the page itself is white. An outline around the current step was
  tried and removed (2026-12-21), along with the per-step padding that made
  the arrows look off-centre.
- **Measured means allowlisted.** `isTrackedPath` (`lib/analytics-shared.ts`)
  lists the measured pages; `lib/analytics-client.ts` sends a page view for
  those only, as the bare path, and sends nothing anywhere else. The `/join/`,
  `/consent/` and `/f/` URLs are credentials or private links in themselves,
  and `?next=` can carry one, so a new public page is measured only when it is
  added to that list — and a tracked page whose `?next=` points at an untracked
  one is not measured.

### Google Analytics

What is measured, and the reasoning behind each rule, is in CLAUDE.md ("Public
tournament pages, indexing and analytics"). This is the working reference: the
events, the link format posts use, and what has to exist in Google's admin.

**Events.** Every event, page views included, carries `entry_channel` and
`entry_source` — where the visit came from (`discord`, `social`, `search`,
`website`, `share`, `email`, `campaign`, `referral`, `direct`).

| Event | Sent when | Parameters |
| ----- | --------- | ---------- |
| `page_view` | A measured page is opened or navigated to | bare path, a fixed title per kind of page |
| `roundup_arrival` | A link to `/weekly/` is followed (not a reload, not a click from inside the site, not the way back from signing in) | `week_id` (`2026-w50`, or `latest`) |
| `tournament_click` | A tournament link in the roundup is followed | `tournament_id`, `tournament_name`, `game`, `organizer`, `platform`, `week_id`, `link_position`, `click_surface` |
| `roundup_more_click` | "+N more" or "See ongoing tournaments" | `week_id`, `game`, `link_kind` (`more` / `ongoing`) |
| `tournament_view` | A tournament page is opened, however it was reached (`/tournaments/<id>/`, a series' tournament, or `/t/<id>/`) | `tournament_id`, `tournament_name`, `game`, `organizer`, `platform` |
| `outbound_click` | A link leaves a tournament page (to a site off the listed ones: once the visitor chooses "I understand" on the warning, not when it opens) | the tournament parameters, `link_kind` (`provider`, `match`, `stream`, `organizer`, `rules`, `social`, `contact`, `other`), `outbound_domain` |
| `share` | A share control is used | `method`, `content_type` (`weekly_roundup` / `tournament`), `item_id`, the tournament parameters on a tournament page |

- **Adding a tracked link.** In a client component, spread
  `onLinkClick(() => trackEvent(...))` onto the `<Link>`: it covers a plain
  click and a middle click, and `trackEvent` does nothing wherever the page
  isn't measured, so callers never check. On a tournament page do nothing at
  all: `TournamentLinkTracker` reports every link inside `.ff-tview` that
  leaves the site. Give a new kind of link a `data-ga-link` from
  `OUTBOUND_KINDS` so it isn't filed under `other`. A tournament page that
  isn't built on `.ff-tview` (the public bracket, `/t/<id>/`) mounts the
  tracker itself and marks its content with `data-ga-scope`.
- **Parameters are names and ids.** Never a URL of this site, an email address
  or anything a visitor typed: nothing strips an event parameter on its way
  out. `outboundLink` exists so that an outbound click reports a domain.
- **No one is identified.** There is no member id, signed-in flag or User-ID,
  by decision; "who clicked" is not something Analytics is asked here.

**Linking to the roundup: short links.** A link names where it was posted, so a
click on it is counted for that place. Posts use a short link, which the site
redirects to the tagged page (`lib/short-links.ts`; the reasoning is in
CLAUDE.md):

```
https://commons.fault.foundation/go/<where>            the roundup, newest week (a bio link: set once)
https://commons.fault.foundation/go/<where>/<week>     that week, e.g. /go/x/2026-w50
https://commons.fault.foundation/go/<where>/<label>    the roundup, labelled, e.g. /go/ig/bio
https://commons.fault.foundation/go/<where>/t/<tournament>   a tournament page
```

| Posted on | `<where>` | Counted as (`utm_source` / `utm_medium`) |
| --------- | --------- | ---------------------------------------- |
| Discord (any server or DM) | `dc` | `discord` / `social` |
| X | `x` | `x` / `social` |
| Bluesky | `bsky` | `bluesky` / `social` |
| Facebook | `fb` | `facebook` / `social` |
| LinkedIn | `li` | `linkedin` / `social` |
| Instagram | `ig` | `instagram` / `social` |
| An email or newsletter | `email` | `newsletter` / `email` |
| The page's own Share button (built by `weeklyShareUrl`) | `share` | `share` / `referral` |

The full name works as well as the code (`/go/instagram`), so do `yt`, `tt`,
`threads`, `reddit` and `twitch`, and a place with no code is still counted,
under the name as typed. Nothing is edited each week: the link is worked out
from its path. `<tournament>` is the last part of the tournament page's
address, with or without the name in front (`startgg_956899_g44087`). A short
link cannot 404: a typo in the week lands on the roundup.

The long form still works and is what a short link redirects to
(`/weekly/?utm_source=<source>&utm_medium=social&utm_campaign=weekly-roundup&utm_content=<week>#<week>`,
lowercase, the query before the fragment). Either way the tags are taken out
of the address bar once the page has read them.

`<week>` is the week's id, the one in its share link (`2026-w50`). Discord is
the one that cannot be skipped: a click from Discord carries no referrer, so an
untagged link is indistinguishable from a typed address. Links from Google
search and from fault.foundation are left untagged; the referrer names them. A
value is read only as a short slug (letters, digits, `.`, `_`, `-`), so a typo
with a space in it reads as no tag at all.

**In Google's admin** (none of this is in the repo):

- Each parameter above is visible in reports only once it is registered as an
  event-scoped custom dimension (Admin → Custom definitions), and only from
  that day on: `entry_channel`, `entry_source`, `week_id`, `tournament_name`,
  `organizer`, `game`, `link_kind`, then `tournament_id`, `platform`,
  `outbound_domain`, `click_surface`, `method`. `link_position` is a custom
  metric if it is wanted at all.
- The Foundation has one Analytics property with two web data streams. The
  Commons reports to its own (`GA_MEASUREMENT_ID`, `G-30LNQEGVTY`) and is
  blocked from sending anything to the marketing site's (`G-Z2WXL1G9FP`,
  `GA_BLOCKED_DESTINATION_IDS`). Custom dimensions belong to the property, so
  registering them once covers both.
- The marketing site's own Google tag delivers to both streams, so each of its
  page views is counted twice in the property until the Commons' stream is
  removed from that tag (Admin → Data streams → the marketing site's stream →
  Configure tag settings → Admin → Manage Google tag → Destinations). Until
  then, read the Commons by its stream or hostname. The Commons' own events
  are sent by the Commons only.
- The site's privacy rules do not depend on the stream's Enhanced measurement
  setting: the sender drops whatever the tag raises by itself.

**Checking a change.** `node --test scripts/analytics.test.mjs` covers the
rules and the sender against a fake tag. `node scripts/ga-check.mjs` (with
`npm run dev` running; needs Chrome) loads the real tag under the production
hostname, intercepts every request to Google before it leaves, and fails if
anything but our own events, for public pages, would have been sent, or if a
private URL or the blocked data stream appears in any of them. Run it after any change to
`lib/analytics-client.ts`: the sender relies on how the tag behaves, and the
script is what notices if that changes.

## Type scale

Defined on `.ff-dash` in `styles/theme.css`, so everything the shell
renders (tabs, register flow, dialogs) inherits them. Sizes below are at
Cozy; the whole scale is multiplied by `--ff-text-scale`, which the density
preset sets (see below):

| Token               | Size at Cozy  | Use for                              |
| ------------------- | ------------- | ------------------------------------ |
| `--ff-dash-text-xs` | 0.75rem / 12px | Locked notes, fine print            |
| `--ff-dash-text-sm` | 0.8125rem / 13px | Row labels, hints, setup strip, meta |
| `--ff-dash-text-md` | 0.9375rem / 15px | Body, values, inputs, buttons (the `.ff-dash` base) |
| `--ff-dash-text-lg` | 1.0625rem / 17px | Bubble titles                       |
| `--ff-dash-text-xl` | 1.375rem / 22px | Register step titles, empty states  |

The *ratios* are fixed — one multiplier moves the whole scale, so the tiers
can never drift apart. Need a new size? Don't. Pick the nearest token; only
extend the scale if a whole new tier of hierarchy appears, and document it
here.

## Density (spacing) scale

Same idea, same place: spacing *inside* a bubble is a token on `.ff-dash`, so
a member can pick how tightly the portal packs. **Never hardcode a padding or
gap inside a bubble** — use one of these, exactly as with the type scale.

| Token                    | Compact | Cozy (default)     | Comfortable        |
| ------------------------ | ------- | ------------------ | ------------------ |
| `--ff-text-scale`        | 0.92    | 1                  | 1.06               |
| `--ff-dash-leading`      | 1.4     | 1.5                | 1.55               |
| `--ff-bubble-pad`        | 10–12   | `clamp(16,2vw,20)` | `clamp(22,2.8vw,28)` |
| `--ff-bubble-head-gap`   | 5px     | 12px               | 17px               |
| `--ff-bubble-body-gap`   | 3px     | 8px                | 12px               |
| `--ff-row-pad-y/-x`      | 4 / 8   | 9 / 13             | 13 / 16            |
| `--ff-row-editor-gap`    | 5px     | 9px                | 12px               |
| `--ff-tile-pad`          | 8px     | 13px               | 16px               |
| `--ff-field-gap`         | 0.4em   | 0.65em             | 0.95em             |
| `--ff-reg-pad`           | 12–16   | `clamp(20,3vw,26)` | `clamp(26,3.6vw,34)` |
| `--ff-avatar-sm/md/lg`   | 22/32/42 | 28/40/56          | 32/44/60           |

What each token controls: `--ff-bubble-pad` the card's own padding,
`--ff-bubble-head-gap` header → body, `--ff-bubble-body-gap` row → row (and
disclosure bodies), `--ff-row-pad-*` `.ff-row` and `.ff-disclosure__summary`,
`--ff-tile-pad` `.ff-integration` and `.ff-actions__panel`, `--ff-field-gap`
`.ff-auth__field` **inside the dash only**, `--ff-reg-pad` the setup cards.

**Why the steps are this wide.** The first version moved every token by 2px
per preset and left type alone. Measured, that was a 6% page-height difference
between Compact and Cozy — the two were indistinguishable in use. Type is most
of a row's height, and a fixed-size avatar sets a floor under it, so a preset
has to move the card edges, the head→body gap, the type scale, the leading
*and* the avatars together. It now measures ~734 / 950 / 1122px for the same
Account page. If you retune, re-measure rather than eyeballing the CSS.

The gap *between* bubbles (`.ff-bubble-grid { gap: 20px }`) is deliberately
**not** a density token — that rhythm is fixed.

Three presets, selected by `data-density` on the `.ff-dash` element:
`compact`, `cozy` (the `.ff-dash` base — no override block, so an absent or
unknown value lands here), and `comfortable`.

`.ff-auth__field` is shared with the public login/signup pages, so only the
`.ff-dash`-scoped override follows the density — never touch the base rule.

### Where the preference lives

`profiles.density` in D1 is the source of truth; the `ff-density` cookie caches
it so `DashboardShell` doesn't query on every render. `lib/density.ts` holds
the names, labels, and `asDensity()` normalizer, shared by both sides.

- **Read** — `DashboardShell` checks the cookie, and only on a miss resolves
  the session and reads the profile. It stamps `data-density` on `.ff-dash`
  and renders `DensityCookie`, a client no-op that writes the cookie (a server
  component may not).
- **Write** — `setDensity` in `app/account/actions.ts` updates the row *and*
  the cookie (a server action is the one server context allowed to set one),
  so the cache can't lag. `DensityRow` flips the attribute locally first for an
  instant preview.
- Deliberately not on `<html>`: the root layout is shared with the public
  marketing pages, and reading `cookies()` there would make them all dynamic.

## Remembered view state

Which tab, view, filter set or page a member last had open is restored when they
come back. One mechanism for all of it: `usePersistentState(key, fallback,
revive)` in `lib/view-state.ts` — a client-only hook (`"use client"`) that stores
JSON under an `ff-view:` prefix in `localStorage`, capped at 60 keys (oldest
evicted first) and wrapped so a blocked store simply means "no memory".

### Cookie or localStorage?

| The server renders from it | The browser applies it |
| --- | --- |
| Cookie (`ff-density`, `ff-tournaments-layout`) | `usePersistentState` |
| Changes the markup on first paint | Only changes which already-sent data is shown |

That is the whole rule. The tournament card/table layout stays a cookie because
the server has to know it before first paint. The list's view, filters, games,
page and page size — and every tab below — are applied client-side over data the
browser holds (for the tournaments page, the list it fetches after opening; see
"The list" under Tournaments), so putting them in a cookie would tax *every*
request to the Worker (assets, poll routes, auth) forever, for state it never
reads. The
per-tournament tab keys are unbounded on top of that.

The cost is one frame, on a page load only: the render that hydrates the
server's HTML has to reproduce it, so there a stored value lands in an effect
right after hydration. A component mounted in the browser (a click on a rail
tab) reads its stored value in its first render, so coming back to a tab never
shows the fallback first. Pass the same `fallback` the server rendered with,
and never persist anything the page's *content* depends on — only which slice
of it is shown.

### Using it

```tsx
const [tab, setTab] = usePersistentState<TabId>(
  id ? `tournament-tab:${id}` : null,   // null key = don't persist
  "overview",                            // what the server rendered
  (stored) =>                            // undefined = keep the fallback
    typeof stored === "string" && tabs.some((t) => t.id === stored)
      ? (stored as TabId)
      : undefined,
);
```

- **`revive` is not optional thinking.** Stored state can be stale (a shape from
  a previous release) or hand-edited. Check it against what this surface
  actually offers now; `undefined` keeps the fallback. Discovery filters go
  through `asDiscoveryFilters` in `lib/discovery-shared.ts`.
- **Persist an identity, never an index.** `StageTabs`, `ExternalBracket` and
  `TournamentChrome` store a tab's key/id: a re-scrape can add, drop or reorder
  stages and pools, and a stored index would then select a *different* bracket
  than the member left open.
- **An explicit URL wins.** `?tab=` (tournament view) and `?tab=`/`?team=`
  (`/statistics`) are applied in an effect declared *after* the hook, so the link
  overrides the memory — and becomes the new memory.
- **Gate expensive work on the third element.** `usePersistentState` also
  returns whether the restore has happened. The fallback's first frame is a real
  render, so anything costly the restored value decides — a fetch, a poll —
  should wait for it. `StatisticsView` does exactly this: its fallback tab is
  Player Data, and firing the multi-second OverFast read there would waste a
  round trip for every member whose remembered tab is Match Data.
- **Group related state.** `TournamentList` persists one `ListState` object
  rather than six values, so restoring is a single atomic change and "a filter
  changed → back to page 1" can live in the setters (`refine` resets the page,
  `patch` doesn't) instead of an effect that would race the restore.

### Where each key lives

| Key | Surface |
| --- | --- |
| `tournaments:list` | The tournaments list head bar: view, filters, games, page, page size, the ongoing-tournaments disclosure. **Universal** — shared with the pinned Home tile *and* the Series & Leagues row, so a filter set on any of them applies to the others. On `/tournaments/` a `?game=`/`?region=` in the URL overrides the remembered games/region on arrival (and becomes the memory), and the list keeps those two parameters in step with the filters — see CLAUDE.md "Remembered view state". |
| `series:open` | Whether the Series & Leagues row is expanded (its fold toggle). Only the fold is series-specific; its filters ride `tournaments:list`. |
| `tournament-tab:<id>` | Overview / Bracket / Standings / Rules on a tournament. |
| `form-tab:<formId>` | Questions / Verification / Responses in the sign-up form builder. A `?tab=` link (the list's Responses button, the public form's owner bar) wins and becomes the remembered tab. |
| `tournament-stage:<id>` | The Bracket tab's stage/pool strip (`StageTabs`). |
| `bracket-tab:<id>:<stage>` | `ExternalBracket`'s phase/pool sub-bracket tabs. |
| `statistics:tab` | Player Data / Match Data / Team Data. |

## Button and control standard

Appearance communicates **semantics**, not visual variety. Use these existing
classes directly in server or client components:

| Look | Class | Use for |
| --- | --- | --- |
| Blue filled | `ff-btn` | The one primary command or commit in a context: Save, Create, Send, Confirm. Blue hover stays blue; it must not turn yellow. |
| White outline | `ff-btn ff-btn--outline` | Secondary, navigation, reveal, dismiss, copy, and non-mutating commands: Back, Cancel, Edit, Manage, Open. |
| Yellow selected | `aria-pressed="true"` / `aria-current="page"` on segmented controls or tabs | Current view/mode only. Yellow is state, never a submit button or hover color. |
| Red filled | `ff-btn ff-btn--danger` | The final destructive confirmation only, never the button that merely opens a confirmation dialog. |
| Provider brand | `ff-oauth--<provider>` | OAuth/connect buttons only, where provider guidelines override the application palette. |

Binary settings use `Switch`: neutral when off and blue when on. View choices
use `.ff-segment`/`.ff-segment__btn` or dedicated tabs, never a row of command
buttons. A control that becomes actionable may stay outline-and-disabled until
valid, then become blue. `ff-btn--soft` no longer exists; do not reintroduce a
second secondary treatment.

```tsx
<button className="ff-btn">Save</button>
<button className="ff-btn ff-btn--outline">Cancel</button>
<button className="ff-btn ff-btn--danger">Delete</button>
<div className="ff-segment" role="group" aria-label="View">
  <button className="ff-segment__btn" aria-pressed={view === "all"}>All</button>
</div>
```

For destructive work, the button that **opens** `ConfirmDialog` is outline;
only the dialog's final confirm sets `danger`. Primary hover remains blue.
Yellow is produced by `aria-pressed="true"` / `aria-current="page"`, not by a
command class.

### Schedule calendar

The first Schedule bubble is a month grid with **All Matches / Your Matches**
in its header. All Matches reads the public `cen-sql.ext_matches` projection;
Your Matches reads the member's lazily synced `website-sql.external_matches`
plus Commons tournament entries. Provider rows without an exact time belong in
Date TBD. Until the match projection has been populated by a schema-v4 scraper
run and imported, All Matches intentionally falls back to external tournament
start windows so the calendar degrades rather than disappearing. A chip for a
single All Matches entry opens that tournament's own page on the Commons; in
the day popup the tournament's name does, and each row opens the provider's
page.

## The template components

All in `components/dashboard/bubbles/`. `Bubble` and `BubbleRow` are
*shared* components (no `"use client"`, no server-only imports) so both
server pages and client editors can use them.

### `Bubble` — the universal card

```tsx
import { Bubble } from "@/components/dashboard/bubbles/Bubble";

<Bubble title="Player Stats (WIP)" variant="wip">
  <div className="ff-bubble__wip">Record · Maps Played — Coming Soon</div>
</Bubble>

<Bubble title="Danger Zone" variant="danger" span="full">…</Bubble>
```

- `title` — Title Case, rendered as an `h2`. Always required, even with
  `titleHidden`.
- `titleHidden` — keeps the `h2` for assistive tech but takes it out of the
  layout, and drops the header row entirely when there is nothing else in it.
  For the one case where the bubble's BODY already carries the same heading as
  its own section head: `TournamentsPanel` passes it because the list renders
  "Tournaments · N matching tournaments" above the grid. Not a way to ship an
  unlabelled card — if the body has no heading of its own, don't reach for it.
- `variant` — `"default"` | `"danger"` (red border/title) | `"wip"`
  (dimmed title; pair with a `.ff-bubble__wip` placeholder body).
- `span="full"` — spans the whole grid row. **Required on every page's first
  bubble** (see the rule above); also used for Danger Zone-style footers.
- `media` — leading visual beside the title, for identity (a team logo). It
  belongs next to the name, not out in `actions` with the badges.
- `actions` — optional right side of the header (a badge or small button).

### `BubbleRow` — label / value / action rows

The universal shape for settings-style content:

```tsx
import { BubbleRow } from "@/components/dashboard/bubbles/BubbleRow";

<BubbleRow label="School" value={profile.schoolName} locked />
<BubbleRow
  label="Battle.net"
  value="Not connected"
  note="Coming Soon"
  action={<button className="ff-btn ff-btn--sm" disabled>Connect</button>}
/>
```

- `locked` — lock icon, muted background, and a default note
  ("Locked — contact support to change").
- `note` — fine print under the value.
- `media` — leading visual (an `Avatar`, an icon) left of the label/value
  stack. The row grows a third grid column via `:has()`, so adding one is a
  pure JSX change.
- `action` — right-aligned control. Use `ff-btn--sm` inside rows, and follow
  the button convention below.
- `children` — an expanded editor area rendered full-width under the row.
  **Pass `undefined`, not an always-truthy fragment**, when there is nothing
  to show: the editor draws a top margin and a dashed rule for any truthy
  value, and `<>{null}{null}</>` is truthy.
- `field` — an editable control *instead of* the static value, which also
  re-lays the row out (label across the top, control beside its button). A
  block container rather than the value's `<span>`, because a `<form>` may not
  live inside phrasing content. See `FieldRow`.

### `FieldRow` — the always-editable row (client)

`components/dashboard/bubbles/FieldRow.tsx`. The portal's standard
single-value editor: a text field prefilled with what's stored, plus a Save
Changes button that stays disabled until the value actually differs.

```tsx
<FieldRow
  label="Username"
  value={initialName}          // "" when unset — never a placeholder em-dash
  placeholder="Your display name"
  maxLength={80}
  onSave={async (next) => { … }}   // error message, or null on success
/>
```

- `value` is what's stored. **Never pass `?? "—"`** — the field shows it
  verbatim, so a placeholder becomes real text the member has to delete.
  Use `?? ""` with a `placeholder`, and `required={false}` if it may be blank.
- `status` / `statusLabel` — a check or warning glyph inside the field's right
  edge. The label is the accessible text; the colour is never the only signal.
- `locked` / `lockTitle` — disabled input plus a lock glyph beside any
  `status`, for support-only values. The row keeps the **ordinary** field
  background, and the reason lives on the lock's hover rather than in a note
  under the field: several locked rows each repeating "contact support" was
  most of the card's height and none of its meaning.
- **Never pass `autoComplete` unless the field really is a credential.** It
  defaults to `"off"`, and the input also carries the password managers'
  opt-out attributes (`data-1p-ignore`, `data-lpignore`, `data-bwignore`,
  `data-form-type`). An `autoComplete="email"` here is enough to make a manager
  read the row as a sign-in form and offer to fill a login — on a page the
  member is already signed in to.
- `savedNote` — shown after a successful save until the field is edited again,
  for saves whose result isn't visible in the field (an email change lands in
  an inbox, not in the row).
- The `<form>` sits in the field slot and its submit button in the action
  slot, joined by `form={id}` — they're in different grid columns, so one
  can't wrap the other. Enter in the field submits that row alone.

This replaced an `InlineEditRow` that hid each value behind an Edit button.
Multi-field editors (`PasswordRow`, `TwoFactorRows`) are still written bespoke
on top of `BubbleRow`.

### `ConfirmDialog` — destructive confirmations (client)

Native `<dialog>`-based modal (`components/dashboard/bubbles/ConfirmDialog.tsx`).
The parent owns all state, including any input passed as children; Enter
confirms, Esc/Cancel closes. Use `danger` for red confirm buttons. See
`DeleteAccount.tsx` for the full pattern.

`AdminUnlockDialog` is the other modal in the portal. It is built on the same
native `<dialog>` shell but deliberately **not** on `ConfirmDialog`: there is no
Cancel/Confirm pair, the body is a form that owns its own submit and its own
"email me a code instead" links. When a modal's body needs to drive the action
row, copy the `<dialog>` shell rather than bending `ConfirmDialog` around it.

Note that a modal in the top layer still inherits CSS custom properties from its
DOM ancestors, so `--ff-dash-*` tokens resolve normally inside a dialog rendered
within `.ff-dash`. Top layer changes painting and stacking, not inheritance.

### `Disclosure` — collapsible row

`components/dashboard/bubbles/Disclosure.tsx`. Same shell as `BubbleRow`,
but the body expands on click. Native `<details>`, so no client directive
and it works without JS. The **progressive-disclosure** tool: keep a bubble to
the common case and tuck detailed knobs behind it (e.g. the tournament Game
Info bubble shows Format + a verification `Switch`, with best-of / swiss / third-
place inside an "Advanced" `Disclosure`). Prefer this and popups over a long
flat list of rows.

### `Switch` — on/off toggle (client)

`components/dashboard/bubbles/Switch.tsx`. A `role="switch"` toggle for booleans,
dropped into a `BubbleRow`'s `action` slot — the standard replacement for a
"Turn on / Turn off" button. The row carries the visible label; pass it as the
Switch's `label` for the accessible name. Accent when on.

```tsx
<BubbleRow label="Third-Place Match" note="Adds a 3rd/4th-place match."
  action={<Switch checked={on} onChange={(v) => apply({ thirdPlaceMatch: v })}
    label="Third-place match" />} />
```

### `InfoTip` — the hover/focus ⓘ (client)

`components/dashboard/bubbles/InfoTip.tsx`. For rows that should read as a
name and a control, with the explanation one hover away instead of a line of
fine print under every row (the sign-up form builder's requirement rows). The
trigger is a real button and the tip shows on `:focus-within` as well as hover,
so keyboard and touch users get it; the tip is the button's
`aria-describedby`. Don't nest it inside a `<label>` — a button there is a
second labelable element — so a field heading with a tip uses
`<label htmlFor>` beside it (see `RequirementSettings`).

### `useReorderableGrid` + `DragGrip` — draggable tiles

`components/dashboard/bubbles/useReorderableGrid.ts` + `DragGrip.tsx`, plus the
`Bubble` `dragHandle` slot. The reusable "drag a tile to reorder" template for
any `.ff-bubble-grid`: spread `bubbleProps(i)` onto each `Bubble` and pass
`<DragGrip {...handleProps(i)} />` as its `dragHandle`. A drag starts **only**
from the grip (bottom-right), so links/buttons on the card still work; keyboard
users reorder with the section's own up/down buttons. Adopt it per section (plus
a server reorder action); dropping the `dragHandle` hides the affordance.
Currently used by the Teams grid (`TeamCardGrid`).

### `Avatar` + `AvatarUploadRow` — pictures and logos

`components/dashboard/Avatar.tsx` renders a member's picture or a team's logo,
falling back to initials. **People are circles, teams are rounded squares**
(`shape="team"`) — the same distinction the cropper frames, so the upload
preview matches every place the image lands. Sizes are `sm` (roster rows),
`md` (cards, headers), `lg` (the upload row).

`AvatarUploadRow` is the picture row plus the crop popup, shared by the Account
tab and a team's settings. Cropping is `react-avatar-editor` (MIT, zero deps)
inside the existing `ConfirmDialog`, so Esc/focus-trapping come free; the
export is one `getImageScaledToCanvas().toBlob(…, "image/webp")` call, with no
hand-written crop math.

**Storage** is the `AVATARS` R2 bucket via `lib/avatars.ts`. Three rules matter:

- **Keys are content-addressed** — `user|team/<ownerId>/<sha256-16>.webp`. That
  is what lets `/api/avatars/*` serve `immutable`, but it also means a
  re-uploaded *identical* crop returns the key you already have. **Never delete
  the previous object without checking it differs from the new one**, or you
  delete the live image out from under the row. Both call sites guard this.
- **Bytes are sniffed, never trusted.** `sniffImageType` allows only PNG, JPEG
  and WebP magic numbers. **SVG is rejected outright** — these are served from
  our own origin, so an inline-script SVG would be stored XSS.
- **`user.image` is written by the *client*** (`authClient.updateUser`), not by
  the server action. Better Auth only invalidates its cached session on a
  client `/update-user` call, so a server-side write leaves the header avatar
  stale until the next full page load. The action does the R2 write and returns
  the URL; `AvatarRow` moves the pointer and only then discards the old object.

Team logos have no such constraint — `setTeamLogo` owns the object and the row
together, gated on `editSettings` like every other team setting.

### `SetupShell` — the Overfault step rail

`components/dashboard/setup/SetupShell.tsx`. Draws the numbered step rail
above an Overfault step page; the portal shell itself comes from the
`(dashboard)` layout like every other tab. Takes `step: 1 | 2 | 3`; the
code-entry page passes `1` because it belongs to step 1. Ticks come from
`getSetupProgress`, the same read the `/overfault/` checklist uses.

There is no site-wide "action required" banner or auto-opening Getting Started
popup any more. Both pushed every member toward verification and account
linking, which is now opt-in league registration. The
Overfault tab (under Experimental, no longer yellow-outlined) is the standing pointer instead (see "Rail groups" below).

## Recipe: add a new tab

1. Create `app/(dashboard)/<tab>/page.tsx` from this skeleton:

   ```tsx
   import type { Metadata } from "next";
   import { redirect } from "next/navigation";

   import { Bubble } from "@/components/dashboard/bubbles/Bubble";
   import { getSessionCached } from "@/lib/session";

   // Session-gated: always rendered per request.
   export const dynamic = "force-dynamic";

   export const metadata: Metadata = { title: "My Tab", robots: { index: false } };

   export default async function MyTabPage() {
     const session = await getSessionCached();
     if (!session) redirect("/login/");

     return (
       <>
         <h1 className="screen-reader-text">My Tab</h1>
         <div className="ff-bubble-grid">
           {/* The first bubble always spans the grid. */}
           <Bubble title="First Bubble" span="full">…</Bubble>
         </div>
       </>
     );
   }
   ```

2. In `components/dashboard/DashboardShell.tsx`, add the key to
   `DashboardNavKey`, and give the nav item an `href` in `PORTAL_NAV`
   (`lib/nav-shared.ts`; items without an `href` render dimmed as "Coming
   soon"). That one list is the rail and the phone menu, so the tab appears in
   both. A top-level tab also wants an icon in `MENU_ICONS`
   (`components/MainNav.tsx`) for its row in the phone menu.

That's it — the strip, sidebar, and responsive behavior come from the
shared layout, including the content-only loading skeleton. Do not wrap the
page in another `DashboardShell`.

### Rail groups (a tab with sub-tabs)

A `PORTAL_NAV` entry with `children` and **no** `href` is a group: clicking it
expands a dropdown of its sub-tabs beneath its own row, in place, with every
sibling tab still on screen. The sub-tabs are ordinary rail links — same
surface, size, weight and colour as every other tab — set apart only by an
indent; the tray itself is transparent, so it is whatever colour the rail
around it is. There are two:

| Group          | Sub-tabs                | Why it's a group |
| -------------- | ----------------------- | ---------------- |
| `experimental` | Home, Teams, Overfault, Series, Statistics, Scouting, Sign-Up Forms | Surfaces still being shaped, kept out of the finished tabs |
| `admin`        | Support, Verification, Teams, Tournaments, Staff | Staff-only; the group is absent entirely for a member with no capability |

A page inside a group passes **both** halves of the active state —
`active="<group key>" activeChild="<child key>"` — which is what lands the
member with the group already expanded and the sub-tab marked current. Forget
`activeChild` and the page renders fine but the rail looks like nothing is
selected.

**A group is a plain UI shape, not a permission boundary.** Only the Admin group
prompts for a two-factor unlock before it expands, and `DashboardNav` keys that
on `item.key === "admin"` rather than on "has children" — so adding a group
never accidentally puts a lock in front of it, and never accidentally leaves one
off. The real boundary is `AdminGate` plus `requireAdminUnlock` in every
privileged action; the rail's `adminLocked` flag is UX only.

The routes are independent of the grouping: moving a page under a group changes
where the rail offers it and nothing else. `/home/` is still where sign-in
lands, and every existing link and `callbackURL` keeps working.

### The outlined tab (`tone: "brand"`)

A plain `PORTAL_NAV` link can carry `tone: "brand"`, which renders
`.ff-dash__link--brand`: accent-yellow text inside a 1.5px accent outline, the
header's **Commons** pill (`.ff-btn--brand`) carried into the rail. Only
**Overfault** uses it. Sign-up no longer walks anyone through league
registration, so the tab has to be findable on its own.

This is the one exception to "yellow is state" in the button standard, and it is
kept narrow. The outline is an identity mark for one destination. Hover and
current still use the ordinary rail surfaces, and the text simply stays yellow
through both. Don't give it to a second tab: two outlined items stop pointing at
anything.

### On a phone (767.98px and below)

One UI: a phone gets phone styles on the same components, never a second set
of screens. Laptop and tablet are untouched by all of it. The styles are one
section at the end of `styles/theme.css` ("Phone layout"), last in the file so
they win without raising specificity. Slightly raised bubbles stay the root of
the design: the header bar, the menu, each tournament tile and the search bar
are each one.

- **The header bar is the navigation.** Logo, the page's name with a yellow
  chevron and, once signed in, the avatar. The name is the menu button (`pageNameFor`,
  `lib/nav-shared.ts`); yellow is what says it opens. The avatar opens
  the account dropdown (Dashboard, Settings, Sign out); signed out there is
  nothing in its place. There is no hamburger on a
  phone: until December 2026 there were two, the header's and the rail's
  "Menu", one above the other.
- **The menu is one bubble under the bar**, in `components/MainNav.tsx`
  (`PhoneMenu`), mounted only while open: the top-level tabs, Admin for staff,
  each group as a labelled grid (Experimental), the marketing site's links,
  then Join Discord and Donate. It is in the site header, so every page has
  it, portal or not.
- **The rail is not shown**, and is still mounted. `DashboardNav` inside it
  owns the admin two-factor dialog, so the rail is taken out of sight
  (zero-size, `visibility: hidden`) instead of out of the tree, and the dialog
  resets its own visibility. A native `<dialog>` opens in the top layer, where
  an ancestor's size and clipping don't reach it. `display: none` would hide it.
- **Admin reaches the menu through `lib/phone-menu.ts`.** The header knows
  nothing about the viewer; the shell resolves the Admin group and its lock
  on the server and hands them to the rail, which publishes them (with a way
  to open its dialog) for the menu to read. A locked Admin row closes the menu
  and opens the two-factor prompt, as the rail does. Like `adminLocked`, this
  decides what is offered, never what is allowed.
- **The floating Donate pill is hidden** (it would sit on the search bar) and
  the menu's Donate opens the same GiveButter overlay (`openDonate`,
  `components/DonateButton.tsx`, which clicks the widget's real inner button).
- **CSS for layout, `usePhone()` for content.** Anything that is only laid out
  differently belongs in the phone block, which applies before any script
  runs. `usePhone()` (`lib/use-phone.ts`) is for what a phone shows
  *differently*: other words, another order. It is false on the server and for
  the hydrating render, so the server's HTML is always the wide layout and
  never mismatches; a control with two forms (the status pills and their
  dropdown) keeps both in the markup and lets the stylesheet pick.

**The Tournaments page's list** (`.ff-tlist--page`, only the page that owns its
URL; the pinned Home tile keeps its bubble and head bar):

- No bubble around the list: the tiles are the bubbles, straight on the page.
- The head row is the day the first tiles start on ("Today, December 21"),
  with "388 of 7,571 tournaments" under it in regular weight: the tournaments
  matching the view and filters, of everything in the catalog
  (`ListView.catalog`). All / Active / Concluded fold into one dropdown beside
  it, with their counts (`ViewPills menu`).
- Tiles are two across: banner, name (two lines), "time · game", then where
  it is ("Akron, OH"), when there is a place. Later
  days get their own heading across both columns. The date, entrants, marks
  and "?" are left to the tournament's page; "Cancelled" stays on the tile.
  A member's compact-table choice is not applied on a phone.
- **No featured card, and the hero is not merely hidden.** `deriveListView`
  takes `hero: false`, which leaves that tournament in the list at its own
  place. Hiding the card would have removed it: the top result of every search
  is the hero, so a search with one match would have shown nothing.
- **The search bar is fixed to the bottom of the screen**, in the site's dark
  navy like the search field at every other width: the search field is
  the pill, the Filter button is laid over its right end, and Filter opens the
  existing popover as a panel under the header. No new markup for the bar.

## Recipe: add a new bubble to a tab

1. Do all reads in the tab's server page (session, drizzle queries) and
   pass plain serializable data down. **Never pass functions across the
   server → client boundary.**
2. Static content: compose `Bubble` + `BubbleRow` right in the page.
3. Interactive content: add a `"use client"` component under
   `components/dashboard/<tab>/`, build it on `BubbleRow` /
   `FieldRow` / `ConfirmDialog`, call Better Auth via
   `authClient` (or a server action for domain logic), and make sure the
   server tree re-renders — **once**. A server action that calls
   `revalidatePath()` already returns the re-rendered page in its own
   response, so the client must *not* follow it with `router.refresh()`: that
   renders the whole page a second time and doubles the mutation's round
   trips (the sign-up form builder's toggles took two full Worker renders each
   until this was removed). `router.refresh()` is for an `authClient` call, or
   an action path that returns without revalidating (a refused submit whose
   live re-check may have changed what the page shows).
4. Keep the bubble self-contained: it must not care where in the grid it
   lives. That's what lets the Home board mount it (below) — the board hands a
   bubble its span, so a bubble that hardcodes its own placement can't be
   pinned.
5. If the bubble should be pinnable to Home, make it a **panel**: have it render
   its own `Bubble` and accept a `chrome` prop, then register it. See "The Home
   board" below for the contract and the checklist.

## The Home board (pinnable bubbles)

`/home/` is not a fixed page — it's a **board of the portal's own bubbles**, and
the member decides which ones are on it and in what order. A widget is **not** a
condensed re-implementation of a tab's card: it *is* that card, the same
component the tab mounts. That's the whole point of the panel contract below.

### The row rhythm

The board alternates a **full-width row** with a **two-column row**, repeating:

```
Row 1   [ ─────────── one full-width bubble ─────────── ]
Row 2   [ half bubble ] [ half bubble ]
Row 3   [ ─────────── one full-width bubble ─────────── ]
Row 4   [ half bubble ] [ half bubble ]
```

`isFullWidthAt(index, total)` in `lib/home-shared.ts` owns it: position `i` is
full when `i % 3 === 0`. **Position decides width, not the panel** — a member
dragging a tile up is also choosing to give it the full row. The one exception
is a trailing tile that would sit alone in a two-column row; it stretches
instead, so the board never ends on a half-empty row.

Because the rhythm is positional, order the default layout so genuinely *wide*
bubbles (the calendar, the tournament list) land on full-width indices — see
`DEFAULT_HOME_LAYOUT`.

### The panel contract — what makes a bubble pinnable

A **panel** is a bubble that renders its own `Bubble` (title, actions, body) and
accepts a `chrome` prop of the host's bubble-level props
(`components/dashboard/bubbles/PanelChrome.tsx`):

```tsx
// on its own tab — no chrome, the panel's own span/actions apply
<ResultsPanel past={past} anyConnected={anyConnected} />

// on the Home board — the board supplies span (from the rhythm), the drag
// grip and the reorder buttons
<ResultsPanel past={past} anyConnected={anyConnected} chrome={chrome} />
```

`mergeChrome(chrome, own)` merges the two: the host's `actions` render *before*
the panel's own (so a panel's controls stay rightmost), classNames concatenate,
and `span` is **overridden** by the host whenever chrome is present — on a tab
the panel's preference wins, on Home the rhythm decides.

Existing panels: `AccountPanels.tsx` (Profile / Security / Display /
Integrations), `ScheduleView.tsx` (`CalendarPanel`, `ResultsPanel`),
`TournamentsPanel`, `TeamsPanel`, `StatisticsPanels.tsx` (`OverwatchPanel`), and
`MatchPanel` (which takes `chrome` directly).

- **The registry is the single source of truth.** `lib/home-shared.ts`
  (`HOME_WIDGETS`, `DEFAULT_HOME_LAYOUT`, `asHomeLayout`) lists every bubble a
  member can pin, each with the `group` that sections the Customize popup and
  the `sources` it needs. `components/dashboard/home/HomeWidgets.tsx` maps a
  widget id to the real panel.
- **Only enabled widgets' data is fetched.** `app/(dashboard)/home/page.tsx` →
  `loadHomeData` (`lib/home.ts`) reads the union of the enabled widgets'
  `sources` and nothing else. The board can now hold any bubble on the site, so
  fetching every tab's data up front stopped being affordable — it would mean a
  tournament list, a three-provider schedule sync and four Settings reads on
  every visit, for cards the member may not have pinned. Sources are shared: At a
  Glance + Calendar + Your Results all ride one `schedule` read. The trade-off is
  that *enabling* a widget needs a round-trip, which the Customize dialog does by
  reloading on close when the enabled set changed.
- **Provider refresh is separate from rendering.** Schedule and tournament
  widgets render stored rows first. `DashboardDataRefresh` requests only the
  enabled sources after paint and refreshes the server view on success. The
  tournaments source is asked for at most once in 5 minutes per loaded page. Schedule
  connection hints read account links without making provider health probes.
  The shared external catalog and integration-card reads are memoized within
  the server render so multiple widgets do not repeat them.
- **Panels must be client-bundle-safe.** `HomeBoard` is a client component, so
  everything a panel calls at runtime has to be free of db/cloudflare imports.
  This is why `discordServerNote` lives in `lib/integrations-shared.ts` and not
  in `lib/integrations.ts`. Types are fine (`import type` is erased); runtime
  values are not.
- **Persistence** is `profiles.home_layout` (a JSON array of widget ids) via
  `setHomeLayout` (`app/(dashboard)/home/actions.ts`) — purely presentational, like
  `density`, so there's no capability to check and a tampered payload can at
  worst reorder/hide the caller's own widgets (`asHomeLayout` drops unknown
  ids). `[]` is a valid empty board.
- **Nested drag surfaces don't work.** The Teams *tab* is a grid of draggable
  team cards; pinning that grid inside the draggable board would leave two drag
  surfaces fighting for the pointer. `TeamsPanel` therefore renders the same
  `TeamCard`s read-only. If a tab's content is itself reorderable, the panel
  shows the result, not the controls.

**THE RULE — keep Home in sync.** A widget is never a copy of a tab's bubble; it
is the bubble. **When you add a bubble a member should be able to pin: extract
its body into a panel (if it isn't one), add an entry to `HOME_WIDGETS` with its
`group` + `sources`, load those in `lib/home.ts`, and render it in
`HomeWidgets.tsx`.** A new surface that isn't reachable from Home is an
incomplete change.

## Overfault registration

Joining Overfault, the collegiate Overwatch league, takes three steps: a
verified academic email, linked Discord **and** Blizzard accounts
(`REQUIRED_PROVIDERS`), and a place on a team. None of them is required to use
the Commons. A fresh account lands on `/home/`, and the steps live under the
**Overfault** rail tab (`app/(dashboard)/overfault/`).

- **`/overfault/` renders a checklist; it never redirects to the step owed.**
  The `(dashboard)` loading boundary flushes the shell first, so a `redirect()`
  there would degrade into a blank-shell client hop on every tab click (the
  series-profile index follows the same rule). One row per step shows its status.
  The first step the member can act on gets the one blue button. A step waiting
  on someone else is skipped for that button so the member can carry on: consent
  waits on a parent and `MANUAL_REVIEW` on staff.
- **Links that mean "go verify"** (Settings' Profile row, the Start Team dialog,
  the invite page, the team step) point at `/overfault/` rather than a step,
  because only the checklist knows whether that member owes the form or the
  code. Consent "Resend" links go straight to `/overfault/academic/`, which
  renders the resend panel for that status.
- The **server-side gates are unchanged**: creating or joining a team still
  requires `VERIFIED` (`isVerifiedMember` in the team actions), and tournament
  entry still checks the roster. Moving the steps out of sign-up changed where
  members find them, not who may do what.

## Sign-up forms

The Overfault checklist generalized into **requirement buckets** an organizer
picks for their own event, plus their own questions, shared as one link
(`/f/<id>/`). Any signed-in member can build forms — there is deliberately no
organizer role yet — under Experimental › Sign-Up Forms. Data model and the
platform-import reasoning: [db/README.md](../db/README.md#sign-up-forms).

- **One registry, three readers.** `lib/signup-forms-shared.ts` holds the
  buckets (`REQUIREMENTS`), the question kinds, the config normalizers, and
  `exportColumns` — the single column list behind the Responses table, the CSV
  and the printable report, so the three can never disagree. Adding a bucket is
  a `REQUIREMENTS` entry (with its `shares` line — what the member is told the
  organizer sees), its evidence shape, a `checkRequirements` case in
  `lib/signup-forms.ts`, and its export columns. No migration.
- **Verify once, reuse everywhere.** Checks read the member's existing records,
  never a per-form copy. Academic verification is the same flow as Overfault's:
  the step bodies are shared server components
  (`components/dashboard/setup/AcademicVerification.tsx`), mounted by
  `/overfault/academic/` + `/overfault/code/` with the step rail and by
  `/verify/academic/` + `/verify/code/` without it, returning to a sanitized
  `?next=`. `AcademicStep` / `CodeStep` take their destinations as props.
- **Page renders never wait on OverFast.** The form page runs
  `checkRequirements({ live: false })` — cached OW visibility and the latest
  snapshot only. The submit runs `live: true` (fresh D1 reads, OverFast past its
  caches) and is the real gate; the page's checkmarks are guidance. "Check
  again" on an Overwatch row is `recheckOverwatch`. Discord server membership
  is one Discord call either way, with the member's own token
  (`checkDiscordGuild`), so it works for any server id and needs no bot — but
  only for Discord links made after `guilds.members.read` shipped; older ones
  are told to relink.
- **The member sees exactly what is shared.** The Sign Up bubble lists every
  `shares` line before the button; the submit snapshots only what each item
  found. A required requirement that is definitely unmet disables Sign Up; one
  the page couldn't confirm yet (an unchecked OW profile) stays clickable and
  the live submit decides. Re-submitting replaces the snapshot; Withdraw drops
  the member from every export but keeps their answers.
- **The builder is Google Forms-shaped** (`FormBuilderChrome`, the same shell
  pattern as `TournamentChrome`). One header card: ← All forms, the title with a
  one-line state note, the Draft / Open / Closed control, the share link as a pill
  with Copy, Preview, and three tabs with counts — **Questions**, **Verification**,
  **Responses**. Only the active panel is mounted; the tab is remembered per form
  (`form-tab:<id>`) and `?tab=` wins. A small context lets "Edit →" on the
  Questions tab's verification summary switch to Verification.
- **Questions tab.** A card column beside Forms' floating, sticky toolbar
  (add question, duplicate the open card, import another of your forms'
  questions — requirements aren't copied). The column opens with the **title
  card** (accent band; the form's title and Markdown description edited in place
  and autosaved, so the header updates; a folded "Event details" for host, event
  platform + link, auto-close, and Delete), then **"Players verify before
  answering"** — one chip per requirement, required ones highlighted — then the
  question cards and a dashed full-width "+ Add question". Clicking the title
  card closes an open question, as in Forms.
- **Verification tab.** The buckets under plain group headings (Identity /
  Discord / Overwatch / Platforms), one line each — its name, an `InfoTip` with
  what it asks of players, a Required check and the on/off `Switch`. Only the two
  buckets with settings (school domains, Discord server) grow an editor under
  their line while on.
- **Responses tab.** The export table, Save as PDF / Download CSV, and the
  platform lists. (It was a separate `/forms/<id>/responses/` page; links now use
  `?tab=responses`.)
- **Questions are edited like Google Forms** (`QuestionsEditor`). Each question
  is a card previewing what players see (red * when required, dotted "Short
  answer text" line, ○ / ☐ options). Clicking one opens it in place with an
  accent outline — title, answer type ("Multiple choice", "Checkboxes", …, Forms'
  own names), the options inline (Enter adds the next, Backspace on an empty one
  removes it), a "+ Description" that reveals the help line — and a footer of
  Move / Duplicate / Delete and a Required switch. **An open card saves itself**
  ~0.7 s after typing stops and again when it closes (another card, or any click
  outside the questions and toolbar), so there is no Save button; it patches the
  local list rather than refreshing, so typing never waits on a render. Every
  builder mutation is **one round trip**: the owner actions read the session,
  the form and its items together (`ownFormWithItems`), batch the `updatedAt`
  touch with the write, and revalidate — and the editors take that action
  response as the refresh rather than calling `router.refresh()` after it. The
  list's Edit / Responses and the builder's "← All forms" are `Link`s, so
  opening a form swaps only the content area. The
  toolbar's Duplicate copies the open card's live draft (published from an
  effect, so a StrictMode remount can't blank it). The player's form renders
  Multiple choice as radios to match.
- **Implied buckets.** `ow_rank` implies `ow_public` and `battlenet`;
  `discord_server` implies `discord`. Switching one on switches its parents on,
  and a parent can't be switched off while something needs it.
- **Exports.** `GET /api/forms/<id>/export?format=csv|print`, owner only (a
  non-owner gets the same 404 as a missing form). The CSV defuses
  spreadsheet formulas (`csvCell`) because answers are member input. "PDF" is a
  standalone print-styled report that opens the browser's print dialog — no PDF
  library in the Worker bundle, and names in any script render correctly.
- **Platform lists.** The Responses page turns each linked-platform bucket into
  a copyable list in the shape that platform's admin tools take — start.gg
  gamertags in 50-line batches for Bulk Add, FACEIT nicknames for championship
  invites, Challonge usernames — led by the form's own event platform. This is
  the import path: none of those platforms accepts an organizer's roster over
  an API.
- **Teams are deferred.** Entries are per person today; team entries arrive
  with the team revamp, on top of the same per-provider snapshots.

## Team roles

`team_members.role` is the permission tier — `manager | captain | coach |
player` — and `lib/teams-shared.ts` owns the whole model:

| Capability         | manager | captain | coach | player |
| ------------------ | :-----: | :-----: | :---: | :----: |
| `viewStats`        |    ✅    |    ✅    |   ✅   |   ✅    |
| `editSettings`     |    ✅    |    ✅    |       |        |
| `manageRoster`     |    ✅    |    ✅    |       |        |
| `manageInvites`    |    ✅    |    ✅    |       |        |
| `enterTournaments` |    ✅    |    ✅    |       |        |
| `deleteTeam`       |    ✅    |         |       |        |

Rules that live in code rather than the table:

- **Never compare role names** (`role === "manager"`) in a page or component.
  Gate on `can(role, capability)`; a new capability is a new entry in
  `TEAM_CAPABILITIES` plus the action and bubble that honor it.
- Actions open with `requireTeamCapability(userId, teamId, capability)`
  (`lib/teams.ts`), which re-reads the membership from D1 every time.
- Only managers mint managers (`assignableRoles`), nobody may act on someone
  who `outranks` them, and a team always keeps at least one manager — the last
  one can't be demoted, removed, or leave.
- Deleting a team with several managers opens a vote in
  `team_delete_requests` / `team_delete_votes`: every *current* manager must
  approve, and one decline cancels it. A sole manager deletes outright.
- Deletion is a **soft delete** (`teams.disbanded_at`): tournament entries and
  match history survive. Every team query filters `disbanded_at IS NULL`,
  memberships to `status = 'active'`, and entries to `withdrawn_at IS NULL`.
- A member may be on many teams but only one per tournament. Both directions
  of that check are `joinConflicts` / `entryConflicts` in `lib/teams.ts` —
  call them from anything new that adds a player or enters an event.

Invites are `team_invites` rows: one reusable `kind = 'link'` per team (the
newest un-revoked one wins; rotating revokes and re-inserts) plus single-use
`kind = 'targeted'` invites that carry a role. Links render **masked** with a
reveal toggle — a screenshot or a stream must not hand out a join link — while
the copy button always writes the real URL.

`/join/<token>/` shows the team first and asks questions second: signed-out
visitors get a splash (team, school, the role they'd join as, who invited
them) with a **Sign in or register to join** button carrying `?next=` back to
the invite. That page renders **without** `DashboardShell` when there's no
session — an invitee came for that one team, and a rail of member tabs
would only compete with its button — so it
falls back to the auth pages' container inside a plain `ff-dash` wrapper
(`.ff-join`).

Team layout: `/teams/` is an action row (`TeamsActions`) over the member's team
cards (`TeamCardGrid`); `/teams/<id>/` leads with a **hero** (`TeamHero`) then a
**single-column** `ff-bubble-grid--single` in priority order — Team Settings
(identity settings + the Invite Players disclosure), Roster, Tournaments, Danger
Zone. A team's region/timezone are prefilled at creation from the creator's
verified college (`getCollegeRegion`) and their browser zone, then edited through
dropdowns (`RegionRow` uses the same `schools` country list the registration form
does). The Tournaments bubble is the entry control — a manager/captain enters or
withdraws the team, which adds/removes it as a Challonge participant.

**Team cards + hero carry colour without a banner.** Both the `.ff-team-card`
grid tiles and the `TeamHero` header are dark bubbles accented with the team's
**chosen colour** — a top stripe and a ring on the logo, from `--team-accent`
(set inline from `teams.color`; `teamColor()` falls back to the brand blue). The
member picks it at sign-up and in Team Settings (`TeamColorPicker` — preset
swatches + a custom hex), and the game's **mark** (`GameSelect` →
`components/brand/GameLogo`) sits in the corner. Colour is member-chosen,
**not** game-derived — an earlier full game-tinted banner was dropped in favour
of this lighter accent. Cards stay draggable: `cursor: grab` lives on the
`.ff-drag-grip` alone, never the whole card, so a card only drags from its 9-dot
grip.

The **grid tile** (`TeamCard`) leads with two stacked stats — **Avg SR · Roster**
(uppercase label over value; the Tournaments *count* was dropped, but a team's
tournament names still list under the stats when it has any) — and repeats the
accent as a small **swatch** (`.ff-team-card__swatch`) beside the Copy Invite /
Manage row. The **hero** (single-team page) keeps the fuller strip (Roster · Avg
SR · Tournaments · Game). The Teams tab has **no page title**; instead a
collapsible **`.ff-teams-section` header** ("Active Teams" + a count badge)
labels and folds the grid — one group today, but the seam a future "Archived"
group hangs off. The grid is a uniform two-up `.ff-bubble-grid` (no full-width
"feature" first tile on this tab); the `TeamCard` `feature` prop still exists for
callers that want a spanning card. On the Teams tab the action row's **Start a
Team** is the filled blue primary (it commits a new team, per the blue rule)
while Find a Team / Looking for Players stay outline.

**Roster SR.** Each roster row shows the member's Overwatch SR with a tag saying
who reported it — **self-reported** vs **reported by a manager** — derived from
`team_members.skill_rating_by` compared to the member's own id, never a role name
inline. `setMemberSkillRating` gates on "self, or `manageRoster`", so a player
may report their own and a manager may report for the team; the team card and
hero show the roster's average.

## Weekly Roundup

`/weekly/` (`components/dashboard/weekly/WeeklyRoundup.tsx`) is a stack of
full-width week bubbles, newest first, each listing the tournaments **uploaded**
that week, built on the server by `buildWeeklyRoundup` (`lib/weekly-shared.ts`).
The data rules (Friday-to-Thursday Eastern weeks, what counts as an upload, the
fixed game list, the 15/8 overflow, what counts as "ongoing") are in CLAUDE.md,
"The Weekly Roundup". A week's subtitle reads "Week 50 · Uploaded Dec 11 – 17 ·
N new tournaments", and each row "Starts Sat, Dec 19 · Sign-ups close Dec 18 ·
12 entrants".

- **A week is its own section, not a `Bubble`.** Its heading is the disclosure
  control: `<h2><button aria-expanded>`, the ARIA accordion shape. `Bubble`'s
  title is a static `<h2>`, so the week renders the bubble's classes
  (`ff-card ff-bubble ff-bubble--full`) itself and gets the same surface and
  padding. The title uses `--ff-dash-text-xl`, not the usual bubble `-lg`,
  because it heads a whole week, not a card.
- **Closed, a week still says what's in it:** per-game logo + count chips sit
  between the title and the share button. Open, it shows one inset tile per game
  (`packGameColumns` stacks the short ones so a one-line card doesn't leave a
  gap beside a long one), then an "ongoing" strip linking to the list.
- **The newest week opens by default; open weeks are not remembered.** A shared
  link (`/weekly/#2026-w50`) opens that week instead, marks it ("Opened from a
  shared link", accent edge) and scrolls it under the floating header. Weeks roll
  over every Friday, so a remembered set would reopen old weeks.
- **Share is `ShareButton`**, the tournament `ShareBar`'s Share action on its own
  (same flat icon, OS share sheet, copy + "Link copied" fallback), one per week.
  The link it shares is the week's fragment URL with the share tags in front
  (`weeklyShareUrl`), so a click on a shared link is counted as one.
- **Every link out of a week reports its click** (`tournament_click`,
  `roundup_more_click`; see "Google Analytics" above). A new link added to a
  week should too.
- Tournament names link inside the portal (same tab), `prefetch={false}` like
  every dense link list. "+N more" and "See ongoing tournaments" are the accent
  arrow links (`.ff-tfin__more`'s treatment). An item running several titles of
  one game (a Smash major with Ultimate and Melee) is one row with a tag each.

## Tournaments (Challonge-backed)

The tournament backend is Challonge (API v2.1); the Commons renders a branded
front-end over it. See the CLAUDE.md "Tournaments run on Challonge" section for
the architecture (the `lib/challonge.ts` boundary, the snapshot cache seam, the
lazy TTL). Portal conventions specific to this surface:

- **Admin** (`/admin/tournaments/`, gated on `manageTournaments` + admin unlock):
  a create form (name/format/max entrants — also creates the Challonge
  tournament) and a per-tournament detail page. The detail page groups the same
  bubble vocabulary as the rest of the portal — Lifecycle (status transitions),
  Settings (only Challonge-honored fields: format, best-of, swiss rounds,
  third-place match, schedule), Seeding (a reorder list pushed to Challonge on
  Start), Bracket (Start button, then a per-match result-entry row), Danger Zone
  (reset/delete, both hitting Challonge). "Blue commits, outline doesn't" holds;
  reset/delete are `ff-btn--danger` behind a `ConfirmDialog`.
- **In-app view** (`/tournaments/<id>/`, inside `DashboardShell`, public): the
  landing when anyone clicks a tournament — a condensed info bubble, the bracket
  bubble (the same `BracketView`), then a two-column row of **Register** + a
  **Participants** list. The bracket tab is **format-aware**: a `round_robin`
  tournament (recognised via `lib/tournament-format.ts`, for internal and external
  alike) renders the `RoundRobinView` — a results matrix + at-a-glance graph +
  rounds schedule — instead of the elimination bracket, and an external
  tournament's Swiss stage renders the `SwissView` (record flow, map
  differential, the round robin's own match list). The section tab is always
  "Bracket". See CLAUDE.md's tabbed-view section for the format framework. Registration is
  here: a manager/captain picks one of
  their teams and enters. When the tournament has `academic_verification_required`
  on, a team with any unverified member can't enter and the row says how many
  need verifying (`listRegisterableTeams`); `enterTournament` re-checks it
  server-side (`listUnverifiedMembers`). Adding a team is one Challonge
  participant; withdrawing removes it. Signed out, the Register control is a
  **Sign in to register** link while registration is open (nothing once it
  closes), and the Participants cards drop "Avg SR", which is averaged from
  members' skill ratings. The page's canonical URL is `/t/<id>/`.
- **Public bracket** (`/t/<id>/`): the signed-out **share** link and the
  canonical, indexed URL (same `ff-bracket` layout) — no shell, no registration, polling
  `/api/tournaments/[id]/bracket` on the server-dictated interval (`nextPollMs`)
  and pausing on a hidden tab, the same request-budget discipline the ticket
  queue uses.
- **Challonge reconciliation** starts after the cached tournament list paints
  for a signed-in member (a signed-out view doesn't mount it), through
  `DashboardDataRefresh` → `POST /api/dashboard/refresh`, at most once
  per 24 hours (failed listings back off for five minutes). One paginated organization listing updates local
  names, formats, descriptions, dates, links and lifecycle states; a local row
  missing from a completely loaded listing is removed. `provider_synced_at` is
  the D1 lease that keeps simultaneous page views to one provider sync. The
  complete paginated fetch has a 20-second deadline; a partial or failed listing
  never authorizes removing local rows. Bracket
  participants and matches are a separate cache: 12 hours for open tournaments,
  30 days for concluded ones, plus immediate refresh after Commons admin writes.
- **Academic-verification toggle** is on the admin create form and the Game Info
  settings — it gates registration, nothing on Challonge.
- **Status pills** say the tournament's stage (`tournamentStage`,
  `lib/tournament-stage.ts`): Announced, Sign Up, Sign Up Closed, Live,
  Concluded. Sign Up and Live are the green "go" pill (`--live`). The Details
  panel lists the dates in that order (sign-ups open, sign-ups close, starts,
  ends), and an Announced tournament with no opening time links to the
  platform's page instead. On start.gg, Sign Up also needs at least
  one open event in that game. A start.gg tournament past its start time is not
  Live if start.gg, read an hour or more after that, still has no bracket
  started. On FACEIT, Sign Up goes by FACEIT's own status. A tournament with no
  end date is Concluded 30 days after its last played match, on every platform.
  `TOURNAMENT_STATUS_LABELS` names the staff
  lifecycle on the admin pages only. **Cancelled** is the red pill
  (`ff-tcard__status--cancelled`, `ff-thero__status--cancelled`, and
  `ff-badge--cancelled` in the compact table), filed under Concluded. An
  internal tournament gets it from its lifecycle; an external one when the
  provider called off every event or deleted the tournament (CLAUDE.md,
  "External tournaments").
  Everything else is the neutral pill.
- **The list** (`/tournaments/`, `TournamentList`) filters and pages entirely
  in the browser: view tabs (All / Active / Concluded, each
  with its count under the current filters), a `Filter` popover (see "Tournament
  Discovery" below), an inline search box, a
  card/compact layout toggle (cookie-persisted), and **pagination** —
  page numbers plus a per-page dropdown (12 / 24 / 48 / All) at the bottom
  (`PaginationBar`). Paginating in memory keeps a big catalog off Worker CPU;
  the page resets on any view/filter/size change and clamps so a shrinking list
  never strands the viewer on an empty page. On `/tournaments/` the page
  numbers are links (`?page=2`), so a search engine can follow them and a
  page can be opened in a new tab; a click still pages in the browser. The
  pinned Home tile and an organizer's page keep buttons. CLAUDE.md,
  "Remembered view state", has the rules.
  - **The page arrives with its first view; the list follows.** The whole list
    (about 7,000 tournaments, 5 MB) is not in the page: the server renders the
    hero, the first page of cards and the ongoing section, and the browser then
    fetches the list (`/api/tournaments/list`). Why, and the rules that keep it
    that way, are in CLAUDE.md ("The tournaments page carries its first view,
    not the list"). What it means for the UI: a visitor on the default view
    never sees a loading state. One whose remembered filters differ, or who
    clicks before the list lands, sees the first view dim
    (`.ff-list-results--waiting`, `aria-busy`) with "Loading tournaments…" in
    place of the count, and the Filter popover reads "Loading filter options…"
    rather than offering options counted over nothing. If the fetch fails there
    is one line with **Try again** above the list (and in the popover); any new
    click retries by itself. Never hide the first view while waiting: it is the
    page a crawler reads, and keeping it in place stops the layout jumping.
  - What the list shows for a given state is one pure function,
    `deriveListView` (`lib/tournament-list-shared.ts`), shared by the server's
    first view and the browser. A change to ordering, the hero or the counts
    goes there (with a case in `scripts/seo.test.mjs`), never into the
    component, or the HTML and the hydrated list drift apart.
  - The Home board's pinned Tournaments tile is the same component handed the
    whole list by its server render (a member-only page), so it has no loading
    state. The featured hero sits above the
  paged grid; Active card-view shows older still-running events in an expanded
  "Ongoing tournaments" section. Cards show the **date + start time** (`startsAt`
  carries the full timestamp; midnight — i.e. date-only data — hides the time),
  and the list sorts by that full timestamp. External tournaments use the
  earliest scheduled match (`firstMatchAt` from the projection) as their start
  when the projection has match times, falling back to the tournament start.

### Links that leave the site

Any `href` that comes from stored data (scraped or typed by a member) is
rendered only when `outboundLink()` from `lib/outbound-links.ts` returns it:

```tsx
const href = outboundLink(tournament.streamUrl);
return href ? <a href={href} target="_blank" rel={outboundRel(href)}>Watch</a> : null;
```

It returns null only for a blocked address (a known fake site, or an address
with a sign-in or a port in it). Then show the thing without the link or leave
it out: do not render a dead button. Text goes through `Markdown`, which
applies the same rule to links and pictures.

A link to a site that is not on the listed ones needs nothing more from the
component that renders it. `OutboundLinkGuard`, mounted once by the root
layout, holds the click and opens the warning: "You are leaving Esports
Commons", the site's name, the full address, a line asking for caution, and
two buttons, **Go back** (focused, so Enter stays) and **I understand**, which
opens the link the way it was written. Do not build a second warning, wrap a
link to get one, or add a way for a link to skip it. A site our own pages link
to goes on the listed sites instead.

Both lists in that file are the owner's to approve; adding a site is one line
with a comment. The reasoning is in CLAUDE.md, "Links that leave the site:
listed, behind a warning, or blocked".

On a FACEIT tournament the Details panel shows **Entry** and **Forfeits** as
"Check on FACEIT ↗": FACEIT's API does not return either, and an unknown is
never shown as "free" or as "no forfeits". On a start.gg or LeagueOS
tournament a stored fee of 0 is never "Free" either. **Entry fee** shows the
platform's amount when it is above 0, and "Cost not listed" otherwise. Where
only some events state a fee, the amount ends "; other events not listed". A
league page leaves a 0 out of its Entry fee stat.

### Scores, forfeits and records on an external tournament

Conventions for anything that prints a scraped result. The reasoning is in
CLAUDE.md ("Forfeits: one rule for every scraped score").

- **A score is a number, a dash, "FF" or "W"**, and it comes from
  `externalScoreLabels` (`tournament-view-shared.ts`), never from a local
  `score ?? "–"`. A dash is "no score". **"FF" is the side that forfeited**: the
  provider's forfeit flag, or a negative score on rows written before the flag
  existed. The number stored beside a forfeit flag (the maps played before the
  forfeit) is not shown. "W" is the other side of a forfeit that has no maps to
  show, so a row reads "W–FF"; when the provider recorded no winner it stays a
  dash. A raw `-1` or "3--" on screen is a bug.
- **Where it applies:** bracket slots, Recent Results cards and their popup, the
  round-robin rounds list, matrix and match popup, and the Swiss result pills.
  A matrix cell is too narrow for "W–FF" beside its own W/L mark and reads "FF".
- **Forfeits carry no maps.** The Swiss and round-robin map differentials skip
  them, whichever way the row stores the forfeit.
- **Bracket lines mean "the winner goes here".** A feed the provider marks as
  the loser's (a third-place match fed by both semifinals) gets no connector.
- **Standings records.** When the provider publishes them the Standings table
  gains **W**, **L** and **Maps** (map wins–losses) after the entrant: narrow,
  right-aligned, tabular figures (`.ff-standings__num`). A column appears only
  when at least one row has a value for it; a row without one reads "—". The
  numbers are the provider's, never counted from the matches on the page, and
  the rank column and its tie ranges are unchanged.

## External player data (Teams + Statistics)

A member's external FACEIT / start.gg teams and their cross-provider match
history (FACEIT / start.gg / Challonge), synced into the `pd_*` tables of the
`ow-player-data` D1. See CLAUDE.md "Cross-provider player data" for the
architecture (the pure sync core, the poller mirror, the unbounded backfill);
portal conventions specific to these surfaces:

- **External team cards render inline** in `/teams/` after the member's
  internal cards, in the same `ff-team-card` vocabulary — the provider's glyph
  sits where an internal card shows the game mark
  (`.ff-team-card__gamechip--provider`), and the card opens
  `/teams/<percent-encoded provider:id>/` (the tournaments-tab id convention).
  They are deliberately **not reorderable**: the member's drag order belongs to
  internal teams (`reorderMyTeams` validates ids), and external order is the
  provider's.
- **The detail view** (`ExternalTeamView`) is read-only — identity bubble with
  a "View on FACEIT/start.gg" out-link, the provider's roster (provider
  handles, not Commons members), and the team's matches via the shared
  `MatchList`. Opening it requires the viewer's own `pd_team_links` row — a
  team you're not linked to is a 404, the internal-team rule.
- **Refresh is the ExternalTournamentRefresh pattern**: pages render from D1
  (never a provider call in a server render), then `PlayerDataAutoRefresh`
  fires the TTL-gated sync after paint and only a `changed: true` triggers
  `router.refresh()`. `PlayerDataRefreshButton` (the `ff-icon-btn` reload
  glyph, same as the Integrations recheck) sends `force: true`, which the
  server floors at 2 minutes.
- **Match Data** (`/statistics/`, second tab) fetches
  `/api/statistics/matches` behind the same `StatLoading` climbing bar as
  Player Data (the bar is
  [LoadingBar](../components/dashboard/LoadingBar.tsx), the site's one loading
  bar), and caches its last response in sessionStorage
  (stale-while-revalidate) so tab-hopping paints instantly. Per-provider sync
  problems render as `.ff-pd-problem` strips ("set your profile to public…",
  "usually temporary") — an inaccessible account is an explained state, never
  silently-missing data. The Battle.net connect gate lives INSIDE the Player
  Data panel so Match Data stays reachable without Battle.net.
- **Match rows** (`.ff-pdmatch`) are the shared vocabulary for external
  matches: provider mark · competition/sides/meta · result chip + score +
  out-link. Result chips (`.ff-pdmatch__result--win/loss/draw`) only render
  when the member's side is known; an unattributed match shows "A vs B" with
  no chip rather than guessing.

## Backend notes

- Account mutations (name/email/password/unlink/delete) are Better Auth
  client calls — no custom endpoints. Server actions
  (`app/(dashboard)/overfault/actions.ts`) exist only for domain logic Better Auth
  doesn't own.
- Verification codes are 6 uppercase alphanumerics. D1 only ever stores
  `sha256(userId:code)` (`lib/registration.ts`), compared in constant time,
  with a 24h TTL, a 5-attempt cap, and 60s/5-per-24h send throttling.
- A school-email domain that doesn't match the school still gets a code;
  the outcome is recorded as `collegiate_registrations.domain_matched` for
  the future admin layer. The two paths that still can't self-serve are
  "None of the above" and an email another member already verified with —
  both land in `MANUAL_REVIEW`.
- Emails go out over Gmail SMTP from inside the Worker — `lib/email.ts`
  (policy + copy) on `lib/smtp.ts` (a small `node:tls` client, port 465
  implicit TLS). It's deliberately not a `cloudflare:sockets` library:
  OpenNext bundles the server with esbuild, which can't resolve that scheme
  and exposes no hook to mark it external, so such a library fails the
  build. `lib/email.ts` is one private `sendMail` plus a named sender per
  kind of message (school code, account-email link, two-factor code) — add
  new mail as another sender, not another SMTP call. Without
  `SUPPORT_EMAIL_APP_PASSWORD` the body is logged instead; use
  `npm run preview` to exercise a real send.
- **The account email is verified separately from the academic one.** The
  academic email proves a school affiliation; `user.emailVerified` is just
  "we can reach you here", and it matters because email 2FA codes go to that
  address. It's a link, not a code, because Better Auth mints and consumes
  the token itself at `/api/auth/verify-email`.
- `updateEmailWithoutVerification` is **false**: every email change is
  confirmed from the *new* address before it lands, so `EmailRow` reports
  "check your inbox" rather than showing a changed value. An address that
  already belongs to someone else takes the identical path and says the
  identical thing — that anti-enumeration behaviour is Better Auth's, and the
  UI must not try to distinguish the two.
- `requireEmailVerification` stays **false** — turning it on would lock out
  every member who registered before verification shipped.
- Unlink and password-less delete need a fresh (<24h) session — map 403s
  to a friendly "sign out and back in" message. Note that `setPassword`,
  `changeEmail` and `twoFactor.disable` use the *sensitive* session
  middleware instead, which re-reads the session authoritatively but has no
  freshness bar: those return 401, not 403.

### Two-factor authentication

`twoFactor` (Better Auth plugin, wired in `lib/auth.ts`) with the enrollment
UI in `components/dashboard/accounts/TwoFactorRows.tsx` and the sign-in step
in `components/auth/TwoFactorChallenge.tsx`.

- **One switch, two ways to satisfy it.** `user.two_factor_enabled` is whether
  a second factor is required; `two_factor.verified` is whether an
  authenticator app was ever proven. Enrolling *always* mints a TOTP secret,
  so email-only members have a `two_factor` row with `verified = 0`, and that
  is what makes the challenge offer email alone. Email codes need no per-member
  setup — they're available to anyone with 2FA on because `otpOptions.sendOTP`
  is configured server-side.
- **Enrollment order matters**: `enable({password})` returns the TOTP URI and
  backup codes but switches nothing on. The flag flips on the first successful
  `verifyTotp` or `verifyOtp`, so abandoning setup halfway leaves 2FA off
  rather than half-on.
- **Discord sign-in bypasses 2FA entirely.** The plugin only hooks
  `/sign-in/email`, `/sign-in/username` and `/sign-in/phone-number` — social
  sign-in never sees the challenge. Say so in the UI rather than implying
  cover we don't have. For the same reason **don't add the `email-otp`
  plugin**: `/sign-in/email-otp` isn't hooked either, so it would be a
  straight bypass for anyone holding the mailbox. Same caution before wiring
  `sendResetPassword`.
- **`emailVerification.autoSignInAfterVerification` must stay false** — it
  creates a session on link click, which is the same bypass by another route.
- `storeOTP: "hashed"` so a D1 read never yields a live code. Backup codes and
  the TOTP secret are encrypted with **BETTER_AUTH_SECRET — rotating it breaks
  every enrolled member's 2FA**, and no reset path exists.
- Backup codes are shown exactly once, at generation. There is no admin
  recovery tooling, so the sign-in challenge must always keep "use a backup
  code" reachable.
- QR codes come from `qrcode-generator` (MIT, zero dependencies) rendered as
  inline SVG in `QrCode.tsx`. Don't switch to its `createSvgTag()` — that
  returns an HTML string and would need `dangerouslySetInnerHTML`.
- Error copy for both the enrollment rows and the sign-in challenge lives in
  `lib/two-factor.ts`, so the two can't drift.
- Images live in the `AVATARS` R2 bucket, not D1 — see the `Avatar` section
  above. The bucket is private and served through `/api/avatars/*`, which puts
  `caches.default` in front of R2 so repeat hits cost no Class B operations.
  That API only exists in workerd, so `npm run preview` is the run that
  actually exercises it. Create the bucket before the first deploy:
  `npx wrangler r2 bucket create commons-avatars`.
- Schema changes: edit `db/schema.ts`, then `npm run db:generate`,
  `npm run db:migrate:local`, and at deploy time
  `npm run db:migrate:remote` **before** `npm run deploy`.
- **D1 has no interactive transactions.** Drizzle's `transaction()` emits a
  raw `BEGIN`, which D1 rejects — use `db.batch([...])` for writes that must
  land together (see `createTeam` in `app/(dashboard)/teams/actions.ts`).
- Two migration gotchas, both hit while adding teams: `drizzle-kit generate`
  asks whether a dropped + added column on one table is a rename (it needs a
  TTY — split the change into two generates if you can't answer), and its
  table-rebuild output uses `PRAGMA foreign_keys`, which D1 refuses. Swap that
  for `PRAGMA defer_foreign_keys=on` (see `drizzle/0004_*.sql`). SQLite also
  won't `ADD` a `NOT NULL` column without a default.

## Verifying changes

`npx tsc --noEmit` && `npm run build`, then `npm run dev` (:3000) for the
fast loop or `npm run preview` (:3999) for the production-like Workers
runtime. A change to a public tournament page also wants a private-window pass:
`/tournaments/`, a tournament and a series render signed out with no Sign in in the
header or rail, `/home/` still bounces to `/login/`, and `/robots.txt`, `/sitemap.xml`
(the index; the URLs are in `/sitemap/pages.xml`, `/sitemap/open.xml` and
`/sitemap/closed.xml`) and the page's canonical and robots tags agree (`curl -s <url> | grep -oE
'<title>[^<]*|rel="canonical"[^>]*|name="robots"[^>]*|application/ld\+json'`).
Local data is often all in the past, so every filter view reads noindex
("nothing upcoming") until a future-dated tournament exists; the indexable case
is covered by `node --test scripts/seo.test.mjs`. Check what a crawler gets with
a crawler's user agent (`curl -A "Googlebot" -s -o /dev/null -w "%{http_code}
%{size_download}\n" <url>`): the tags above must sit inside `<head>`, a
tournament URL that names nothing must answer 404 (a browser's user agent gets
the not-found content with a 200, by design), and `/tournaments/` must stay far
below 2 MB. Measure that size on `npm run preview`, not `npm run dev`: React's
development build can write the whole cached list into the page as debug
information. The Google tag only loads on the production
host, so `npm run dev` never contacts Google (`scripts/ga-check.mjs` is how the
analytics are exercised locally; see "Google Analytics"). Discord flows need `DISCORD_CLIENT_ID/SECRET` in `.dev.vars`;
verification codes print to the terminal without
`SUPPORT_EMAIL_APP_PASSWORD`.
Inspect local D1 with
`wrangler d1 execute website-sql --local --command "SELECT …"`.

## Tournament Discovery

`/tournaments/` keeps the card/compact list. The head row is **view pills
(All / Active / Concluded) · a divider · a `Filter` button**, then a **search
box** that stretches to the layout toggle. Each view pill carries its count
under the current filters, the same way the Series & Leagues row's pills do
(`ViewPills`, shared by both). Search is the one filter that lives outside the
popover.

**The popover is built from the portal's own pieces** (`DiscoveryFilters`), so it
reads as part of the site rather than a one-off widget: the dialog shell
(`.ff-dialog`'s surface, radius and float shadow) with a title, a body that
scrolls and a footer that doesn't — the live total, outline **Clear**, blue
**Done**, so the commit button can't scroll out of reach; section titles in the
Customize Home group style; the head bar's own `.ff-ticket-view` pills (pressed
= `aria-pressed`, the same yellow as a current view) for the single-choice
facets — Type (Tournament / League), Audience (Collegiate / Open), Venue
(In-person / Online / Hybrid), Platform (start.gg / FACEIT / Challonge /
LeagueOS), Starts within, and the "Closing soon" / "Only followed" toggles; and
bordered checklist rows (`.ff-fopts`, one box with hairline rows) for the two
multi-select facets, **Games** and **Region**. A checklist shows its first eight
entries plus anything selected, then "Show all N" in place, so the popover never
nests a second scroll area. On phones the panel anchors to the controls row and
spans the bubble instead of hanging off the Filter button.

**Every option carries a count, and only options with data are offered.**
`useDiscoveryFacets` (in `DiscoveryFilters.tsx`) runs `discoveryFacetCounts`
(`lib/discovery-shared.ts`) twice: once with no filters over the current view,
which decides what is offered (a Platform with no tournaments in this view isn't
a pill; a facet with nothing but "Any" left isn't rendered), and once with the
live filters, which gives the numbers. Each option's number is what picking it
would show **given every other facet as set** — choosing Overwatch narrows the
Region, Type and Platform numbers, while the other games keep the number they'd
add. An option that would empty the list stays visible but dimmed and disabled,
so the facet keeps its shape; a selected option is always shown, even if the view
no longer has data for it, so a remembered choice can always be turned off. Both
passes are one walk over the list (`O(rows × facets)`), not a re-filter per
option — the catalog runs to thousands of rows and the counts re-run on every
click. Counts and filtering share one predicate (`facetPasses`), and
`scripts/discovery.test.mjs` checks every count against the list a brute-force
filter would show, across views and filter combinations.

**Games of one franchise fold into a dropdown** once three or more of its titles
have tournaments in the view (start.gg lists every Call of Duty as its own game —
25 of them). `GAME_FAMILIES` names the curated franchises (Call of Duty,
Counter-Strike, Super Smash Bros. — with its competitive mods Project+, Project M,
HewDraw Remix and Smash Remix — plus a few fighting/shooter series); anything else
named "Series: Subtitle" groups on the prefix without an entry. The family row's
checkbox selects or clears every title (mixed when some are picked); the rest of
the row opens the titles, each listed without the redundant "Call of Duty:"
prefix. The family's number is counted directly (a series running two of its
titles counts once), and on the Filter badge a picked family is one choice, not
one per title. Picking a whole family selects every title name, which is why
`reviveListState` keeps up to 200 games.

Filters combine with AND, reset pagination, and drive the featured hero. They are
the **universal** set persisted under `tournaments:list`, shared with the pinned
Home tile and the Series & Leagues row; there the popover counts **series**
(distinct groups, via `groupKey`) scoped to the series' own Active/Concluded
state, so its numbers read in the same unit as the row. Region is a list
(`countries`, empty = any) of region keys: a region group (`north-america`) or
a narrower place as stored (`US`, `EUW`), from `regionKeys` in
`lib/regions-shared.ts`. The popover lists the six groups, each a row whose
checkbox selects the whole region and whose chevron opens its countries (shown
checked and locked while the region is selected), then the places in no group.
A member's older single-`country` blob migrates to a one-element list in
`asDiscoveryFilters`, which also upgrades a remembered FACEIT whole-region code
(`NA`) to its group. The breadcrumb is a bar of its own above the page's bubble (`.ff-crumbs`), with
the current step in white and the steps above it dimmed; a click on one of the list's steps sets the filter
in place. `activeFilterCount` (in
`lib/discovery-shared.ts`) owns the discovery part of the button's badge and the
list's "no matches" copy, so the empty `countries: []` array is never mistaken for
an active filter. **Type's "Tournament" means "not a league"** (in
`facetPasses`) so inferred unknown-competition events still show under it;
"League" narrows to leagues. Series progress always uses the full recorded series,
so a registration filter cannot reset the progress bar. Layout is
cookie-persisted; everything else in the head bar is remembered in the browser
(see "Remembered view state").

The **featured hero** is chosen in-list (`discoveryScore`): editorial placement
first, then collegiate relevance, leagues/series, active status, and a nearby
known registration deadline — never entrant count or banner art as a proxy for
importance. Raw counts stay visible. Date-only inferred provider statuses are not
proof that registration is open; the deadline signal only uses a known future
closing timestamp the platform does not contradict (`signUps`). (There is no separate `/tournaments/featured/` page — an
earlier "Featured discovery" entry point was removed; the ranking is the hero.)

`lib/discovery-audience.ts` owns audience evidence, consumed by the shared rules.
Its sourced competition registry recognizes whole-token NACE and NECC titles;
CRL requires Rocket League game/title context. Acronyms in descriptions or
organizer display names alone do not classify an event. Explicit collegiate
competition titles, college/university eligibility statements and Commons'
academic-verification requirement also supply evidence. University, varsity,
student-only and sponsor/alumni mentions alone are insufficient. Explicit public
eligibility can suggest Open; an Open Qualifier is not that evidence. Conflicting
audiences, high-school titles, negations and missing evidence remain Unknown.
Approved tournament corrections always win, including after ingestion refresh.
The registry does not learn new aliases from corrections or establish ownership;
new aliases need source review and positive/negative regression fixtures in
`scripts/discovery.test.mjs`. Suggestions explain their evidence in badge titles.
These are audience suggestions, not verified entry eligibility; Unknown does not
mean non-collegiate, and Open does not cover all non-collegiate competitions.
Locations alone do not prove an event is in-person: FACEIT
also uses its location field for regions. Source descriptions are read for
classification on the server, then omitted from the list's client payload.

`lib/discovery.ts` builds provisional organizations from exact, provider-scoped
organizer URLs, never a shared name/acronym. Series candidates retain organizer,
game, season, year and division. Only explicit installment markers/trailing
stages are removed. Missing organizer identity means a named league/season can
have its own single-tournament series, but it is not merged with other events
(and a single-tournament series is not listed on the Series tab: below).
These are revisable suggestions, not verified real-world organizational identity.

### The Series tab

Grouped competition lives on its **own tab** (`/series/`, under Experimental),
not above the tournament list. `/tournaments/` is the flat list of individual
tournaments; anything that gathers several of them is a Series-tab concern.

`SeriesList` (`components/dashboard/series/SeriesList.tsx`) includes LeagueOS
and renders grouped tournaments as cards in a horizontal scroller. **A group
is listed only with two or more tournaments**: one tournament is not a league,
whatever its name or platform says (owner, 2026-12-22), and it shows on the
Tournaments tab like any other. All, Active and Concluded show counts for the
current filters; Active includes upcoming seasons, and Concluded means nothing
is still running. Past external end dates also conclude stale snapshot entries.

**Under a filter a league is judged by what matches the filter**, not by its
whole membership (owner, 2026-12-22). Pick Overwatch and a league whose
Overwatch tournaments are over moves from Active to Concluded, even while it
still runs another game, and its card shows the status and progress of its
Overwatch tournaments. With no filter the card describes the whole league.
The earlier rule was the reverse (filtering out a live game could not move a
season into the archive), and it is why finished leagues stayed under a game's
filter. The three view counts always add up, and each Filter option's number
is the leagues the current view would list with it picked. View changes reset
the scroller to the beginning.

LeagueOS uses one top-level card per provider league identity, spanning its
seasons and programs. Opening it shows the league page, with All, Active and
Concluded views (next section). Roster sizes (2v2/3v3) and Club/JV/Varsity tiers do not create
separate section headings; the original tournament names and division selectors
remain available underneath. IHSEN/IMSEN, named cups and different seasons stay
distinguishable inside the league. Existing season profile links still work.
Grouping never relies on shared artwork or organizer display names.

Beneath it, a **Discord Tournaments** bubble lists entries whose `source` is
`"discord"` — tournaments the **cen-scraper** ingests from forwarded Discord
posts (`discord_messages` → extraction → `discord_entities`, migrated by its
`migrations/0015` and `0017`; `lib/discord-tournaments.ts` reads the supplement
side of it here). This is a real production source, not a placeholder: local dev
cen-sql simply has none.

**Discord-sourced tournaments appear ONLY on the Series tab.** Three places
exclude them, and all three read the one rule in `lib/tournaments-shared.ts`
(`withoutDiscordSourced` / `isDiscordSourced`), which the Series page inverts:

| Surface | How |
| ------- | --- |
| `/tournaments/` | `withoutDiscordSourced` in `app/(dashboard)/tournaments/page.tsx`, before the panel, so counts, filters, pagination and the featured hero all ignore them |
| Home board | `withoutDiscordSourced` on the `tournaments` source in `lib/home.ts` — one filter for both the pinned Tournaments tile (literally the same panel the tab mounts) and At a Glance's active list, so the board can't disagree with the tab |
| `/sitemap.xml` and its files | `withoutDiscordSourced` in `app/sitemap/[file]/route.ts`; their detail pages are also noindex |
| `/schedule/` calendar | `listUpcomingExternalScheduleEntries` (`lib/external-tournaments.ts`) had an explicit `\|\| source === "discord"` escape hatch on **both** its layers — the match rows and the no-matches-yet start-date entries. Both are gone, so `discord` now falls out with every other non-`SCHEDULE_PROVIDERS` source |

The one place besides the Series tab that still shows them is a **league page**
(`/tournaments/discovery/<id>/`): a Discord tournament that belongs to a series
is part of that series. League pages are public by URL (noindex unless a stored league with registration open); the Series
tab and a tournament's Details panel link to them. A Discord tournament's own detail page also still
renders, since the Series tab's cards have to open somewhere; it is noindex.

Because they can no longer reach the list, the `Platform → Discord` facet was
removed from the filter popover — it could only ever have returned an empty
page. The offered platforms are `DISCOVERY_SOURCE_FILTERS` in
`lib/discovery-shared.ts`, and `asDiscoveryFilters` now validates `source`
against that list, so a filter persisted while Discord was still on offer clears
itself instead of stranding its owner on an empty list with no switch to undo.

The page reads the **same** `loadTournamentEntries()` the Tournaments tab does
and groups in the component, so it is not a second source of truth. Both bubbles
pass `titleHidden` and render their own `.ff-list-heading` — the shared head
shape (name left, dim count beside it) the tournaments grid uses.

#### The two-row rule

**Interface text takes at most two rows, everywhere** (owner, 2026-12-22:
"anything more than 2 rows of text is usually too much information and crowds
the mind"). It covers names, titles, headings, labels, buttons and menu
entries. It does not cover reading text: descriptions, rules, About text and
popup body copy are never shortened.

| Kind of text | What to do |
| ------------ | ---------- |
| A page's title (`<h1>`) | Render it with `TwoRows` (`components/TwoRows.tsx`). A long title is set smaller from its length, on the server, so it is the right size in the first HTML; past 64% it ends in an ellipsis, and the full text is in `title` |
| A name in a grid or list (tile, row, entrant, popup title) | Keep one size and add its class to the shared two-line clamp in `styles/theme.css` (the rule that starts `.ff-two-rows, .ff-tcard__title`), with the full text in `title` where it can be cut. Tiles in one grid never differ in size |
| A line of facts or actions | One line. What does not fit is left off the end, and must also be shown somewhere that has room (the Details panel) |
| Breadcrumbs | One row at every width: `Breadcrumbs` folds the earliest steps into its "…" menu |
| A fixed headline we wrote (the home hero) | Size it from its own column's width (`cqi`) so each written line fits one row |

The clamp only works on an element that holds plain text. One that also holds
an icon or a tag needs the clamp on its inner text element.

Checked 2026-12-22 at phone and desktop width, with long test names: home,
Tournaments, Schedule, Weekly Roundup, a league page, a tournament page and
sign-in. The local data is thin, so a name that only real data makes long can
still slip through: when one is found, add its class to the shared clamp.

#### Long reading text: the Rules tab

Reading text is never shortened, but a tab that is nothing else can be
several screens long, so the Rules tab of a tournament is the pattern for it:

- **One bubble for each set of rules**, stacked full width, each titled for
  what it is ("Tournament Rules", "Rules: {event}", "Match Rules", a
  rulebook's own name; just "Rules" when there is one). The title is
  interface text, so it follows the two-row rule.
- **Rules typed, linked or pictured on the tournament's own page get
  their own bubbles**: typed rules sit in one bubble under the organizer's
  own headings ("Rules on the Tournament Page", or "Rules" alone); links are cards in a "Linked Rules" bubble ("Rules"
  when it is the only one), a row of equal cards that stacks on a phone,
  each saying what it opens; pictures the organizer captioned as rules sit
  in one bubble ("Rules Pictures", or "Rules" alone), each under its
  caption at the column's width.
- **A linked document (Google Doc, PDF, Word file) shows its text in its own
  bubble** in place of its link card, headed by the link's words, with "Open
  the original ↗" where the others say "Posted on {platform} ↗". Above the
  text, one dim line each when they apply: the original has pictures that are
  not here, or it could not be opened just now and this is its text from a
  given time. The files are checked after the page is on screen, under the
  loading bar ("Checking the rules…"), and new text appears in that visit.
- **The empty state says what we know**, and never that no rules were
  posted: "No rules to show here", with the link to the platform's page,
  where the platform was asked; that the rules have not been read yet where
  it was not; or "Check on FACEIT".
- **A long one opens folded** to about a screen's worth, faded at the bottom,
  with "Show all rules" at the left edge under the text and "Posted on
  {platform} ↗" at the right edge of the same row. Symmetry: the row runs
  the bubble's full width at every size, so the two ends line up with the
  bubble's own edges. "Show less" folds it again and brings the bubble's top
  back into view. Nothing is removed from the page when folded.
- **The text column is 68 characters wide**, the About section's width,
  whatever the bubble's width. A table sits in that column in its own
  rounded box and scrolls sideways inside it on a phone, so it never widens
  the page.
- Headings inside rules text are smaller than the bubble's title, so the
  title stays the largest thing in the bubble.

Use `RulesFold` (`components/dashboard/tournaments/RulesFold.tsx`) for
another long text on a page that has other things on it; do not cut the
text or put it behind a popup.

#### Default banner art

A tournament, league or organizer with no banner of its own shows
`DefaultArt` (`components/brand/DefaultArt.tsx`): one flat shape on a flat
ground, in one of the patterns and colors listed in `lib/default-art.ts`.
**Those two lists are the only place to change a look.**

- **The look comes from the id alone** (`defaultLook`), so it never changes
  between visits, the server and the browser agree, and nothing is stored. A
  tile and the page it opens must pass the same id: a tournament's id, a
  league's profile id (a league tile passes `league.id`, not its lead
  tournament's), and `organizer:<number>` for a numbered organizer.
- **Every color is as bright as the blue** (owner, 2026-12-30), so white
  text and the status tags read the same on all of them. A new color has to
  match; `scripts/default-art.test.mjs` checks it.
- **A logo or an organizer's picture never stands in for a banner** (owner,
  2026-12-31). `lib/banner-art.ts` decides, and `TournamentBannerImage` applies
  it everywhere: FACEIT addresses say what the picture is, and a square
  picture from start.gg or FACEIT is a logo (every real banner sampled was
  wider or a poster). start.gg addresses say nothing, so that check needs the
  picture loaded, and a slow connection can show the logo for a moment.
  LeagueOS league art and our own uploads are always kept, and an organizer's
  page keeps the organizer's own banner (`ownBanner`). Stored data is
  unchanged.
- A banner picture that fails to load falls back to the same art, except on a
  Commons-run tournament's page, where the banner is a CSS background and
  falls back to the brand gradient.

#### Organizer pages

An organizer's page is `/tournaments/discovery/organization:<source>:<account page>/`
(`OrganizerView`). A tournament's organizer bubble links to it (the Details
panel no longer repeats the organizer: the bubble is the one place a page
says who runs it). One page per organizer account on a platform, keyed on the
account and never the name. It follows the approved
"Organizer page" drawing: one header bubble with a banner (the organizer's
own, else the default art above), the logo overlapping the banner's lower left
edge (the initials default when none is stored), the name, the organizer's
description as a tagline of at most two rows ("Read more" opens a long one in
place), and the share button with the organizer's own social icons, the last
of which is the account's page on its platform. Under it the main list's own
component lists that organizer's tournaments, with its search bar and filters,
no featured tile, and one tile per league. A league tile carries the whole
league's counts, and one that several organizers run says how many ("5
tournaments · 4 organizers"); it is one tile even when this organizer ran a
single tournament of it. On that league's page the organizer bubble becomes a
button ("Organized by Northgate Gaming +3") that opens the list of everyone
who runs it, each name a link to that organizer's page. That list is the only
place organizers are shown together: there are no group pages. No Follow,
Claim or Details panel, and nothing about the person behind the account.

#### Symmetry

**Things that sit together share their size and their edges** (owner,
2026-12-22: "Symmetry. This is another core principle that helps keep the
site looking great"). It is a design rule for the whole site, beside the
two-row rule:

- An element placed beside another is exactly as tall as it, never taller.
  The organizer bubble in a tournament banner is as tall as the title's text,
  one row or two, because the two share one flex row (`.ff-thero__titlerow`,
  `align-items: stretch`). On a phone it is as tall as one stat block (a label
  over a value), because its two lines are a stat block's label and value and
  it adds no height of its own.
- Edges line up. An element's right or left edge ends where the content
  around it ends: the bubble's right edge is the banner content's right edge,
  and on a phone it runs edge to edge with the button under it.
- Get the match from the layout (a shared row, the same classes), not from a
  number typed twice. A height copied by hand drifts the first time one side
  changes.

#### Things too big for their bubble

Wrap them in `PanZoomFrame` (components/dashboard/bubbles/PanZoomFrame.tsx).
It is one fixed-size window for anything wide or tall, and it knows nothing
about what is inside: both brackets (scraped and our own Challonge ones) and the Swiss record flow are
its first uses.

- The content is fitted inside. If fitting would make it too small to read, it
  starts at the top left at a readable size, and **Fit** shows the whole of it.
  Content that already fits gets no window at all.
- A click or tap turns the window on in place, with the white selected
  outline. Until then it takes no wheel and no swipe, so it never traps the
  page. Done, Escape, a click outside or scrolling past it turns it off.
- The zooming is react-zoom-pan-pinch (MIT, about 16 KB compressed). It loads
  when someone reaches for a window, never with the page.
- Render popups outside the window: `position: fixed` inside it is placed
  against the window, not the screen. Code that measures elements inside must
  divide by the window's zoom, as the bracket's connector lines do.

#### A league page lists its tournaments

League, series, circuit and organizer pages live under
`/tournaments/discovery/<encoded-id>/`. The Series tab's cards link there, and
so does the **League** row in a tournament's Details panel: a LeagueOS
tournament whose league holds another stored tournament, and a start.gg or
FACEIT tournament the scraper has stored in a shown league or series.

**Which tournaments are in a league is the scraper's decision, stored.** Its
league pass scores every link from evidence and keeps each league under a
permanent id; the Commons reads the shown ones in the list build
(`lib/stored-leagues.ts`) and no longer infers a start.gg or FACEIT series
from each title. Each group carries a tag, shown on its Series card and in
its page's stat row:

| Tag | What it is |
| --- | ---------- |
| League | A competition with seasons, or the platform's own league (every LeagueOS league) |
| Series | A numbered or dated repeat of one event |
| Circuit | A platform League that lists several organizers' tournaments. It holds leagues: its page is its stops, with links to the leagues among them, and it never takes a tournament out of its own series |

Until the scraper's tables exist and hold shown leagues, the list groups the
way it did before. CLAUDE.md, "Series grouping", has the rules. One page per league (owner, 2026-12-19), built to the League
Page Plan: a league page **lists** its tournaments and each card opens that
tournament's own page. A tournament page has no league view of its own, so to
pick another tournament a visitor goes back to the league page.

| Part | What it is |
| ---- | ---------- |
| Breadcrumb | `Esports Commons › Tournaments › {League}`, the same bar every page under `/tournaments/` has |
| Header | The tournament hero (`.ff-thero`) for the league: banner, name (`<h1>`), status, and the stat row (Type, Organizer when it differs from the name, Leagues on a circuit, Tournaments, Games, Dates, Source) with View on {platform}, Share and Follow. Tournaments are counted once each, however many games (and so cards) one has |
| Related | Small outline links, only when there are any: on a circuit the leagues it holds, each with its number of stops; on a league the circuits it is part of |
| Views | Pills (`.ff-ticket-view`, the list's own): All, Active and Concluded, each with its count. Opens on Active while anything is running, else All |
| Organizer | The organizer bubble in the banner, the one a tournament page has, linking to the organizer's page on this site. None on a LeagueOS league (it is its own organizer) or a circuit |
| Tournaments | The tournament list's own cards in a swipeable track (`TournamentCardRows`), two rows deep from five cards, half a card showing at the edge, the Series row's arrows |
| About | One bubble: the league's own description, then any link the banner's share bar does not already show as a social icon |

Rules that came with the plan and should not drift:

- **No small grey helper text and no subheadings** on this page. The three
  parts follow each other with nothing between them. The About bubble's title
  and the hero's stat labels are the page's only labels.
- **The cards are the list's cards, not a league-sized copy.** They are
  rendered by the same `TournamentCard` the Tournaments tab uses, so the two
  cannot drift apart.
- **Half a card at the edge** is the cue that the track swipes. The column
  width comes from the track's own width through a container query
  (`.ff-cardrows`), not the window's: the rail and the phone layout change the
  content width at one window size.
- **Nothing is made up for a league.** Its description and links come from the
  platform's own record of the league (`lib/league.ts`), never from one of its
  tournaments. With no record there is no About bubble. The banner is the
  league's own art, else its newest tournament's.
- **Three views, the tournament list's own.** All, Active and Concluded
  replaced a row of school-year pills (owner, 2026-12-25): a visitor comes
  for what is running, and a year says nothing about that. The view that
  opens is Active while anything is running or still to come, and it is not
  remembered.

The older page, a tournament view framed by its series with a strip to switch
tournaments, is gone with its `embedded` mode on the two tournament views, and
its addresses (`…/<series>/<tournament>/`) redirect to the tournament.

Follow, claim and edit sit in the header's action row. Signed out the row holds
**Sign in to follow** only, and the cards carry no "?" button.

There is **no qualification-path or aggregate-prize display**: the data is
imported tournaments, not an official season schedule, so nothing invents a total
season length, standings, qualification path or prize pool. Following is a
persisted per-account discovery preference (including the pinned Home widget); it
does not send notifications. Signed out, Follow is a **Sign in to follow** link
back to the same page. Following/approving an inferred profile stores its
display identity so its URL remains available after source changes.

Every tournament bubble carries a small **"?"** button in its corner
(`CorrectButton`) that opens **one shared correction dialog** (`CorrectionDialog`
— the 2FA step-up's `ff-dialog` shell). Members edit Audience / Venue / Type as
pill switches and add **Additional information**; the submission is queued for
review and **never mutates the source tournament**. Grouping (organization/
series) and featuring stay staff-only, so a member correction carries the
tournament's existing values through untouched — the org/series selects and the
featured flag only render in the staff review editor (`FactsEditor` with
`editorial`). Corrections and ownership evidence post to
`/api/tournaments/discovery/`. The Discovery Corrections & Claims bubble on
`/admin/tournaments/` requires `manageTournaments` and the existing admin unlock.
Staff can create organization/series profiles, assign or remove tournament
memberships, edit labels/featured placement in a review, approve/reject claims,
and undo approvals. Claims require manual ownership verification; source account
attribution alone never proves ownership. A verified owner can edit only their
profile name, description and HTTPS website. A member cannot self-feature, grant
ownership, or publish a correction directly. At most 20 submissions per account
can remain pending; the queue puts pending records before recent history.
Corrections are member-only: on the signed-out list the "?" buttons are not
rendered (the API would answer 401).

An optional approved organizer rule applies an exact source identity to future
starts. Rules have time bounds, so account turnover does not reattribute older
events. Corrections override inferred facts and survive collector refreshes.
Approval/undo uses a single D1 batch, unique transaction reservation, and stored
before-images. Undo must proceed newest-first for a tournament or identity rule.
Missing discovery tables degrade read-only browsing; writes report unavailable
storage. Apply `drizzle/0023_pale_hex.sql` to **website-sql** before deployment.

### Data audit (September 6, 2026)

The source code confirms support for start.gg/FACEIT through `cen-sql`, Discord
extractions through that projection plus `discord_entities`, and Challonge through
Commons' `tournaments`. Descriptions, organizer name/link, start/end times,
registration deadline, prize display text and update time exist in the external
schema. Discord supplements additionally retain extracted season/division,
format, team-size and facts in JSON. These are not uniformly populated, and
Commons does not retain a complete source-account membership history or a
structured online/in-person flag. Structured series relations did not exist
before this change.

The newer local projection, before QA fixtures, contained 13 start.gg and 10
FACEIT tournaments. Three start.gg rows had descriptions; one had an organizer
URL and one a registration deadline. FACEIT had none of those three fields filled
in this local sample. There were no internal Challonge tournaments or Discord
projection tournaments in the sample. These numbers describe a local snapshot,
not production completeness. The production aggregate query was rejected by
Cloudflare with account authorization error 7403, so live coverage remains
unconfirmed.

Retention is also not an immutable archive: provider refreshes replace child
events/matches/standings with their latest snapshot; successful complete Challonge
reconciliation removes tournaments deleted at the provider. Discord cleanup can
remove its projected tournament when an extraction is replaced. Do not promise
all historical revisions or complete season schedules from the current data.

### Manual test checklist

1. Open `Filter`, combine game + Collegiate + Online + League as pills; verify
   every visible result and the hero match. Try conflicting filters and Clear.
   Each option's count must equal the result count after picking it; options
   that would empty the list are dimmed, and options the view has no data for
   are absent. Expand a game family, pick one title (the family goes mixed),
   then pick the whole family (the Filter badge counts it once).
2. Check In-person and Hybrid separately. Region/country must not
   turn an unknown venue into an in-person label. Confirm the head search box
   narrows by name/organizer/game.
3. Switch All, Active and Concluded in card and compact layouts. An
   ongoing multi-week event remains visible after its original start date.
4. Apply a date/deadline filter. Missing deadlines must not qualify as closing
   soon. Series progress must remain based on its full recorded membership.
5. Verify staff picks outrank automated suggestions, and small playoff brackets
   are not demoted solely for low entrant count. Verify a reviewed unfeature
   overrides an internal tournament's previous featured flag.
6. Open organization and series links, including encoded source identifiers.
   Confirm season/division boundaries, recorded progress, and concluded history.
7. Follow/unfollow a series and an organization. Reload, use Following on both
   Tournaments and the pinned Home widget, and check another account is unaffected.
8. Open a tournament bubble's "?" button, edit the Audience/Venue/Type pills, add
   Additional information and submit. Confirm the member form has no
   organization/series/featured controls, it stays unpublished until staff
   review, then approve/reject it from Admin → Tournaments. Refresh source data
   and verify an approved correction persists.
9. Create a missing organization or series from the review bubble, assign it,
   remove a wrong assignment, and use Undo. Test two consecutive corrections:
   an older approval cannot undo a newer one, but newest-first undo restores both.
10. Apply an organizer rule to future events. Check an older event keeps its
    historical attribution and a future event uses the new organization; undo it.
11. Submit competing claims. Verify only one approval grants profile editing,
    another member cannot edit it, and undo revokes access without deleting its
    description. Verify signed-out and nonstaff requests cannot approve claims.
12. Check a narrow screen and keyboard navigation through the filter panel,
    correction forms and profile controls; verify horizontal rails/tables scroll
    within their container and empty results remain readable.
13. Signed out (a private window): the list, a tournament and a series render;
    there is no "Only followed" filter and no "?" button; Follow and an open
    Register are sign-in links that come back to the same page after signing in;
    claim/edit are absent; no request goes to `/api/dashboard/refresh`. An
    external tournament does POST its own refresh route once on open (answered
    200 with `{ "refreshed": … }`; none at all when the scraper read the
    tournament within the last two minutes), and the same POST from another
    origin, or with a crawler's user agent, is answered 403.

Automated checks: `node --test scripts/discovery.test.mjs`,
`node --test scripts/server-efficiency.test.mjs scripts/statistics-formats.test.mjs`,
`npx tsc --noEmit`, and `npm run build`. Discovery tests exercise the production
classification functions and API/review code against Drizzle and in-memory SQLite,
including concurrent stale claims, approval rollback, temporal attribution,
revision-order undo, authorization and per-account follow isolation.

Tournament overview top finishers (including LeagueOS stage standings) appear only once the tournament is completed. LeagueOS tournaments are included on general tournament surfaces and excluded from the Experimental Series page; Discord tournaments remain experimental.
