import { TwoRows } from "@/components/TwoRows";
import { DefaultArt } from "@/components/brand/DefaultArt";
import { SignInLink } from "@/components/auth/SignInLink";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { ShareBar } from "@/components/dashboard/tournaments/ShareBar";
import { TournamentLinkTracker } from "@/components/dashboard/tournaments/TournamentLinkTracker";
import { TournamentRegister } from "@/components/dashboard/tournaments/TournamentRegister";
import { BracketView } from "@/components/tournaments/BracketView";
import {
  TournamentChrome,
  type TournamentTab,
} from "@/components/dashboard/tournaments/TournamentChrome";
import { TopFinishers } from "@/components/dashboard/tournaments/TopFinishers";
import { BracketWithSidebar } from "@/components/dashboard/tournaments/BracketWithSidebar";
import { RoundRobinView } from "@/components/dashboard/tournaments/RoundRobinView";
import type {
  FinisherEntry,
  ResultRow,
} from "@/components/dashboard/tournaments/tournament-view-shared";
import { gameName } from "@/lib/seo";
import type { Crumb } from "@/lib/seo-shared";
import { formatViewKind } from "@/lib/tournament-format";
import { rrGroupsFromSnapshot } from "@/lib/round-robin-shared";
import {
  entrantLabel,
  getOrRefreshSnapshot,
  getTournament,
  listParticipantsWithTeams,
  listRegisterableTeams,
} from "@/lib/tournaments";
import {
  TOURNAMENT_FORMAT_LABELS,
  isRegistrationOpen,
  tournamentPath,
  tournamentShareText,
  type BracketSnapshot,
  type SnapshotMatch,
  type SnapshotParticipant,
} from "@/lib/tournaments-shared";
import { isGoStage, TOURNAMENT_STAGE_LABELS, tournamentStage } from "@/lib/tournament-stage";
import { outboundLink } from "@/lib/outbound-links";

/** Sum a Challonge scores_csv ("3-1,2-3,3-0") into set wins per side, as display
    strings ("2", "1"); "–" when a side has no games recorded. */
function setWins(scores: string | null): [string, string] {
  if (!scores) return ["–", "–"];
  let a = 0;
  let b = 0;
  let any = false;
  for (const set of scores.split(",")) {
    const [x, y] = set.split("-").map((n) => Number(n.trim()));
    if (Number.isFinite(x) && Number.isFinite(y)) {
      any = true;
      if (x > y) a += 1;
      else if (y > x) b += 1;
    }
  }
  return any ? [String(a), String(b)] : ["–", "–"];
}

/** Podium (finalRank 1–3) with team logos, for the Overview top-finishers row. */
function buildFinishers(participants: SnapshotParticipant[]): FinisherEntry[] {
  return participants
    .filter((p) => p.finalRank != null && p.finalRank >= 1 && p.finalRank <= 3)
    .map((p) => ({
      place: p.finalRank as number,
      name: p.name,
      logoUrl: p.logoUrl,
    }));
}

/** A readable round label for the Recent Results sidebar — the winners final and
    semifinal get named, everything else is numbered by its (signed) round. */
function roundLabel(match: SnapshotMatch, maxWinnersRound: number): string {
  if (match.side === "L") return `Losers Round ${Math.abs(match.round)}`;
  if (match.round === maxWinnersRound) return "Grand Final";
  if (match.round === maxWinnersRound - 1 && maxWinnersRound > 1) {
    return "Semifinal";
  }
  return `Round ${match.round}`;
}

/** Decided matches, latest play-order first (finals first), for the sidebar. */
function buildRecentResults(snapshot: BracketSnapshot | null): ResultRow[] {
  if (!snapshot) return [];
  const byId = new Map<string, SnapshotParticipant>();
  for (const p of snapshot.participants) byId.set(p.id, p);
  const maxWinnersRound = snapshot.matches.reduce(
    (max, m) => (m.side !== "L" && m.round > max ? m.round : max),
    0,
  );
  return snapshot.matches
    .filter((m) => m.state === "complete" && m.winnerId)
    .sort(
      (a, b) =>
        (b.order ?? 0) - (a.order ?? 0) ||
        Math.abs(b.round) - Math.abs(a.round),
    )
    .slice(0, 50)
    .map((m) => {
      const p1 = m.player1Id ? byId.get(m.player1Id) : undefined;
      const p2 = m.player2Id ? byId.get(m.player2Id) : undefined;
      const [sa, sb] = setWins(m.scores);
      return {
        id: m.id,
        round: roundLabel(m, maxWinnersRound),
        dateLabel: null, // Challonge snapshot carries no per-match time.
        a: {
          name: p1?.name ?? "TBD",
          logoUrl: p1?.logoUrl ?? null,
          score: sa,
          winner: m.winnerId === m.player1Id,
        },
        b: {
          name: p2?.name ?? "TBD",
          logoUrl: p2?.logoUrl ?? null,
          score: sb,
          winner: m.winnerId === m.player2Id,
        },
        url: null,
      };
    });
}

/**
 * The internal (Challonge-backed) tournament view: hero + Overview / Bracket /
 * Standings / Rules, through the same `TournamentChrome` shell the external
 * (start.gg / FACEIT) view uses.
 *
 * A component of its own, apart from `app/(dashboard)/tournaments/[id]/page.tsx`,
 * so that page stays a router over this view and the external one.
 */
export async function InternalTournamentView({
  tournament,
  userId,
  host,
  crumbs,
}: {
  tournament: NonNullable<Awaited<ReturnType<typeof getTournament>>>;
  /** The page's breadcrumb, shown above the hero (lib/seo.ts builds it). */
  crumbs?: Crumb[];
  /** Null for a signed-out visitor: the page is public (lib/public-paths.ts).
      Signed out there are no registerable teams and no team "Avg SR". */
  userId: string | null;
  /** Request host, for the absolute share URL (server components can't read it). */
  host: string;
}) {
  const generated = Boolean(tournament.bracketGeneratedAt);
  const [participants, registerableTeams, snapshot, game] = await Promise.all([
    listParticipantsWithTeams(tournament.id),
    // Only a member has teams to register, so a signed-out visitor doesn't
    // pay for this read.
    userId
      ? listRegisterableTeams(userId, tournament)
      : Promise.resolve<Awaited<ReturnType<typeof listRegisterableTeams>>>([]),
    generated ? getOrRefreshSnapshot(tournament) : Promise.resolve(null),
    // Names the tournament in the clicks the page reports. The page's
    // metadata has already read it (React `cache`), so this costs no query of
    // its own.
    tournament.gameId ? gameName(tournament.gameId) : Promise.resolve(null),
  ]);

  const registrationOpen = isRegistrationOpen(
    tournament.status,
    tournament.registrationOpensAt?.getTime() ?? null,
    tournament.registrationClosesAt?.getTime() ?? null,
  );
  const stage = tournamentStage(
    {
      status: tournament.status,
      registrationOpensAt: tournament.registrationOpensAt?.getTime(),
      registrationClosesAt: tournament.registrationClosesAt?.getTime(),
      // Staff open sign-ups by moving the tournament to this status.
      signUps: tournament.status === "registration" ? "open" : null,
    },
    Date.now(),
  );

  // The public share link (short, no slug), absolute so share intents work.
  const shareUrl = `https://${host}${tournamentPath(tournament.id)}`;
  const shareMessage = tournamentShareText(tournament.name);

  const initial: BracketSnapshot | null = snapshot
    ? {
        ...snapshot.payload,
        version: snapshot.version,
        nextPollMs:
          tournament.status === "completed" || tournament.status === "cancelled"
            ? null
            : 60_000,
      }
    : null;

  const finishers = buildFinishers(initial?.participants ?? []);
  const recentResults = buildRecentResults(initial);

  // Recognise the FORMAT (framework: lib/tournament-format.ts). A round robin
  // routes the bracket tab to the purpose-built RoundRobinView; the Standings tab
  // keeps BracketView, whose round-robin table already computes W–L–Pts.
  const isRoundRobin = formatViewKind(tournament.format) === "roundrobin";
  const rrGroups = isRoundRobin && initial ? rrGroupsFromSnapshot(initial) : [];

  const startDate = tournament.startsAt
    ? tournament.startsAt.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  const header = (
    <section className="ff-thero">
      <div
        className="ff-thero__banner"
        style={
          tournament.bannerUrl
            ? { backgroundImage: `url(${tournament.bannerUrl})` }
            : undefined
        }
      >
        {tournament.bannerUrl ? null : <DefaultArt id={tournament.id} />}
        <div className="ff-thero__head">
          <span
            className={`ff-thero__status${isGoStage(stage) ? " ff-thero__status--live" : stage === "cancelled" ? " ff-thero__status--cancelled" : ""}`}
          >
            {TOURNAMENT_STAGE_LABELS[stage]}
          </span>
          {/* The page's one h1. */}
          <TwoRows as="h1" className="ff-thero__title" text={tournament.name} />
        </div>
      </div>
      <div className="ff-thero__body">
        <div className="ff-thero__meta">
          <div className="ff-thero__stats">
            <div className="ff-stat">
              <span className="ff-stat__label">Format</span>
              <span className="ff-stat__value">
                {TOURNAMENT_FORMAT_LABELS[tournament.format] ?? tournament.format}
              </span>
            </div>
            <div className="ff-stat">
              <span className="ff-stat__label">Entrants</span>
              <span className="ff-stat__value ff-stat__value--hi">
                {participants.length}
                {tournament.maxParticipants
                  ? ` / ${tournament.maxParticipants}`
                  : ""}
              </span>
            </div>
            {startDate ? (
              <div className="ff-stat">
                <span className="ff-stat__label">Starts</span>
                <span className="ff-stat__value">{startDate}</span>
              </div>
            ) : null}
            <div className="ff-stat">
              <span className="ff-stat__label">Verification</span>
              <span className="ff-stat__value">
                {tournament.academicVerificationRequired ? "Required" : "Open"}
              </span>
            </div>
          </div>
        </div>
        <div className="ff-thero__actions">
          {userId ? (
            <TournamentRegister
              tournamentId={tournament.id}
              registrationOpen={registrationOpen}
              started={generated}
              academicVerificationRequired={
                tournament.academicVerificationRequired
              }
              teams={registerableTeams.map((t) => ({
                id: t.id,
                name: t.name,
                tag: t.tag,
                entered: t.entered,
                memberCount: t.memberCount,
                unverifiedCount: t.unverifiedCount,
              }))}
            />
          ) : registrationOpen ? (
            // Signed out: a way back here after signing in, rather than a
            // dialog that would claim the visitor manages no team. Only while
            // registration is open — "Register" means nothing on a finished event.
            <SignInLink label="Sign in to register" small />
          ) : null}
          <ShareBar url={shareUrl} title={tournament.name} message={shareMessage} />
        </div>
      </div>
    </section>
  );

  const overview = (
    <div className="ff-tpanel">
      {tournament.status === "completed" && <TopFinishers finishers={finishers} />}
      {tournament.description ? (
        <Bubble title="About" span="full">
          <p className="ff-ext-about">{tournament.description}</p>
        </Bubble>
      ) : null}
      <Bubble
        title="Participants"
        span="full"
        actions={<span className="ff-row__note">{participants.length}</span>}
      >
        {participants.length === 0 ? (
          <p className="ff-auth__hint">No teams entered yet.</p>
        ) : (
          <div className="ff-pcard-grid">
            {participants.map((p) => (
              <div className="ff-pcard" key={p.id}>
                {p.seed ? (
                  <span className="ff-pcard__seed" title={`Seed ${p.seed}`}>
                    {p.seed}
                  </span>
                ) : null}
                <div className="ff-pcard__ident">
                  {p.teamLogoUrl ? (
                    <img
                      className="ff-pcard__logo"
                      src={p.teamLogoUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  ) : null}
                  <div className="ff-pcard__name">
                    {entrantLabel(p.teamName, p.teamTag)}
                  </div>
                </div>
                {/* Averaged from members' skill ratings — member data, so
                    only members see it on this now-public page. */}
                {userId ? (
                  <div className="ff-pcard__sr">
                    Avg SR <span className="ff-pcard__sr-val">{p.avgSr ?? "—"}</span>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Bubble>
    </div>
  );

  const bracket =
    isRoundRobin && initial ? (
      <RoundRobinView groups={rrGroups} />
    ) : (
      <BracketWithSidebar results={recentResults}>
        <Bubble
          title={`${TOURNAMENT_FORMAT_LABELS[tournament.format] ?? tournament.format} Bracket`}
          className="ff-bubble--divided"
          actions={
            initial && outboundLink(tournament.externalUrl) ? (
              <a
                className="ff-btn ff-btn--outline ff-btn--sm"
                href={tournament.externalUrl ?? undefined}
                target="_blank"
                rel="noreferrer noopener"
                data-ga-link="provider"
              >
                View on Challonge
              </a>
            ) : undefined
          }
        >
          {initial ? (
            <BracketView
              tournamentId={tournament.id}
              initial={initial}
              showStandings={false}
            />
          ) : (
            <p className="ff-ticket-empty">No bracket has been published yet.</p>
          )}
        </Bubble>
      </BracketWithSidebar>
    );

  const standings = (
    <Bubble title="Standings" span="full">
      {initial ? (
        <BracketView
          tournamentId={tournament.id}
          initial={initial}
          showBracket={false}
          standingsHeading={null}
        />
      ) : (
        <p className="ff-auth__hint">No standings yet.</p>
      )}
    </Bubble>
  );

  const rules = (
    <Bubble title="Rules" span="full">
      {outboundLink(tournament.rulesUrl) ? (
        <p className="ff-ext-about">
          <a href={tournament.rulesUrl ?? undefined} target="_blank" rel="noreferrer noopener" data-ga-link="rules">
            View the full ruleset ↗
          </a>
        </p>
      ) : (
        <p className="ff-auth__hint">No rules have been posted.</p>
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
      <TournamentLinkTracker id={tournament.id} name={tournament.name} game={game} />
      {crumbs ? <Breadcrumbs items={crumbs} /> : null}
      {chrome}
    </div>
  );
}
