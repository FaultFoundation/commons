import { and, asc, eq, isNotNull } from "drizzle-orm";

import { games } from "@/db/schema";
import { getDb } from "@/lib/db";
import type { GameOption } from "@/lib/games-shared";

// ---------------------------------------------------------------------------
// Games registry reads. `games` is the master list of every game the three
// databases name (43 since migration 0026: the scraper's catalog), so it is
// no longer "the games a team can pick". The client-safe half (the option
// type, the banner gradient) is lib/games-shared.ts.
// ---------------------------------------------------------------------------

/**
 * The games a team can be tagged as competing in, alphabetically: the team
 * create/settings dropdown. A game is offered once it has art (`logo_url`,
 * given by db/seed/bootstrap.sql), which is the rule the dropdown always
 * followed by having nothing else in the table.
 */
export async function listGames(): Promise<GameOption[]> {
  return getDb()
    .select({ id: games.id, name: games.name, logoUrl: games.logoUrl })
    .from(games)
    .where(isNotNull(games.logoUrl))
    .orderBy(asc(games.name));
}

/** One game's name by id, whether or not a team can pick it. */
export async function getGameName(gameId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ name: games.name })
    .from(games)
    .where(eq(games.id, gameId))
    .limit(1);
  return rows[0]?.name ?? null;
}

/** Whether a game id is one a team can pick (it is in the dropdown), so an
    action can reject a forged one. */
export async function isValidGameId(gameId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: games.id })
    .from(games)
    .where(and(eq(games.id, gameId), isNotNull(games.logoUrl)))
    .limit(1);
  return rows.length > 0;
}
