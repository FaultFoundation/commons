import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// The shared lists (step 2 of "Database relationships: findings and plan"):
// platforms and games under the same ids in website-sql (the master, drizzle
// 0026) and ow-player-data (a copy, drizzle-ow 0003), and the columns that name
// one turned into enforced links. Both migrations run here against real
// SQLite: every row and column has to come through the rebuilds, a value that
// is not in a list has to stop them with the old tables whole, and the two
// databases' lists have to agree.

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const plain = (rows) => rows.map((row) => ({ ...row }));
const sqlOf = (dir, file) => readFileSync(resolve(root, dir, file), 'utf8');
const WEBSITE = '0026_lazy_bruce_banner.sql';
const OW = '0003_classy_next_avengers.sql';

/** The pure modules gameSlug() needs, loaded the way seo.test.mjs loads them. */
const cache = new Map();
function load(name) {
  if (!name.startsWith('@/')) return require(name);
  if (cache.has(name)) return cache.get(name);
  const module = { exports: {} };
  cache.set(name, module.exports);
  const code = ts.transpileModule(readFileSync(resolve(root, name.slice(2) + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, { module, exports: module.exports, require: load, URL, Intl, console });
  cache.set(name, module.exports);
  return module.exports;
}

function database(dir, before) {
  const sqlite = new DatabaseSync(':memory:', { enableDoubleQuotedStringLiterals: true });
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(resolve(root, dir)).filter((f) => f.endsWith('.sql') && f < before).sort()) sqlite.exec(sqlOf(dir, file));
  return sqlite;
}
/** Apply one migration the way wrangler does: all of it, or none. */
function applyWhole(sqlite, dir, file) {
  sqlite.exec('BEGIN');
  try { sqlite.exec(sqlOf(dir, file)); sqlite.exec('COMMIT'); }
  catch (error) { sqlite.exec('ROLLBACK'); throw error; }
}
const snapshot = (sqlite, tables) => Object.fromEntries(tables.map((table) => [table, {
  rows: plain(sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all()),
  columns: plain(sqlite.prepare(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${table}') ORDER BY name`).all()),
}]));
const linksOf = (sqlite, tables) => tables.flatMap((table) => plain(sqlite.prepare(`SELECT "from", "table", "to", on_delete FROM pragma_foreign_key_list('${table}')`).all())
  .map((r) => `${table}.${r.from} -> ${r.table}.${r.to} (${r.on_delete})`)).sort();
const indexesOf = (sqlite, tables) => plain(sqlite.prepare("SELECT tbl_name, name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all())
  .filter((row) => tables.includes(row.tbl_name)).map((row) => row.name);

// ───────────────────────── website-sql 0026 ─────────────────────────

function websiteBefore() {
  const sqlite = database('drizzle', '0026');
  sqlite.exec(`
    INSERT INTO user (id,name,email,created_at,updated_at) VALUES ('u1','One','one@example.test',0,0),('u2','Two','two@example.test',0,0);
    INSERT INTO games (id,slug,name,logo_url) VALUES ('overwatch','overwatch','Overwatch 2','/brand/games/overwatch.svg');
    INSERT INTO platform_identities (id,user_id,provider,external_id,handle,verified,connected_at,created_at,updated_at,refreshed_at,metadata)
    VALUES ('pi1','u1','discord','111','one',1,5,6,7,8,'{"a":1}'),('pi2','u1','battlenet',NULL,'One#1',0,NULL,1,2,NULL,NULL),('pi3','u2','steam',NULL,'code',0,NULL,3,4,NULL,NULL);
    INSERT INTO external_matches (id,user_id,tournament_id,provider,external_id,opponent_name,round,status,scheduled_at,url,created_at,updated_at,title)
    VALUES ('em1','u1',NULL,'challonge','x1','Them','Final','finished',10,'https://example.test/m',1,2,'Cup'),('em2','u2',NULL,'faceit','x2',NULL,NULL,'scheduled',NULL,NULL,3,4,NULL);
    INSERT INTO schools (id,name,country,alpha_two_code,state_province,domains,web_pages) VALUES
      (1,'Alpha University','United States','US',NULL,'["alpha.edu","alpha-alumni.edu"]','["https://www.alpha.edu/"]'),
      (2,'North Campus','United States','US',NULL,'["state.edu"]','[]'),
      (3,'South Campus','United States','US',NULL,'["state.edu"]','[]'),
      (4,'Twin University','United States','US',NULL,'["twin.edu","twinstate.edu"]','[]');
    INSERT INTO colleges (id,name,primary_domain,created_at) VALUES
      ('c1','Alpha University','alpha.edu',0),('c2','A High School',NULL,0),('c3','State','state.edu',0),('c4','Not In The Directory','nowhere.edu',0),
      ('c5','Twin University','twin.edu',0),('c6','Twin State','twinstate.edu',0);`);
  return sqlite;
}
const REBUILT_WEBSITE = ['platform_identities', 'external_matches'];

test('website-sql 0026 adds the lists, links the platform columns and keeps every row', () => {
  const sqlite = websiteBefore();
  try {
    const before = snapshot(sqlite, REBUILT_WEBSITE);
    const indexesBefore = indexesOf(sqlite, REBUILT_WEBSITE);
    const colleges = plain(sqlite.prepare('SELECT * FROM colleges ORDER BY id').all());
    applyWhole(sqlite, 'drizzle', WEBSITE);
    // The rebuilt tables: same rows, same columns (their order is not kept).
    assert.deepEqual(snapshot(sqlite, REBUILT_WEBSITE), before);
    assert.deepEqual(indexesOf(sqlite, REBUILT_WEBSITE), indexesBefore);
    assert.deepEqual(plain(sqlite.prepare("SELECT name FROM sqlite_master WHERE instr(name, '__new') > 0 OR instr(COALESCE(sql, ''), '__new') > 0").all()), []);
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(linksOf(sqlite, [...REBUILT_WEBSITE, 'game_aliases', 'colleges']), [
      'colleges.school_id -> schools.id (NO ACTION)',
      'external_matches.provider -> platforms.id (NO ACTION)',
      'external_matches.tournament_id -> tournaments.id (SET NULL)',
      'external_matches.user_id -> user.id (CASCADE)',
      'game_aliases.game_id -> games.id (NO ACTION)',
      'game_aliases.platform_id -> platforms.id (NO ACTION)',
      'platform_identities.provider -> platforms.id (NO ACTION)',
      'platform_identities.user_id -> user.id (CASCADE)',
    ]);

    // The lists. A game's slug is its public page address, made from its name.
    assert.deepEqual(plain(sqlite.prepare('SELECT id, name FROM platforms ORDER BY id').all()), [
      { id: 'battlenet', name: 'Battle.net' }, { id: 'challonge', name: 'Challonge' }, { id: 'discord', name: 'Discord' },
      { id: 'faceit', name: 'FACEIT' }, { id: 'leagueos', name: 'LeagueOS' }, { id: 'startgg', name: 'start.gg' }, { id: 'steam', name: 'Steam' },
    ]);
    const games = plain(sqlite.prepare('SELECT id, slug, name, logo_url FROM games ORDER BY id').all());
    assert.equal(games.length, 43);
    const { gameSlug } = load('@/lib/seo-shared');
    for (const game of games) assert.equal(game.slug, gameSlug(game.name), `${game.id} slug`);
    assert.equal(new Set(games.map((game) => game.name)).size, games.length);
    assert.deepEqual(games.find((game) => game.id === 'smash-ultimate'), { id: 'smash-ultimate', slug: 'super-smash-bros-ultimate', name: 'Super Smash Bros. Ultimate', logo_url: null });
    // The one stored game keeps its art and takes the name the pages use.
    assert.deepEqual(games.find((game) => game.id === 'overwatch'), { id: 'overwatch', slug: 'overwatch', name: 'Overwatch', logo_url: '/brand/games/overwatch.svg' });
    assert.deepEqual(games.filter((game) => game.logo_url).map((game) => game.id), ['overwatch'], 'no game gains art, so the team dropdown does not change');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_aliases').get().n, 82);
    assert.deepEqual(plain(sqlite.prepare("SELECT platform_id, alias FROM game_aliases WHERE game_id = 'overwatch' ORDER BY platform_id").all()), [
      { platform_id: 'faceit', alias: 'ow2' }, { platform_id: 'leagueos', alias: 'overwatch' }, { platform_id: 'startgg', alias: '44087' },
    ]);

    // A college is linked where exactly one school lists its domain and no
    // other college leads to that school. c5 and c6 are one school under two
    // domains (production had such a pair, made by the legacy import): a link
    // is one college per school, nothing says which, so neither is linked.
    assert.deepEqual(plain(sqlite.prepare('SELECT * FROM colleges ORDER BY id').all()).map(({ school_id, ...rest }) => rest), colleges);
    assert.deepEqual(plain(sqlite.prepare('SELECT id, school_id FROM colleges ORDER BY id').all()), [
      { id: 'c1', school_id: 1 }, { id: 'c2', school_id: null }, { id: 'c3', school_id: null }, { id: 'c4', school_id: null },
      { id: 'c5', school_id: null }, { id: 'c6', school_id: null },
    ]);

    // The database now refuses what the lists do not hold.
    const refused = (statement) => assert.throws(() => sqlite.exec(statement), /FOREIGN KEY constraint failed|UNIQUE constraint failed/, statement);
    refused("INSERT INTO platform_identities (id,user_id,provider,created_at,updated_at) VALUES ('pi9','u2','riot',0,0)");
    refused("INSERT INTO external_matches (id,user_id,provider,external_id,created_at,updated_at) VALUES ('em9','u2','riot','x9',0,0)");
    refused("INSERT INTO game_aliases (platform_id,alias,game_id) VALUES ('startgg','999999','tetris')");
    refused("UPDATE colleges SET school_id = 99 WHERE id = 'c2'");
    refused("UPDATE colleges SET school_id = 1 WHERE id = 'c2'"); // one college per school
    // The pair: the first one linked takes the school, the second is refused.
    sqlite.exec("UPDATE colleges SET school_id = 4 WHERE id = 'c6'");
    refused("UPDATE colleges SET school_id = 4 WHERE id = 'c5'");
    refused("DELETE FROM platforms WHERE id = 'discord'");
    refused("DELETE FROM schools WHERE id = 1");
    // Deleting a member still takes their accounts and matches with them.
    sqlite.exec("DELETE FROM user WHERE id = 'u2'");
    assert.deepEqual([sqlite.prepare('SELECT COUNT(*) AS n FROM platform_identities').get().n, sqlite.prepare('SELECT COUNT(*) AS n FROM external_matches').get().n], [2, 1]);
    const statements = sqlOf('drizzle', WEBSITE).replace(/--.*$/gm, '');
    assert.doesNotMatch(statements, /\b(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|PRAGMA)\b/i, 'nothing D1 refuses or ignores in a migration');
  } finally { sqlite.close(); }
});

test('website-sql 0026 stops on a provider that is not a platform, with the old tables whole', () => {
  for (const [label, damage] of [
    ['a linked account on an unknown platform', "UPDATE platform_identities SET provider = 'riot' WHERE id = 'pi3'"],
    ['a schedule match from an unknown platform', "UPDATE external_matches SET provider = 'riot' WHERE id = 'em2'"],
  ]) {
    const sqlite = websiteBefore();
    try {
      sqlite.exec(damage);
      const before = snapshot(sqlite, REBUILT_WEBSITE);
      assert.throws(() => applyWhole(sqlite, 'drizzle', WEBSITE), /FOREIGN KEY constraint failed/, label);
      assert.deepEqual(snapshot(sqlite, REBUILT_WEBSITE), before, `${label}: rows untouched`);
      assert.deepEqual(plain(sqlite.prepare("SELECT name FROM sqlite_master WHERE instr(name, '__new') > 0 OR name IN ('platforms', 'game_aliases')").all()), [], `${label}: nothing half-applied`);
      assert.equal(sqlite.prepare('SELECT name FROM games').get().name, 'Overwatch 2', `${label}: the game keeps its old name`);
    } finally { sqlite.close(); }
  }
});

// ───────────────────────── ow-player-data 0003 ─────────────────────────

function owBefore() {
  const sqlite = database('drizzle-ow', '0003');
  sqlite.exec(`
    INSERT INTO pd_sync (id,user_id,provider,external_id,handle,meta,poll_chunk,last_synced_at,backfill_cursor,backfill_done,status,status_detail,created_at,updated_at)
    VALUES ('u1:faceit','u1','faceit','x1','one','{"g":1}',3,9,'{"o":1}',1,'ok','fine',1,2),('u1:startgg','u1','startgg','y1',NULL,NULL,3,NULL,NULL,0,NULL,NULL,3,4);
    INSERT INTO pd_teams (id,provider,external_team_id,name,game,logo_url,url,roster_refreshed_at,created_at,updated_at)
    VALUES ('faceit:t1','faceit','t1','Team','ow2','https://example.test/l.png','https://example.test/t',7,1,2),('startgg:t2','startgg','t2','Other','Overwatch 2',NULL,NULL,NULL,3,4);
    INSERT INTO pd_team_members (id,team_id,player_external_id,handle,role,avatar_url,created_at) VALUES ('m1','faceit:t1','x1','one','leader',NULL,5),('m2','startgg:t2',NULL,NULL,NULL,NULL,6);
    INSERT INTO pd_team_links (id,user_id,team_id,provider,created_at) VALUES ('u1:faceit:t1','u1','faceit:t1','faceit',7);
    INSERT INTO pd_matches (id,user_id,provider,external_match_id,game,competition_name,round_text,team_external_id,team_name,opponent_team_id,opponent_name,score_for,score_against,result,status,started_at,finished_at,url,created_at,updated_at)
    VALUES ('pm1','u1','faceit','e1','ow2','Cup','Final','t1','Team','t9','Them',3,1,'win','finished',100,200,'https://example.test/m',1,2),
           ('pm2','u1','startgg','e2','Overwatch 2',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'finished',NULL,NULL,NULL,3,4),
           ('pm3','u1','faceit','e3',NULL,NULL,NULL,'pickup',NULL,NULL,NULL,NULL,NULL,NULL,'scheduled',NULL,NULL,NULL,5,6);`);
  return sqlite;
}
const REBUILT_OW = ['pd_sync', 'pd_teams', 'pd_matches', 'pd_team_members', 'pd_team_links'];
const withoutGame = (snap) => Object.fromEntries(Object.entries(snap).map(([table, { rows, columns }]) => [table, {
  rows: rows.map(({ game_id, ...rest }) => rest), columns: columns.filter((column) => column.name !== 'game_id'),
}]));

test('ow-player-data 0003 adds the lists, links platform and game, and keeps every row', () => {
  const sqlite = owBefore();
  try {
    const before = snapshot(sqlite, REBUILT_OW);
    const indexesBefore = indexesOf(sqlite, REBUILT_OW);
    applyWhole(sqlite, 'drizzle-ow', OW);
    assert.deepEqual(withoutGame(snapshot(sqlite, REBUILT_OW)), before);
    assert.deepEqual(indexesOf(sqlite, REBUILT_OW), [...indexesBefore, 'pd_matches_game_idx', 'pd_sync_provider_idx', 'pd_teams_game_idx'].sort());
    assert.deepEqual(plain(sqlite.prepare("SELECT name FROM sqlite_master WHERE instr(name, '__new') > 0 OR instr(COALESCE(sql, ''), '__new') > 0").all()), []);
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(linksOf(sqlite, [...REBUILT_OW, 'ow_snapshots', 'game_aliases']), [
      'game_aliases.game_id -> games.id (NO ACTION)',
      'game_aliases.platform_id -> platforms.id (NO ACTION)',
      'ow_snapshots.user_id -> ow_players.user_id (NO ACTION)',
      'pd_matches.game_id -> games.id (NO ACTION)',
      'pd_matches.provider -> pd_sync.provider (NO ACTION)',
      'pd_matches.user_id -> pd_sync.user_id (NO ACTION)',
      'pd_sync.provider -> platforms.id (NO ACTION)',
      'pd_team_links.team_id -> pd_teams.id (NO ACTION)',
      'pd_team_members.team_id -> pd_teams.id (NO ACTION)',
      'pd_teams.game_id -> games.id (NO ACTION)',
      'pd_teams.provider -> platforms.id (NO ACTION)',
    ]);
    // FACEIT's own id for the game is listed, so it links. A display name is
    // not an id, and nothing is matched by name.
    assert.deepEqual(plain(sqlite.prepare('SELECT id, game, game_id FROM pd_matches ORDER BY id').all()), [
      { id: 'pm1', game: 'ow2', game_id: 'overwatch' }, { id: 'pm2', game: 'Overwatch 2', game_id: null }, { id: 'pm3', game: null, game_id: null },
    ]);
    assert.deepEqual(plain(sqlite.prepare('SELECT id, game, game_id FROM pd_teams ORDER BY id').all()), [
      { id: 'faceit:t1', game: 'ow2', game_id: 'overwatch' }, { id: 'startgg:t2', game: 'Overwatch 2', game_id: null },
    ]);
    const refused = (statement) => assert.throws(() => sqlite.exec(statement), /FOREIGN KEY constraint failed/, statement);
    refused("INSERT INTO pd_sync (id,user_id,provider,external_id,poll_chunk,created_at,updated_at) VALUES ('u2:riot','u2','riot','z',1,0,0)");
    refused("INSERT INTO pd_teams (id,provider,external_team_id,name,created_at,updated_at) VALUES ('riot:t','riot','t','T',0,0)");
    refused("UPDATE pd_matches SET game_id = 'tetris' WHERE id = 'pm2'");
    refused("DELETE FROM pd_sync WHERE id = 'u1:faceit'"); // its matches still point at it
    refused("DELETE FROM pd_teams WHERE id = 'faceit:t1'");
    refused("DELETE FROM games WHERE id = 'overwatch'");
    // The sync writes the id by looking it up, on insert and on every update.
    const lookup = "(select game_id from game_aliases where platform_id = 'faceit' and alias = 'cs2')";
    sqlite.exec(`INSERT INTO pd_matches (id,user_id,provider,external_match_id,game,game_id,created_at,updated_at) VALUES ('pm4','u1','faceit','e4','cs2',${lookup},0,0)`);
    assert.equal(sqlite.prepare("SELECT game_id FROM pd_matches WHERE id = 'pm4'").get().game_id, 'cs2');
    const statements = sqlOf('drizzle-ow', OW).replace(/--.*$/gm, '');
    assert.doesNotMatch(statements, /\b(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|PRAGMA)\b/i, 'nothing D1 refuses or ignores in a migration');
  } finally { sqlite.close(); }
});

test('ow-player-data 0003 stops on a provider that is not a platform, with the old tables whole', () => {
  for (const [label, damage] of [
    ['a sync row for an unknown platform', "UPDATE pd_matches SET provider = 'riot' WHERE provider = 'startgg'; UPDATE pd_sync SET provider = 'riot', id = 'u1:riot' WHERE id = 'u1:startgg'"],
    ['a team on an unknown platform', "UPDATE pd_teams SET provider = 'riot' WHERE id = 'startgg:t2'"],
  ]) {
    const sqlite = owBefore();
    try {
      sqlite.exec('PRAGMA foreign_keys = OFF');
      sqlite.exec(damage);
      sqlite.exec('PRAGMA foreign_keys = ON');
      const before = snapshot(sqlite, REBUILT_OW);
      const indexesBefore = indexesOf(sqlite, REBUILT_OW);
      assert.throws(() => applyWhole(sqlite, 'drizzle-ow', OW), /FOREIGN KEY constraint failed/, label);
      assert.deepEqual(snapshot(sqlite, REBUILT_OW), before, `${label}: rows untouched`);
      assert.deepEqual(indexesOf(sqlite, REBUILT_OW), indexesBefore, `${label}: the moved index is back`);
      assert.deepEqual(plain(sqlite.prepare("SELECT name FROM sqlite_master WHERE instr(name, '__new') > 0 OR name IN ('platforms', 'games', 'game_aliases')").all()), [], `${label}: nothing half-applied`);
    } finally { sqlite.close(); }
  }
});

test('the master lists and the copy hold the same platforms, games and spellings', () => {
  const website = websiteBefore();
  const ow = owBefore();
  try {
    applyWhole(website, 'drizzle', WEBSITE);
    applyWhole(ow, 'drizzle-ow', OW);
    for (const query of [
      'SELECT id, name FROM platforms ORDER BY id',
      'SELECT id, name FROM games ORDER BY id',
      'SELECT platform_id, alias, game_id FROM game_aliases ORDER BY platform_id, alias',
    ]) assert.deepEqual(plain(ow.prepare(query).all()), plain(website.prepare(query).all()), query);
  } finally { website.close(); ow.close(); }
});

const collector = resolve(root, process.env.CEN_REPO || '../cen-news-notifications','worker/src');
test('current alias triples match the collector catalog and both migration histories',
  {skip: !process.env.CEN_REPO && !existsSync(collector) && 'collector checkout unavailable'},()=>{
  const modules = new Map();
  function catalog(name) {
    if (!name.startsWith('./')) return require(name);
    if (modules.has(name)) return modules.get(name);
    const exports = {};
    modules.set(name,exports);
    const source = readFileSync(resolve(collector,name+'.ts'),'utf8');
    const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
    runInNewContext(outputText,{exports,require:catalog,URL,console});
    return exports;
  }
  const lists=catalog('./shared-lists').sharedLists({});
  for (const dir of ['drizzle','drizzle-ow']) {
    const db=database(dir,'9999');
    try {
      const actual=db.prepare('SELECT platform_id,alias,game_id FROM game_aliases').all()
        .map(r=>JSON.stringify([r.platform_id,r.alias,r.game_id])).sort();
      assert.deepEqual(actual,Array.from(lists.aliases,a=>JSON.stringify(a)).sort(),dir);
      for(const table of ['games','platforms']) {
        assert.deepEqual(db.prepare('SELECT id FROM '+table).all().map(r=>r.id).sort(),
          Array.from(lists[table],r=>r[0]).sort(),dir+' '+table);
      }
    } finally {db.close();}
  }
});
