"use client";

import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { PanZoomFrame } from "@/components/dashboard/bubbles/PanZoomFrame";
import { ExternalBracket } from "@/components/dashboard/tournaments/ExternalBracket";
import { ResultsMatrix } from "@/components/dashboard/tournaments/RoundRobinView";
import { SwissView } from "@/components/dashboard/tournaments/SwissView";
import type { ExternalTournamentDetail, ExternalTournamentMatch } from "@/lib/external-tournaments";
import type { RRGroup, RRMatch } from "@/lib/round-robin-shared";

const NAMES = ["Falcons", "Night Owls", "Iron Tide", "Copper Foxes", "Summit", "Wildcards", "Riverhawks", "Static"];
const teamName = (i: number) =>
  i < NAMES.length ? NAMES[i] : `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`;

/** A finished double elimination bracket; the lower seed number always wins. */
function doubleElim(size: number): ExternalTournamentDetail["events"] {
  const matches: ExternalTournamentMatch[] = [];
  type Side = { team: number; from: string | null; lost?: boolean };
  let order = 0;
  const play = (round: string, roundOrder: number, a: Side, b: Side) => {
    const id = `m${matches.length + 1}`;
    const one = a.team < b.team;
    matches.push({
      id, sourceMatchId: id, scheduledAt: new Date(Date.UTC(2026, 11, 5, 18)), state: "completed",
      round, roundOrder, orderKey: String(++order).padStart(5, "0"),
      entrant1Name: teamName(a.team), entrant2Name: teamName(b.team),
      entrant1LogoUrl: null, entrant2LogoUrl: null, entrant1School: null, entrant2School: null,
      entrant1Score: one ? 3 : 1, entrant2Score: one ? 1 : 3, winner: one ? 1 : 2,
      prereq1Id: a.from, prereq2Id: b.from, prereqLosers: (a.lost ? 1 : 0) | (b.lost ? 2 : 0),
      phaseId: "p", phaseName: "Bracket", phaseOrder: 1,
      phaseGroupId: "g", phaseGroupName: null, phaseGroupOrder: 1,
      url: "https://www.start.gg/",
    });
    const win = one ? a.team : b.team;
    const lose = one ? b.team : a.team;
    return { won: { team: win, from: id } as Side, lost: { team: lose, from: id, lost: true } as Side };
  };
  let seeds = [0];
  while (seeds.length < size) seeds = seeds.flatMap((s) => [s, seeds.length * 2 - 1 - s]);
  let winners: Side[] = seeds.map((team) => ({ team, from: null }));
  let losers: Side[] = [];
  let w = 0;
  let l = 0;
  while (winners.length > 1) {
    w += 1;
    const dropped: Side[] = [];
    const next: Side[] = [];
    for (let i = 0; i < winners.length; i += 2) {
      const r = play(winners.length === 2 ? "Winners Final" : `Winners Round ${w}`, w, winners[i], winners[i + 1]);
      next.push(r.won);
      dropped.push(r.lost);
    }
    winners = next;
    if (w === 1) losers = dropped;
    else {
      l += 1;
      losers = losers.map((side, i) => play(`Losers Round ${l}`, -l, side, dropped[dropped.length - 1 - i]).won);
    }
    if (losers.length > 1) {
      l += 1;
      const half: Side[] = [];
      for (let i = 0; i < losers.length; i += 2) half.push(play(`Losers Round ${l}`, -l, losers[i], losers[i + 1]).won);
      losers = half;
    }
  }
  play("Grand Final", w + 1, winners[0], losers[0]);
  return [{ id: "e", matches }] as unknown as ExternalTournamentDetail["events"];
}

function group(size: number, rounds: number, swiss: boolean): RRGroup {
  const entrants = Array.from({ length: size }, (_, i) => ({ id: `t${i}`, name: teamName(i), logoUrl: null }));
  const matches: RRMatch[] = [];
  const wins = new Array<number>(size).fill(0);
  for (let round = 1; round <= rounds; round += 1) {
    // Swiss pairs neighbours by record; a round robin turns the circle.
    const line = swiss
      ? entrants.map((_, i) => i).sort((a, b) => wins[b] - wins[a] || ((a * 7 + round * 3) % size) - ((b * 7 + round * 3) % size))
      : [0, ...Array.from({ length: size - 1 }, (_, i) => 1 + ((i + round) % (size - 1)))];
    for (let i = 0; i < size / 2; i += 1) {
      const a = swiss ? line[i * 2] : line[i];
      const b = swiss ? line[i * 2 + 1] : line[size - 1 - i];
      const first = (a * 5 + b * 3 + round) % 3 !== 0;
      wins[first ? a : b] += 1;
      matches.push({
        id: `r${round}-${i}`, round, aId: `t${a}`, bId: `t${b}`,
        aScore: first ? "2" : "1", bScore: first ? "1" : "2", winner: first ? "a" : "b",
        state: "done", timeLabel: null, url: null, aForfeit: false, bForfeit: false,
      } as RRMatch);
    }
  }
  return { id: swiss ? "swiss" : "rr", label: "", entrants, matches };
}

const small = doubleElim(8);
const huge = doubleElim(128);
const swiss = group(32, 5, true);
const league = group(24, 23, false);
const tiny = doubleElim(2);

export function FrameMockup() {
  return (
    <div className="ff-dash ff-dash--mockup" style={{ display: "grid", gap: 32, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <div id="small"><Bubble title="Small Bracket · 8 Teams"><ExternalBracket events={small} source="startgg" format="double_elim" /></Bubble></div>
      <div id="huge"><Bubble title="Very Large Bracket · 128 Teams"><ExternalBracket events={huge} source="startgg" format="double_elim" /></Bubble></div>
      <div id="swiss"><SwissView group={swiss} /></div>
      <div id="matrix"><Bubble title="Round Robin Matrix · 24 Teams"><PanZoomFrame label="the matrix"><ResultsMatrix group={league} onSelect={() => {}} /></PanZoomFrame></Bubble></div>
      <div id="tiny"><Bubble title="Already Fits"><ExternalBracket events={tiny} source="startgg" format="double_elim" /></Bubble></div>
    </div>
  );
}
