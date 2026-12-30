"use client";

import { useMemo, useState, type CSSProperties } from "react";

import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { PanZoomFrame } from "@/components/dashboard/bubbles/PanZoomFrame";
import {
  MatchDetailPopup,
  RoundSchedule,
} from "@/components/dashboard/tournaments/RoundRobinView";
import type { RRGroup, RRMatch } from "@/lib/round-robin-shared";
import {
  SWISS_GEOMETRY,
  buildSwissFlow,
  layoutSwissFlow,
  ordinal,
  recordLabel,
  signedNumber,
  swissDiffOrder,
  type SwissGame,
  type SwissPlayer,
} from "@/lib/swiss-shared";

// The Swiss stage view, routed to by the format framework's `swiss` kind. Three
// pieces on one panel, all fed by one RRGroup (lib/round-robin-shared.ts):
//
//   1. Record Flow: a column per round, a box per record. Ribbons carry each
//      box's winners up and losers down into the next column. Boxes of more
//      than two players fold behind their header; clicking a player traces
//      their path, green for each win and red for each loss.
//   2. Map Differential: maps won minus maps lost, best first. Byes and
//      forfeits carry no maps and are left out.
//   3. Rounds and Matches: the round robin view's own match list, unchanged.
//
// The model and the pixel layout are pure (lib/swiss-shared.ts); this file only
// draws them and keeps the open/selected state.

const G = SWISS_GEOMETRY;

/** The entrant's logo, or its initials on its own colour when it has none or
    the logo's address no longer answers (some provider avatars 404). */
function PlayerMark({ player, size = 18 }: { player: SwissPlayer; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (player.logoUrl && !broken) {
    return (
      <img
        className="ff-swiss-mark ff-swiss-mark--logo"
        src={player.logoUrl}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span
      className="ff-swiss-mark"
      aria-hidden="true"
      style={{ width: size, height: size, background: `hsl(${player.hue}, 52%, 36%)` }}
    >
      {player.initials}
    </span>
  );
}

function gameText(game: SwissGame, opponent: SwissPlayer | undefined): string {
  if (game.bye) return `Round ${game.round}: bye (counts as a win)`;
  const name = opponent?.name ?? "an opponent";
  const score = game.us != null && game.them != null ? ` ${game.us}–${game.them}` : game.forfeit ? " by forfeit" : "";
  switch (game.outcome) {
    case "win":
      return `Round ${game.round}: beat ${name}${score}`;
    case "loss":
      return `Round ${game.round}: lost to ${name}${score}`;
    case "draw":
      return `Round ${game.round}: drew with ${name}${score}`;
    default:
      return game.oppId
        ? `Round ${game.round}: no result against ${name}`
        : `Round ${game.round}: no match`;
  }
}

function pillText(game: SwissGame, opponent: SwissPlayer | undefined): string {
  if (game.bye) return "BYE";
  const mark = { win: "W", loss: "L", draw: "D", none: "NR" }[game.outcome];
  const score = game.us != null && game.them != null ? `${game.us}–${game.them}` : game.forfeit ? "FF" : "";
  return [mark, score, opponent?.initials].filter(Boolean).join(" ");
}

function stepText(game: SwissGame, opponent: SwissPlayer | undefined): string {
  if (game.bye) return "Bye";
  const mark = { win: "W", loss: "L", draw: "D", none: "NR" }[game.outcome];
  return opponent ? `${mark} vs ${opponent.initials}` : mark;
}

const OUTCOME_CLASS: Record<SwissGame["outcome"], string> = {
  win: "win",
  loss: "loss",
  draw: "other",
  none: "other",
};

export function SwissView({
  group,
  placements = null,
}: {
  group: RRGroup;
  /** Final placements by entrant id; only when they belong to this stage. */
  placements?: Record<string, number> | null;
}) {
  const flow = useMemo(() => buildSwissFlow(group, placements), [group, placements]);
  const [selected, setSelected] = useState<string | null>(null);
  const [openState, setOpenState] = useState<Record<string, boolean>>({});
  const [detail, setDetail] = useState<RRMatch | null>(null);
  const layout = useMemo(
    () => layoutSwissFlow(flow, openState, selected),
    [flow, openState, selected],
  );
  const diffs = useMemo(() => swissDiffOrder(flow), [flow]);

  if (!group.entrants.length) {
    return (
      <Bubble title="Swiss · Record Flow" span="full">
        <p className="ff-ticket-empty">No Swiss matches collected yet.</p>
      </Bubble>
    );
  }

  const pick = (id: string) => setSelected((current) => (current === id ? null : id));
  const picked = selected ? flow.players.get(selected) : undefined;
  const byId = new Map(group.entrants.map((e) => [e.id, e]));
  const lastColumn = flow.columns.length - 1;
  const showPlace = flow.complete && placements != null;

  const playerRow = (id: string, column: number, w: number, l: number, d: number) => {
    const player = flow.players.get(id) as SwissPlayer;
    const next = player.games[column];
    const isPicked = selected === id;
    const title = next
      ? gameText(next, next.oppId ? flow.players.get(next.oppId) : undefined)
      : `Finished ${recordLabel(player.w, player.l, player.d, flow.hasDraws)}${
          showPlace && player.placement != null ? `, ${ordinal(player.placement)} place` : ""
        }`;
    return (
      <button
        key={id}
        type="button"
        className={`ff-swiss-row${isPicked ? " ff-swiss-row--picked" : selected ? " ff-swiss-row--dim" : ""}`}
        aria-pressed={isPicked}
        aria-label={`${player.name}, ${recordLabel(w, l, d, flow.hasDraws)}. Trace path`}
        title={title}
        onClick={() => pick(id)}
      >
        <PlayerMark player={player} />
        <span className="ff-swiss-row__name">{player.name}</span>
      </button>
    );
  };

  // Map differential bars share one zero line, placed by the widest swing each way.
  const maxPos = Math.max(1, ...diffs.map((p) => p.diff));
  const maxNeg = Math.max(1, ...diffs.map((p) => -p.diff));
  const span = maxPos + maxNeg;
  const zero = (maxNeg / span) * 100;

  return (
    <div className="ff-swiss">
      <Bubble title="Swiss · Record Flow" span="full" className="ff-bubble--divided">
        {picked ? (
          <div className="ff-swiss-picked">
            <span className="ff-swiss-picked__name">
              <PlayerMark player={picked} size={22} />
              {picked.name}
            </span>
            <span
              className={`ff-swiss-picked__summary ff-swiss-picked__summary--${
                picked.w > picked.l ? "win" : picked.w < picked.l ? "loss" : "other"
              }`}
            >
              {[
                recordLabel(picked.w, picked.l, picked.d, flow.hasDraws),
                showPlace && picked.placement != null ? `${ordinal(picked.placement)} place` : null,
                `map diff ${signedNumber(picked.diff)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="ff-swiss-picked__steps">
              {picked.games
                .map((g) => stepText(g, g.oppId ? flow.players.get(g.oppId) : undefined))
                .join("  ·  ")}
            </span>
            <button
              type="button"
              className="ff-btn ff-btn--outline ff-btn--sm ff-swiss-picked__clear"
              onClick={() => setSelected(null)}
            >
              Clear
            </button>
          </div>
        ) : null}

        <PanZoomFrame label="the record flow">
          <div
            className={`ff-swiss-flow${selected ? " ff-swiss-flow--tracing" : ""}`}
            style={{ width: layout.width, height: layout.height }}
          >
            <svg
              className="ff-swiss-flow__svg"
              width={layout.width}
              height={layout.height}
              aria-hidden="true"
            >
              <path className="ff-swiss-ribbon ff-swiss-ribbon--win" d={layout.ribbons.win} />
              <path className="ff-swiss-ribbon ff-swiss-ribbon--loss" d={layout.ribbons.loss} />
              <path className="ff-swiss-ribbon ff-swiss-ribbon--other" d={layout.ribbons.other} />
              {layout.path.map((step, i) => (
                <path key={`o${i}`} className="ff-swiss-path__halo" d={step.d} />
              ))}
              {layout.path.map((step, i) => (
                <path
                  key={`p${i}`}
                  className={`ff-swiss-path ff-swiss-path--${step.game.bye ? "win" : OUTCOME_CLASS[step.game.outcome]}`}
                  d={step.d}
                />
              ))}
              {layout.path.map((step, i) => (
                <g key={`d${i}`} className="ff-swiss-path__dot">
                  <circle cx={step.x1} cy={step.y1} r={4} />
                  <circle cx={step.x2} cy={step.y2} r={4} />
                </g>
              ))}
            </svg>

            {layout.columns.map((col) => (
              <div
                key={col.x}
                className="ff-swiss-col"
                style={{ left: col.x, width: G.boxWidth }}
              >
                {col.label}
              </div>
            ))}

            {layout.boxes.map((b) => {
              const { box } = b;
              const record = recordLabel(box.w, box.l, box.d, flow.hasDraws);
              const n = box.players.length;
              const best = Math.min(
                ...box.players.map((id) => flow.players.get(id)?.placement ?? Infinity),
              );
              const count =
                showPlace && box.column === lastColumn && Number.isFinite(best)
                  ? `${ordinal(best)} place`
                  : `${n} ${n === 1 ? "player" : "players"}`;
              const holdsPick = selected != null && box.players.includes(selected);
              const style: CSSProperties = { left: b.x, top: b.y, height: b.height };
              const head = (
                <span className="ff-swiss-box__label">
                  <span className="ff-swiss-box__record">{record}</span>
                  <span className="ff-swiss-box__count">{count}</span>
                </span>
              );
              return (
                <div
                  key={box.key}
                  className={`ff-swiss-box${holdsPick ? " ff-swiss-box--picked" : ""}`}
                  style={style}
                >
                  {b.collapsible ? (
                    <button
                      type="button"
                      className={`ff-swiss-box__head ff-swiss-box__head--toggle${
                        !b.open && !b.peek ? " ff-swiss-box__head--bare" : ""
                      }`}
                      style={{ height: b.open ? G.head : G.collapsedHead }}
                      aria-expanded={b.open}
                      aria-label={`${b.open ? "Collapse" : "Expand"} ${record}, ${n} ${n === 1 ? "player" : "players"}`}
                      onClick={() =>
                        setOpenState((state) => ({ ...state, [box.key]: !b.open }))
                      }
                    >
                      {head}
                      <svg
                        className={`ff-swiss-box__chevron${b.open ? " ff-swiss-box__chevron--open" : ""}`}
                        width="14"
                        height="14"
                        viewBox="0 0 12 12"
                        aria-hidden="true"
                      >
                        <path d="M2.5 4.5 L6 8 L9.5 4.5" />
                      </svg>
                    </button>
                  ) : (
                    <div className="ff-swiss-box__head" style={{ height: G.head - 1 }}>
                      {head}
                    </div>
                  )}
                  <div className="ff-swiss-box__rows">
                    {b.open
                      ? box.players.map((id) => playerRow(id, box.column, box.w, box.l, box.d))
                      : b.peek
                        ? playerRow(b.peek, box.column, box.w, box.l, box.d)
                        : null}
                  </div>
                </div>
              );
            })}

            {layout.path.map((step, i) => {
              const opponent = step.game.oppId ? flow.players.get(step.game.oppId) : undefined;
              const outcome = step.game.bye ? "bye" : OUTCOME_CLASS[step.game.outcome];
              return (
                <div
                  key={`pill${i}`}
                  className={`ff-swiss-pill ff-swiss-pill--${outcome}`}
                  title={gameText(step.game, opponent)}
                  style={{
                    left: (step.x1 + step.x2) / 2 - 29,
                    top: (step.y1 + step.y2) / 2 - 11,
                  }}
                >
                  {pillText(step.game, opponent)}
                </div>
              );
            })}
          </div>
        </PanZoomFrame>
      </Bubble>

      <Bubble title="Swiss · Map Differential" span="full" className="ff-bubble--divided">
        <div className="ff-swiss-diff">
          {diffs.map((p) => {
            const isPicked = selected === p.id;
            const width = (Math.abs(p.diff) / span) * 100;
            const left = p.diff >= 0 ? zero : zero - width;
            const tone = p.diff > 0 ? "win" : p.diff < 0 ? "loss" : "other";
            return (
              <button
                key={p.id}
                type="button"
                className={`ff-swiss-diff__row${isPicked ? " ff-swiss-diff__row--picked" : selected ? " ff-swiss-diff__row--dim" : ""}`}
                aria-pressed={isPicked}
                aria-label={`${p.name}, map differential ${signedNumber(p.diff)}, ${p.mapsWon} maps won, ${p.mapsLost} lost. Select`}
                onClick={() => pick(p.id)}
              >
                <span className="ff-swiss-diff__name">
                  <PlayerMark player={p} />
                  <span className="ff-swiss-diff__label">{p.name}</span>
                </span>
                <span className="ff-swiss-diff__track">
                  <span className="ff-swiss-diff__zero" style={{ left: `${zero.toFixed(2)}%` }} />
                  <span
                    className={`ff-swiss-diff__bar ff-swiss-diff__bar--${tone}`}
                    style={{ left: `${left.toFixed(2)}%`, width: `${Math.max(width, 0.6).toFixed(2)}%` }}
                  />
                </span>
                <span className="ff-swiss-diff__nums">
                  <span className={`ff-swiss-diff__value ff-swiss-diff__value--${tone}`}>
                    {signedNumber(p.diff)}
                  </span>
                  <span className="ff-swiss-diff__maps">
                    {p.mapsWon}–{p.mapsLost}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </Bubble>

      <Bubble title="Swiss · Rounds and Matches" span="full">
        <RoundSchedule group={group} onSelect={setDetail} highlight={selected} />
      </Bubble>

      {detail ? (
        <MatchDetailPopup match={detail} byId={byId} onClose={() => setDetail(null)} />
      ) : null}
    </div>
  );
}
