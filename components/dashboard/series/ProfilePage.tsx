import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { sourceKey } from "@/components/brand/SourceLogo";
import { LeagueView, type LeagueStat } from "@/components/dashboard/series/LeagueView";
import { OrganizerView } from "@/components/dashboard/series/OrganizerView";
import {
  SOURCE_LABELS,
  formatDateRange,
} from "@/components/dashboard/tournaments/tournament-view-shared";
import { firstBanner } from "@/lib/banner-art";
import { profilePath } from "@/lib/discovery-shared";
import { getLeagueMoney, getLeagueRecord, getOrganizerRecord } from "@/lib/league";
import { organizerUsersPath } from "@/lib/discovery-shared";
import { TOURNAMENT_LAYOUT_COOKIE, asTournamentLayout, withoutDiscordSourced } from "@/lib/tournaments-shared";
import { regionsOf } from "@/lib/regions-shared";
import { defaultLeagueView, leagueOrganizers, leagueViews } from "@/lib/league-shared";
import { organizerPagePath } from "@/lib/external-tournaments";
import { outboundLink } from "@/lib/outbound-links";
import { leagueCrumbs, leagueDescription, pageTitle, previewMetadata } from "@/lib/seo-shared";
import { getSeriesProfile } from "@/lib/series-profile";
import { tournamentCount } from "@/lib/series-status";
import { getSessionCached } from "@/lib/session";
import type { OrganizerAccount } from "@/lib/organizers";
import {
  loadOrganizerHelpedEntries,
  loadOrganizerHistoryEntries,
  loadTournamentEntries,
} from "@/lib/tournament-entries";
import { leagueTotalsOf, openLeague, storedLeagueOf } from "@/lib/tournament-list-shared";

// Public (lib/public-paths.ts), and indexed only while it is a stored league
// with a tournament that can still be signed up for (decision 2026-12-27;
// the rule is `openLeagues`, lib/tournament-list-shared.ts, which the sitemap
// reads too). Everything else stays noindex: a group the Commons inferred
// from titles is a revisable suggestion, not verified identity, and circuits
// and organizer pages are decisions still to make. Every tournament in one
// is indexable at its own canonical URL either way. Not disallowed in
// robots.txt, or crawlers couldn't see the noindex.
export async function profileMetadata(id: string): Promise<Metadata> {
  const series = await getSeriesProfile(id);
  const title = pageTitle(`${series?.profile.name ?? "League"}${series?.kindLabel === "Organization" ? " Tournaments" : ""}`);
  const league =
    series && series.kindLabel !== "Organization" && series.kindLabel !== "Circuit"
      ? openLeague(series.profile.id, withoutDiscordSourced(series.tournaments), Date.now())
      : null;
  if (!series || !league) return { title: { absolute: title }, robots: { index: false } };
  const description = leagueDescription({
    name: series.profile.name,
    kind: series.kindLabel === "League" ? "league" : "series",
    open: league.open,
    size: league.size,
    games: league.games,
  });
  const canonical = profilePath(league.id);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    ...previewMetadata({ title: series.profile.name, description, url: canonical }),
  };
}

/** The value most of `values` share, with the first seen winning a tie. */
/** How many of a shared league's organizers its bubble lists, and for how
    many of those the stored profile (logo, number) is read: each is a few
    reads of cen-sql, on a page that is already several. */
const ORGANIZERS_LISTED = 24;
const ORGANIZER_PROFILES_READ = 8;

function mostCommon(values: (string | null | undefined)[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = value?.trim();
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [key, n] of counts) {
    if (best == null || n > (counts.get(best) ?? 0)) best = key;
  }
  return best;
}

/**
 * The league page: one page per league, series or organization profile.
 *
 * A header, the league's tournaments as swipeable cards, and what the league
 * says about itself (LeagueView has the layout and why). Every card opens the
 * tournament's own page. Until December 2026 this route was a tournament page
 * framed by its series, with a strip to switch tournaments; those addresses
 * (`…/<series>/<tournament>/`) now 308 to the tournament in middleware.
 *
 * Everything on it is the same for every viewer, so it renders signed out.
 * A session adds only the follow state, the edit rights and the cards' "?".
 */
export async function ProfilePage({
  routeId,
  usersPath = null,
  organizer = null,
}: {
  routeId: string;
  /** Set by `/users/<number>/`: the page is already at its own address. */
  usersPath?: string | null;
  /** Set by `/users/<number>/`: the organizer and every account it has. */
  organizer?: { number: number; accounts: OrganizerAccount[] } | null;
}) {
  const session = await getSessionCached();
  const userId = session?.user.id ?? null;

  const series = await getSeriesProfile(routeId);
  if (!series) notFound();
  const { profile, tournaments, lifecycle, isLeague, kindLabel, circuitLeagues, circuits } = series;

  const [record, money, requestHeaders] = await Promise.all([
    getLeagueRecord(profile.id),
    getLeagueMoney(tournaments.filter((t) => t.source).map((t) => t.id)),
    headers(),
  ]);
  const host = requestHeaders.get("host") ?? "commons.fault.foundation";

  // Who runs it: the organizer its tournaments carry. Left out of the header
  // when it is the league's own name (LeagueOS, where the league is the
  // organizer): the title already says it.
  const organizerName = mostCommon(tournaments.map((t) => t.organizer));
  const organizerUrl = outboundLink(
    tournaments.find((t) => t.organizer?.trim() === organizerName && t.organizerUrl)
      ?.organizerUrl,
  );
  const showOrganizer =
    organizerName != null && organizerName.toLowerCase() !== profile.name.trim().toLowerCase();

  const games = [...new Set(tournaments.map((t) => t.game?.trim()).filter(Boolean))] as string[];
  const sources = [
    ...new Set(tournaments.map((t) => (t.source ? sourceKey(t.source) : "commons"))),
  ];
  // A start of 0 is a row from before the scraper stopped storing FACEIT's
  // "no date" as 1970: no date, not a league that began in 1969.
  const starts = tournaments.flatMap((t) => (t.startsAt != null && t.startsAt > 0 ? [t.startsAt] : []));
  const ends = tournaments.flatMap((t) => {
    const end = t.endsAt ?? t.startsAt;
    return end != null && end > 0 ? [end] : [];
  });
  const dates = starts.length
    ? formatDateRange(new Date(Math.min(...starts)), new Date(Math.max(...ends)))
    : null;

  // A circuit lists several organizers' tournaments, so it has no one
  // organizer to name: it shows how many leagues it holds instead.
  const isCircuit = kindLabel === "Circuit";
  const regions = regionsOf(tournaments);

  // An organizer's page (components/dashboard/series/OrganizerView.tsx): one
  // per organizer account on a platform. Its tournaments are the main list's
  // own tiles, so a league of theirs is one tile.
  if (kindLabel === "Organization") {
    const newest = tournaments.find((t) => t.source);
    const [account, cookieJar] = await Promise.all([
      newest ? getOrganizerRecord(newest.id) : Promise.resolve(null),
      cookies(),
    ]);
    const accountUrl = account?.url ?? outboundLink(profile.website);
    // An organizer's address is /users/<our number>/ once the scraper has
    // numbered the account (lib/league.ts `organizerUsersPath`). The address
    // built from the platform's own page keeps working and moves there.
    const numbered = account?.number != null ? organizerUsersPath(account.number) : null;
    if (numbered && usersPath !== numbered) redirect(numbered);
    const path = usersPath ?? profilePath(profile.id);
    // The organizer's accounts: all of them when the page was reached by its
    // number (lib/organizers.ts), else the one account these tournaments
    // name. Today every organizer has one; when two accounts are found to be
    // one organizer, this page gathers both.
    const accounts: OrganizerAccount[] =
      organizer?.accounts ??
      (account?.account
        ? [{ rowId: account.account.rowId, source: account.account.source, sourceOrganizerId: account.account.id, profileId: profile.id }]
        : []);
    const otherProfiles = accounts.flatMap((a) => (a.profileId && a.profileId !== profile.id ? [a.profileId] : []));
    const [others, histories, helped] = await Promise.all([
      Promise.all(otherProfiles.map((id) => getSeriesProfile(id))),
      // Everything else each account created on its platform, as the scraper
      // stored it: old tournaments the main list leaves out.
      Promise.all(accounts.map((a) => loadOrganizerHistoryEntries(a.source, a.sourceOrganizerId))),
      // What the accounts help run: tournaments another account created.
      loadOrganizerHelpedEntries(accounts.map((a) => a.rowId)),
    ]);
    const newestFirst = (a: (typeof tournaments)[number], b: (typeof tournaments)[number]) =>
      (b.startsAt ?? -Infinity) - (a.startsAt ?? -Infinity) || a.name.localeCompare(b.name);
    const held = new Set<string>();
    const all = [...tournaments, ...others.flatMap((other) => other?.tournaments ?? []), ...histories.flat()]
      .filter((t) => (held.has(t.id) ? false : (held.add(t.id), true)))
      .sort(newestFirst);
    // A tournament one of its accounts created is never also "helped".
    const helpedOnly = helped.filter((t) => !held.has(t.id)).sort(newestFirst);
    // The leagues these tournaments are in, counted over the WHOLE league
    // (this list holds only this organizer's part of a shared one): what
    // the league tiles say, and how many organizers run each. From the
    // cached list, already read for this request.
    const inLeagues = new Set(
      [...all, ...helpedOnly].flatMap((t) => storedLeagueOf(t)?.id ?? []),
    );
    const everyLeague = inLeagues.size > 0 ? leagueTotalsOf(await loadTournamentEntries()) : {};
    const leagueTotals = Object.fromEntries(
      [...inLeagues].flatMap((id) => (everyLeague[id] ? [[id, everyLeague[id]] as const] : [])),
    );
    // Only an account with a row can be checked on its platform, and only
    // start.gg is checked today (the scraper's organizer refresh).
    const refreshable = organizer
      ? accounts.filter((a) => a.source === "startgg").map((a) => a.rowId)
      : [];
    return (
      <OrganizerView
        signedIn={userId !== null}
        name={profile.name}
        logoUrl={account?.logoUrl ?? null}
        bannerUrl={account?.bannerUrl ?? null}
        lookId={organizer ? `organizer:${organizer.number}` : profile.id}
        platform={
          accountUrl && sources.length === 1
            ? { label: SOURCE_LABELS[sources[0]] ?? sources[0], url: accountUrl }
            : null
        }
        description={profile.description.trim() || account?.description || null}
        links={account?.links ?? []}
        tournaments={all}
        helped={helpedOnly}
        leagueTotals={leagueTotals}
        refresh={organizer && refreshable.length > 0 ? { number: organizer.number, accounts: refreshable } : null}
        initialLayout={asTournamentLayout(cookieJar.get(TOURNAMENT_LAYOUT_COOKIE)?.value)}
        shareUrl={`https://${host}${path}`}
        crumbs={leagueCrumbs(profile.name, path)}
      />
    );
  }

  // Who runs it, for the banner's organizer bubble and the Details line:
  // the organizer's page on this site, found through one of the league's own
  // tournaments that names that account. A league that is its own organizer
  // (LeagueOS) and a circuit have none.
  const organizerRow =
    showOrganizer && !isCircuit
      ? (tournaments.find((t) => t.source && t.organizerUrl && t.organizer?.trim() === organizerName) ?? null)
      : null;
  const organizerAccount = organizerRow ? await getOrganizerRecord(organizerRow.id) : null;
  const organizerHref =
    organizerRow?.source == null
      ? null
      : organizerAccount?.number != null && organizerRow.source !== "leagueos"
        ? organizerUsersPath(organizerAccount.number)
        : organizerPagePath(organizerRow.source, outboundLink(organizerRow.organizerUrl), null);

  // A league several organizer accounts run together: the bubble opens the
  // list of all of them, each linking to its own page (owner-approved
  // drawing, 2026-12-26). Accounts, never names (lib/league-shared.ts). The
  // stored profile (logo, number) is read for the first few; the rest show
  // the default logo and the address that moves to their number.
  const runBy = showOrganizer && !isCircuit ? leagueOrganizers(tournaments) : [];
  const sharedBy =
    runBy.length > 1
      ? await Promise.all(
          runBy.slice(0, ORGANIZERS_LISTED).map(async (account, index) => {
            const stored = index < ORGANIZER_PROFILES_READ ? await getOrganizerRecord(account.tournamentId) : null;
            return {
              name: account.name,
              logoUrl: stored?.logoUrl ?? null,
              href:
                stored?.number != null && account.source !== "leagueos"
                  ? organizerUsersPath(stored.number)
                  : organizerPagePath(account.source, outboundLink(account.organizerUrl), null),
            };
          }),
        )
      : [];

  // Cost and prizes, as far as the platform states them. A figure that does
  // not cover every tournament says how many it covers; amounts in different
  // units are never added up, and no stated fee is never "Free".
  const moneyStats: LeagueStat[] = [];
  if (money?.fee) {
    const { min, max, stated, currency } = money.fee;
    const amount = (n: number) => (n === 0 ? "Free" : currency ? `${n} ${currency}` : String(n));
    const range = min === max ? amount(max) : `${amount(min)} to ${amount(max)}`;
    const part = stated < money.tournaments ? ` (${stated} of ${money.tournaments} tournaments)` : "";
    moneyStats.push({ label: "Entry fee", value: `${range}${part}` });
  }
  if (money?.prize) {
    const { stated, total, unit } = money.prize;
    const part = stated < money.tournaments ? ` (${stated} of ${money.tournaments} tournaments)` : "";
    moneyStats.push({
      label: stated === 1 ? "Prize pool" : "Prize pools",
      value: total != null && unit ? `${total.toLocaleString("en-US")} ${unit}${part}` : `${stated} of ${money.tournaments} tournaments`,
    });
  }
  const stats: LeagueStat[] = [
    { label: "Type", value: kindLabel },
    // Who runs it is the organizer bubble in the banner and nowhere else
    // (owner, 2026-12-26: "We don't need to 'organized by' in the details
    // anymore"). The bubble is shown on exactly the pages this line was,
    // and on a shared league it says "+N" and opens the list, so Details
    // carries no organizer count either (the drawing had an "Organizers"
    // line; taken out the same day to keep the organizer in one place).
    ...(isCircuit && circuitLeagues.length > 0
      ? [{ label: circuitLeagues.length === 1 ? "League" : "Leagues", value: String(circuitLeagues.length) }]
      : []),
    // Tournaments, not cards: a tournament that runs several games has a card
    // for each and counts once.
    { label: "Tournaments", value: String(tournamentCount(tournaments)) },
    ...(games.length
      ? [{ label: games.length === 1 ? "Game" : "Games", value: games.length === 1 ? games[0] : String(games.length) }]
      : []),
    // Where it runs: the stored place of each tournament, else the region
    // its title names (an online league's regional editions store none).
    ...(regions.names.length > 0
      ? [{
          label: regions.names.length === 1 ? "Region" : "Regions",
          value: regions.names.join(", "),
        }]
      : []),
    ...(dates ? [{ label: "Dates", value: dates }] : []),
    ...moneyStats,
    ...(sources.length === 1
      ? [{ label: "Source", value: SOURCE_LABELS[sources[0]] ?? sources[0] }]
      : []),
  ];

  // The league's links, once each: its own record's, then the website a
  // claimed profile gives.
  const website = outboundLink(profile.website);
  const links = [...(record?.links ?? [])];
  if (website && website !== organizerUrl && !links.some((l) => l.url === website)) {
    links.push({ label: "Website", url: website });
  }

  // All, Active and Concluded, worked out here so "now" is read once and
  // the view's first render matches this HTML.
  const views = leagueViews(tournaments, Date.now());
  const path = profilePath(profile.id);

  return (
    <LeagueView
      signedIn={userId !== null}
      title={profile.name}
      statusLabel={lifecycle.status}
      statusLive={lifecycle.statusLive}
      // The league's own art where its record has some; else the newest
      // tournament's banner, as the Series tab's card shows it.
      bannerUrl={record?.bannerUrl ?? firstBanner(tournaments)}
      lookId={profile.id}
      stats={stats}
      platform={
        record?.url && sources.length === 1
          ? { label: SOURCE_LABELS[sources[0]] ?? sources[0], url: record.url }
          : null
      }
      // A claimed profile's own words first, then the league's own record.
      // Never a tournament's description: that is one tournament's text.
      description={profile.description.trim() || record?.description || null}
      links={links}
      // A circuit's leagues, or the circuits a league is part of: links to
      // their own pages.
      related={
        isCircuit
          ? circuitLeagues.map((league) => ({ label: league.name, href: profilePath(league.id), count: league.stops }))
          : circuits.map((circuit) => ({ label: `Circuit: ${circuit.name}`, href: profilePath(circuit.id) }))
      }
      organizer={
        showOrganizer && !isCircuit && organizerName
          ? { name: organizerName, logoUrl: organizerAccount?.logoUrl ?? null, href: organizerHref }
          : null
      }
      organizers={sharedBy}
      views={views}
      defaultView={defaultLeagueView(views)}
      emptyLabel={(isLeague ? "League" : kindLabel).toLowerCase()}
      shareUrl={`https://${host}${path}`}
      crumbs={leagueCrumbs(profile.name, path)}
    />
  );
}
