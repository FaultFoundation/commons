-- Registry rows the application code references by stable id (lib/programs.ts).
-- Idempotent — safe to re-run. Apply with:
--   wrangler d1 execute website-sql --local  --file=db/seed/bootstrap.sql
--   wrangler d1 execute website-sql --remote --file=db/seed/bootstrap.sql

-- Games a team can pick from (the "what are you competing in" dropdown on team
-- creation): the games that have art. The full list of games (43, the shared
-- list every database uses) is seeded by migration 0026; this file only gives
-- a game its art, which is what puts it in the dropdown. Each needs a matching
-- file under public/brand/games/. Overwatch is still the program's game. The
-- id is the scraper's key, the slug the game's public page address and the
-- name the label tournaments carry: keep all three as migration 0026 has them.
INSERT INTO games (id, slug, name, logo_url) VALUES
  ('overwatch', 'overwatch', 'Overwatch', '/brand/games/overwatch.svg'),
  ('valorant', 'valorant', 'VALORANT', '/brand/games/valorant.svg'),
  ('cs2', 'counter-strike-2', 'Counter-Strike 2', '/brand/games/cs2.svg'),
  ('league-of-legends', 'league-of-legends', 'League of Legends', '/brand/games/league-of-legends.svg'),
  ('rocket-league', 'rocket-league', 'Rocket League', '/brand/games/rocket-league.svg')
ON CONFLICT(id) DO UPDATE SET
  slug = excluded.slug,
  name = excluded.name,
  logo_url = excluded.logo_url;

INSERT INTO programs (id, slug, name, description, game_id, active) VALUES
  ('collegiate-overwatch', 'collegiate-overwatch', 'Collegiate Overwatch',
   'The Fault Foundation collegiate Overwatch community and its events.',
   'overwatch', 1)
ON CONFLICT(id) DO UPDATE SET
  slug = excluded.slug,
  name = excluded.name,
  description = excluded.description,
  game_id = excluded.game_id,
  active = excluded.active;

-- No example tournament is seeded: tournaments are created through the admin UI,
-- which also creates the matching Challonge tournament and stores its id. A
-- seeded row with no Challonge backing would have an empty bracket and can't be
-- managed, so the registry stops at games + programs.
