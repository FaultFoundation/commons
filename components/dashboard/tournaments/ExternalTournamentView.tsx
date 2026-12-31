import { TournamentBannerImage } from "./TournamentBannerImage";
import Link from "next/link";
import { TwoRows, fitScale } from "@/components/TwoRows";
import { OrganizerBubble } from "./OrganizerBubble";
import { LocalDateRange, LocalDateTime } from "@/components/LocalDateTime";
import { DetailsPanel } from "./DetailsPanel";
import { TOURNAMENT_FORMAT_LABELS } from "@/lib/tournaments-shared";
import { Fragment, type CSSProperties, type ReactNode } from "react";

import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { sourceKey } from "@/components/brand/SourceLogo";
import { AboutLayout } from "@/components/dashboard/tournaments/AboutLayout";
import { ExternalBracket } from "@/components/dashboard/tournaments/ExternalBracket";
import { RoundRobinView, RoundRobinRounds } from "@/components/dashboard/tournaments/RoundRobinView";
import { SwissView } from "@/components/dashboard/tournaments/SwissView";
import { Markdown } from "@/components/dashboard/tournaments/Markdown";
import { RulebookCheck } from "@/components/dashboard/tournaments/RulebookCheck";
import { RulesFold } from "@/components/dashboard/tournaments/RulesFold";
import { ExternalTournamentRefresh } from "@/components/dashboard/tournaments/ExternalTournamentRefresh";
import { ShareBar } from "@/components/dashboard/tournaments/ShareBar";
import { TournamentLinkTracker } from "@/components/dashboard/tournaments/TournamentLinkTracker";
import {
  TournamentChrome,
  type TournamentTab,
} from "@/components/dashboard/tournaments/TournamentChrome";
import { TopFinishers } from "@/components/dashboard/tournaments/TopFinishers";
import { StandingsTable } from "@/components/dashboard/tournaments/StandingsTable";
import { TournamentOverview } from "@/components/dashboard/tournaments/TournamentOverview";
import type {
  FinisherEntry,
  ResultRow,
} from "@/components/dashboard/tournaments/tournament-view-shared";
import {
  SOURCE_LABELS,
  externalScoreLabels,
  formatDateRange,
  ruleSectionTitle,
  rulesTextIsLong,
} from "@/components/dashboard/tournaments/tournament-view-shared";
import {
  compareOrderKeys,
  connectedComponents,
  hasFeedGraph,
  minOrderKey,
} from "@/lib/bracket-graph-shared";
import { resolveExternalFormat, externalFormatStages } from "@/lib/tournament-format";
import { readRegion, storedRegionLabel } from "@/lib/regions-shared";
import { profilePath } from "@/lib/discovery-shared";
import { outboundHost, outboundLink, outboundRel } from "@/lib/outbound-links";
import { placeText, tournamentListPath, type Crumb } from "@/lib/seo-shared";
import { StageTabs, type StageTab } from "@/components/dashboard/tournaments/StageTabs";
import {
  computeRRStandings,
  rrEntrantId,
  rrGroupsFromExternal,
  type RRGroup,
} from "@/lib/round-robin-shared";
import { SITE_ONLY } from "@/lib/tournaments-shared";
import { isGoStage, signUpsOpen, TOURNAMENT_STAGE_LABELS, tournamentStage } from "@/lib/tournament-stage";
import type {
  ExternalTournamentDetail,
  ExternalTournamentMatch,
} from "@/lib/external-tournaments";

// The branded Commons view for an external (start.gg / FACEIT) tournament,
// rendered entirely from the cen-sql projection. The hero (banner behind the
// title, then a meta row and the tournament's own known-links) is always
// visible; everything else lives in in-page tabs (Overview / Bracket /
// Standings / Rules) via TournamentChrome — the same shell the internal
// Challonge view uses, so the two are visually identical. It never calls a
// provider itself; freshness comes from the scraper's projection (and, layered
// on top, the on-demand refresh in ExternalTournamentRefresh).

/** A date and time for the Details panel, in the visitor's own zone
    (components/LocalDateTime.tsx), or null for no date. */
function formatDateTime(date: Date | null): ReactNode {
  return date && Number.isFinite(date.getTime()) ? <LocalDateTime ms={date.getTime()} /> : null;
}

/** The Recent Results corner stamp — "Sep 4, 2026, @ 5:00 pm EST".
    Deliberately pinned to the org's zone (Intl picks EST/EDT itself) rather
    than left to the Worker's UTC: this is server-rendered like every other date
    here (see ScheduleView's note), and a bare clock time with no zone on it is
    worse than one labelled in the zone the org actually schedules in. Degrades
    to a plain date if a runtime ever lacks the zone database. */
const RESULT_TIME_ZONE = "America/New_York";

function formatResultDateTime(date: Date | null): string | null {
  if (!date) return null;
  try {
    const day = date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: RESULT_TIME_ZONE,
    });
    const time = date
      .toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: RESULT_TIME_ZONE,
        timeZoneName: "short",
      })
      .replace(/\bAM\b/, "am")
      .replace(/\bPM\b/, "pm");
    return `${day}, @ ${time}`;
  } catch {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
}

/** The scraper's shortest on-open lease (its refresh.ts): a tournament read
    this recently is not read again, whoever asks. */
const SCRAPER_SHORTEST_LEASE_MS = 2 * 60 * 1000;

/** A compact human range for the header — "Aug 30 – 31, 2026", collapsing a
    shared month/year. Falls back to a single date, or null when there's none. */

/** True when the whole blurb is just a single URL (no prose around it). */
/** What a rules link opens, said on its card before the click. */
const RULE_LINK_KIND = { gdoc: "Google Doc", pdf: "PDF", drive: "Google Drive file", page: "Web page" } as const;

function isBareUrl(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim());
}

/** Render an organizer contact by its type — an email as a mailto, a URL as a
    labelled external link, anything else as plain text. */
function contactNode(contact: string, contactType: string | null): ReactNode {
  const type = contactType?.trim().toLowerCase() ?? "";
  if (type === "email" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
    return <a href={`mailto:${contact}`}>{contact}</a>;
  }
  if (/^https?:\/\//i.test(contact)) {
    const label =
      type === "discord"
        ? "Discord ↗"
        : type === "twitter"
          ? "Twitter / X ↗"
          : type
            ? `${type[0].toUpperCase()}${type.slice(1)} ↗`
            : "Website ↗";
    return (
      <a href={contact} target="_blank" rel="noreferrer noopener" data-ga-link="contact">
        {label}
      </a>
    );
  }
  return contact;
}

/** The event we read placements from — the one with the most standings (a
    multi-event tournament's main event); null when none are placed yet. */
function primaryStandingsEvent(
  events: ExternalTournamentDetail["events"],
): ExternalTournamentDetail["events"][number] | null {
  const withStandings = events.filter((e) =>
    e.standings.some((standing) => standing.placement != null),
  );
  if (withStandings.length === 0) return null;
  return withStandings.sort((a, b) => b.standings.length - a.standings.length)[0];
}

function buildFinishers(events: ExternalTournamentDetail["events"]): FinisherEntry[] {
  const event = primaryStandingsEvent(events);
  if (!event) return [];
  return event.standings
    .filter((s) => s.placement != null && s.placement >= 1 && s.placement <= 3)
    .map((s) => ({
      place: s.placement as number,
      name: s.entrantName,
      logoUrl: s.entrantLogoUrl,
    }));
}

/** Decided matches, most recent first (finals first when untimed) — for the
    bracket-tab Recent Results sidebar. */
function buildRecentResults(events: ExternalTournamentDetail["events"]): ResultRow[] {
  const scored: { row: ResultRow; time: number | null; order: number }[] = [];
  for (const event of events) {
    for (const m of event.matches) {
      if (m.winner == null) continue;
      const [score1, score2] = externalScoreLabels(m);
      scored.push({
        time: m.scheduledAt?.getTime() ?? null,
        order: m.roundOrder == null ? 0 : Math.abs(m.roundOrder),
        row: {
          id: m.id,
          round: m.round,
          dateLabel: formatResultDateTime(m.scheduledAt),
          a: {
            name: m.entrant1Name ?? "TBD",
            logoUrl: m.entrant1LogoUrl,
            score: score1,
            winner: m.winner === 1,
          },
          b: {
            name: m.entrant2Name ?? "TBD",
            logoUrl: m.entrant2LogoUrl,
            score: score2,
            winner: m.winner === 2,
          },
          url: m.url,
        },
      });
    }
  }
  scored.sort(
    (a, b) => (b.time ?? -Infinity) - (a.time ?? -Infinity) || b.order - a.order,
  );
  return scored.slice(0, 50).map((s) => s.row);
}

type DerivedStanding = {
  entrantName: string;
  entrantLogoUrl: string | null;
  placement: number;
};

type DerivedPool = {
  id: string;
  label: string;
  order: number;
  standings: DerivedStanding[];
};

/** Bracket-derived placements when the projection carries no `ext_standings`.
    A plain event is `single` (one ranking); a pool stage is `pools` (one ranking
    per pool, e.g. an Open Qualifier's A1–A4). */
type DerivedResults =
  | { kind: "single"; standings: DerivedStanding[] }
  | { kind: "pools"; pools: DerivedPool[] };

/** Until the scraper collects start.gg's real progression (how many advance per
    pool), a pool's "advancing" entrants default to its winner — the one result
    we can always derive with certainty. Swap for the collected count later. */
const POOL_ADVANCE_DEFAULT = 1;

/**
 * Rank ONE connected bracket's entrants from its decided matches — champion +
 * runner-up from the highest winners-side match (the grand final / final), then
 * the rest by elimination stage (a later losers-bracket exit places higher),
 * ties shared. Null when it isn't a rankable bracket (too few matches / no
 * final). Use stable entrant keys (byes/TBD are skipped).
 */
function rankBracket(
  matches: ExternalTournamentMatch[],
): DerivedStanding[] | null {
  const decided = matches.filter((m) => m.winner === 1 || m.winner === 2);
  if (decided.length < 1) return null;

  type Rec = { key: string; name: string; logo: string | null; losses: number[] };
  const byKey = new Map<string, Rec>();
  const rec = (key: string, name: string, logo: string | null): Rec => {
    let r = byKey.get(key);
    if (!r) {
      r = { key, name, logo, losses: [] };
      byKey.set(key, r);
    }
    if (!r.logo && logo) r.logo = logo;
    return r;
  };

  let final: { winner: string; loser: string; order: number } | null = null;
  for (const m of decided) {
    const n1 = m.entrant1Name?.trim();
    const n2 = m.entrant2Name?.trim();
    if (!n1 || !n2) continue;
    const a = rrEntrantId(n1, m.entrant1Id);
    const b = rrEntrantId(n2, m.entrant2Id);
    if (!a || !b) continue;
    if (a === b) return null;
    const [winner, loser] = m.winner === 1 ? [a, b] : [b, a];
    const winnerName = m.winner === 1 ? n1 : n2;
    const loserName = m.winner === 1 ? n2 : n1;
    const winnerLogo = m.winner === 1 ? m.entrant1LogoUrl : m.entrant2LogoUrl;
    const loserLogo = m.winner === 1 ? m.entrant2LogoUrl : m.entrant1LogoUrl;
    rec(winner, winnerName, winnerLogo);
    rec(loser, loserName, loserLogo).losses.push(m.roundOrder ?? 0);
    const ro = m.roundOrder ?? 0;
    if (ro >= 0 && (!final || ro > final.order)) {
      final = { winner, loser, order: ro };
    }
  }
  if (!final || byKey.size < 2) return null;

  const hasLosers = decided.some((m) => (m.roundOrder ?? 0) < 0);
  const placed: DerivedStanding[] = [];
  const seen = new Set<string>();
  const push = (name: string, placement: number) => {
    if (seen.has(name)) return;
    const r = byKey.get(name);
    if (!r) return;
    seen.add(name);
    placed.push({ entrantName: r.name, entrantLogoUrl: r.logo, placement });
  };
  push(final.winner, 1);
  push(final.loser, 2);

  const elimValue = (r: Rec): number => {
    const losers = r.losses.filter((o) => o < 0);
    const pool = hasLosers && losers.length ? losers : r.losses;
    return pool.reduce((max, o) => Math.max(max, Math.abs(o)), 0);
  };
  const rest = [...byKey.values()]
    .filter((r) => !seen.has(r.key))
    .sort((a, b) => elimValue(b) - elimValue(a));

  let place = placed.length + 1;
  let prev: number | null = null;
  let groupSize = 0;
  for (const r of rest) {
    const v = elimValue(r);
    if (prev !== null && v !== prev) {
      place += groupSize;
      groupSize = 0;
    }
    push(r.key, place);
    groupSize += 1;
    prev = v;
  }
  return placed;
}

/**
 * Derive placements from a COMPLETED bracket when the projection carries no
 * placed standings (bracket tournaments routinely land matches but no
 * `ext_standings`). A single bracket ranks as one list; a multi-pool stage
 * (A1–A4) ranks EACH pool on its own — there's no single champion, so the
 * Overview shows the pool winners, sorted by pool. Pools are split the SAME way
 * the bracket view does: prefer explicit `phaseGroupId`, else infer them as
 * connected components of the feed graph.
 */
function deriveBracketResults(
  events: ExternalTournamentDetail["events"],
  status: string,
): DerivedResults | null {
  if (status !== "completed") return null;
  const all = events
    .flatMap((e) => e.matches)
    .filter((m) => m.winner === 1 || m.winner === 2);
  if (all.length < 2) return null;

  type Group = {
    id: string;
    label: string;
    order: number;
    matches: ExternalTournamentMatch[];
  };
  let groups: Group[];
  if (all.some((m) => m.phaseGroupId)) {
    const byGroup = new Map<
      string,
      { order: number; name: string | null; matches: ExternalTournamentMatch[] }
    >();
    all.forEach((m, index) => {
      const id = m.phaseGroupId ?? "__none__";
      let g = byGroup.get(id);
      if (!g) {
        g = {
          order: m.phaseGroupOrder ?? 1000 + index,
          name: m.phaseGroupName,
          matches: [],
        };
        byGroup.set(id, g);
      }
      g.matches.push(m);
    });
    groups = [...byGroup.entries()]
      .sort((a, b) => a[1].order - b[1].order)
      .map(([id, g], index) => ({
        id,
        label: g.name ? `Pool ${g.name}` : `Pool ${index + 1}`,
        order: g.order,
        matches: g.matches,
      }));
  } else if (hasFeedGraph(all)) {
    groups = connectedComponents(all)
      .map((c) => ({ c, key: minOrderKey(c) }))
      .sort((a, b) => compareOrderKeys(a.key, b.key))
      .map(({ c }, index) => ({
        id: `pool-${index}`,
        label: `Pool ${index + 1}`,
        order: index,
        matches: c,
      }));
  } else {
    // No pool signal (FACEIT, or start.gg before prereqs) — one ranking over the
    // whole bracket, never one "pool" per match.
    groups = [{ id: "single", label: "", order: 0, matches: all }];
  }

  if (groups.length <= 1) {
    const standings = rankBracket(groups[0]?.matches ?? all);
    return standings ? { kind: "single", standings } : null;
  }

  const pools: DerivedPool[] = groups.flatMap((g) => {
    const standings = rankBracket(g.matches);
    return standings && standings.length
      ? [{ id: g.id, label: g.label, order: g.order, standings }]
      : [];
  });
  return pools.length ? { kind: "pools", pools } : null;
}

/** The Overview finishers row from derived results: top-3 for a single bracket,
    or each pool's advancing entrant(s) (labelled by pool) for a pool stage. */
function finishersFromDerived(derived: DerivedResults | null): FinisherEntry[] {
  if (!derived) return [];
  if (derived.kind === "single") {
    return derived.standings
      .filter((s) => s.placement >= 1 && s.placement <= 3)
      .map((s) => ({
        place: s.placement,
        name: s.entrantName,
        logoUrl: s.entrantLogoUrl,
      }));
  }
  return derived.pools.flatMap((pool) =>
    pool.standings.slice(0, POOL_ADVANCE_DEFAULT).map((s) => ({
      place: s.placement,
      name: s.entrantName,
      logoUrl: s.entrantLogoUrl,
      poolLabel: pool.label,
    })),
  );
}

/** Top-of-table finishers for a COMPLETED round robin — a single group's top 3
    (by record), or each group's leader for a multi-group stage (labelled by
    group, like a pool stage). Empty while the event is still running: a current
    leader isn't a final placement. */
/** The provider's placements for a Swiss stage's entrants, keyed the way the
    shared group keys them. Null when the event published none. */
function swissPlacements(events: ExternalTournamentDetail["events"]): Record<string, number> | null {
  const placements: Record<string, number> = {};
  for (const event of events) {
    for (const standing of event.standings) {
      const id = rrEntrantId(standing.entrantName, standing.entrantId);
      if (id && standing.placement != null && placements[id] == null) placements[id] = standing.placement;
    }
  }
  return Object.keys(placements).length ? placements : null;
}

function rrFinishers(groups: RRGroup[], status: string): FinisherEntry[] {
  if (status !== "completed") return [];
  const sections = groups.map((g) => ({
    label: g.label,
    rows: computeRRStandings(g.entrants, g.matches),
  }));
  if (sections.length <= 1) {
    return (sections[0]?.rows ?? [])
      .filter((r) => r.placement >= 1 && r.placement <= 3)
      .map((r) => ({ place: r.placement, name: r.name, logoUrl: r.logoUrl }));
  }
  return sections.flatMap(({ label, rows }) => {
    const leader = rows[0];
    return leader
      ? [{ place: 1, name: leader.name, logoUrl: leader.logoUrl, poolLabel: label }]
      : [];
  });
}

/** The Standings tab body for a round robin — a W–L–Pts table per group (the
    matrix already shows every head-to-head, so this is the summary table). */
function RRStandingsSection({ groups }: { groups: RRGroup[] }) {
  const sections = groups.map((g) => ({
    id: g.id,
    label: g.label,
    rows: computeRRStandings(g.entrants, g.matches),
  }));
  const anyPlayed = groups.some((g) => g.matches.some((m) => m.state === "done"));
  return (
    <>
      {sections.map((section) => (
        <div key={section.id} className="ff-ext-section">
          {section.label ? (
            <h4 className="ff-ext-section__head">{section.label}</h4>
          ) : null}
          <div className="ff-ticket-table-wrap">
            <table className="ff-ticket-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Team</th>
                  <th scope="col">W–L</th>
                  <th scope="col">Pts</th>
                </tr>
              </thead>
              <tbody>
                {section.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.placement}</td>
                    <td>
                      <span className="ff-ext-entrant">
                        {row.logoUrl ? (
                          <img
                            className="ff-ext-entrant__logo"
                            src={row.logoUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                          />
                        ) : null}
                        <span>{row.name}</span>
                      </span>
                    </td>
                    <td>{anyPlayed ? `${row.w}–${row.l}` : "—"}</td>
                    <td>{anyPlayed ? row.pts : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}

export function ExternalTournamentView({
  tournament,
  shareUrl,
  shareMessage,
  crumbs,
}: {
  tournament: ExternalTournamentDetail;
  /** The page's breadcrumb, shown above the hero. The page passes the list its
      BreadcrumbList JSON-LD is made from (lib/seo.ts). */
  crumbs?: Crumb[];
  /** Absolute Commons URL for this tournament, for the ShareBar (same share
      affordance the internal tournament view uses). */
  shareUrl: string;
  shareMessage: string;
}) {
  const now = Date.now();
  const stageFacts = {
    status: tournament.status,
    registrationOpensAt: tournament.facts?.registrationOpensAt?.getTime(),
    registrationClosesAt: tournament.registrationClosesAt?.getTime(),
    signUps: tournament.signUps,
  };
  const stage = tournamentStage(stageFacts, now);
  const source = sourceKey(tournament.source);
  const sourceLabel = SOURCE_LABELS[source] ?? tournament.source;
  const dateRange = formatDateRange(tournament.startAt, tournament.endAt);
  const multiEvent = tournament.events.length > 1;
  // The after-paint top-up, for every visitor. Skipped when the scraper read
  // this tournament completely within its shortest lease: it would answer
  // "fresh" without looking, so a burst of visitors to one link costs one
  // refresh request, not one each.
  const readJustNow =
    tournament.refreshedAt != null &&
    Date.now() - tournament.refreshedAt.getTime() < SCRAPER_SHORTEST_LEASE_MS;

  const totalStandings = tournament.events.reduce(
    (sum, event) => sum + event.standings.length,
    0,
  );
  const hasPlacedStandings = tournament.events.some((event) =>
    event.standings.some((standing) => standing.placement != null),
  );

  // Recognise the FORMAT (framework: lib/tournament-format.ts). A round robin
  // routes the bracket tab to the purpose-built RoundRobinView and takes its own
  // standings; everything else keeps the elimination bracket below.
  const format = resolveExternalFormat(tournament.events);
  const isRoundRobin = format === "round_robin";
  const rrGroups = isRoundRobin ? rrGroupsFromExternal(tournament.events) : [];

  // When the projection carries placed standings, use them; otherwise derive
  // them from the completed bracket. Attendee rows have null placements and do
  // not suppress this fallback. A pool stage derives one ranking per pool.
  // (Round robin has no single "final", so the bracket deriver is skipped.)
  const derived =
    !hasPlacedStandings && (format === "single_elim" || format === "double_elim")
      ? deriveBracketResults(tournament.events, tournament.status)
      : null;
  // LeagueOS standings belong to individual stages, not an overall podium.
  const leagueosRankings = tournament.source === "leagueos"
    ? externalFormatStages(tournament.events).flatMap(stage => stage.events
        .filter(event => event.standings.some(row => row.placement != null && row.placement > 0))
        .map(event => ({ name: stage.name ?? event.name ?? "Stage", finishers: buildFinishers([event]) })))
    : [];
  const finishers: FinisherEntry[] = hasPlacedStandings
    ? buildFinishers(tournament.events)
    : isRoundRobin
      ? rrFinishers(rrGroups, tournament.status)
      : finishersFromDerived(derived);
  const recentResults = buildRecentResults(tournament.events);
  const derivedHasStandings =
    derived != null &&
    (derived.kind === "single"
      ? derived.standings.length > 0
      : derived.pools.length > 0);
  const hasDisplayedPlacements = hasPlacedStandings || derivedHasStandings;

  // Overview "About": the provider's own prose/widget layout, plus a details
  // panel of structured facts. `prose` is a genuine blurb (FACEIT, or a start.gg
  // organizer who wrote one); a lone URL becomes the "Rules" tab instead.
  const hasLayout = tournament.aboutLayout.length > 0;
  const description = tournament.description?.trim() ?? "";
  const ruleSections = tournament.rules ?? [];
  // Rows the scraper wrote while it still let the rules stand in for a
  // missing description hold the rules text as the description: that text is
  // the Rules tab's, not an About.
  const prose =
    description && !isBareUrl(description) && !ruleSections.some((r) => r.text.trim() === description)
      ? description
      : "";
  // A description that is only an address is a rules link, unless the
  // address is a blocked one (lib/outbound-links.ts).
  const rulesUrl = description && isBareUrl(description) ? outboundLink(description) : null;
  const hasAbout = hasLayout || Boolean(prose);

  // The country is a code (start.gg's ISO country, FACEIT's server region),
  // read for the source that stored it. Spell it out and link its list: the
  // country's own page, or the region group when the stored value is the
  // group (FACEIT's NA) or has no page of its own.
  const country = tournament.country;
  const place = readRegion(country, tournament.source);
  const placeKey = place.code ?? place.group;
  const placeName = country ? storedRegionLabel(country, tournament.source) : null;
  const location =
    tournament.city || placeName ? (
      <>
        {/* "Troy, MO", not "Troy": the state is shown wherever the platform
            gave one (owner, 2026-12-26). */}
        {tournament.city ? placeText(tournament.city, tournament.state) : null}
        {tournament.city && placeName ? ", " : null}
        {placeName && placeKey ? (
          <Link href={tournamentListPath({ region: placeKey })} prefetch={false}>
            {placeName}
          </Link>
        ) : (
          placeName
        )}
      </>
    ) : null;
  const stageFormats = externalFormatStages(tournament.events);
  if (tournament.source === "leagueos") {
    const firstMatch = (stage: typeof stageFormats[number]) => Math.min(...stage.events.flatMap(e => e.matches)
      .map(m => m.scheduledAt?.getTime()).filter((date): date is number => date != null && Number.isFinite(date)));
    stageFormats.sort((a, b) => firstMatch(a) - firstMatch(b));
  }
  const details: { label: string; node: ReactNode }[] = [{
    label: "Format",
    node: format ? TOURNAMENT_FORMAT_LABELS[format] : stageFormats.length > 1
      ? stageFormats.map(stage => `${stage.name ?? "Stage"}: ${stage.format ? TOURNAMENT_FORMAT_LABELS[stage.format] : "Unconfirmed"}`).join(" · ")
      : "Unconfirmed",
  }];
  // Each tournament links its game's filtered list — how search engines (and
  // people) get from one event to every other event in that game.
  if (tournament.game) {
    details.push({
      label: "Game",
      node: (
        <Link href={tournamentListPath({ game: tournament.game })} prefetch={false}>
          {tournament.game}
        </Link>
      ),
    });
  }
  if (location) details.push({ label: "Location", node: location });
  // Facts the provider shows on its website and does not return through its
  // API (FACEIT's entry requirements and forfeits): never "free", never "no
  // forfeits", but a link to the page that does say. See SITE_ONLY.
  const checkOnProvider = tournament.url ? (
    <a href={tournament.url} target="_blank" rel="noreferrer noopener" data-ga-link="provider">
      Check on {sourceLabel} ↗
    </a>
  ) : (
    `Check on ${sourceLabel}`
  );
  // The dates in the order they happen: sign-ups open, sign-ups close, starts,
  // ends. The sign-up dates show until the tournament starts, a past one in
  // the past tense, and after that only while late sign-ups are open.
  if (stage === "announced" || stage === "signup" || stage === "signup_closed" || signUpsOpen(stageFacts, now)) {
    const opensAt = tournament.facts?.registrationOpensAt ?? null;
    const closesAt = tournament.registrationClosesAt;
    const opens = formatDateTime(opensAt);
    const closes = formatDateTime(closesAt);
    if (opensAt && opens) {
      // An opening time that has passed on a tournament nobody can sign up
      // for yet is a date the platform did not keep: not stated as "opened".
      if (opensAt.getTime() > now) details.push({ label: "Sign-ups open", node: opens });
      else if (stage !== "announced") details.push({ label: "Sign-ups opened", node: opens });
    }
    // Announced with no opening time ahead: the platform's page is the only
    // place that can say when.
    if (stage === "announced" && !(opensAt && opensAt.getTime() > now)) {
      details.push({ label: "Sign-ups", node: checkOnProvider });
    }
    // Closed ahead of its listed time: the tag says so, and the listed time no
    // longer means anything.
    if (closesAt && closes && !(stage === "signup_closed" && closesAt.getTime() > now)) {
      details.push({ label: closesAt.getTime() > now ? "Sign-ups close" : "Sign-ups closed", node: closes });
    }
  }
  const startsAt = formatDateTime(tournament.startAt);
  if (startsAt) details.push({ label: "Starts", node: startsAt });
  const endsAt = formatDateTime(tournament.endAt);
  if (endsAt) details.push({ label: "Ends", node: endsAt });
  if (tournament.numAttendees != null) {
    details.push({ label: "Entrants", node: String(tournament.numAttendees) });
  }
  // What else the provider's page states. Each line shows only when the
  // provider gave a value. The fee is the exception: on start.gg and LeagueOS
  // no fee above 0 reads "Cost not listed", never "Free" and never nothing.
  const facts = tournament.facts;
  if (facts?.online != null) {
    details.push({ label: "Played", node: facts.online ? "Online" : "In person" });
  }
  if (facts?.venue) details.push({ label: "Venue", node: facts.venue });
  if (facts?.teamSize) {
    const { min, max } = facts.teamSize;
    details.push({ label: "Team size", node: min === max ? `${min}v${min}` : `${min} to ${max} players` });
  }
  if (facts?.entrantCap) details.push({ label: "Entrant cap", node: String(facts.entrantCap) });
  if (facts?.fee) {
    const { min, max, currency } = facts.fee;
    // start.gg states a fee without its currency: the number alone, and
    // where to find the rest, never a guessed "$".
    const money = (n: number) => (currency ? `${n} ${currency}` : `${n} (currency on ${sourceLabel})`);
    // Some events state no fee: say so, or one event's price reads as the
    // price of all of them.
    const others = facts.feeOtherEventsNotListed ? "; other events not listed" : "";
    details.push({
      label: "Entry fee",
      node: (min === max ? money(max) : `${money(min)} to ${money(max)}, by event`) + others,
    });
  } else if (facts?.costNotListed) {
    // The platform states no fee above 0. Never "Free".
    details.push({ label: "Entry fee", node: "Cost not listed" });
  }
  const checkinAt = facts?.checkinStartsAt;
  if (checkinAt && checkinAt.getTime() > Date.now()) {
    const label = formatDateTime(checkinAt);
    if (label) details.push({ label: "Check-in opens", node: label });
  }
  if (tournament.entryRequirement) {
    details.push({
      label: "Entry",
      node:
        tournament.entryRequirement === SITE_ONLY
          ? checkOnProvider
          : // A pass or membership is named, not priced: the price and terms
            // of a pass change (owner, 2026-12-22).
            `Requires a ${sourceLabel} pass`,
    });
  }
  if (tournament.forfeits === SITE_ONLY) {
    details.push({ label: "Forfeits", node: checkOnProvider });
  }
  if (tournament.streamUrl) {
    details.push({
      label: "Stream",
      node: (
        <a href={tournament.streamUrl} target="_blank" rel="noreferrer noopener" data-ga-link="stream">
          Watch live ↗
        </a>
      ),
    });
  }
  if (tournament.contact) {
    details.push({
      label: "Contact",
      node: contactNode(tournament.contact, tournament.contactType),
    });
  }
  if (tournament.prizePool) {
    details.push({ label: "Prize pool", node: tournament.prizePool });
  }
  // The payout by place, as each event states it: an amount in the
  // provider's own unit, or only the share of the pot where that is all it
  // gives. Nothing is converted or added up.
  const prizes = tournament.facts?.prizes ?? [];
  if (prizes.length > 0) {
    const place = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
    details.push({
      label: "Prizes",
      node: (
        <>
          {prizes.map((event, index) => (
            <span key={index} style={{ display: "block" }}>
              {prizes.length > 1 && event.event ? `${event.event}: ` : null}
              {event.places
                .map((p) =>
                  p.amount != null
                    ? `${place(p.placement)} ${p.amount}${p.unit ? ` ${p.unit}` : ""}`
                    : `${place(p.placement)} ${p.percent}%`,
                )
                .join(" · ")}
            </span>
          ))}
        </>
      ),
    });
  }
  // The way back to the league: a tournament page has no league view of its
  // own, so picking another of the league's tournaments starts from its page.
  if (tournament.league) {
    details.push({
      label: "League",
      node: (
        <Link href={profilePath(tournament.league.profileId)} prefetch={false}>
          {tournament.league.name}
        </Link>
      ),
    });
  }
  // The banner drops facts that do not fit its one line; each is here too.
  details.push({ label: "Source", node: sourceLabel });
  // No "Organized by" line (owner, 2026-12-26): the organizer bubble in the
  // banner says who runs it, on every page that has an organizer at all.
  if (tournament.links.length) {
    details.push({
      label: "Links",
      node: (
        <>
          {tournament.links.map((link, index) => (
            <Fragment key={link.url}>
              {index > 0 ? " · " : ""}
              <a href={link.url} target="_blank" rel="noreferrer noopener" data-ga-link="social">
                {link.label} ↗
              </a>
            </Fragment>
          ))}
        </>
      ),
    });
  }

  // The organizer bubble (owner-approved drawing C, 2026-12-22): a raised
  // card in the banner's free space on the right; on a phone it sits right
  // under the banner art, above the facts. It links to the organizer's page
  // on this site (OrganizerView); with no organizer
  // account stored it is not a link. With no stored
  // logo it is the name-only version: no logo is invented.
  const card = tournament.organizerCard;
  const organizerBubble = (place: "banner" | "body") =>
    tournament.organizer ? (
      <OrganizerBubble
        place={place}
        name={tournament.organizer}
        logoUrl={card?.logoUrl ?? null}
        href={tournament.organizerPage ?? null}
      />
    ) : null;

  const header = (
    <section className="ff-thero">
      <div className="ff-thero__banner">
        <TournamentBannerImage url={tournament.bannerUrl} lookId={tournament.id} className="ff-thero__banner-img" eager />
        <div className="ff-thero__head">
          {/* Tablet and desktop: the organizer on the banner art, beside the
              status tag and the title. The row stretches it, so it runs from
              the top of the tag to the bottom of the title (owner,
              2026-12-25: larger and clearer than title height alone) and
              ends at the same right edge as everything below. (On a phone it
              is the copy in the body; CSS shows one of the two.) */}
          <div className="ff-thero__titlerow">
            <div className="ff-thero__titlecol">
              <span
                className={`ff-thero__status${isGoStage(stage) ? " ff-thero__status--live" : stage === "cancelled" ? " ff-thero__status--cancelled" : ""}`}
              >
                {TOURNAMENT_STAGE_LABELS[stage]}
              </span>
              {/* The page's one h1. */}
              <TwoRows as="h1" className="ff-thero__title" text={tournament.name} />
            </div>
            {organizerBubble("banner")}
          </div>
        </div>
      </div>
      <div className="ff-thero__body">
        <div className="ff-thero__row">
        <div className="ff-thero__left">
        <div className="ff-thero__meta">
          <div className="ff-thero__stats">
            {tournament.game ? (
              <div className="ff-stat">
                <span className="ff-stat__label">Game</span>
                <span className="ff-stat__value">{tournament.game}</span>
              </div>
            ) : null}
            <div className="ff-stat">
              <span className="ff-stat__label">Entrants</span>
              <span className="ff-stat__value ff-stat__value--hi">
                {tournament.numAttendees ?? "—"}
              </span>
            </div>
            {dateRange ? (
              <div className="ff-stat">
                <span className="ff-stat__label">Dates</span>
                <span className="ff-stat__value">
                  <LocalDateRange start={tournament.startAt?.getTime() ?? null} end={tournament.endAt?.getTime() ?? null} />
                </span>
              </div>
            ) : null}
            <div className="ff-stat">
              <span className="ff-stat__label">Source</span>
              <span className="ff-stat__value">{sourceLabel}</span>
            </div>
          </div>
        </div>
        <div className="ff-thero__actions">
          {tournament.url ? (
            <a
              className="ff-btn ff-btn--outline ff-btn--sm"
              href={tournament.url}
              target="_blank"
              rel="noreferrer noopener"
              data-ga-link="provider"
            >
              View on {sourceLabel}
            </a>
          ) : null}
          {readJustNow ? null : <ExternalTournamentRefresh id={tournament.id} />}
          {tournament.rulebooks ? (
            <RulebookCheck id={tournament.id} documents={tournament.rulebooks.ids.join(" ")} version={tournament.rulebooks.version} />
          ) : null}
          <ShareBar
            url={shareUrl}
            title={tournament.name}
            message={shareMessage}
            // The tournament's own accounts: its stored links, and its
            // contact when that is an address (a Discord invite).
            socials={[
              ...tournament.links,
              ...(tournament.contact && /^https:\/\//i.test(tournament.contact) ? [{ url: tournament.contact }] : []),
            ]}
          />
        </div>
        </div>
        {organizerBubble("body")}
        </div>
      </div>
    </section>
  );

  const aboutBubble = hasAbout ? (
    <Bubble title="About" className="ff-toverview__about">
      {hasLayout ? (
        <AboutLayout rows={tournament.aboutLayout} />
      ) : (
        <div className="ff-ext-about">
          <Markdown source={prose} />
        </div>
      )}
    </Bubble>
  ) : null;

  const detailsBubble = details.length ? (
    <DetailsPanel details={details} className="ff-toverview__facts" />
  ) : null;

  // Overview: About on the left, Details + Recent Results stacked on the right.
  // TournamentOverview (client) measures the bubbles and caps Recent Results to
  // stop at the About bubble's bottom, its list scrolling inside.
  const overview = (
    <div className="ff-tpanel">
      {/* LeagueOS positions are stage-local source standings, not an overall
          podium across independent divisions (and may lag match results). */}
      {tournament.status === "completed" && (tournament.source === "leagueos"
        ? leagueosRankings.map((stage, index) => <TopFinishers key={index} finishers={stage.finishers} label={`${stage.name} · Top standings`} />)
        : <TopFinishers finishers={finishers} />)}
      <TournamentOverview
        about={aboutBubble}
        details={detailsBubble}
        results={recentResults}
      />
    </div>
  );

  // Preserve provider stage names and order; show populated stages before
  // announced stages that do not have a schedule yet.
  const multiStage = stageFormats.length > 1;
  const bracketStageCount = stageFormats.filter(
    (s) => s.format === "single_elim" || s.format === "double_elim",
  ).length;
  const stageTabs: StageTab[] = [];
  for (const stage of stageFormats) {
    const fmt = stage.format;
    const stageName = stage.name?.trim() || null;
    if (fmt === "round_robin") {
      const groups = rrGroupsFromExternal(stage.events);
      if (!groups.length) stageTabs.push({
        key: stage.id,
        pending: true,
        label: stageName ?? "Round robin",
        node: <RoundRobinView groups={[]} />,
      });
      groups.forEach((group, index) => {
        stageTabs.push({
          key: `${stage.id}:${group.id}`,
          label: groups.length > 1
            ? [multiStage ? stageName : null, group.label || `Pool ${index + 1}`].filter(Boolean).join(" · ")
            : stageName ?? "Round robin",
          node: <RoundRobinView groups={[group]} />,
        });
      });
    } else if (fmt === "swiss") {
      // One tab per group, like round-robin pools. The provider's placements
      // belong to the whole event, so the record flow shows them only when this
      // Swiss is the event's one stage.
      const groups = rrGroupsFromExternal(stage.events, false).filter(group => group.entrants.length);
      const placements = multiStage ? null : swissPlacements(stage.events);
      if (!groups.length) stageTabs.push({
        key: stage.id,
        pending: true,
        label: stageName ?? "Swiss",
        node: <SwissView group={{ id: stage.id, label: "", entrants: [], matches: [] }} />,
      });
      groups.forEach((group, index) => {
        stageTabs.push({
          key: `${stage.id}:${group.id}`,
          pending: !group.matches.length,
          label: groups.length > 1
            ? [multiStage ? stageName : null, group.label || `Pool ${index + 1}`].filter(Boolean).join(" · ")
            : stageName ?? "Swiss",
          node: <SwissView group={group} placements={placements} />,
        });
      });
    } else if (!fmt) {
      stageTabs.push({
        key: stage.id,
        pending: !stage.events.some(event => event.matches.length),
        label: stageName ?? "Rounds",
        node: (
          <Bubble title="Rounds and Matches · Format unconfirmed" span="full">
            <RoundRobinRounds groups={rrGroupsFromExternal(stage.events, false)} />
          </Bubble>
        ),
      });
    } else {
      const formatLabel = TOURNAMENT_FORMAT_LABELS[fmt];
      const title =
        multiStage && stageName
          ? `${stageName} · ${formatLabel} Bracket`
          : `${formatLabel} Bracket`;
      stageTabs.push({
        key: stage.id,
        pending: !stage.events.some(event => event.matches.length),
        label: bracketStageCount === 1 ? "Finals" : stageName ?? formatLabel,
        node: (
          <Bubble title={title} className="ff-bubble--divided">
            <ExternalBracket
              events={stage.events}
              format={fmt}
              source={tournament.source}
              storageKey={`${tournament.id}:${stage.id}`}
            />
          </Bubble>
        ),
      });
    }
  }
  const bracket = (
    <StageTabs
      tabs={stageTabs.sort((a,b) => Number(Boolean(a.pending)) - Number(Boolean(b.pending)))}
      storageKey={tournament.id}
    />
  );

  const standings = (
    <Bubble
      title={isRoundRobin || tournament.source === "leagueos" ? "Standings" : hasDisplayedPlacements ? "Final Standings" : "Entrants"}
      span="full"
    >
      {isRoundRobin && !hasPlacedStandings ? (
        <RRStandingsSection groups={rrGroups} />
      ) : !hasPlacedStandings && derived ? (
        derived.kind === "single" ? (
          <div className="ff-ext-section">
            <StandingsTable
              rows={derived.standings}
              showPlace={hasDisplayedPlacements}
            />
          </div>
        ) : (
          derived.pools.map((pool) => (
            <div key={pool.id} className="ff-ext-section">
              <h4 className="ff-ext-section__head">{pool.label}</h4>
              <StandingsTable
                rows={pool.standings.map((s) => ({
                  ...s,
                  advancing: s.placement <= POOL_ADVANCE_DEFAULT,
                }))}
                showPlace
              />
            </div>
          ))
        )
      ) : totalStandings > 0 ? (
        tournament.events.map((event) =>
          event.standings.length === 0 ? null : (
            <div key={event.id} className="ff-ext-section">
              {multiEvent && event.name ? (
                <h4 className="ff-ext-section__head">{event.name}</h4>
              ) : null}
              <StandingsTable
                rows={event.standings.map((s) => ({
                  entrantName: s.entrantName,
                  entrantLogoUrl: s.entrantLogoUrl,
                  placement: s.placement,
                  record: s.record,
                }))}
                showPlace={hasDisplayedPlacements}
              />
            </div>
          ),
        )
      ) : (
        <p className="ff-auth__hint">No results yet.</p>
      )}
    </Bubble>
  );

  // Where the rules were copied from: the provider's own page for this
  // tournament, which stays the copy that counts.
  const rulesSource = tournament.url ? (
    <a
      className="ff-rules__source"
      href={tournament.url}
      target="_blank"
      rel="noreferrer noopener"
      data-ga-link="rules"
    >
      Posted on {sourceLabel} ↗
    </a>
  ) : null;

  // A linked document's text says where it came from: the document itself.
  // FACEIT's rules documents have no page of their own but the tournament's.
  const documentSource = (url: string) =>
    url === tournament.url ? (
      rulesSource
    ) : (
      <a className="ff-rules__source" href={url} target="_blank" rel={outboundRel(url)} data-ga-link="rules">
        Open the original ↗
      </a>
    );

  // Links the tournament's own page gives to its rules: a card each, in a
  // bubble of their own, so a ruleset kept in a document is one click from
  // the Rules tab. Every address has been through the outbound rules
  // (pageRules), and the click is reported like any other rules link.
  const ruleLinks = tournament.ruleLinks ?? [];
  const ruleLinksBubble =
    ruleLinks.length > 0 ? (
      <Bubble title={ruleSections.length > 0 ? "Linked Rules" : "Rules"} span="full" className="ff-rulesbubble">
        <ul className="ff-rulelinks">
          {ruleLinks.map((link) => (
            <li key={link.url}>
              <a className="ff-rulelink" href={link.url} target="_blank" rel={outboundRel(link.url)} data-ga-link="rules">
                <span className="ff-rulelink__label" title={link.label}>{link.label}</span>
                <span className="ff-rulelink__where">
                  {RULE_LINK_KIND[link.kind]} · {outboundHost(link.url) ?? "link"} ↗
                </span>
              </a>
            </li>
          ))}
        </ul>
      </Bubble>
    ) : null;

  const rules =
    ruleSections.length > 0 ? (
      // A bubble for each set: the tournament's, an event's, an event's match
      // rules, a rulebook, then what the organizer wrote or captioned as rules
      // on the tournament's own page. A long one opens folded
      // (RulesFold), so every set is on the first screen. A set that is only
      // an address is shown as a link, like a description that is one.
      <div className="ff-tpanel">
        {ruleSections.map((section, i) => {
          const title = ruleSectionTitle(section, ruleSections);
          const parts = section.parts;
          return (
            <Bubble
              key={i}
              title={title}
              span="full"
              className="ff-rulesbubble"
              style={{ "--ff-fit": fitScale(title) } as CSSProperties}
            >
              {parts ? (
                <RulesFold long={parts.some((part) => part.text) ? rulesTextIsLong(section.text) || parts.some((part) => part.pictures.length > 0) : parts.length > 1} footer={rulesSource}>
                  {parts.map((part, partIndex) => (
                    <section key={partIndex} className="ff-rules__part">
                      {part.heading && !(parts.length === 1 && part.heading.toLowerCase() === title.toLowerCase()) ? (
                        <h3 className="ff-rules__parttitle" title={part.heading}>{part.heading}</h3>
                      ) : null}
                      {part.text ? <Markdown source={part.text} /> : null}
                      {part.pictures.map((picture) => (
                        <a
                          key={picture.url}
                          className="ff-about-img ff-rules__picture"
                          href={picture.link ?? picture.url}
                          target="_blank"
                          rel={outboundRel(picture.link ?? picture.url)}
                          data-ga-link="rules"
                        >
                          <img src={picture.url} alt={part.heading ?? "Rules"} loading="lazy" />
                        </a>
                      ))}
                    </section>
                  ))}
                </RulesFold>
              ) : isBareUrl(section.text) ? (
                outboundLink(section.text) ? (
                  <p className="ff-ext-about">
                    <a href={outboundLink(section.text) as string} target="_blank" rel="noreferrer noopener" data-ga-link="rules">
                      View the full ruleset ↗
                    </a>
                  </p>
                ) : (
                  <p className="ff-auth__hint">The link to these rules was removed.</p>
                )
              ) : (
                <RulesFold long={rulesTextIsLong(section.text)} footer={section.document ? documentSource(section.document.url) : rulesSource}>
                  {section.document?.lastMatched ? (
                    <p className="ff-rules__note">
                      The original could not be opened just now. This is its text from{" "}
                      <LocalDateTime ms={section.document.lastMatched} />.
                    </p>
                  ) : null}
                  {section.document?.pictures ? <p className="ff-rules__note">The original also has pictures, which are not shown here.</p> : null}
                  <Markdown source={section.text} />
                </RulesFold>
              )}
            </Bubble>
          );
        })}
        {ruleLinksBubble}
      </div>
    ) : ruleLinksBubble ? (
      <div className="ff-tpanel">{ruleLinksBubble}</div>
    ) : (
      <Bubble title="Rules" span="full">
        {rulesUrl ? (
          <p className="ff-ext-about">
            <a href={rulesUrl} target="_blank" rel="noreferrer noopener" data-ga-link="rules">
              View the full ruleset ↗
            </a>
          </p>
        ) : tournament.source === "faceit" && tournament.url ? (
          // FACEIT's keyed API does not return a championship's rules text
          // (checked 2026-12-25), and only that API is read: the rules are on
          // FACEIT's site, which is said, never "no rules".
          <p className="ff-ext-about">
            <a href={tournament.url} target="_blank" rel="noreferrer noopener" data-ga-link="rules">
              Check on FACEIT ↗
            </a>
          </p>
        ) : tournament.rulesAsked ? (
          // Asked, and nothing came back (rulesWereAsked). Never "no rules
          // posted": the organizer may have written them out on the page in a
          // way the readers leave (pageRules).
          <p className="ff-auth__hint">
            No rules to show here.
            {tournament.url ? (
              <>
                {" "}
                Any the organizer posted are on the{" "}
                <a href={tournament.url} target="_blank" rel="noreferrer noopener" data-ga-link="provider">
                  {sourceLabel} page ↗
                </a>
                .
              </>
            ) : null}
          </p>
        ) : tournament.url ? (
          // Not asked yet (a tournament only ever read from a listing): the
          // honest answer is where to look, not that there are none.
          <p className="ff-auth__hint">
            Rules for this tournament have not been read yet. Check its{" "}
            <a href={tournament.url} target="_blank" rel="noreferrer noopener" data-ga-link="provider">
              {sourceLabel} page ↗
            </a>
            .
          </p>
        ) : (
          <p className="ff-auth__hint">Rules for this tournament have not been read yet.</p>
        )}
      </Bubble>
    );

  const tabs: TournamentTab[] = [
    { id: "overview", label: "Overview", node: overview },
    { id: "bracket", label: "Bracket", node: bracket },
    { id: "standings", label: "Standings", node: standings },
    { id: "rules", label: "Rules", node: rules },
  ];

  const chrome = (
    <TournamentChrome
      header={header}
      tabs={tabs}
      storageKey={tournament.id}
    />
  );

  return (
    <div className="ff-tview">
      <TournamentLinkTracker
        id={tournament.id}
        name={tournament.name}
        game={tournament.game}
        organizer={tournament.organizer}
      />
      {crumbs ? <Breadcrumbs items={crumbs} /> : null}
      {chrome}
    </div>
  );
}
