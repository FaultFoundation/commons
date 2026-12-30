"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import {
  currentRound,
  hasCompactRoundRobinMatrix,
  type RREntrant,
  type RRGroup,
  type RRMatch,
} from "@/lib/round-robin-shared";
import {
  SCORE_FORFEIT,
  SCORE_FORFEIT_WIN,
} from "@/components/dashboard/tournaments/tournament-view-shared";
import { outboundLink } from "@/lib/outbound-links";

// The round-robin view — the first per-format tournament view (routed to by the
// format framework's `roundrobin` kind). Three linked pieces on one panel:
//
//   1. Round Robin Matrix (full-width): rows/cols = entrants, cell = the row
//      team's result vs the column team, shaded by round with an R-number in the
//      corner. Click a cell → match detail.
//   2. Complete Graph (lower-left): entrants on a circle, every matchup a
//      straight edge; the current round (incl. live) is emphasised, the next
//      lighter, the rest dashed. All geometry computed here on the client.
//   3. Rounds schedule (lower-right): each round's matches with a time, a score,
//      or a LIVE marker — the RecentResults idiom.
//
// Fed one plain RRGroup[] by lib/round-robin-shared's per-source normalisers, so
// the internal (Challonge) and external (start.gg/FACEIT) paths render
// identically. A multi-group stage shows one group at a time behind group tabs.

/** Order-independent key for the single match between two entrants. */
function pairKey(a: string, b: string): string {
  return JSON.stringify([a, b].sort());
}

/** A short mark for a node / column head — an acronym of the words, else the
    first few characters. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
  }
  return name.trim().slice(0, 3).toUpperCase();
}

/** A per-round background tint so cells read as grouped by round. Spread the hue
    across the rounds; a dark, fairly opaque fill (low lightness, mid alpha) so
    each cell reads as a solid darker box behind full-opacity white text, with the
    white cell outline still standing off it — not a pale wash. */
function roundShade(round: number, maxRound: number): string {
  const hue = maxRound > 1 ? Math.round(((round - 1) / (maxRound - 1)) * 280) : 210;
  return `hsla(${hue}, 48%, 28%, 0.55)`;
}

function EntrantLogo({
  entrant,
  className,
}: {
  entrant: Pick<RREntrant, "name" | "logoUrl">;
  className: string;
}) {
  if (entrant.logoUrl) {
    return (
      <img
        className={className}
        src={entrant.logoUrl}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span className={`${className} ${className}--empty`} aria-hidden="true">
      {initials(entrant.name)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Results matrix
// ---------------------------------------------------------------------------

export function ResultsMatrix({
  group,
  onSelect,
}: {
  group: RRGroup;
  onSelect: (m: RRMatch) => void;
}) {
  const { entrants } = group;
  const byPair = useMemo(() => {
    const map = new Map<string, RRMatch[]>();
    for (const m of group.matches) {
      if (m.aId && m.bId) { const key = pairKey(m.aId, m.bId); map.set(key, [...(map.get(key) ?? []), m]); }
    }
    return map;
  }, [group.matches]);
  const maxRound = useMemo(
    () => Math.max(1, ...group.matches.map((m) => m.round)),
    [group.matches],
  );

  return (
    <div className={`ff-rr-matrix-wrap${entrants.length > 12 ? " ff-rr-matrix-wrap--large" : ""}`}>
      <table className="ff-rr-matrix">
        <thead>
          <tr>
            <th className="ff-rr-matrix__corner" aria-hidden="true" />
            {entrants.map((col) => (
              <th key={col.id} scope="col" className="ff-rr-matrix__colhead" title={col.name}>
                <EntrantLogo entrant={col} className="ff-rr-matrix__logo" />
                <span className="ff-rr-matrix__abbr">{initials(col.name)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entrants.map((row) => (
            <tr key={row.id}>
              <th scope="row" className="ff-rr-matrix__rowhead" title={row.name}>
                <EntrantLogo entrant={row} className="ff-rr-matrix__logo" />
                <span className="ff-rr-matrix__rowname">{row.name}</span>
              </th>
              {entrants.map((col) => {
                if (col.id === row.id) {
                  return (
                    <td key={col.id} className="ff-rr-matrix__cell ff-rr-matrix__cell--self">
                      —
                    </td>
                  );
                }
                const pairMatches = byPair.get(pairKey(row.id, col.id)) ?? [];
                if (!pairMatches.length) return <td key={col.id} className="ff-rr-matrix__cell ff-rr-matrix__cell--none"><span aria-hidden="true">·</span><span className="screen-reader-text">No matchup scheduled</span></td>;
                return <td key={col.id} className="ff-rr-matrix__cell">
                  {pairMatches.map(match => {
                    const rowIsA = match.aId === row.id;
                    const rowWon = match.winner === (rowIsA ? "a" : "b");
                    const rowLost = match.winner != null && !rowWon;
                    const rowScore = rowIsA ? match.aScore : match.bScore;
                    const colScore = rowIsA ? match.bScore : match.aScore;
                    // A forfeit with no maps is "W–FF" as a line; beside the
                    // cell's own W/L mark that says "W" twice, so it is "FF".
                    const score =
                      rowScore === SCORE_FORFEIT_WIN || colScore === SCORE_FORFEIT_WIN
                        ? SCORE_FORFEIT
                        : `${rowScore}–${colScore}`;
                    return <button key={match.id} type="button"
                      className={`ff-rr-matrix__btn ff-rr-matrix__cell--${match.state === "live" ? "live" : match.state === "upcoming" ? "upcoming" : rowWon ? "win" : rowLost ? "loss" : "draw"}`}
                      style={{ background: roundShade(match.round, maxRound) }}
                      aria-label={`${row.name} vs ${col.name}, round ${match.round}, ${match.state}`}
                      title={`Round ${match.round}${match.timeLabel ? ` · ${match.timeLabel}` : ""}`}
                      onClick={() => onSelect(match)}>
                      {match.round ? <span className="ff-rr-matrix__round">R{match.round}</span> : null}
                      {match.state === "live" ? <span className="ff-rr-live">LIVE</span> : match.state === "upcoming" ? <span>·<span className="screen-reader-text">{match.timeLabel ?? "Time TBD"}</span></span> : <>
                        <span className="ff-rr-matrix__wl">{rowWon ? "W" : rowLost ? "L" : ""}</span>
                        <span className="ff-rr-matrix__score">{score}</span>
                      </>}
                    </button>;
                  })}
                </td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ff-rr-matrix__note">
        row = team&apos;s result vs column team · dot = not yet played · click a cell
        for match detail
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Complete graph — one straight edge per matchup
// ---------------------------------------------------------------------------

type EdgeClass = "live" | "next" | "second" | "rest" | "done";

function MatchupGraph({ group }: { group: RRGroup }) {
  const cur = useMemo(() => currentRound(group.matches), [group.matches]);
  const second = Math.min(...group.matches.filter(m => m.state !== "done" && m.round > cur).map(m => m.round));

  const geometry = useMemo(() => {
    const n = group.entrants.length;
    const cx = 50;
    const cy = 50;
    const R = 37;
    const r = Math.max(3.6, Math.min(8, 60 / Math.max(n, 1)));
    const pos = new Map<string, { x: number; y: number }>();
    group.entrants.forEach((e, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
      pos.set(e.id, { x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle) });
    });

    const edgeClass = (m: RRMatch): EdgeClass => {
      if (m.state === "live") return "live";
      if (m.state === "done") return "done";
      if (m.round === cur) return "next";
      if (m.round === second) return "second";
      return "rest";
    };
    // Rank so a node adopts its most-prominent match's status ring.
    const rank: Record<EdgeClass, number> = { live: 4, next: 3, second: 2, done: 1, rest: 0 };
    const nodeClass = new Map<string, EdgeClass>();
    const edges: { d: string; cls: EdgeClass; key: string }[] = [];
    for (const m of group.matches) {
      const a = pos.get(m.aId);
      const b = pos.get(m.bId);
      if (!a || !b) continue;
      const cls = edgeClass(m);
      // A straight chord between the two entrants — the complete-graph look, one
      // line per matchup.
      edges.push({
        d: `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} L ${b.x.toFixed(2)} ${b.y.toFixed(2)}`,
        cls,
        key: m.id,
      });
      for (const id of [m.aId, m.bId]) {
        const prev = nodeClass.get(id);
        if (!prev || rank[cls] > rank[prev]) nodeClass.set(id, cls);
      }
    }
    // Draw the faint (done/rest) edges first so live/next sit on top.
    edges.sort((x, y) => rank[x.cls] - rank[y.cls]);
    const nodes = group.entrants.map((e) => ({
      id: e.id,
      name: e.name,
      cls: nodeClass.get(e.id) ?? "rest",
      ...(pos.get(e.id) as { x: number; y: number }),
      r,
    }));
    return { edges, nodes };
  }, [group.entrants, group.matches, cur, second]);

  if (group.entrants.length < 2) return null;

  return (
    <div className="ff-rr-graph">
      <svg viewBox="0 0 100 100" className="ff-rr-graph__svg" role="img" aria-label="All matchups">
        <g className="ff-rr-graph__edges">
          {geometry.edges.map((e) => (
            <path key={e.key} d={e.d} className={`ff-rr-edge ff-rr-edge--${e.cls}`} />
          ))}
        </g>
        <g className="ff-rr-graph__nodes">
          {geometry.nodes.map((node) => (
            <g key={node.id} className={`ff-rr-node ff-rr-node--${node.cls}`}>
              <title>{node.name}</title>
              <circle cx={node.x} cy={node.y} r={node.r} className="ff-rr-node__dot" />
              <text x={node.x} y={node.y} className="ff-rr-node__label" dominantBaseline="central" textAnchor="middle">
                {initials(node.name)}
              </text>
            </g>
          ))}
        </g>
      </svg>
      <div className="ff-rr-graph__legend">
        <span className="ff-rr-legend ff-rr-legend--done">Played</span>
        <span className="ff-rr-legend ff-rr-legend--live">Live now</span>
        <span className="ff-rr-legend ff-rr-legend--next">This round</span>
        <span className="ff-rr-legend ff-rr-legend--rest">Upcoming</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rounds schedule
// ---------------------------------------------------------------------------

function ScheduleRow({
  match,
  byId,
  onSelect,
  picked = false,
}: {
  match: RRMatch;
  byId: Map<string, RREntrant>;
  onSelect: (m: RRMatch) => void;
  picked?: boolean;
}) {
  const a = byId.get(match.aId);
  const b = byId.get(match.bId);
  const meta =
    match.state === "live" ? (
      <span className="ff-rr-live">LIVE</span>
    ) : match.state === "done" ? (
      <span className="ff-rr-sched__score">
        {match.aScore}–{match.bScore}
      </span>
    ) : (
      <span className="ff-rr-sched__time">{match.timeLabel ?? "Time TBD"}</span>
    );
  return (
    <button
      type="button"
      className={`ff-rr-sched__row${picked ? " ff-rr-sched__row--picked" : ""}`}
      onClick={() => onSelect(match)}
    >
      <span className="ff-rr-sched__teams">
        <span className="ff-rr-sched__team">
          {a ? <EntrantLogo entrant={a} className="ff-rr-sched__logo" /> : null}
          <span className="ff-rr-sched__name">{a?.name ?? "TBD"}</span>
        </span>
        <span className="ff-rr-sched__vs">vs</span>
        <span className="ff-rr-sched__team">
          {b ? <EntrantLogo entrant={b} className="ff-rr-sched__logo" /> : null}
          <span className="ff-rr-sched__name">{b?.name ?? "TBD"}</span>
        </span>
      </span>
      <span className="ff-rr-sched__meta">{meta}</span>
    </button>
  );
}

/** Also the Swiss view's match list (SwissView), which passes `highlight`: the
    entrant whose matches get a picked border. */
export function RoundSchedule({
  group,
  onSelect,
  highlight = null,
}: {
  group: RRGroup;
  onSelect: (m: RRMatch) => void;
  highlight?: string | null;
}) {
  const byId = useMemo(
    () => new Map(group.entrants.map((e) => [e.id, e])),
    [group.entrants],
  );
  // Latest round first (the current/live round sits on top, done rounds below).
  const rounds = useMemo(() => {
    const byRound = new Map<number, RRMatch[]>();
    for (const m of group.matches) {
      const list = byRound.get(m.round) ?? [];
      list.push(m);
      byRound.set(m.round, list);
    }
    return [...byRound.entries()]
      .sort((a, b) => {
        const doneA = a[1].every(m => m.state === "done");
        const doneB = b[1].every(m => m.state === "done");
        return Number(doneA) - Number(doneB) || (doneA ? b[0] - a[0] : a[0] - b[0]);
      })
      .map(([round, matches]) => ({
        round,
        matches,
        done: matches.every((m) => m.state === "done"),
      }));
  }, [group.matches]);

  if (!rounds.length) {
    return <p className="ff-ticket-empty">No matches scheduled yet.</p>;
  }

  return (
    <div className="ff-rr-sched">
      {rounds.map((r) => (
        <div className="ff-rr-sched__group" key={r.round}>
          <div className="ff-rr-sched__head">
            Round {r.round || "TBD"}
            {r.done ? <span className="ff-rr-sched__done"> · done</span> : null}
          </div>
          <div className="ff-rr-sched__list">
            {r.matches.map((m) => (
              <ScheduleRow
                key={m.id}
                match={m}
                byId={byId}
                onSelect={onSelect}
                picked={highlight != null && (m.aId === highlight || m.bId === highlight)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Match detail popup
// ---------------------------------------------------------------------------

export function MatchDetailPopup({
  match,
  byId,
  onClose,
}: {
  match: RRMatch;
  byId: Map<string, RREntrant>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const a = byId.get(match.aId);
  const b = byId.get(match.bId);
  const statusLabel =
    match.state === "live" ? "Live" : match.state === "done" ? "Final" : "Scheduled";

  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      className="ff-daypop ff-rr-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Match detail"
      onClick={onClose}
    >
      <div
        className="ff-daypop__panel ff-rr-detail"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ff-daypop__head">
          <h2 className="ff-daypop__title">Round {match.round || "TBD"}</h2>
          <button className="ff-daypop__close" type="button" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="ff-daypop__body ff-rr-detail__body">
          <div className="ff-rr-detail__match">
            <div className="ff-rr-detail__side">
              {a ? <EntrantLogo entrant={a} className="ff-rr-detail__logo" /> : null}
              <span className="ff-rr-detail__name">{a?.name ?? "TBD"}</span>
            </div>
            <div className="ff-rr-detail__center">
              {match.state === "upcoming" ? (
                <span className="ff-rr-detail__vs">vs</span>
              ) : (
                <span className="ff-rr-detail__score">
                  {match.aScore} – {match.bScore}
                </span>
              )}
              <span
                className={`ff-rr-detail__status${match.state === "live" ? " ff-rr-detail__status--live" : ""}`}
              >
                {statusLabel}
              </span>
            </div>
            <div className="ff-rr-detail__side">
              {b ? <EntrantLogo entrant={b} className="ff-rr-detail__logo" /> : null}
              <span className="ff-rr-detail__name">{b?.name ?? "TBD"}</span>
            </div>
          </div>
          {match.timeLabel ? (
            <p className="ff-rr-detail__time">{match.timeLabel}</p>
          ) : null}
          {outboundLink(match.url) ? (
            <a
              className="ff-btn ff-btn--outline ff-btn--sm"
              href={match.url ?? undefined}
              target="_blank"
              rel="noreferrer noopener"
              data-ga-link="match"
            >
              View match ↗
            </a>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------------------
// The composite
// ---------------------------------------------------------------------------

export function RoundRobinView({ groups }: { groups: RRGroup[] }) {
  const [activeGroup, setActiveGroup] = useState(0);
  const [detail, setDetail] = useState<RRMatch | null>(null);

  const usable = groups.filter((g) => g.entrants.length > 0);
  if (usable.length === 0) {
    return (
      <Bubble title="Groups" span="full">
        <p className="ff-ticket-empty">No round-robin data collected yet.</p>
      </Bubble>
    );
  }

  const groupIndex = Math.min(activeGroup, usable.length - 1);
  const group = usable[groupIndex];
  const byId = new Map(group.entrants.map((e) => [e.id, e]));
  const showMatrix = group.entrants.length >= 2;
  const showGraph = hasCompactRoundRobinMatrix(group);

  return (
    <div className="ff-rr">
      {usable.length > 1 ? (
        <div className="ff-bracket__tabs" role="tablist" aria-label="Groups">
          {usable.map((g, index) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={index === groupIndex}
              className={`ff-bracket__tab${index === groupIndex ? " ff-bracket__tab--active" : ""}`}
              onClick={() => { setActiveGroup(index); setDetail(null); }}
            >
              {g.label || `Group ${index + 1}`}
            </button>
          ))}
        </div>
      ) : null}

      {showMatrix ? <Bubble title="Round Robin Matrix" span="full" className="ff-bubble--divided">
        <ResultsMatrix group={group} onSelect={setDetail} />
      </Bubble> : null}

      <div className={showGraph ? "ff-rr__lower" : undefined}>
        {showGraph ? <Bubble title="Matchups" className="ff-bubble--divided">
          <MatchupGraph group={group} />
        </Bubble> : null}
        <Bubble title="Round Robin · Rounds and Matches">
          {!showMatrix ? <p className="ff-ticket-empty">{group.entrants.length} teams · {group.matches.length} matches</p> : null}
          <RoundSchedule group={group} onSelect={setDetail} />
        </Bubble>
      </div>

      {detail ? (
        <MatchDetailPopup match={detail} byId={byId} onClose={() => setDetail(null)} />
      ) : null}
    </div>
  );
}

/** Swiss and unconfirmed formats share the schedule without invented feed edges. */
export function RoundRobinRounds({ groups }: { groups: RRGroup[] }) {
  const [detail, setDetail] = useState<{ match: RRMatch; group: RRGroup } | null>(null);
  return <>
    {groups.map(group => <section key={group.id}>
      {group.label ? <h3>{group.label}</h3> : null}
      <RoundSchedule group={group} onSelect={match => setDetail({ match, group })} />
    </section>)}
    {detail ? <MatchDetailPopup match={detail.match} byId={new Map(detail.group.entrants.map(e => [e.id, e]))} onClose={() => setDetail(null)} /> : null}
  </>;
}
