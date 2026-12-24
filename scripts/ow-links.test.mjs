import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

// drizzle-ow 0002 declares the links between the ow_* and pd_* tables of
// ow-player-data. SQLite cannot add a foreign key to an existing table, so it
// rebuilds four of them: every row, column and index has to come through, a
// row that points at nothing has to stop it with the old tables whole, and
// afterwards the database itself refuses such a row. The last test pins the
// ORDER the two writers (lib/ow-stats.ts, lib/player-data.ts) now write in:
// the order they used before is one the database refuses.

const dir = resolve(import.meta.dirname, '..', 'drizzle-ow');
const sqlOf = (file) => readFileSync(resolve(dir, file), 'utf8');
const LINKS = '0002_gray_eternity.sql';
const LINKED = ['ow_snapshots', 'pd_matches', 'pd_team_links', 'pd_team_members'];
const plain = (rows) => rows.map((row) => ({ ...row }));

function databaseBefore() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql') && f < '0002').sort()) sqlite.exec(sqlOf(file));
  sqlite.exec(`
    INSERT INTO ow_players (user_id,battletag,player_id,poll_chunk,created_at,updated_at) VALUES ('u1','A#1','A-1',3,0,0),('u2','B#2','B-2',4,0,0);
    INSERT INTO ow_snapshots (id,user_id,captured_at,battletag,player_id,platform,endorsement_level,tank_division,tank_tier,games_played,winrate,summary_json,stats_json,created_at)
    VALUES ('s1','u1',10,'A#1','A-1','pc',3,'gold',2,40,52.5,'{"s":1}','{"t":1}',11),('s2','u2',20,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,21);
    INSERT INTO pd_sync (id,user_id,provider,external_id,poll_chunk,created_at,updated_at) VALUES ('u1:faceit','u1','faceit','x1',3,0,0),('u1:startgg','u1','startgg','y1',3,0,0);
    INSERT INTO pd_teams (id,provider,external_team_id,name,created_at,updated_at) VALUES ('faceit:t1','faceit','t1','Team',0,0);
    INSERT INTO pd_team_members (id,team_id,player_external_id,handle,role,avatar_url,created_at) VALUES ('m1','faceit:t1','x1','one','leader','https://example.test/a.png',5),('m2','faceit:t1',NULL,NULL,NULL,NULL,6);
    INSERT INTO pd_team_links (id,user_id,team_id,provider,created_at) VALUES ('u1:faceit:t1','u1','faceit:t1','faceit',7);
    INSERT INTO pd_matches (id,user_id,provider,external_match_id,game,competition_name,round_text,team_external_id,team_name,opponent_team_id,opponent_name,score_for,score_against,result,status,started_at,finished_at,url,created_at,updated_at)
    VALUES ('pm1','u1','faceit','e1','ow2','Cup','Final','t1','Team','t2','Them',3,1,'win','finished',100,200,'https://example.test/m',1,2),
           ('pm2','u1','startgg','e2',NULL,NULL,NULL,'pickup-guid',NULL,NULL,NULL,NULL,NULL,NULL,'finished',NULL,NULL,NULL,3,4);`);
  // More snapshots, with gaps in their rowids.
  const snap = sqlite.prepare('INSERT INTO ow_snapshots (id,user_id,captured_at,created_at) VALUES (?,?,?,0)');
  for (let i = 0; i < 40; i += 1) snap.run(`x${i}`, i % 2 ? 'u1' : 'u2', 1000 + i);
  sqlite.exec('DELETE FROM ow_snapshots WHERE (rowid % 5) = 4');
  return sqlite;
}
/** Apply one migration the way wrangler does: all of it, or none. */
function applyWhole(sqlite, file) {
  sqlite.exec('BEGIN');
  try { sqlite.exec(sqlOf(file)); sqlite.exec('COMMIT'); }
  catch (error) { sqlite.exec('ROLLBACK'); throw error; }
}

test('0002 rebuilds the linked tables without losing a row, a column or an index, and declares four links', () => {
  const sqlite = databaseBefore();
  try {
    const snapshot = () => Object.fromEntries(LINKED.map((table) => [table, {
      rows: plain(sqlite.prepare(`SELECT * FROM ${table} ORDER BY id`).all()),
      columns: plain(sqlite.prepare(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${table}')`).all()),
    }]));
    const indexes = () => plain(sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name").all());
    const before = snapshot();
    const indexesBefore = indexes();
    assert.ok(before.ow_snapshots.rows.length > 30);
    applyWhole(sqlite, LINKS);
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(indexes(), indexesBefore);
    assert.deepEqual(sqlite.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%new%'").all(), []);
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
    const links = LINKED.flatMap((table) => sqlite.prepare(`SELECT "from", "table", "to", on_delete FROM pragma_foreign_key_list('${table}')`).all()
      .map((r) => `${table}.${r.from} -> ${r.table}.${r.to} (${r.on_delete})`)).sort();
    assert.deepEqual(links, [
      'ow_snapshots.user_id -> ow_players.user_id (NO ACTION)',
      'pd_matches.provider -> pd_sync.provider (NO ACTION)',
      'pd_matches.user_id -> pd_sync.user_id (NO ACTION)',
      'pd_team_links.team_id -> pd_teams.id (NO ACTION)',
      'pd_team_members.team_id -> pd_teams.id (NO ACTION)',
    ]);
    // pd_matches to pd_sync is ONE link on the pair, not two.
    assert.deepEqual(plain(sqlite.prepare("SELECT DISTINCT id FROM pragma_foreign_key_list('pd_matches')").all()), [{ id: 0 }]);
    const statements = sqlOf(LINKS).replace(/--.*$/gm, '');
    assert.doesNotMatch(statements, /\b(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|PRAGMA)\b/i, 'nothing D1 refuses or ignores in a migration');
    assert.doesNotMatch(statements, /ON DELETE cascade/i, "no delete removes another table's rows");
  } finally { sqlite.close(); }
});

test('0002 stops on a row that points at nothing, with the old tables whole', () => {
  const cases = [
    ['a snapshot of a player that is not registered', "INSERT INTO ow_snapshots (id,user_id,captured_at,created_at) VALUES ('ghost','u9',1,1)"],
    ['a match for a provider the member has no sync row for', "INSERT INTO pd_matches (id,user_id,provider,external_match_id,created_at,updated_at) VALUES ('ghost','u1','challonge','e9',1,1)"],
    ['a match of a member with no sync row at all', "INSERT INTO pd_matches (id,user_id,provider,external_match_id,created_at,updated_at) VALUES ('ghost','u9','faceit','e9',1,1)"],
    ['a team link to a team that is not stored', "INSERT INTO pd_team_links (id,user_id,team_id,provider,created_at) VALUES ('ghost','u1','faceit:ghost','faceit',1)"],
    ['a roster row of a team that is not stored', "INSERT INTO pd_team_members (id,team_id,created_at) VALUES ('ghost','faceit:ghost',1)"],
  ];
  for (const [label, damage] of cases) {
    const sqlite = databaseBefore();
    try {
      sqlite.exec(damage);
      const counts = () => LINKED.map((table) => sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
      const before = counts();
      assert.throws(() => applyWhole(sqlite, LINKS), /FOREIGN KEY constraint failed/, label);
      assert.deepEqual(counts(), before, `${label}: rows untouched`);
      assert.deepEqual(sqlite.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%new%'").all(), [], `${label}: nothing half-applied`);
      assert.deepEqual(sqlite.prepare("SELECT * FROM pragma_foreign_key_list('ow_snapshots')").all(), [], `${label}: the old tables are back`);
    } finally { sqlite.close(); }
  }
});

test('after 0002 the parent is written first and removed last; the old orders are refused', () => {
  const sqlite = databaseBefore();
  applyWhole(sqlite, LINKS);
  // One batch, as D1 runs it: in order, all or nothing.
  const batch = (...statements) => {
    sqlite.exec('BEGIN');
    try { for (const statement of statements) sqlite.exec(statement); sqlite.exec('COMMIT'); }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  };
  const refused = (label, ...statements) => assert.throws(() => batch(...statements), /FOREIGN KEY constraint failed/, label);
  try {
    const player = "INSERT INTO ow_players (user_id,battletag,player_id,poll_chunk,created_at,updated_at) VALUES ('u3','C#3','C-3',5,0,0) ON CONFLICT(user_id) DO UPDATE SET updated_at = 1";
    const snap = "INSERT INTO ow_snapshots (id,user_id,captured_at,created_at) VALUES ('s3','u3',30,31)";
    // lib/ow-stats.ts captureSnapshot: a member's first capture.
    refused('a snapshot ahead of its player row', snap, player);
    batch(player, snap);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ow_snapshots WHERE user_id = 'u3'").get().n, 1);

    // lib/player-data.ts ensurePdSyncRows: a provider is unlinked.
    const dropSync = "DELETE FROM pd_sync WHERE id = 'u1:faceit'";
    const dropLinks = "DELETE FROM pd_team_links WHERE user_id = 'u1' AND provider = 'faceit'";
    const dropMatches = "DELETE FROM pd_matches WHERE user_id = 'u1' AND provider = 'faceit'";
    refused('the sync row ahead of its matches', dropSync, dropLinks, dropMatches);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM pd_matches WHERE provider = 'faceit'").get().n, 1, 'a refused unlink removes nothing');
    batch(dropMatches, dropLinks, dropSync);
    // The member's other provider is untouched.
    assert.deepEqual(plain(sqlite.prepare('SELECT id FROM pd_sync').all()), [{ id: 'u1:startgg' }]);
    assert.deepEqual(plain(sqlite.prepare('SELECT id FROM pd_matches').all()), [{ id: 'pm2' }]);

    // A sync that lands after the unlink cannot leave matches behind.
    refused('a match for an unlinked provider', "INSERT INTO pd_matches (id,user_id,provider,external_match_id,created_at,updated_at) VALUES ('late','u1','faceit','e3',1,1)");
    // lib/player-data-sync.ts applySyncOutcome: the team, then its roster and the member's link.
    refused('a roster row ahead of its team', "INSERT INTO pd_team_members (id,team_id,created_at) VALUES ('m9','faceit:t9',1)", "INSERT INTO pd_teams (id,provider,external_team_id,name,created_at,updated_at) VALUES ('faceit:t9','faceit','t9','Nine',0,0)");
    batch(
      "INSERT INTO pd_teams (id,provider,external_team_id,name,created_at,updated_at) VALUES ('faceit:t9','faceit','t9','Nine',0,0)",
      "DELETE FROM pd_team_members WHERE team_id = 'faceit:t9'",
      "INSERT INTO pd_team_members (id,team_id,created_at) VALUES ('m9','faceit:t9',1)",
      "INSERT INTO pd_team_links (id,user_id,team_id,provider,created_at) VALUES ('u1:faceit:t9','u1','faceit:t9','faceit',1)",
    );
    // A match may still name a team that is not stored (a pickup team).
    assert.equal(sqlite.prepare("SELECT team_external_id FROM pd_matches WHERE id = 'pm2'").get().team_external_id, 'pickup-guid');
    // Nothing cascades: a team or a player that rows point at cannot be deleted.
    refused('deleting a team with a roster', "DELETE FROM pd_teams WHERE id = 'faceit:t1'");
    refused('deleting a player with snapshots', "DELETE FROM ow_players WHERE user_id = 'u1'");
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { sqlite.close(); }
});
