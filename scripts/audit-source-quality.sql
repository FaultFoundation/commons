-- cen-sql only. Run one SELECT or WITH at a time in D1. No writes.
-- Compare successive snapshots, allowing for concurrent collector writes.
-- The match and roster checks scan large tables. Run off peak.
-- See docs/series-audit.md for interpretation and cross-database checks.

-- Non-history listings by source
select source, count(*) n,
  count(distinct tournament_id) unique_parents,
  count(distinct game_id) games,
  sum(start_at>end_at) inverted,
  sum(registration_opens_at>registration_closes_at) reversed_signup,
  sum(registration_closes_at>end_at) late,
  count(organizer_id) organizer,
  count(start_at) starts,
  count(end_at) ends,
  count(refreshed_at) refreshed
FROM ext_tournaments
WHERE coalesce(listed_only,0)=0
GROUP BY 1;

-- Upcoming listings including those suppressed after repeated misses
select source,
  count(*) n,
  sum(refreshed_at is null) no_full,
  sum(refreshed_at is null and first_seen_at is null) age_unknown,
  sum(refreshed_at is null and source_missing_count>=3) marked_missing,
  sum(not exists(select 1
FROM ext_events e
WHERE e.tournament_id=t.id) and refreshed_at is not null) read_empty,
  sum(registration_closes_at>end_at) late
FROM ext_tournaments t
WHERE listed_only is null and start_at>=unixepoch()*1000
GROUP BY 1;

-- Missing or inconsistent parent keys
select count(*) broken_parents
FROM ext_tournaments t
WHERE not exists(select 1
FROM tournaments p
WHERE p.id=t.tournament_id and t.source=p.source and t.source_tournament_id=p.source_tournament_id);

-- Unresolved organizer accounts, using the Commons composite key
select source,
  coalesce(listed_only,0) tile,
  count(*) n,
  count(organizer_id) stated,
  sum(organizer_id is not null and not exists(select 1
FROM ext_organizers o
WHERE o.id=t.source||':'||t.organizer_id)) unresolved,
  sum(start_at>unixepoch()*1000 and organizer_id is not null and not exists(select 1
FROM ext_organizers o
WHERE o.id=t.source||':'||t.organizer_id)) future_unresolved
FROM ext_tournaments t
GROUP BY 1,2;

-- Event coverage, including intentional history tiles
select t.source,ifnull(t.listed_only,0) tile,
  count(*) events,
  sum(e.num_entrants>0) positive,
  sum(e.num_entrants>0 and not exists(select 1
FROM ext_entrants en
WHERE en.event_id=e.id)) empty,
  sum(exists(select 1
FROM ext_matches m
WHERE m.event_id=e.id)) played,
  sum(exists(select 1
FROM ext_standings s
WHERE s.event_id=e.id)) ranked
FROM ext_events e
JOIN ext_tournaments t on t.id=e.tournament_id
GROUP BY 1,2;

-- Matches by last tournament refresh, excluding common placeholders
SELECT t.source, CASE WHEN t.refreshed_at >= unixepoch()*1000-604800000 THEN 'last 7d' ELSE 'older or unknown' END AS last_full_read,
 count(*) AS decided, sum(m.entrant_1_id IS NULL OR m.entrant_2_id IS NULL) AS missing_ids,
 sum(m.entrant_1_id=m.entrant_2_id) AS same_id,
 count(DISTINCT CASE WHEN m.entrant_1_id IS NULL OR m.entrant_2_id IS NULL THEN t.id END) AS affected_listings
FROM ext_matches m
JOIN ext_events e ON e.id=m.event_id
JOIN ext_tournaments t ON t.id=e.tournament_id
WHERE coalesce(t.listed_only,0)=0 AND m.winner IS NOT NULL
 AND lower(trim(m.entrant_1_name)) NOT IN ('','bye','tbd')
 AND lower(trim(m.entrant_2_name)) NOT IN ('','bye','tbd')
GROUP BY 1,2;

-- Ambiguous match labels within an event
with sides as (select event_id,entrant_1_id id,lower(trim(entrant_1_name)) label
FROM ext_matches
WHERE entrant_1_id is not null
UNION ALL select event_id,entrant_2_id,lower(trim(entrant_2_name))
FROM ext_matches
WHERE entrant_2_id is not null), collisions as (select event_id,label
FROM sides
WHERE label not in ('','bye','tbd')
GROUP BY event_id,label having count(distinct id)>1) select t.source,
  count(*) collisions,
  count(distinct e.id) events
FROM collisions c
JOIN ext_events e on e.id=c.event_id
JOIN ext_tournaments t on t.id=e.tournament_id
GROUP BY 1;

-- Standing links
select t.source,
  count(*) n,
  count(s.entrant_id) linked,
  sum(en.event_id<>e.id) wrong_event
FROM ext_standings s
JOIN ext_events e on e.id=s.event_id
JOIN ext_tournaments t on t.id=e.tournament_id
LEFT JOIN ext_entrants en on en.id=s.entrant_id
GROUP BY 1;

-- Roster links
select t.source,
  count(*) n,
  count(p.entrant_id) linked,
  count(p.person_id) people,
  sum(p.tournament_id<>e.tournament_id) wrong_parent,
  sum(en.event_id<>e.id) wrong_event
FROM ext_participants p
JOIN ext_events e on e.id=p.event_id
JOIN ext_tournaments t on t.id=e.tournament_id
LEFT JOIN ext_entrants en on en.id=p.entrant_id
GROUP BY 1;

-- School crosswalk by method
select match_method,
  count(*) n,
  count(school_id) linked
FROM ext_schools
GROUP BY 1;

-- School coverage weighted by entrant links
select count(*) n,
  count(distinct school_row_id) schools,
  count(s.school_id) resolved
FROM ext_entrant_schools es
JOIN ext_schools s on s.id=es.school_row_id;

-- League confidence bands
select source,flag,decided_by,
  count(*) n,
  count(season_key) season,
  min(score),
  max(score)
FROM league_tournaments
GROUP BY 1,2,3;

-- Evidence and parent keys for links above the display threshold
select source,
  count(*) n,
  sum(not exists(select 1
FROM league_tournament_evidence e
WHERE e.source=l.source and e.source_tournament_id=l.source_tournament_id and e.league_id=l.league_id)) unsupported,
  sum(not exists(select 1
FROM tournaments p
WHERE p.id=l.tournament_id and p.source=l.source and p.source_tournament_id=l.source_tournament_id)) bad
FROM league_tournaments l
WHERE flag in ('confirmed','corroborated')
GROUP BY 1;

-- Run outcomes over seven days
select source,kind,
  count(*) n,
  sum(status='failed') failed,
  sum(status='partial') partial
FROM cen_runs
WHERE started_at>unixepoch()*1000-604800000 and kind in ('discover','refresh','open')
GROUP BY 1,2;

-- Recovery after latest linked refresh error in seven days
select source,
  count(*) n,
  sum(t.refreshed_at>e.created_at) recovered,
  sum(t.source_missing_count>=3) missing,
  sum(t.start_at>=unixepoch()*1000 and (t.refreshed_at is null or t.refreshed_at<e.created_at)) upcoming_unresolved
FROM (select ext_tournament_id,
  max(created_at) created_at
FROM cen_run_errors x
JOIN cen_runs r on r.id=x.run_id
WHERE r.started_at>unixepoch()*1000-604800000 and kind='refresh'
GROUP BY ext_tournament_id) e
JOIN ext_tournaments t on t.id=e.ext_tournament_id
GROUP BY 1;

-- Latest collector coverage checks
select source,datetime(started_at/1000,'unixepoch') as started_utc,status,tournaments_read,tournaments_written
FROM cen_runs
WHERE kind='coverage'
ORDER BY started_at desc limit 12;

-- Recompute automatic flags and capped tier scores (league-match.ts).
WITH pieces AS (
  SELECT source, source_tournament_id, league_id, tier, sum(points) AS points
  FROM league_tournament_evidence GROUP BY 1,2,3,4
), totals AS (
  SELECT source, source_tournament_id, league_id, min(tier) AS strongest,
    max(0,min(CASE WHEN min(tier)<=2 THEN 100 ELSE 85 END,
      sum(CASE tier WHEN 3 THEN min(points,60) WHEN 4 THEN min(points,20) ELSE points END))) AS expected
  FROM pieces GROUP BY 1,2,3
)
SELECT l.source, l.flag, count(*) AS links, sum(strongest=1) AS declared,
  sum(expected IS NULL OR expected<>l.score) AS score_errors,
  sum(l.flag IS NOT CASE WHEN l.score>=90 THEN 'confirmed' WHEN l.score>=70 THEN 'corroborated'
    WHEN l.score>=40 THEN 'probable' WHEN l.score>=15 THEN 'possible' END) AS flag_errors
FROM league_tournaments l LEFT JOIN totals USING(source,source_tournament_id,league_id)
WHERE decided_by='automatic' GROUP BY 1,2;

-- Draw a fresh review sample. Save privately for reproducibility, blind the
-- reviewer to score, flag and basis, then join verdicts by the three IDs.
WITH candidates AS (
  SELECT l.source,l.source_tournament_id,l.league_id,l.score,l.flag,
    CASE WHEN EXISTS (
      SELECT 1 FROM league_tournament_evidence e WHERE e.source=l.source
        AND e.source_tournament_id=l.source_tournament_id AND e.league_id=l.league_id AND e.tier=1
    ) THEN 'declared' ELSE 'inferred' END AS basis,
    t.organizer_id
  FROM league_tournaments l JOIN tournaments t ON t.id=l.tournament_id
  WHERE l.decided_by='automatic'
), sampled AS (
  SELECT *,row_number() OVER (
    PARTITION BY source,flag,basis ORDER BY random()
  ) AS sample_no FROM candidates
)
SELECT source,source_tournament_id,league_id,organizer_id,score,flag,basis
FROM sampled WHERE sample_no<=50 ORDER BY source,flag,basis,sample_no;
