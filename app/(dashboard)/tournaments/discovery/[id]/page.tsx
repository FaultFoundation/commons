import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { sourceKey } from "@/components/brand/SourceLogo";
import { LeagueView, type LeagueStat } from "@/components/dashboard/series/LeagueView";
import {
  SOURCE_LABELS,
  formatDateRange,
} from "@/components/dashboard/tournaments/tournament-view-shared";
import { discoveryFollowIds } from "@/lib/discovery";
import { profilePath } from "@/lib/discovery-shared";
import { getLeagueMoney, getLeagueRecord } from "@/lib/league";
import { regionsOf } from "@/lib/regions-shared";
import { defaultSeasonKey, leagueSeasons } from "@/lib/league-shared";
import { outboundLink } from "@/lib/outbound-links";
import { SITE_NAME, leagueCrumbs } from "@/lib/seo-shared";
import { getSeriesProfile, preferredTournament } from "@/lib/series-profile";
import { tournamentCount } from "@/lib/series-status";
import { getSessionCached } from "@/lib/session";

export const dynamic = "force-dynamic";

// Public (lib/public-paths.ts) but not indexed. Most of these groupings are
// inferred, revisable suggestions, not verified identity, and every tournament
// in one is already indexable at its own canonical URL. A LeagueOS league is
// the platform's own object, so indexing that kind is a decision still to
// make, not a technical limit. Not disallowed in
// robots.txt either, or crawlers couldn't see this noindex.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const series = await getSeriesProfile(id);
  return {
    title: { absolute: `${SITE_NAME} | ${series?.profile.name ?? "League"}` },
    robots: { index: false },
  };
}

/** The value most of `values` share, with the first seen winning a tie. */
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
export default async function LeaguePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSessionCached();
  const userId = session?.user.id ?? null;

  const { id: routeId } = await params;
  const series = await getSeriesProfile(routeId);
  if (!series) notFound();
  const { profile, tournaments, lifecycle, isLeague, kindLabel, circuitLeagues, circuits } = series;

  const [record, money, follows, requestHeaders] = await Promise.all([
    getLeagueRecord(profile.id),
    getLeagueMoney(tournaments.filter((t) => t.source).map((t) => t.id)),
    userId ? discoveryFollowIds(userId) : Promise.resolve<string[]>([]),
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
  // Cost and prizes, as far as the platform states them. A figure that does
  // not cover every tournament says how many it covers; amounts in different
  // units are never added up, and no stated fee is never "Free".
  const moneyStats: LeagueStat[] = [];
  if (money?.fee) {
    const { min, max, stated, currency } = money.fee;
    const amount = (n: number) => (n === 0 ? "Free" : currency ? `${n} ${currency}` : String(n));
    const range = min === max ? amount(max) : `${amount(min)} to ${amount(max)}`;
    const part = stated < money.tournaments ? ` (${stated} of ${money.tournaments} tournaments)` : "";
    moneyStats.push({ label: "Entry fee", value: `${range}${part}`, title: currency || max === 0 ? undefined : "The platform states the fee without a currency" });
  }
  if (money?.prize) {
    const { stated, total, unit, units } = money.prize;
    const part = stated < money.tournaments ? ` (${stated} of ${money.tournaments} tournaments)` : "";
    moneyStats.push({
      label: stated === 1 ? "Prize pool" : "Prize pools",
      value: total != null && unit ? `${total.toLocaleString("en-US")} ${unit}${part}` : `${stated} of ${money.tournaments} tournaments`,
      title: total == null ? units.slice(0, 6).join(", ") : undefined,
    });
  }
  const stats: LeagueStat[] = [
    { label: "Type", value: kindLabel },
    ...(showOrganizer && !isCircuit
      ? [{ label: "Organizer", value: organizerName, href: organizerUrl }]
      : []),
    ...(isCircuit && circuitLeagues.length > 0
      ? [{ label: circuitLeagues.length === 1 ? "League" : "Leagues", value: String(circuitLeagues.length) }]
      : []),
    // Tournaments, not cards: a tournament that runs several games has a card
    // for each and counts once.
    { label: "Tournaments", value: String(tournamentCount(tournaments)), hi: true },
    ...(games.length
      ? [{ label: games.length === 1 ? "Game" : "Games", value: games.length === 1 ? games[0] : String(games.length) }]
      : []),
    // Where it runs: the stored place of each tournament, else the region
    // its title names (an online league's regional editions store none).
    ...(regions.names.length > 0
      ? [{
          label: regions.names.length === 1 ? "Region" : "Regions",
          value: regions.names.length <= 2 ? regions.names.join(", ") : String(regions.names.length),
          title: regions.names.join(", "),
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

  // A profile that gathers years of tournaments (a LeagueOS league, an
  // organizer's catalogue) is shown a season at a time; a platform's own
  // league or an inferred series is one season already.
  const seasons = leagueSeasons(tournaments, {
    split: profile.kind === "organization" || profile.id.startsWith("series:leagueos:"),
  });
  const path = profilePath(profile.id);

  return (
    <LeagueView
      // Only what the view renders crosses to the client. A claimed profile's
      // `ownerId` is a member's user id; on a public page it stays here,
      // reduced to the two booleans the actions need.
      profile={{
        id: profile.id,
        kind: profile.kind,
        name: profile.name,
        description: profile.description,
        website: profile.website,
      }}
      claimable={profile.kind === "organization" && !profile.ownerId}
      signedIn={userId !== null}
      following={follows.includes(profile.id)}
      // `userId !== null` first: an unclaimed profile's ownerId is null too,
      // and null === null would hand every signed-out visitor the edit form.
      canEdit={userId !== null && profile.ownerId === userId}
      title={profile.name}
      statusLabel={lifecycle.status}
      statusLive={lifecycle.statusLive}
      // The league's own art where its record has some; else the newest
      // tournament's banner, as the Series tab's card shows it.
      bannerUrl={record?.bannerUrl ?? tournaments.find((t) => t.bannerUrl)?.bannerUrl ?? null}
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
      seasons={seasons}
      defaultSeason={defaultSeasonKey(seasons, preferredTournament(tournaments)?.id ?? null)}
      emptyLabel={(isLeague ? "League" : kindLabel).toLowerCase()}
      shareUrl={`https://${host}${path}`}
      crumbs={leagueCrumbs(profile.name, path)}
    />
  );
}
