"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Bubble } from "@/components/dashboard/bubbles/Bubble";
import { FaceitMatchList } from "@/components/dashboard/scouting/FaceitMatchList";
import { ScoutAnalytics } from "@/components/dashboard/scouting/ScoutAnalytics";
import { PageLoading } from "@/components/PageLoading";
import { ScoutDeepLoading } from "@/components/dashboard/scouting/ScoutDeepLoading";
import { ScoutSearchInput } from "@/components/dashboard/scouting/ScoutSearchInput";
import { ScoutModeToggle } from "@/components/dashboard/scouting/ScoutModeToggle";
import { StatLoading } from "@/components/dashboard/statistics/StatLoading";
import {
  DEFAULT_GAME_MODE,
  SCOUT_GAME_MODES,
  SCOUT_STATUS_MESSAGES,
  asScoutGameMode,
  formatElo,
  formatWinratePct,
  parseScoutPlayerQuery,
  type ScoutGameMode,
  type ScoutMode,
  type ScoutTarget,
  type ScoutSuggestion,
  type ScoutResponse,
} from "@/lib/faceit-scouting-shared";
import { finishDeepScout, scoutRequest } from "@/lib/scouting-request";
import { usePersistentState } from "@/lib/view-state";
import { outboundLink } from "@/lib/outbound-links";

// The whole Scouting surface (Experimental → Scouting). Search ANY FACEIT
// Overwatch player by nickname; the result is a tournament-view-style profile —
// a hero header, Overview / Matches tabs, and full-width analytics graph cards.
//
// Two search depths (ScoutModeToggle). A QUICK search pulls the recent ~50 games
// fast and shows results as they land. A DEEP search opens a load screen and
// drives the ow-data Worker's bounded, resumable collection to completion (a loop
// of POST /api/scouting/advance, reading real progress), so the stats are exact —
// without returning a partial collection as a completed search.
//
// Three calls behind it all: a READ (GET /api/scouting/player) hydrates from the
// cache without triggering anything; a SEARCH (POST /api/scouting/search) asks the
// Worker to collect; an ADVANCE (POST /api/scouting/advance) pushes a deep
// collection forward one chunk.
//
// A page-level FORMAT filter (1v1 / 5v5 / 6v6, 5v5 by default) sits above all of
// it and shapes every number on the page. It is a SERVER filter, not a client
// one: the map win rates and the record are SQL aggregates over the player's
// whole collected history, so narrowing them means asking for them again. What
// it never touches is collection — the Worker always collects everything, and
// the deep loading bar reads unfiltered progress.

// Bumped when the cached payload's shape changes; a stale entry from the
// pre-filter shape would otherwise be shown under a format it never respected.
const CACHE_KEY = "ff-scouting-v4";
const POLL_MS = 4000;
const MAX_POLLS = 4;

/** How many rows the Matches tab shows before "Show more". */
const PAGE = 20;

type Cached = { query?: string; nickname: string; gameMode: ScoutGameMode; resp: ScoutResponse };
type Tab = "overview" | "matches";
type DeepState = { active: boolean; total: number | null; detailed: number | null; message?: string };

function readCache(target: ScoutTarget): Cached | null {
  try {
    const raw = sessionStorage.getItem(`${CACHE_KEY}:${target}`);
    return raw ? (JSON.parse(raw) as Cached) : null;
  } catch {
    return null;
  }
}

function writeCache(nickname: string, gameMode: ScoutGameMode, resp: ScoutResponse, target: ScoutTarget, query: string) {
  try {
    sessionStorage.setItem(`${CACHE_KEY}:${target}`, JSON.stringify({ nickname, gameMode, resp, query }));
  } catch {
    // Caching is an optimization, never a must.
  }
}

export function ScoutingView({ initialQuery }: { initialQuery: string }) {
  const [target, setTarget] = usePersistentState<ScoutTarget>("scouting:target", "player", value => value === "team" || value === "player" ? value : undefined);
  return <ScoutingSearch key={target} initialQuery={target === "player" ? initialQuery : ""} target={target} onTargetChange={setTarget} />;
}

function ScoutingSearch({ initialQuery, target, onTargetChange }: { initialQuery: string; target: ScoutTarget; onTargetChange: (target: ScoutTarget) => void }) {
  // The search box + depth remember the last choice across visits; ?q= / the
  // member's own handle is the fallback the server seeded.
  const [query, setQuery, restored] = usePersistentState<string>(
    `scouting:query:${target}`,
    initialQuery,
    (stored) =>
      typeof stored === "string" && stored.length <= 256 ? stored : undefined,
  );
  const [mode, setMode] = usePersistentState<ScoutMode>(
    "scouting:mode",
    "quick",
    (stored) => (stored === "quick" || stored === "deep" ? stored : undefined),
  );
  const [tab, setTab] = usePersistentState<Tab>(
    "scouting:tab",
    "overview",
    (stored) => (stored === "overview" || stored === "matches" ? stored : undefined),
  );
  // The page-level format filter. Remembered like every other view choice, and
  // validated on the way back in (`asScoutGameMode`) so a hand-edited or retired
  // value falls back to 5v5 rather than asking the server for a format that
  // matches nothing.
  const [gameMode, setGameMode] = usePersistentState<ScoutGameMode>(
    "scouting:format",
    DEFAULT_GAME_MODE,
    asScoutGameMode,
  );

  const [selected, setSelected] = usePersistentState<Pick<ScoutSuggestion, "id" | "name"> | null>(
    `scouting:selection:${target}`, null, value => {
      if (value === null) return null;
      if (!value || typeof value !== "object") return undefined;
      const item = value as { id?: unknown; name?: unknown };
      return typeof item.id === "string" && parseScoutPlayerQuery(item.id)?.playerId && typeof item.name === "string"
        ? { id: item.id, name: item.name } : undefined;
    },
  );
  const [resp, setResp] = useState<ScoutResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [teamRunning, setTeamRunning] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [deep, setDeep] = useState<DeepState>({ active: false, total: null, detailed: null });
  const [shown, setShown] = useState(PAGE);

  const alive = useRef(true);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollsLeft = useRef(0);
  // A generation token for the in-flight search. Every search bumps it and
  // captures its own value; Cancel bumps it too. A running loop or poll only
  // applies while its captured value is still current, so a cancelled search
  // (or one superseded by a new one) can neither resume nor land a stale result.
  const runId = useRef(0);
  // Aborts the request currently in flight so Cancel stops the search
  // immediately — the generation token stops the LOOP, this stops the pending
  // network call it is waiting on (a deep advance can run 30s+ server-side).
  const searchAbort = useRef<AbortController | null>(null);
  // The nickname currently on screen (drives Refresh / Deep scan / polling).
  const activeNick = useRef<string | null>(null);
  // The format the response on screen was fetched under. Comparing it to the
  // selected one is what triggers a re-read — and it means the restore of a
  // remembered filter is handled by the same path as a click, with no
  // first-render special case.
  const shownMode = useRef<ScoutGameMode | null>(null);

  const clearPoll = useCallback(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
    pollsLeft.current = 0;
  }, []);

  const applyResp = useCallback(
    (nickname: string, data: ScoutResponse, mode: ScoutGameMode) => {
      if (!alive.current) return;
      setResp(data);
      setShown(PAGE);
      const shownNick = data.player?.nickname ?? nickname;
      activeNick.current = shownNick;
      shownMode.current = mode;
      writeCache(shownNick, mode, data, target, nickname);
    },
    [target],
  );

  // A cache-only read (no Worker trigger). Also used by the background poll and
  // the Refresh control.
  const runRead = useCallback(
    async (
      nickname: string,
      playerId: string | undefined,
      mode: ScoutGameMode,
    ): Promise<ScoutResponse | null> => {
      const params = new URLSearchParams({ game_mode: mode });
      if (playerId) params.set(target === "team" ? "team_id" : "player_id", playerId);
      else params.set("nickname", nickname);
      return scoutRequest(`/api/scouting/${target}?${params.toString()}`);
    },
    [target],
  );

  // Re-read a handful of times while a quick search is still collecting, so maps
  // and scoreboards surface on their own. Stops as soon as status is terminal.
  const schedulePoll = useCallback(
    (nickname: string, playerId: string | undefined, mode: ScoutGameMode) => {
      clearPoll();
      const my = runId.current;
      pollsLeft.current = MAX_POLLS;
      const tick = async () => {
        if (!alive.current || runId.current !== my || pollsLeft.current <= 0) return;
        pollsLeft.current -= 1;
        const data = await runRead(nickname, playerId, mode);
        if (!alive.current || runId.current !== my) return;
        if (data && data.status !== "idle") {
          applyResp(nickname, data, mode);
          if (data.status === "collecting" && pollsLeft.current > 0) {
            pollTimer.current = setTimeout(tick, POLL_MS);
          }
        } else if (pollsLeft.current > 0) {
          pollTimer.current = setTimeout(tick, POLL_MS);
        }
      };
      pollTimer.current = setTimeout(tick, POLL_MS);
    },
    [applyResp, clearPoll, runRead],
  );

  // A quick search: ask the Worker to collect, then read back + poll a few times.
  const runQuick = useCallback(
    async (raw: string, gm: ScoutGameMode) => {
      const nickname = target === "team" ? (raw.trim().length <= 256 ? raw.trim() : null) : (parseScoutPlayerQuery(raw) ? raw.trim() : null);
      if (!nickname) return;
      const myRun = ++runId.current;
      const isLive = () => alive.current && runId.current === myRun;
      searchAbort.current?.abort();
      const signal = (searchAbort.current = new AbortController()).signal;
      clearPoll();
      setLoading(true);
      if (target === "team") setTeamRunning(true);
      setResp(null);
      try {
        if (target === "team") {
          let teamId: string | undefined;
          const completed = await finishDeepScout(
            { status: "collecting", player: null, data: null },
            async () => {
              const next = await scoutRequest("/api/scouting/team", { method: "POST", headers: { "Content-Type": "application/json" }, signal,
                body: JSON.stringify({ ...(teamId ? { team_id: teamId } : { nickname }), mode: "quick", game_mode: gm }) });
              if (next?.team) teamId = next.team.teamId;
              return next;
            },
            next => { if (isLive()) { applyResp(nickname, next, gm); setLoading(false); } },
            isLive,
          );
          if (completed && isLive()) applyResp(nickname, completed, gm);
          return;
        }
        const response = await scoutRequest("/api/scouting/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({ nickname, mode: "quick", game_mode: gm }),
        });
        const data = response ?? ({ status: "error", player: null, data: null } as ScoutResponse);
        if (!isLive()) return;
        applyResp(nickname, data, gm);
        if (data.status === "collecting") {
          schedulePoll(nickname, data.player?.playerId, gm);
        }
      } catch {
        if (isLive()) setResp({ status: "error", player: null, data: null });
      } finally {
        if (isLive()) { setLoading(false); setTeamRunning(false); }
      }
    },
    [applyResp, clearPoll, schedulePoll, target],
  );

  // A deep search: register + first page, then loop /advance behind the load
  // screen until the whole history is collected, or an explicit failure occurs.
  const runDeep = useCallback(
    async (raw: string, gm: ScoutGameMode) => {
      const nickname = target === "team" ? (raw.trim().length <= 256 ? raw.trim() : null) : (parseScoutPlayerQuery(raw) ? raw.trim() : null);
      if (!nickname) return;
      const myRun = ++runId.current;
      const isLive = () => alive.current && runId.current === myRun;
      searchAbort.current?.abort();
      const signal = (searchAbort.current = new AbortController()).signal;
      clearPoll();
      setLoading(false);
      setResp(null);
      setDeep({ active: true, total: null, detailed: null });

      const post = (path: string, body: Record<string, unknown>) => scoutRequest(target === "team" ? "/api/scouting/team" : path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify(target === "team" && body.player_id ? { ...body, team_id: body.player_id } : body),
      });

      let playerId: string | undefined;
      const updateProgress = (response: ScoutResponse) => { if (isLive()) setDeep({
        active: true,
        total: response.progress?.total ?? null,
        detailed: response.progress?.detailed ?? null,
        message: response.message,
      }); };
      const completed = await finishDeepScout(
        { status: "collecting", player: null, data: null },
        async () => {
          const response = await (playerId
            ? post("/api/scouting/advance", { player_id: playerId, mode: "deep", game_mode: gm })
            : post("/api/scouting/search", { nickname, mode: "deep", game_mode: gm }));
          if (response?.player) playerId = response.player.playerId;
          return response;
        },
        updateProgress,
        isLive,
      );
      if (!completed || !isLive()) return;
      setDeep({ active: false, total: null, detailed: null });
      applyResp(nickname, completed, gm);
    },
    [applyResp, clearPoll, target],
  );

  const runSearch = useCallback(
    (raw: string, m: ScoutMode, gm: ScoutGameMode) =>
      m === "deep" ? runDeep(raw, gm) : runQuick(raw, gm),
    [runDeep, runQuick],
  );

  // Cancel the in-flight search: invalidate its generation token (so a pending
  // loop or poll can neither resume nor apply) and drop back to the idle search
  // bar. The controls re-enable the moment `busy` clears.
  const cancel = useCallback(() => {
    runId.current += 1;
    searchAbort.current?.abort();
    searchAbort.current = null;
    clearPoll();
    setLoading(false);
    setTeamRunning(false);
    setDeep({ active: false, total: null, detailed: null });
  }, [clearPoll]);

  // Refresh: re-read the current player from the cache (picks up background
  // detail the Worker has since filled).
  const onRefresh = useCallback(async () => {
    const nick = activeNick.current;
    if (!nick || refreshing) return;
    setRefreshing(true);
    const data = await runRead(nick, resp?.player?.playerId, gameMode);
    if (alive.current) {
      if (data && data.status !== "idle") applyResp(nick, data, gameMode);
      setRefreshing(false);
    }
  }, [applyResp, gameMode, refreshing, resp?.player?.playerId, runRead]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      searchAbort.current?.abort();
      clearPoll();
    };
  }, [clearPoll]);

  // On mount (after the remembered query restores): repaint any cached result.
  // No Worker trigger without an explicit search — opening the tab shouldn't kick
  // off a collection.
  const hydrated = useRef(false);
  useEffect(() => {
    if (!restored || hydrated.current) return;
    hydrated.current = true;
    const seed = target === "team" ? query.trim() : (parseScoutPlayerQuery(query) ? query.trim() : null);
    const cached = readCache(target);
    if (cached && seed && (cached.nickname.toLowerCase() === seed.toLowerCase() || cached.query?.toLowerCase() === seed.toLowerCase())) {
      setResp(cached.resp);
      activeNick.current = cached.nickname;
      // Whatever format the cache was filled under — the effect below re-reads
      // if the remembered filter has since moved on.
      shownMode.current = cached.gameMode;
    }
    // Run once after restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored]);

  // The format filter changed (a click, or a remembered value restoring over a
  // differently-filtered cache): re-read the player under it. Every number on
  // the page is a server aggregate, so this is a fetch, not a local re-filter.
  useEffect(() => {
    const nick = activeNick.current;
    if (!nick || shownMode.current === null || shownMode.current === gameMode) {
      return;
    }
    if (deep.active || loading) return;
    let cancelled = false;
    setRefreshing(true);
    void (async () => {
      const data = await runRead(nick, resp?.player?.playerId, gameMode);
      if (cancelled || !alive.current) return;
      if (data && data.status !== "idle") applyResp(nick, data, gameMode);
      setRefreshing(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [applyResp, deep.active, gameMode, loading, resp?.player?.playerId, runRead]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runSearch(selected?.name === query ? selected.id : query, mode, gameMode);
  }

  const player = resp?.player ?? null;
  const data = resp?.data ?? null;
  const status = resp?.status ?? "idle";
  const collecting = status === "collecting";
  const busy = loading || deep.active || teamRunning;
  // The player is collected but has nothing in the selected format — a real
  // answer, not an error, so it replaces the panels rather than showing a page
  // of zeroes. Only once collection has settled, or a mid-backfill 5v5 view
  // would flash this before its first 5v5 match lands.
  const emptyFormat = !!data && data.summary.total === 0 && !collecting;

  return (
    <div className="ff-owpage">
      <Bubble title="Scouting" span="full">
        <form className="ff-scoutsearch" onSubmit={onSubmit} role="search">
          <div className="ff-scoutmode" role="radiogroup" aria-label="Search for">
            {(["player", "team"] as const).map(option => <button key={option} type="button" role="radio" aria-checked={target === option}
              className={`ff-scoutmode__opt${target === option ? " ff-scoutmode__opt--on" : ""}`} onClick={() => onTargetChange(option)}>
              {option === "player" ? "Player" : "Team"}
            </button>)}
          </div>
          <ScoutSearchInput query={query} target={target} disabled={busy}
            onChange={value => { setSelected(null); setQuery(value); }}
            onPick={suggestion => {
              setSelected({ id: suggestion.id, name: suggestion.name });
              setQuery(suggestion.name);
              void runSearch(suggestion.id, mode, gameMode);
            }} />
          <ScoutModeToggle mode={mode} onChange={setMode} disabled={busy} />
          {busy ? (
            <button type="button" className="ff-btn ff-btn--outline" onClick={cancel}>
              Cancel
            </button>
          ) : (
            <button
              type="submit"
              className="ff-btn ff-btn--brand"
              disabled={!(target === "team" ? query.trim() && query.length <= 256 : (parseScoutPlayerQuery(query) ? query.trim() : null))}
            >
              Scout
            </button>
          )}
        </form>

        {/* The page-level format filter, in the tournament list's head-bar
            idiom (a segmented pill group). It shapes every panel below —
            graphs, maps, record and match list — because FACEIT keeps its own
            statistics per format and mixing them is what put our numbers above
            theirs. */}
        <div className="ff-list-head ff-scoutfilters">
          <div className="ff-list-head__controls">
            <span className="ff-scoutfilters__label">Format</span>
            <div className="ff-ticket-views" role="group" aria-label="Game format">
              {SCOUT_GAME_MODES.map((option) => (
                <button
                  key={option}
                  className="ff-ticket-view"
                  type="button"
                  aria-current={gameMode === option ? "page" : undefined}
                  disabled={busy}
                  onClick={() => setGameMode(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Bubble>

      {deep.active ? (
        <ScoutDeepLoading total={deep.total} detailed={deep.detailed} message={deep.message} />
      ) : loading ? (
        <StatLoading />
      ) : status === "not_found" || status === "error" || status === "unauthorized" || status === "not_configured" ? (
        <Bubble title="Scouting" span="full">
          <p className="ff-bubble__lede">{resp?.message ?? SCOUT_STATUS_MESSAGES[status]}</p>
        </Bubble>
      ) : player && data ? (
        <>
          <ScoutHeader
            resp={resp!}
            refreshing={refreshing}
            onRefresh={onRefresh}
            onDeep={() => runDeep(player.playerId, gameMode)}
          />


          {/* Both tabs would be empty in a format the player never played, so the
              strip goes with them rather than offering a dead choice. */}
          <div
            className="ff-owtabs"
            role="tablist"
            aria-label="Scouting sections"
            hidden={emptyFormat}
          >
            {(["overview", "matches"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                className={`ff-owtab${tab === t ? " ff-owtab--active" : ""}`}
                onClick={() => setTab(t)}
              >
                {t === "overview" ? "Overview" : "Matches"}
              </button>
            ))}
          </div>

          {emptyFormat && (!resp?.team || tab === "matches") ? (
            <Bubble title={`No ${gameMode} matches`} span="full">
              <p className="ff-bubble__lede">
                {target === "team" ? "No team matches in this format. Try another format above." : SCOUT_STATUS_MESSAGES.no_matches}
              </p>
            </Bubble>
          ) : tab === "overview" ? (
            <div className="ff-toverview ff-toverview--single">
              <div className="ff-tpanel">
                <ScoutAnalytics
                  matches={data.matches}
                  mapWinrates={data.mapWinrates}
                  summary={data.summary}
                  collecting={collecting}
                  members={resp?.team?.members}
                />
              </div>
            </div>
          ) : (
            <Bubble title="Recent Matches" span="full">
              {collecting ? (
                <p className="ff-bubble__note">
                  Still collecting — more matches keep arriving. Open a match for its
                  full scoreboard.
                </p>
              ) : null}
              <FaceitMatchList
                matches={data.matches.slice(0, shown)}
                scoutedPlayerId={resp?.team ? undefined : player.playerId}
                scoutedTeamId={resp?.team?.teamId}
              />
              {data.matches.length > shown ? (
                <div className="ff-bubble__cta">
                  <button
                    type="button"
                    className="ff-btn ff-btn--outline ff-btn--sm"
                    onClick={() => setShown((s) => s + PAGE)}
                  >
                    Show more ({data.matches.length - shown} remaining)
                  </button>
                </div>
              ) : null}
            </Bubble>
          )}
        </>
      ) : null}
    </div>
  );
}

// --- Profile header (identity, ELO, and map win rate) ------------------------

function ScoutHeader({
  resp,
  refreshing,
  onRefresh,
  onDeep,
}: {
  resp: ScoutResponse;
  refreshing: boolean;
  onRefresh: () => void;
  onDeep: () => void;
}) {
  const player = resp.player!;
  const collecting = resp.status === "collecting";
  const canDeepen = player.searchMode !== "deep" && !collecting;

  return (
    <section className="ff-card ff-bubble ff-bubble--full ff-scouthead">
      <div className="ff-scouthead__body">
        {player.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="ff-scouthead__avatar"
            src={player.avatarUrl}
            alt=""
            width={64}
            height={64}
          />
        ) : (
          <div className="ff-scouthead__avatar ff-scouthead__avatar--empty" aria-hidden="true" />
        )}
        <div className="ff-scouthead__meta">
          <h2 className="ff-scouthead__name">
            {player.nickname}
            {collecting ? (
              <span className="ff-scouthead__collecting">Collecting…</span>
            ) : null}
          </h2>
          <div className="ff-scouthead__sub">
            {player.skillLevel != null ? (
              <span className="ff-owbadge">Level {player.skillLevel}</span>
            ) : null}
            {player.faceitElo != null ? (
              <span>{formatElo(player.faceitElo)} elo</span>
            ) : null}
            <span>{formatWinratePct(resp.data?.summary.maps.winrate ?? null)} map win rate</span>
          </div>
          {player.region || player.gamePlayerName ? (
            <div className="ff-scouthead__sub">
              {player.region ? <span>{player.region}</span> : null}
              {player.gamePlayerName ? <span>{player.gamePlayerName}</span> : null}
            </div>
          ) : null}
        </div>
        <div className="ff-scouthead__actions">
          {canDeepen ? (
            <button
              type="button"
              className="ff-btn ff-btn--outline ff-btn--sm"
              onClick={onDeep}
              title="Collect the full match history for exact stats"
            >
              Deep scan
            </button>
          ) : null}
          {outboundLink(player.faceitUrl) ? (
            <a
              className="ff-btn ff-btn--outline ff-btn--sm"
              href={player.faceitUrl ?? undefined}
              target="_blank"
              rel="noreferrer"
            >
              FACEIT profile
            </a>
          ) : null}
          <button
            type="button"
            className="ff-icon-btn"
            onClick={onRefresh}
            disabled={refreshing}
            title="Refresh"
            aria-label="Refresh scouting data"
          >
            {refreshing ? <PageLoading label="Updating scouting data…" /> : null}
            <svg
              className={refreshing ? "ff-spin" : undefined}
              viewBox="0 0 16 16"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M13.5 2.5V5H11" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
}
