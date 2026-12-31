-- FACEIT and LeagueOS use the same spelling under distinct provider keys.
-- A conflicting game should halt the migration for review.
INSERT INTO game_aliases (platform_id, alias, game_id)
SELECT 'faceit', 'codmw4', 'cod-modern-warfare-iv'
WHERE NOT EXISTS (
  SELECT 1 FROM game_aliases WHERE platform_id='faceit' AND alias='codmw4'
    AND game_id='cod-modern-warfare-iv'
);
