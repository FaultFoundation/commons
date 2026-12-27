import { isGoStage, TOURNAMENT_STAGE_LABELS, tournamentStage, type StageFacts, type TournamentStage } from "@/lib/tournament-stage";

/** What the lifecycle reads off one tournament row. */
type SeriesEvent = StageFacts & {
  id?: string;
  source?: string | null;
  sourceTournamentId?: string | null;
  endsAt?: number | null;
};

/**
 * Which tournament a list row belongs to. A start.gg tournament that runs
 * three games is three rows on the list (each game has its own page) and ONE
 * tournament: a league's counts are in tournaments, so its rows count once.
 */
export function tournamentKey(event: SeriesEvent): string | null {
  return event.source && event.sourceTournamentId
    ? `${event.source}:${event.sourceTournamentId}`
    : (event.id ?? null);
}

/** How many tournaments a set of list rows is. */
export function tournamentCount(events: SeriesEvent[]): number {
  let unkeyed = 0;
  const keys = new Set<string>();
  for (const event of events) {
    const key = tournamentKey(event);
    if (key == null) unkeyed += 1;
    else keys.add(key);
  }
  return keys.size + unkeyed;
}

/**
 * Whether one tournament is over. External snapshots can outlive their end
 * date, so a scraped tournament whose end has passed counts as over whatever
 * its stored status says.
 */
export function eventConcluded(event: SeriesEvent, now: number): boolean {
  const status = event.status?.trim().toLowerCase() ?? "";
  if (["completed", "complete", "finished", "finalized", "cancelled", "canceled"].includes(status)) return true;
  return Boolean(event.source) && event.endsAt != null && event.endsAt < now;
}

/**
 * The lifecycle of a set of tournaments: a league's whole membership, or the
 * part of it a filter leaves (the Series tab judges a league under a filter by
 * what matches the filter: see SeriesList).
 */
export function seriesStatus(events: SeriesEvent[], now: number) {
  const statuses = events.map((event) =>
    eventConcluded(event, now) ? "completed" : (event.status?.trim().toLowerCase() ?? ""),
  );
  // Counted in tournaments: one that runs several games is over when every
  // game's row is.
  const open = new Set<string>();
  let openUnkeyed = 0;
  events.forEach((event, index) => {
    if (statuses[index] === "completed") return;
    const key = tournamentKey(event);
    if (key == null) openUnkeyed += 1;
    else open.add(key);
  });
  const total = tournamentCount(events);
  const done = total - open.size - openUnkeyed;
  const concluded = events.length > 0 && done === total;
  // The furthest-along thing a visitor can act on: one that is live, else one
  // to sign up for, else one about to start, else one only announced.
  const stages = new Set(
    events.flatMap((event, index) =>
      statuses[index] === "completed" ? [] : [tournamentStage({ ...event, status: statuses[index] }, now)],
    ),
  );
  const stage: TournamentStage = concluded
    ? "concluded"
    : ((["live", "signup", "signup_closed"] as const).find((s) => stages.has(s)) ?? "announced");
  return {
    done,
    total,
    concluded,
    status: TOURNAMENT_STAGE_LABELS[stage],
    statusLive: isGoStage(stage),
  };
}
