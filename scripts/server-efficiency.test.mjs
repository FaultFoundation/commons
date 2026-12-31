import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { brotliCompressSync } from 'node:zlib';
import ts from 'typescript';
import { drizzle } from 'drizzle-orm/d1';

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, '..');
// A tournament list row as the site stores it.
const storedList = (version, packed, partial = false) => JSON.stringify({ version, partial, brotli: brotliCompressSync(JSON.stringify(packed)).toString('base64') });

// Execute production TS with controlled provider I/O. Queries still go through
// the real Drizzle D1 driver and SQLite, including compare-and-swap and JSON_SET.
function fixture({ metadata = null, fail = false, authenticated = true } = {}) {
  const sqlite = new DatabaseSync(':memory:', { enableDoubleQuotedStringLiterals: true });
  sqlite.exec('PRAGMA foreign_keys = OFF');
  for (const file of readdirSync(resolve(root, 'drizzle')).filter(f => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(resolve(root, 'drizzle', file), 'utf8'));
  }
  sqlite.exec("PRAGMA foreign_keys = OFF");
  sqlite.prepare(`INSERT INTO platform_identities (id,user_id,provider,external_id,metadata,created_at,updated_at)
    VALUES ('identity','member','challonge','remote',?,0,0)`).run(metadata);
  const queries = [];
  const client = {
    prepare(sql) {
      queries.push(sql);
      const stmt = sqlite.prepare(sql);
      return { bind(...params) {
        return {
          async raw() { stmt.setReturnArrays(true); return stmt.all(...params); },
          async all() { const results = stmt.all(...params); return { results, meta: { changes: sqlite.prepare('SELECT changes() AS n').get().n } }; },
          async run() { return stmt.run(...params); },
        };
      } };
    },
    async batch(statements) {
      sqlite.exec("SAVEPOINT fixture_batch");
      try {
        const rows = await Promise.all(statements.map(s => s.all()));
        sqlite.exec("RELEASE fixture_batch");
        return rows;
      } catch (error) {
        sqlite.exec("ROLLBACK TO fixture_batch; RELEASE fixture_batch");
        throw error;
      }
    },
  };
  const db = drizzle(client);
  let fetches = 0;
  const mocks = {
    react: { cache: f => f },
    '@opennextjs/cloudflare': { getCloudflareContext: () => ({ env: { CHALLONGE_API_V1_KEY: 'test' } }) },
    '@/lib/db': { getDb: () => db },
    '@/lib/session': { getSessionCached: async () => authenticated ? { user: { id: 'member' } } : null },
    '@/lib/auth': {
      challongeAuthEnabled: () => true, faceitAuthEnabled: () => false, startggAuthEnabled: () => false,
      getAuth: () => ({ api: { getAccessToken: async () => ({ accessToken: 'test' }) } }),
    },
    '@/lib/account-links': { getAccountLinksCached: async () => [{ providerId: 'challonge', accountId: 'remote', scope: 'tournaments:read' }] },
    '@/lib/platform-identities': {
      hasScope: () => true,
      getPlatformIdentitiesCached: async () => sqlite.prepare('SELECT id,provider,external_id AS externalId,metadata FROM platform_identities').all(),
    },
    '@/lib/avatars': { deleteAvatarByUrl: async () => {} },
    '@/lib/staff': {},
  };
  const modules = new Map();
  function load(id) {
    if (id in mocks) return mocks[id];
    if (!id.startsWith('@/')) return require(id);
    if (modules.has(id)) return modules.get(id);
    const path = resolve(root, id.slice(2) + '.ts');
    const code = ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    modules.set(id, exports);
    runInNewContext(code, {
      exports, require: load, Date, crypto, AbortSignal, Response, URL, Headers,
      console: { ...console, error() {} },
      fetch: async () => {
        fetches++;
        if (fail) return new Response('unavailable', { status: 503 });
        return Response.json({ data: [{ id: 'remote', attributes: { name: 'Event', state: 'pending' } }] });
      },
    }, { filename: path });
    return exports;
  }
  return { sqlite, queries, load, mocks, fetches: () => fetches };
}

test('simultaneous stale schedule refreshes issue one provider fetch and preserve metadata', async () => {
  const f = fixture({ metadata: JSON.stringify({ connectReachable: true, handle: 'keep' }) });
  try {
    const { syncSchedule } = f.load('@/lib/schedule');
    const results = await Promise.all(Array.from({ length: 8 }, () => syncSchedule('member', new Headers())));
    assert.equal(f.fetches(), 1);
    assert.equal(results.filter(Boolean).length, 1);
    const metadata = JSON.parse(f.sqlite.prepare('SELECT metadata FROM platform_identities').get().metadata);
    assert.equal(metadata.handle, 'keep');
    assert.equal(metadata.connectReachable, true);
    assert.ok(metadata.scheduleSyncedAt > 0);
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM external_matches').get().n, 1);
    await syncSchedule('member', new Headers());
    assert.equal(f.fetches(), 1);
    f.sqlite.exec("UPDATE platform_identities SET metadata = '{}'");
    assert.equal(await syncSchedule('member', new Headers()), false, 'identical history is not rewritten');
    assert.equal(f.fetches(), 2);
  } finally { f.sqlite.close(); }
});

for (const metadata of [null, 'broken json', 'null', '[]']) {
  test(`failed schedule pulls back off and preserve stored matches (metadata ${metadata})`, async () => {
    const f = fixture({ metadata, fail: true });
    try {
      f.sqlite.exec(`INSERT INTO external_matches (id,user_id,provider,external_id,title,status,created_at,updated_at)
        VALUES ('old','member','challonge','old','Cached event','scheduled',0,0)`);
      const { syncSchedule } = f.load('@/lib/schedule');
      assert.equal(await syncSchedule('member', new Headers()), false);
      assert.equal(await syncSchedule('member', new Headers()), false);
      assert.equal(f.fetches(), 1);
      assert.equal(f.sqlite.prepare('SELECT title FROM external_matches').get().title, 'Cached event');
    } finally { f.sqlite.close(); }
  });
}

test('calendar and tournament reads never fetch providers, even with stale identities', async () => {
  const f = fixture();
  try {
    await f.load('@/lib/schedule').loadSchedule('member');
    await f.load('@/lib/tournaments').listTournaments();
    assert.equal(f.fetches(), 0);
    assert.equal(f.queries.some(q => /^(update|insert|delete)/i.test(q)), false);
  } finally { f.sqlite.close(); }
});

test('fresh tournament lease reads only its timestamp and id', async () => {
  const f = fixture();
  try {
    f.sqlite.prepare(`INSERT INTO tournaments (id,program_id,source,external_id,name,format,status,provider_synced_at,created_at,updated_at)
      VALUES ('100000','program','challonge','remote','Event','single_elim','registration',?,0,0)`).run(Date.now());
    assert.equal(await f.load('@/lib/tournaments').syncChallongeTournamentsIfStale(), false);
    assert.equal(f.fetches(), 0);
    assert.equal(f.queries.length, 1);
    assert.match(f.queries[0], /^select "id", "provider_synced_at"/);
    assert.match(f.queries[0], /limit/);
  } finally { f.sqlite.close(); }
});


test('failed tournament listings retain local rows and back off before retrying', async () => {
  const f = fixture({ fail: true });
  try {
    f.sqlite.exec(`INSERT INTO tournaments (id,program_id,source,external_id,name,format,status,created_at,updated_at)
      VALUES ('100000','program','challonge','remote','Event','single_elim','registration',0,0)`);
    const { syncChallongeTournamentsIfStale } = f.load('@/lib/tournaments');
    assert.equal(await syncChallongeTournamentsIfStale(), false);
    assert.equal(await syncChallongeTournamentsIfStale(), false);
    assert.equal(f.fetches(), 1);
    const row = f.sqlite.prepare('SELECT provider_synced_at AS at FROM tournaments').get();
    assert.ok(row);
    const retryIn = row.at + 86400000 - Date.now();
    assert.ok(retryIn > 290000 && retryIn <= 300000);
  } finally { f.sqlite.close(); }
});

test('refresh endpoint validates origin, authentication, body, and source selection', async () => {
  const f = fixture();
  try {
    const { POST } = f.load('@/app/api/dashboard/refresh/route');
    const request = (body, origin = 'https://commons.test') => new Request('https://commons.test/api/dashboard/refresh', {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal((await POST(request({}, 'https://foreign.test'))).status, 403);
    assert.equal((await POST(request(null))).status, 400);
    assert.equal((await POST(request([]))).status, 400);
    assert.equal((await POST(request({ schedule: 'true', tournaments: false }))).status, 200);
    assert.equal(f.fetches(), 0);
    const response = await POST(request({ schedule: true, userId: 'someone-else' }));
    assert.equal((await response.json()).refreshed, true);
    assert.equal(f.sqlite.prepare('SELECT user_id FROM external_matches').get().user_id, 'member');
  } finally { f.sqlite.close(); }
  const anonymous = fixture({ authenticated: false });
  try {
    const { POST } = anonymous.load('@/app/api/dashboard/refresh/route');
    const response = await POST(new Request('https://commons.test/api/dashboard/refresh', {
      method: 'POST', headers: { origin: 'https://commons.test' }, body: '{}',
    }));
    assert.equal(response.status, 401);
    assert.equal(anonymous.fetches(), 0);
  } finally { anonymous.sqlite.close(); }
});

test('public schedule cache reuses fresh data and refreshes expired data', async () => {
  const f = fixture();
  try {
    const { cachedPublicSchedule } = f.load('@/lib/public-schedule-cache');
    let builds = 0;
    const build = async () => [{ id: 'public:match', status: 'scheduled', title: `Revision ${++builds}` }];
    assert.equal((await cachedPublicSchedule(build))[0].title, 'Revision 1');
    assert.equal((await cachedPublicSchedule(build))[0].title, 'Revision 1');
    assert.equal(builds, 1);
    f.sqlite.exec("UPDATE tournament_list_cache SET built_at = 0");
    assert.equal((await cachedPublicSchedule(build))[0].title, 'Revision 2');
    assert.equal(builds, 2);
  } finally { f.sqlite.close(); }
});

test('concurrent stale schedule reads elect one builder and a failure preserves the snapshot', async () => {
  const f = fixture();
  try {
    const { cachedPublicSchedule } = f.load('@/lib/public-schedule-cache');
    await cachedPublicSchedule(async () => [{ id: 'public:match', status: 'scheduled', title: 'Known good' }]);
    f.sqlite.exec("UPDATE tournament_list_cache SET built_at = 0");
    let builds = 0;
    const results = await Promise.all(Array.from({ length: 8 }, () => cachedPublicSchedule(async () => {
      builds++;
      throw new Error('CEN overloaded');
    })));
    assert.equal(builds, 1);
    assert.ok(results.every(entries => entries[0].title === 'Known good'));
    const row = f.sqlite.prepare("SELECT payload, built_at FROM tournament_list_cache WHERE id = 'public-schedule-v1'").get();
    assert.equal(JSON.parse(row.payload)[0].title, 'Known good');
    assert.equal(row.built_at, 0, 'failure does not mark stale data fresh');
  } finally { f.sqlite.close(); }
});

test('a reader who finds the schedule out of date gets the saved copy, and the rebuild finishes after the response', async () => {
  const f = fixture();
  try {
    const { cachedPublicSchedule } = f.load('@/lib/public-schedule-cache');
    const pending = [];
    f.load('@opennextjs/cloudflare').getCloudflareContext = () => ({ env: {}, ctx: { waitUntil: (work) => pending.push(work) } });
    const entry = (title) => [{ id: 'public:match', status: 'scheduled', title }];
    // Noon, so an hour back is still the same UTC day.
    const noon = new Date(new Date().toISOString().slice(0, 10) + 'T12:00:00Z').getTime();
    const realNow = Date.now;
    Date.now = () => noon;
    try {
      const save = (age) => {
        f.sqlite.exec('DELETE FROM tournament_list_cache');
        f.sqlite.prepare('INSERT INTO tournament_list_cache (id,payload,built_at) VALUES (?,?,?)')
          .run('public-schedule-v1', JSON.stringify(entry('Saved')), noon - age);
      };
      const title = () => JSON.parse(f.sqlite.prepare("SELECT payload FROM tournament_list_cache WHERE id = 'public-schedule-v1'").get().payload)[0].title;

      // Answered while the build is still running, and only one build starts.
      save(5 * 60_000);
      let release;
      let builds = 0;
      const slow = () => { builds++; return new Promise((resolve) => { release = () => resolve(entry('New')); }); };
      assert.equal((await cachedPublicSchedule(slow))[0].title, 'Saved');
      assert.equal((await cachedPublicSchedule(slow))[0].title, 'Saved');
      assert.equal(builds, 1);
      assert.equal(pending.length, 1);
      release();
      await pending[0];
      assert.equal(title(), 'New');

      // A build that throws costs the reader nothing and keeps the copy.
      save(5 * 60_000);
      assert.equal((await cachedPublicSchedule(async () => { throw new Error('D1 DB is overloaded'); }))[0].title, 'Saved');
      await pending[1];
      assert.equal(title(), 'Saved');

      // Over an hour old, or from before midnight: the reader waits.
      for (const age of [61 * 60_000, 13 * 60 * 60_000]) {
        save(age);
        assert.equal((await cachedPublicSchedule(async () => entry('New')))[0].title, 'New');
      }
      assert.equal(pending.length, 2);
    } finally { Date.now = realNow; }
  } finally { f.sqlite.close(); }
});

test('schedule cache recovers from malformed data and tolerates a missing cache table', async () => {
  const f = fixture();
  try {
    const { cachedPublicSchedule } = f.load('@/lib/public-schedule-cache');
    f.sqlite.exec("INSERT INTO tournament_list_cache (id,payload,built_at) VALUES ('public-schedule-v1','broken',0)");
    assert.equal((await cachedPublicSchedule(async () => [{ id: 'public:new', status: 'live' }]))[0].status, 'live');
    f.sqlite.exec('DROP TABLE tournament_list_cache');
    assert.equal((await cachedPublicSchedule(async () => [{ id: 'public:new', status: 'finished' }]))[0].status, 'finished');
  } finally { f.sqlite.close(); }
});

test('tournament transport preserves all values and discovery behavior with fewer bytes', () => {
  const f = fixture();
  try {
    const { packTournamentEntries, unpackTournamentEntries } = f.load('@/lib/tournament-wire');
    const { matchesDiscovery, discoveryScore, EMPTY_FILTERS } = f.load('@/lib/discovery-shared');
    const entries = Array.from({ length: 2446 }, (_, i) => ({
      id: `startgg:${i}`, name: `College Tournament ${i}`, format: '', status: 'registration',
      entrantCount: i, maxParticipants: null, startsAt: 1900000000000, bannerUrl: null,
      featured: false, game: 'Overwatch', gameLogoUrl: null, organizer: 'College League',
      organizerUrl: null, prizePool: null, registrationClosesAt: null,
      discovery: { audience: 'collegiate', venue: 'online', competition: 'league',
        organizationId: null, seriesId: null, featured: false, reviewed: false, reasons: ['College wording'] },
    }));
    entries.push({ ...entries[0], discovery: undefined, name: 'Unicode 🎮 <script> & "quotes"' });
    const packed = JSON.parse(JSON.stringify(packTournamentEntries(entries)));
    const decoded = unpackTournamentEntries(packed);
    assert.deepEqual(JSON.parse(JSON.stringify(decoded)), JSON.parse(JSON.stringify(entries)));
    assert.deepEqual(JSON.parse(JSON.stringify(unpackTournamentEntries(packTournamentEntries([])))), []);
    const before = Buffer.byteLength(JSON.stringify(entries));
    const after = Buffer.byteLength(JSON.stringify(packed));
    assert.ok(after < before * 0.65, `${before} -> ${after}`);
    const filters = { ...EMPTY_FILTERS, audience: 'collegiate', query: 'league' };
    assert.deepEqual(entries.map(t => matchesDiscovery(t, filters, [])), decoded.map(t => matchesDiscovery(t, filters, [])));
    assert.deepEqual(entries.map(t => discoveryScore(t)), decoded.map(t => discoveryScore(t)));
  } finally { f.sqlite.close(); }
});

test('missing session cookies redirect before protected rendering; cookie hints still require page auth', () => {
  const f = fixture();
  try {
    const { middleware, PATHNAME_HEADER } = f.load('@/middleware');
    const { NextRequest } = require('next/server');
    const response = middleware(new NextRequest('https://commons.fault.foundation/home/'));
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), 'https://commons.fault.foundation/login/');
    // The tournament pages are public: no cookie gate, and the pathname header
    // the (dashboard) layout reads is set (overwriting any client-sent value).
    // An old percent-encoded tournament URL 308s to the readable id form
    // (lib/tournaments-shared.ts `legacyTournamentPath`); series ids keep theirs.
    const legacy = middleware(new NextRequest('https://commons.fault.foundation/tournaments/startgg%3A1/?ref=x'));
    assert.equal(legacy.status, 308);
    assert.equal(legacy.headers.get('location'), 'https://commons.fault.foundation/tournaments/startgg_1/?ref=x');
    for (const path of ['/tournaments/', '/tournaments/winter-clash-startgg_1/', '/tournaments/discovery/series%3Ax/']) {
      const pass = middleware(new NextRequest(`https://commons.fault.foundation${path}`, {
        headers: { [PATHNAME_HEADER]: '/forged/' },
      }));
      assert.equal(pass.headers.get('x-middleware-next'), '1');
      assert.equal(pass.headers.get(`x-middleware-request-${PATHNAME_HEADER}`), path);
    }
    for (const name of ['better-auth.session_token', '__Secure-better-auth.session_token']) {
      assert.equal(middleware(new NextRequest('https://commons.fault.foundation/home/', {
        headers: { cookie: `${name}=test` },
      })).headers.get('x-middleware-next'), '1');
    }
    assert.equal(middleware(new NextRequest('https://commons.fault.foundation/login/')).status, 200);
  } finally { f.sqlite.close(); }
});

test('Challonge community links survive the database-to-discovery path without changing internal routing', async () => {
  const f=fixture();
  try {
    for (const [id,url] of [['a','https://campus.challonge.com/fall'],['b','https://campus.challonge.com/spring'],['c','https://other.challonge.com/fall']]) {
      f.sqlite.prepare(`INSERT INTO tournaments (id,program_id,source,external_id,external_url,name,format,status,created_at,updated_at)
        VALUES (?,'program','challonge',?,?,'Event','single_elim','completed',0,0)`).run(id,id,url);
    }
    const entries=await f.load('@/lib/tournament-entries').loadTournamentEntries();
    const a=entries.find(t=>t.id==='a'), b=entries.find(t=>t.id==='b'), c=entries.find(t=>t.id==='c');
    assert.equal(a.discovery.providerParentId,'series:challonge:community:campus');
    assert.equal(a.discovery.providerParentId,b.discovery.providerParentId);
    assert.notEqual(a.discovery.providerParentId,c.discovery.providerParentId);
    assert.equal(a.source,undefined);
    assert.equal(a.externalUrl,'https://campus.challonge.com/fall');
  } finally {f.sqlite.close();}
});

test('the cached list names its build, and the list API serves exactly that build', async () => {
  const f = fixture();
  try {
    const { loadTournamentList } = f.load('@/lib/tournament-entries');
    const { packTournamentEntries, unpackTournamentEntries } = f.load('@/lib/tournament-wire');
    const { GET } = f.load('@/app/api/tournaments/list/route');
    const entries = [
      { id: 'public:1', name: 'Listed', status: 'active', startsAt: null, featured: false },
      { id: 'discord:1', name: 'Series only', status: 'active', startsAt: null, featured: false, source: 'discord' },
    ];
    const builtAt = Date.now() - 60_000;
    f.sqlite.prepare('INSERT INTO tournament_list_cache (id,payload,built_at) VALUES (?,?,?)')
      .run('default', storedList(13, packTournamentEntries(entries)), builtAt);

    // A fresh row: the version is when it was built, so every reader of the
    // row names the same build.
    const snapshot = await loadTournamentList();
    assert.equal(snapshot.version, builtAt);
    assert.equal(snapshot.entries.length, 2);

    const get = async (query) => {
      const response = await GET(new Request(`https://commons.fault.foundation/api/tournaments/list${query}`));
      return { response, body: await response.json() };
    };
    // The page asks for the build it rendered from: cacheable, and without
    // the Discord-sourced tournaments the list never shows.
    const asked = await get(`?v=${builtAt}`);
    assert.equal(asked.response.status, 200);
    assert.equal(asked.response.headers.get('cache-control'), 'public, max-age=300');
    assert.equal(asked.body.version, builtAt);
    assert.deepEqual(unpackTournamentEntries(asked.body.data).map(t => t.id), ['public:1']);
    // Any other URL could be cached under a name that means a different
    // build, so it is never cached.
    for (const query of ['', '?v=1', `?v=${builtAt + 1}`, '?v=abc']) {
      const other = await get(query);
      assert.equal(other.response.headers.get('cache-control'), 'no-store', query);
      assert.equal(other.body.version, builtAt);
    }

    // No usable row: the list is built live, stored, and the version returned
    // is the stored row's.
    f.sqlite.prepare("DELETE FROM tournament_list_cache").run();
    const built = await loadTournamentList();
    const row = f.sqlite.prepare("SELECT built_at FROM tournament_list_cache WHERE id = 'default'").get();
    assert.equal(built.version, row.built_at);
    assert.ok(built.version >= builtAt);
  } finally { f.sqlite.close(); }
});

test('tournament list cache rebuilds old discovery versions and reuses current snapshots', async () => {
  const f = fixture();
  try {
    const { loadTournamentEntries } = f.load('@/lib/tournament-entries');
    const { packTournamentEntries } = f.load('@/lib/tournament-wire');
    const entries = [{ id: 'public:1', name: 'Old grouping', status: 'active', startsAt: null, featured: false }];
    f.sqlite.prepare('INSERT INTO tournament_list_cache (id,payload,built_at) VALUES (?,?,?)')
      .run('default', JSON.stringify(entries), Date.now());
    for (const old of [entries, { version: 1, data: packTournamentEntries(entries) }, { version: 2, data: packTournamentEntries(entries) }, { version: 3, data: packTournamentEntries(entries) }, { version: 4, data: packTournamentEntries(entries) }, { version: 5, data: packTournamentEntries(entries) }, { version: 6, data: packTournamentEntries(entries) }, { version: 7, data: packTournamentEntries(entries) }, { version: 11, data: packTournamentEntries(entries) }]) {
      f.sqlite.prepare('UPDATE tournament_list_cache SET payload = ?, built_at = ?, lease_until = NULL WHERE id = ?')
        .run(JSON.stringify(old), Date.now(), 'default');
      assert.deepEqual(JSON.parse(JSON.stringify(await loadTournamentEntries())), []);
      const saved = JSON.parse(f.sqlite.prepare("SELECT payload FROM tournament_list_cache WHERE id = 'default'").get().payload);
      assert.equal(saved.version, 13);
    }
    f.sqlite.prepare('UPDATE tournament_list_cache SET payload = ? WHERE id = ?')
      .run(storedList(13, packTournamentEntries(entries)), 'default');
    assert.deepEqual(JSON.parse(JSON.stringify(await loadTournamentEntries())), entries);
  } finally { f.sqlite.close(); }
});

test('a list far past what D1 stores in one value is stored small and read back whole', async () => {
  const f = fixture();
  try {
    const insert = f.sqlite.prepare(`INSERT INTO tournaments (id,program_id,source,name,format,status,created_at,updated_at)
      VALUES (?,'program','challonge',?,'single_elim','completed',0,0)`);
    for (let i = 0; i < 9000; i++) insert.run(String(100000 + i), `Weekly Bracket ${i} at the Community Hall`);
    const { loadTournamentList } = f.load('@/lib/tournament-entries');
    const { packTournamentEntries } = f.load('@/lib/tournament-wire');
    const built = await loadTournamentList();
    assert.equal(built.entries.length, 9000);
    assert.ok(JSON.stringify(packTournamentEntries(built.entries)).length > 2_000_000);
    const row = f.sqlite.prepare("SELECT length(payload) AS size, built_at FROM tournament_list_cache WHERE id = 'default'").get();
    assert.ok(row.size < 1_000_000, `stored ${row.size}`);
    // The next reader gets the stored build, not a new one.
    f.sqlite.exec('DELETE FROM tournaments');
    const read = await loadTournamentList();
    assert.equal(read.version, row.built_at);
    assert.deepEqual(JSON.parse(JSON.stringify(read.entries)), JSON.parse(JSON.stringify(built.entries)));
  } finally { f.sqlite.close(); }
});

test('a reader who finds the list out of date gets the saved copy, and the rebuild finishes after the response', async () => {
  const f = fixture();
  try {
    const { loadTournamentList } = f.load('@/lib/tournament-entries');
    const { packTournamentEntries } = f.load('@/lib/tournament-wire');
    const external = f.load('@/lib/external-tournaments');
    const cloudflare = f.load('@opennextjs/cloudflare');
    const pending = [];
    cloudflare.getCloudflareContext = () => ({ env: {}, ctx: { waitUntil: (work) => pending.push(work) } });
    const whole = [{ id: 'public:1', name: 'Saved', status: 'active', startsAt: null, featured: false }];
    const save = (age) => {
      f.sqlite.exec('DELETE FROM tournament_list_cache');
      f.sqlite.prepare('INSERT INTO tournament_list_cache (id,payload,built_at) VALUES (?,?,?)').run('default', storedList(13, packTournamentEntries(whole)), Date.now() - age);
    };
    let release;
    let builds = 0;
    external.listExternalTournaments = () => { builds++; return new Promise((resolve) => { release = () => resolve([]); }); };

    // Answered while the build is still running, and only one build starts.
    save(20 * 60_000);
    assert.equal((await loadTournamentList()).entries[0].name, 'Saved');
    assert.equal((await loadTournamentList()).entries[0].name, 'Saved');
    assert.equal(builds, 1);
    assert.equal(pending.length, 1);
    release();
    await pending[0];
    assert.equal((await loadTournamentList()).entries.length, 0, 'the next reader gets the new build');

    // A build that throws costs the reader nothing.
    save(20 * 60_000);
    external.listExternalTournaments = async () => { throw new Error('D1 DB is overloaded'); };
    assert.equal((await loadTournamentList()).entries[0].name, 'Saved');
    await pending[1];

    // Over an hour old, or reset by a staff edit: the reader waits for the new one.
    external.listExternalTournaments = async () => [];
    for (const age of [61 * 60_000, Date.now()]) {
      save(age);
      assert.equal((await loadTournamentList()).entries.length, 0);
    }
    assert.equal(pending.length, 2);
  } finally { f.sqlite.close(); }
});

test('a list built while a read was failing never replaces a whole one, and is soon tried again', async () => {
  const f = fixture();
  try {
    const { loadTournamentList } = f.load('@/lib/tournament-entries');
    const { packTournamentEntries } = f.load('@/lib/tournament-wire');
    const external = f.load('@/lib/external-tournaments');
    const minutes = (n) => n * 60_000;
    const whole = [{ id: 'public:1', name: 'Whole', status: 'active', startsAt: null, featured: false }];
    const save = (payload, age) => {
      f.sqlite.exec('DELETE FROM tournament_list_cache');
      f.sqlite.prepare('INSERT INTO tournament_list_cache (id,payload,built_at) VALUES (?,?,?)').run('default', payload, Date.now() - age);
    };
    const stored = () => {
      const row = f.sqlite.prepare("SELECT payload, lease_until FROM tournament_list_cache WHERE id = 'default'").get();
      return { partial: JSON.parse(row.payload).partial, lease: row.lease_until };
    };
    let builds = 0;
    let failing = true;
    external.listExternalTournaments = async (_strict, onMissing) => { builds++; if (failing) onMissing(); return []; };

    // Out of date but whole: kept, and the lease spaces the next try.
    save(storedList(13, packTournamentEntries(whole)), minutes(20));
    assert.equal((await loadTournamentList()).entries.length, 1);
    assert.equal(builds, 1);
    assert.equal(stored().partial, false);
    assert.ok(stored().lease > Date.now());
    assert.equal((await loadTournamentList()).entries.length, 1);
    assert.equal(builds, 1, 'the lease holds off the next build');

    // Too old to keep, or known wrong after a staff edit: the new build is used.
    for (const age of [minutes(61), Date.now()]) {
      save(storedList(13, packTournamentEntries(whole)), age);
      assert.equal((await loadTournamentList()).entries.length, 0);
      assert.equal(stored().partial, true);
    }

    // One missing a read is served for a minute, not ten, then replaced.
    const before = builds;
    failing = false;
    save(storedList(13, packTournamentEntries(whole), true), 30_000);
    assert.equal((await loadTournamentList()).entries.length, 1);
    assert.equal(builds, before);
    save(storedList(13, packTournamentEntries(whole), true), minutes(2));
    assert.equal((await loadTournamentList()).entries.length, 0);
    assert.equal(stored().partial, false);

    // The version before this one did not say: usable, replaced the same way.
    const { partial: _none, ...older } = JSON.parse(storedList(12, packTournamentEntries(whole)));
    save(JSON.stringify(older), 30_000);
    assert.equal((await loadTournamentList()).entries.length, 1);
    save(JSON.stringify(older), minutes(2));
    assert.equal((await loadTournamentList()).entries.length, 0);
  } finally { f.sqlite.close(); }
});

test('24k listings split atomically, survive a failed replacement and shrink cleanly',async()=>{
  const f=fixture();
  try {
    const {randomBytes}=require('node:crypto');
    const entries=Array.from({length:24000},(_,i)=>({
      id:String(100000+i), name:randomBytes(104).toString('hex'), createdAt:new Date(0),
      status:'completed', format:'single_elim', entrantCount:8, featured:false,
    }));
    f.mocks['@/lib/tournaments']={listTournaments:async()=>entries};
    f.mocks['@/lib/external-tournaments']={listExternalTournaments:async()=>[]};
    f.mocks['@/lib/stored-leagues']={readStoredLeagues:async()=>null};
    f.mocks['@/lib/discovery']={enrichDiscovery:async rows=>rows};
    const {loadTournamentList,invalidateTournamentEntries}=f.load('@/lib/tournament-entries');
    const built=await loadTournamentList();
    const sizes=()=>f.sqlite.prepare("SELECT id,length(payload) n FROM tournament_list_cache ORDER BY id").all();
    const saved=sizes();
    assert.ok(saved.length>=3);
    assert.ok(saved.every(r=>r.n<=1500000));
    assert.equal(built.entries.length,24000);
    const last=entries.at(-1).name;
    entries.length=0;
    const cached=await loadTournamentList();
    assert.equal(cached.entries.length,24000);
    assert.equal(cached.entries.at(-1).name,last);
    await invalidateTournamentEntries();
    f.sqlite.exec("CREATE TRIGGER refuse BEFORE UPDATE OF payload ON tournament_list_cache BEGIN SELECT RAISE(ABORT,'write failed'); END");
    await loadTournamentList();
    assert.deepEqual(sizes(),saved);
    f.sqlite.exec("DROP TRIGGER refuse");
    await invalidateTournamentEntries();
    await loadTournamentList();
    assert.equal(sizes().length,1);
    assert.equal((await loadTournamentList()).entries.length,0);
  } finally {f.sqlite.close();}
});
