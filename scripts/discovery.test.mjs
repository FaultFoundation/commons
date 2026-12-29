import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { drizzle } from "drizzle-orm/d1";
const require = createRequire(import.meta.url),
  root = resolve(import.meta.dirname, "..");
function fixture() {
  const sqlite = new DatabaseSync(":memory:", {
    enableDoubleQuotedStringLiterals: true,
  });
  for (const file of readdirSync(resolve(root, "drizzle"))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    sqlite.exec(readFileSync(resolve(root, "drizzle", file), "utf8"));
  sqlite.exec(
    "INSERT INTO user (id,name,email,email_verified,created_at,updated_at) VALUES ('member','Member','member@example.test',1,0,0),('other','Other','other@example.test',1,0,0)",
  );
  const client = {
    prepare(query) {
      return {
        bind(...values) {
          const execute = () => {
            if (f.failReview && query.includes("SET status=?,reviewed_by"))
              throw new Error("Injected batch failure");
            const stmt = sqlite.prepare(query);
            const results = stmt.all(...values);
            return {
              results,
              meta: {
                changes: sqlite.prepare("SELECT changes() AS n").get().n,
              },
            };
          };
          return {
            _execute: execute,
            async all() {
              return execute();
            },
            async raw() {
              const stmt = sqlite.prepare(query);
              stmt.setReturnArrays(true);
              return stmt.all(...values);
            },
            async run() {
              return execute();
            },
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((s) => s._execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const f = {
    sqlite,
    entries: [],
    actor: "member",
    staff: true,
    db: drizzle(client),
  };
  const mocks = {
    react: { cache: (f) => f },
    "@/lib/db": { getDb: () => f.db },
    "@opennextjs/cloudflare": {
      getCloudflareContext: () => ({ env: { DB: client } }),
    },
    "@/lib/session": {
      getSessionCached: async () =>
        f.actor ? { user: { id: f.actor } } : null,
    },
    "@/lib/admin-api": {
      requireStaffApi: async () =>
        f.staff
          ? { ok: true, userId: f.actor }
          : {
              ok: false,
              response: Response.json({ error: "Forbidden" }, { status: 403 }),
            },
    },
    "@/lib/tournament-entries": {
      loadTournamentEntries: async () =>
        f.load("@/lib/discovery").enrichDiscovery(f.entries),
    },
  };
  const modules = new Map();
  f.load = (id) => {
    if (id in mocks) return mocks[id];
    if (!id.startsWith("@/")) return require(id);
    if (modules.has(id)) return modules.get(id);
    const path = resolve(root, id.slice(2) + ".ts");
    const code = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const exports = {};
    modules.set(id, exports);
    runInNewContext(code, {
      exports,
      require: f.load,
      console,
      Date,
      URL,
      Request,
      Response,
      Map,
      Set,
      JSON,
      crypto: globalThis.crypto,
    });
    return exports;
  };
  f.post = async (body) =>
    f
      .load("@/app/api/tournaments/discovery/route")
      .POST(
        new Request("https://commons.test/api/tournaments/discovery/", {
          method: "POST",
          headers: { origin: "https://commons.test" },
          body: JSON.stringify(body),
        }),
      );
  f.entry = (id, name, extra = {}) => ({
    id,
    name,
    game: "Rocket League",
    startsAt: Date.now() + 86400000,
    endsAt: null,
    status: "registration",
    featured: false,
    format: "",
    entrantCount: 4,
    maxParticipants: null,
    bannerUrl: null,
    source: "startgg",
    organizer: "Example Esports",
    organizerUrl: "https://www.start.gg/user/example",
    ...extra,
  });
  return f;
}
const facts = {
  audience: "collegiate",
  venue: "online",
  competition: "league",
  organizationId: null,
  seriesId: null,
  featured: false,
};
test("NECC splits into season series and named competitions while retaining all parent links", async () => {
  const f=fixture();
  const rows=JSON.parse(readFileSync(resolve(root,"scripts/fixtures/leagueos-series-1100.json"),"utf8")).filter(t=>t.organizer==='NECC');
  const entries=await f.load('@/lib/discovery').enrichDiscovery(rows);
  assert.equal(entries.length,318);
  assert.equal(new Set(entries.map(t=>t.discovery.providerParentId)).size,1);
  assert.equal(new Set(entries.map(t=>t.discovery.organizationId)).size,1);
  const spring=entries.filter(t=>t.discovery.seriesName==='NECC · Spring 2026');
  assert.equal(spring.length,68);
  assert.equal(new Set(spring.map(t=>t.game)).size,7);
  const expected={'NECC · Fall 2023':33,'NECC · Spring 2024':37,'NECC · Fall 2024':48,'NECC · Spring 2025':54,'NECC · Fall 2025':61};
  for(const [name,count] of Object.entries(expected)) {
    const group=entries.filter(t=>t.discovery.seriesName===name && t.discovery.seriesId);
    assert.equal(group.length,count,name);
    assert.notEqual(group[0].discovery.seriesId,spring[0].discovery.seriesId);
  }
  const samsung=entries.filter(t=>t.name.includes('Samsung'));
  assert.equal(samsung.length,3);
  assert.equal(new Set(samsung.map(t=>t.discovery.seriesId)).size,1);
  assert.equal(samsung[0].discovery.seriesName,'NECC · Fall 2023 · Samsung Fall Open');
  const unknown=entries.filter(t=>!t.discovery.seriesId);
  assert.equal(unknown.length,6);
  assert.ok(unknown.every(t=>!t.name.match(/20\d{2}/)));
  assert.ok(entries.every(t=>t.discovery.seriesId!==t.discovery.providerParentId));
  const catalog=await f.load('@/lib/discovery').discoveryCatalog(entries);
  const parent=catalog.find(p=>p.id===entries[0].discovery.providerParentId);
  assert.equal(parent.kind,'organization');
  assert.equal(parent.name,'NECC');
});
test("series titles normalize season formats without discarding programs or guessing dates",()=>{
  const f=fixture(), {competitionSeries}=f.load('@/lib/discovery-series');
  const series=(name,game='Overwatch',source='leagueos')=>competitionSeries(f.entry('x',name,{game,source}));
  assert.equal(series('Fall 25 - OW | Division I').key,series('2025 Fall | Overwatch | Division II').key);
  assert.equal(series('2024-25 | Rocket League | IHSEN Club','Rocket League').key,series('IHSEN Club SSBU 24-25','Super Smash Bros. Ultimate').key);
  assert.notEqual(series('2024-25 | Rocket League | IHSEN Club','Rocket League').key,series('2024-25 | Rocket League | IMSEN Club','Rocket League').key);
  assert.equal(series('(S25) Overwatch 2').key,series('(S25) Valorant','VALORANT').key);
  assert.equal(series('Overwatch | Signups'),null);
  assert.equal(series('Wednesday my Dudes #2 (Formerly Fryday)',null,'startgg').name,'Wednesday my Dudes');
  assert.equal(series('Wednesday my Dudes #3',null,'startgg').name,'Wednesday my Dudes');
  assert.notEqual(series('Fryday #1',null,'startgg').key,series('Wednesday my Dudes #3',null,'startgg').key);
  assert.equal(series('Smash World Tour #2','Super Smash Bros. Ultimate','startgg').name,'Smash World Tour');
  assert.equal(series('Campus Cup - VALORANT','VALORANT','startgg').name,'Campus Cup');
});
test("parent adapters scope identities by provider and reject lookalike or generic URLs", async () => {
  const f = fixture();
  const parent = f.load("@/lib/discovery-shared").providerParent;
  const cases = [
    ["startgg", "https://www.start.gg/user/abc", "series:startgg:owner:abc"],
    ["startgg", "https://start.gg/user/abc/?tab=events", "series:startgg:owner:abc"],
    ["faceit", "https://www.faceit.com/en/organizers/abc", "series:faceit:organizer:abc"],
    ["faceit", "https://faceit.com/fr/organizers/abc/DisplayName", "series:faceit:organizer:abc"],
    ["faceit", "https://faceit.com/en/organizers/faceit", null],
    ["startgg", "https://evil.test/user/abc", null],
    ["startgg", "https://start.gg.evil.test/user/abc", null],
    ["startgg", "https://www.start.gg/tournament/abc", null],
    ["faceit", "https://start.gg/user/abc", null],
    ["faceit", "https://user:pass@faceit.com/organizers/abc", null],
  ];
  for (const [source, organizerUrl, expected] of cases) {
    assert.equal(parent(f.entry("x", "Event", { source, organizerUrl }))?.id ?? null, expected);
  }
  for (const source of [undefined, "challonge"]) {
    assert.equal(parent(f.entry("x", "Event", {source,externalUrl:"https://necc.challonge.com/event"})).id,"series:challonge:community:necc");
    for (const externalUrl of ["https://challonge.com/event", "https://www.challonge.com/event", "https://api.challonge.com/event", "https://necc.challonge.com.evil.test/event"]) {
      assert.equal(parent(f.entry("x", "Event", {source,externalUrl})),null);
    }
  }
  const entries = await f.load("@/lib/discovery").enrichDiscovery([
    f.entry("a", "Fall 2024", {sourceTournamentId:"123"}),
    f.entry("b", "Other game", {sourceTournamentId:"123",organizerUrl:null}),
    f.entry("c", "Another event", {sourceTournamentId:"456"}),
    f.entry("d", "Same name", {source:"faceit",organizerUrl:"https://faceit.com/en/organizers/example"}),
  ]);
  assert.equal(entries[0].discovery.providerParentId, entries[1].discovery.providerParentId);
  assert.equal(entries[0].discovery.providerParentId, entries[2].discovery.providerParentId);
  assert.notEqual(entries[0].discovery.providerParentId, entries[3].discovery.providerParentId);
});
test("audit all stored start.gg and FACEIT parents without inventing missing identities", async () => {
  const f=fixture();
  const rows=JSON.parse(readFileSync(resolve(root,"scripts/fixtures/provider-parents-3610.json"),"utf8"));
  const parent=f.load("@/lib/discovery-shared").providerParent;
  const result=await f.load("@/lib/discovery").enrichDiscovery(rows);
  // Two templates nobody entered are dropped: HyperX Arena and CCT EE.
  assert.equal(result.length,3569);
  for (const [source,expectedRows,expectedParents] of [["startgg",1188,610],["faceit",252,125]]) {
    const direct=rows.filter(t=>t.source===source && parent(t));
    assert.equal(direct.length,expectedRows);
    assert.equal(new Set(direct.map(t=>parent(t).id)).size,expectedParents);
    for(const t of result.filter(t=>t.source===source && parent(t))) {
      assert.equal(t.discovery.providerParentId,parent(t).id,t.name);
    }
    const grouped=result.filter(t=>t.source===source && t.discovery.providerParentId?.startsWith(`series:${source}:`));
    console.log(`${source}: ${grouped.length} rows in provider parent groups`);
  }
  const catalog=await f.load("@/lib/discovery").discoveryCatalog(result);
  for(const t of result) if(t.discovery.seriesId) assert.ok(catalog.some(p=>p.id===t.discovery.seriesId));
});
test("all 1,100 imported LeagueOS tournaments reach the correct parent profile", async () => {
  const f = fixture();
  const rows = JSON.parse(readFileSync(resolve(root, "scripts/fixtures/leagueos-series-1100.json"), "utf8"));
  const entries = await f.load("@/lib/discovery").enrichDiscovery(rows);
  const groups = new Map();
  for (const entry of entries) {
    const parent = entry.sourceTournamentId.split(":")[0];
    assert.equal(entry.discovery.providerParentId, `series:leagueos:${parent}`, entry.name);
    const members = groups.get(parent) ?? [];
    members.push(entry);
    groups.set(parent, members);
  }
  assert.equal(entries.length, 1096);
  assert.equal(groups.size, 58);
  const multiGame = [...groups.values()].filter(g => new Set(g.map(t => t.game)).size > 1);
  assert.equal(multiGame.length, 38);
  assert.equal(multiGame.reduce((n, g) => n + g.length, 0), 1044);
  const catalog = await f.load("@/lib/discovery").discoveryCatalog(entries);
  assert.ok(catalog.filter(p => p.kind === "series").length > 58);
  // The profile page uses precisely this seriesId membership filter.
  for (const [parent, members] of groups) {
    assert.equal(entries.filter(t => t.discovery.providerParentId === `series:leagueos:${parent}`).length, members.length);
  }
  // Import order must not affect identity, including completed historical rows.
  const reversed = await f.load("@/lib/discovery").enrichDiscovery([...rows].reverse());
  assert.deepEqual(reversed.map(t => t.discovery.seriesId).reverse(), entries.map(t => t.discovery.seriesId));
});
test("LeagueOS parent membership survives titles, games and season changes", async () => {
  const f = fixture();
  const entry = (id, name, extra = {}) => f.entry(id, name, {
    source: "leagueos", sourceTournamentId: `necc:${id}`,
    organizer: "NECC", organizerUrl: "https://necc.leagueos.gg",
    game: "Overwatch", ...extra,
  });
  const entries = [
    entry("ow1", "Spring 2026 - OW | Division I"),
    entry("ow2", "Spring 2026 - OW | Division II"),
    entry("val", "Spring 2026 - VAL | Signups", { game: "VALORANT" }),
    entry("rl", "Spring 2026 - RL | Nationals", { game: "Rocket League" }),
    entry("fall", "Fall 2026 - OW | Division I"),
    entry("old", "Spring 2025 - OW | Division I"),
    entry("other", "Spring 2026 - OW | Division I", { sourceTournamentId: "other:event" }),
    entry("cup", "Spring 2026 - OW | Invitational"),
    entry("undated", "Overwatch | Signups"),
    entry("missing", "Spring 2026 - OW | Division I", { sourceTournamentId: null }),
    entry("wronggame", "Spring 2026 - VAL | Division I"),
  ];
  const result = await f.load("@/lib/discovery").enrichDiscovery(entries);
  for (const t of result.filter((_, i) => ![6, 9].includes(i))) {
    assert.equal(t.discovery.providerParentId, "series:leagueos:necc");
    assert.equal(t.discovery.providerParentName, "NECC");
  }
  for (const t of [result[6], result[9]]) assert.notEqual(t.discovery.providerParentId, result[0].discovery.providerParentId);
  const catalog = await f.load("@/lib/discovery").discoveryCatalog(result);
  assert.equal(catalog.find(p => p.id === result[0].discovery.seriesId).name, "NECC · Spring 2026");
  f.entries = entries;
  await f.post({ action: "correction", targetId: "ow1", data: facts, evidence: "Keep this event separate." });
  const row = f.sqlite.prepare("SELECT * FROM discovery_submissions").get();
  assert.equal((await f.post({ action: "review", id: row.id, decision: "approve" })).status, 200);
  const corrected = (await f.load("@/lib/discovery").enrichDiscovery(entries))[0];
  assert.equal(corrected.discovery.seriesId, null);
  assert.equal(corrected.discovery.reviewed, true);
});
test("unknown metadata stays unknown; logos, counts and country do not imply eligibility or venue", () => {
  const f = fixture(),
    s = f.load("@/lib/discovery-shared");
  const d = s.inferFacts(
    f.entry("a", "Open Cup", {
      country: "US",
      city: "Denver",
      entrantCount: 10000,
    }),
  );
  assert.equal(d.audience, "unknown");
  assert.equal(d.venue, "unknown");
  assert.equal(s.inferFacts(f.entry("location", "Open Cup", { description: "Location: TBD" })).venue, "unknown");
  assert.equal(
    s.inferFacts(
      f.entry("b", "Campus Cup", { academicVerificationRequired: true }),
    ).audience,
    "collegiate",
  );
  assert.equal(s.safeWebsite("javascript:alert(1)"), null);
});
test("collegiate competition aliases and eligibility evidence distinguish ambiguous and public events", () => {
  const f = fixture(), s = f.load("@/lib/discovery-shared");
  const cases = [
    ["NACE Starleague Fall 2026", {}, "collegiate"],
    ["necc Division VII Nationals", {}, "collegiate"],
    ["CRL Open Qualifier", {}, "collegiate"],
    ["CRL Finals", { game: "Valorant" }, "unknown"],
    ["CRL Finals", { game: null }, "unknown"],
    ["CRL Rocket League Finals", { game: null }, "collegiate"],
    ["MENACE Cup", {}, "unknown"],
    ["NECCS Cup", {}, "unknown"],
    ["ＮＡＣＥ Finals", {}, "collegiate"],
    ["Campus Cup", { description: "Only enrolled university students may compete." }, "collegiate"],
    ["Campus Cup", { description: "Eligibility: college teams" }, "collegiate"],
    ["Community Cup", { description: "Our sponsor is a university. Meet our NECC alumni." }, "unknown"],
    ["Community Cup", { organizer: "NACE" }, "unknown"],
    ["University of Example Weekly", { description: "Open to everyone" }, "open"],
    ["Varsity High School Finals", {}, "unknown"],
    ["Student-only Cup", {}, "unknown"],
    ["NECC High School Invitational", {}, "unknown"],
    ["NECC Community Cup", { description: "Non-students are welcome" }, "unknown"],
    ["Collegiate Invitational", { description: "Open to the public" }, "unknown"],
    ["Non-collegiate Championship", {}, "unknown"],
    ["Community Cup", { description: "This is not a collegiate tournament." }, "unknown"],
    ["Community Cup", { description: "Not restricted to college students." }, "unknown"],
    ["Open Qualifier", {}, "unknown"],
    ["College League", {}, "collegiate"],
  ];
  for (const [name, extra, expected] of cases) {
    const entry = f.entry("example", name, { ...extra, source: "commons" });
    const result = s.inferFacts(entry);
    assert.equal(result.audience, expected, `${name}: ${JSON.stringify(extra)}`);
    assert.equal(s.matchesDiscovery({ ...entry, discovery: result },
      { ...s.EMPTY_FILTERS, audience: "collegiate" }, [], Date.now()), expected === "collegiate");
    if (expected !== "unknown") assert.ok(result.reasons.length);
  }
});
test("staff audience correction overrides an acronym suggestion after source refresh", async () => {
  const f = fixture();
  f.entries = [f.entry("alias", "NECC Community Cup")];
  assert.equal((await f.load("@/lib/discovery").enrichDiscovery(f.entries))[0].discovery.audience, "collegiate");
  await f.post({ action: "correction", targetId: "alias", data: { ...facts, audience: "open" }, evidence: "Organizer confirms public community event." });
  const row = f.sqlite.prepare("SELECT * FROM discovery_submissions").get();
  assert.equal((await f.post({ action: "review", id: row.id, decision: "approve" })).status, 200);
  f.entries[0].name = "NECC Community Cup - refreshed";
  const result = (await f.load("@/lib/discovery").enrichDiscovery(f.entries))[0].discovery;
  assert.equal(result.audience, "open");
  assert.equal(result.reviewed, true);
});
test("start.gg owner grouping spans seasons and divisions but keeps distinct accounts separate", async () => {
  const f = fixture();
  f.entries = [
    f.entry("1", "AEL Season 2 Challenger - Week 1"),
    f.entry("2", "AEL Season 2 Challenger - Week 2"),
    f.entry("3", "AEL Season 3 Challenger - Week 1"),
    f.entry("4", "AEL Season 2 Premier - Week 1"),
    f.entry("5", "AEL Season 2 Challenger - Week 1", {
      organizerUrl: "https://www.start.gg/user/different",
    }),
    f.entry("6", "AEL Season 2 Challenger - Week 1", { organizerUrl: null }),
  ];
  const e = await f.load("@/lib/discovery").enrichDiscovery(f.entries);
  assert.equal(e[0].discovery.seriesId, e[1].discovery.seriesId);
  for (const i of [2, 3]) {
    assert.equal(e[0].discovery.providerParentId, e[i].discovery.providerParentId);
    assert.notEqual(e[0].discovery.seriesId, e[i].discovery.seriesId);
  }
  for (const i of [4, 5])
    assert.notEqual(e[0].discovery.seriesId, e[i].discovery.seriesId);
  assert.equal(e[5].discovery.organizationId, null);
});
test("start.gg uses owner parents and shared tournament IDs when owner metadata is absent", async () => {
  const f = fixture();
  f.entries = [
    // 2026 AEL: two games projected as sibling rows of ONE start.gg tournament.
    f.entry("startgg:949634:g14", "2026 AEL University Open Series - Season 2", {
      sourceTournamentId: "949634",
      game: "Rocket League",
    }),
    f.entry("startgg:949634:g34223", "2026 AEL University Open Series - Season 2", {
      sourceTournamentId: "949634",
      game: "VALORANT",
    }),
    // 2025 AEL: two games, but NO organizer at all — organizer/name inference
    // cannot group these, so ONLY the shared source-tournament id can.
    f.entry("startgg:806959:g14", "2025 AEL University Open Series - Season 2", {
      sourceTournamentId: "806959",
      game: "Rocket League",
      organizer: null,
      organizerUrl: null,
    }),
    f.entry("startgg:806959:g34223", "2025 AEL University Open Series - Season 2", {
      sourceTournamentId: "806959",
      game: "VALORANT",
      organizer: null,
      organizerUrl: null,
    }),
    // A single-game tournament (one row) is a plain card, not a series.
    f.entry("startgg:111:g14", "Solo Cup", {
      sourceTournamentId: "111",
      organizerUrl: null,
      game: "Rocket League",
    }),
  ];
  const e = await f.load("@/lib/discovery").enrichDiscovery(f.entries);
  // Known owner groups its events across games and seasons.
  assert.equal(e[0].discovery.seriesId, e[1].discovery.seriesId);
  assert.equal(e[0].discovery.providerParentId, "series:startgg:owner:example");
  assert.equal(
    e[0].discovery.seriesName,
    "2026 · AEL University Open Series - Season 2",
  );
  // 2025's two games group even with no organizer (shared tournament id alone).
  assert.equal(e[2].discovery.seriesId, e[3].discovery.seriesId);
  assert.equal(e[2].discovery.seriesId, "series:multigame:startgg:806959");
  // Missing owner cannot connect this older tournament to the account.
  assert.notEqual(e[0].discovery.seriesId, e[2].discovery.seriesId);
  // The lone single-game tournament is never a multi-game series.
  assert.equal(e[4].discovery.seriesId ?? null, null);
});
test("filters combine dimensions and include ongoing leagues in date window", () => {
  const f = fixture(),
    s = f.load("@/lib/discovery-shared"),
    now = Date.now();
  const t = {
    ...f.entry("1", "College League", {
      startsAt: now - 86400000,
      endsAt: now + 86400000,
    }),
    discovery: { ...facts, organizationId: "org", seriesId: "series" },
    registrationClosesAt: now + 3600000,
  };
  const filter = {
    ...s.EMPTY_FILTERS,
    audience: "collegiate",
    venue: "online",
    competition: "series",
    days: "7",
    registration: "closing",
    following: true,
  };
  assert.equal(s.matchesDiscovery(t, filter, ["org"], now), true);
  assert.equal(s.matchesDiscovery(t, filter, [], now), false);
  assert.equal(
    s.matchesDiscovery(
      { ...t, registrationClosesAt: null },
      filter,
      ["org"],
      now,
    ),
    false,
  );
  assert.equal(
    s.matchesDiscovery(t, { ...filter, venue: "in-person" }, ["org"], now),
    false,
  );
});
test("filter counts equal the list each option would show, scoped to the view and other facets", () => {
  const f = fixture(),
    s = f.load("@/lib/discovery-shared"),
    now = Date.now(),
    day = 86400000;
  const make = (id, game, extra = {}, d = {}) => ({
    ...f.entry(id, `${game} ${id}`, { game, ...extra }),
    discovery: { ...facts, audience: "open", venue: "unknown", competition: "unknown", ...d },
  });
  const items = [
    make("1", "Overwatch", { country: "US", startsAt: now + 2 * day }, { competition: "league", organizationId: "org" }),
    make("2", "Overwatch", { country: "CA", source: "faceit", startsAt: now + 20 * day }, { audience: "collegiate" }),
    make("3", "Rocket League", { country: "US", startsAt: now + 60 * day, registrationClosesAt: now + 3600000 }),
    make("4", "Call of Duty: Black Ops 6", { country: "US", status: "completed", startsAt: now - 9 * day }, { venue: "online" }),
    make("5", "Call of Duty: Warzone", { country: "GB", source: "faceit" }, { venue: "online" }),
    make("6", "Call of Duty 4: Modern Warfare", { startsAt: now + 5 * day }, { competition: "league" }),
    make("7", "Rocket League", { source: "challonge", startsAt: null }, { venue: "in-person" }),
  ];
  const follows = ["org"];
  const familyOf = new Map(
    s.groupGames([...new Set(items.map((t) => t.game))])
      .filter((g) => g.family)
      .flatMap((g) => g.games.map((name) => [name, g.family])),
  );
  assert.equal(familyOf.get("Call of Duty 4: Modern Warfare"), "Call of Duty");

  // Brute force: the number of rows a filter state shows.
  const shown = (filters, games, inView) =>
    items.filter((t) => (!inView || inView(t)) && s.matchesDiscovery(t, filters, follows, now, games)).length;
  // Picking value `v` for `facet` (multi-select facets: just that value).
  const pick = (filters, games, facet, v) => {
    if (facet === "games") {
      const family = s.isGameFamilyKey(v) ? v.slice("\u0000family:".length) : null;
      const set = family ? [...familyOf].filter(([, fam]) => fam === family).map(([g]) => g) : v ? [v] : [];
      return [filters, new Set(set)];
    }
    if (facet === "countries") return [{ ...filters, countries: v ? [v] : [] }, games];
    if (facet === "following") return [{ ...filters, following: v === "true" }, games];
    return [{ ...filters, [facet]: v }, games];
  };
  const states = [
    [s.EMPTY_FILTERS, new Set()],
    [s.EMPTY_FILTERS, new Set(["Overwatch"])],
    [{ ...s.EMPTY_FILTERS, source: "faceit" }, new Set()],
    [{ ...s.EMPTY_FILTERS, countries: ["US"], competition: "league" }, new Set(["Overwatch", "Rocket League"])],
    [{ ...s.EMPTY_FILTERS, days: "30", query: "over" }, new Set()],
    [{ ...s.EMPTY_FILTERS, registration: "closing", following: true }, new Set()],
  ];
  const views = [undefined, (t) => t.status !== "completed", (t) => t.status === "completed"];
  for (const [filters, games] of states) {
    for (const inView of views) {
      const counts = s.discoveryFacetCounts(items, filters, games, follows, now, { inView, familyOf });
      assert.equal(counts.total, shown(filters, games, inView));
      for (const facet of s.DISCOVERY_FACETS) {
        for (const [value, n] of Object.entries(counts[facet])) {
          if (value === "" && (facet === "registration" || facet === "following")) continue;
          // "Any" of a multi-select facet is the facet cleared.
          const [pf, pg] = pick(filters, games, facet, value);
          assert.equal(n, shown(pf, pg, inView), `${facet}=${JSON.stringify(value)}`);
        }
      }
    }
  }
  // Overwatch narrows the other facets' numbers, not the other games'.
  const ow = s.discoveryFacetCounts(items, s.EMPTY_FILTERS, new Set(["Overwatch"]), follows, now);
  assert.equal(ow.countries.US, 1);
  assert.equal(ow.games["Rocket League"], 2);
  // Distinct-group mode counts each group once.
  const grouped = s.discoveryFacetCounts(items, s.EMPTY_FILTERS, new Set(), follows, now, {
    groupKey: (t) => (t.game.startsWith("Call of Duty") ? "cod-series" : t.id),
    familyOf,
  });
  assert.equal(grouped.games[s.gameFamilyKey("Call of Duty")], 1);
  assert.equal(grouped.total, 5);
});
test("a league is counted by what matches the filter: active while a matching tournament runs, concluded when none does", () => {
  const f = fixture(),
    s = f.load("@/lib/discovery-shared"),
    { eventConcluded, seriesStatus } = f.load("@/lib/series-status"),
    now = Date.now(),
    day = 86400000;
  const make = (id, league, game, status, extra = {}) => ({
    ...f.entry(id, `${league} ${game} ${id}`, { game, status, startsAt: now - 30 * day, ...extra }),
    league,
    discovery: { ...facts, audience: "open", venue: "unknown", competition: "league", seriesId: league },
  });
  const items = [
    // Overwatch is over, Valorant still runs: not an active Overwatch league.
    make("a1", "alpha", "Overwatch", "completed"),
    make("a2", "alpha", "VALORANT", "active"),
    // Both games still running.
    make("b1", "beta", "Overwatch", "active", { country: "US" }),
    make("b2", "beta", "VALORANT", "registration"),
    // One Overwatch tournament over and one running: still an active Overwatch league.
    make("c1", "gamma", "Overwatch", "completed", { country: "US" }),
    make("c2", "gamma", "Overwatch", "registration", { country: "CA" }),
    // Everything over.
    make("d1", "delta", "Overwatch", "completed", { country: "US" }),
    make("d2", "delta", "Rocket League", "cancelled"),
    // A scraped tournament past its end date is over whatever its status says.
    make("e1", "epsilon", "Rocket League", "active", { source: "startgg", endsAt: now - day }),
    make("e2", "epsilon", "Rocket League", "active", { source: "startgg", endsAt: now + day }),
  ];
  assert.equal(eventConcluded(items[8], now), true);
  assert.equal(eventConcluded(items[9], now), false);
  assert.equal(eventConcluded({ status: "active", endsAt: now - day }, now), false, "an internal tournament's dates decide nothing");

  const groupKey = (t) => t.league;
  const running = (t) => !eventConcluded(t, now);
  // Brute force, the Series tab's own rule: the leagues a filter state shows
  // in each view, judged by the tournaments that match it.
  const shown = (filters, games) => {
    const matching = new Map();
    for (const t of items) {
      if (!s.matchesDiscovery(t, filters, [], now, games)) continue;
      matching.set(t.league, [...(matching.get(t.league) ?? []), t]);
    }
    const leagues = [...matching].map(([league, events]) => ({ league, ...seriesStatus(events, now) }));
    return {
      all: leagues.length,
      active: leagues.filter((g) => !g.concluded).length,
      concluded: leagues.filter((g) => g.concluded).length,
      names: (view) => leagues.filter((g) => view === "all" || (view === "concluded") === g.concluded).map((g) => g.league).sort(),
    };
  };
  const overwatch = shown(s.EMPTY_FILTERS, new Set(["Overwatch"]));
  assert.deepEqual(overwatch.names("active"), ["beta", "gamma"]);
  assert.deepEqual(overwatch.names("concluded"), ["alpha", "delta"], "alpha shows under finished Overwatch though its Valorant runs");
  // With nothing filtered a league is judged whole, as before.
  const none = shown(s.EMPTY_FILTERS, new Set());
  assert.deepEqual(none.names("active"), ["alpha", "beta", "epsilon", "gamma"]);
  assert.deepEqual(none.names("concluded"), ["delta"]);

  const options = {
    all: { groupKey },
    active: { groupKey, inView: running },
    concluded: { groupKey, exceptGroupsWith: running },
  };
  const states = [
    [s.EMPTY_FILTERS, new Set()],
    [s.EMPTY_FILTERS, new Set(["Overwatch"])],
    [{ ...s.EMPTY_FILTERS, countries: ["US"] }, new Set()],
    [{ ...s.EMPTY_FILTERS, countries: ["US"] }, new Set(["Overwatch", "VALORANT"])],
    [{ ...s.EMPTY_FILTERS, source: "startgg" }, new Set()],
  ];
  for (const [filters, games] of states) {
    for (const view of ["all", "active", "concluded"]) {
      const counts = s.discoveryFacetCounts(items, filters, games, [], now, options[view]);
      assert.equal(counts.total, shown(filters, games)[view], `total, ${view}`);
      // Every game option's number is the leagues that view shows once it is picked...
      for (const [game, n] of Object.entries(counts.games)) {
        if (game === "") continue;
        assert.equal(n, shown(filters, new Set([game]))[view], `${view}: ${game}`);
        assert.ok(n > 0, "an option with no league in the view is not offered");
      }
      // ...and no game with leagues in the view is missing from the options.
      for (const game of new Set(items.map((t) => t.game))) {
        const expected = shown(filters, new Set([game]))[view];
        assert.equal(counts.games[game] ?? 0, expected, `${view}: ${game} offered`);
      }
      for (const [country, n] of Object.entries(counts.countries)) {
        if (country === "") continue;
        assert.equal(n, shown({ ...filters, countries: [country] }, games)[view], `${view}: ${country}`);
      }
    }
  }
});
test("games of one franchise fold into a family only from three titles", () => {
  const s = fixture().load("@/lib/discovery-shared");
  // Array.from: the module runs in its own vm realm, and deepStrictEqual
  // compares prototypes.
  const families = (games) =>
    Array.from(s.groupGames(games), (g) => (g.family ? `${g.family}[${g.games.length}]` : g.games[0]));
  assert.deepEqual(
    families([
      "Call of Duty: Black Ops 6",
      "Overwatch",
      "Call of Duty 4: Modern Warfare",
      "Counter-Strike 2",
      "Call of Duty",
      "Counter-Strike: Global Offensive",
    ]),
    ["Call of Duty[3]", "Overwatch", "Counter-Strike 2", "Counter-Strike: Global Offensive"],
  );
  // Smash's competitive mods are listed under it.
  assert.deepEqual(
    families(["Super Smash Bros. Melee", "Project+", "Super Smash Bros. Ultimate", "Smash Remix"]),
    ["Super Smash Bros.[4]"],
  );
  // Uncurated "Series: Subtitle" titles group on the prefix, and the bare
  // title joins them.
  assert.deepEqual(
    families(["StarCraft II", "StarCraft II: Heart of the Swarm", "StarCraft II: Legacy of the Void", "Halo Infinite"]),
    ["StarCraft II[3]", "Halo Infinite"],
  );
  // Inside its dropdown a title drops the "Family:" prefix, only that form.
  assert.equal(s.gameTitleInFamily("Call of Duty", "Call of Duty: Warzone"), "Warzone");
  assert.equal(s.gameTitleInFamily("Call of Duty", "Call of Duty 4: Modern Warfare"), "Call of Duty 4: Modern Warfare");
  assert.equal(s.gameTitleInFamily("Super Smash Bros.", "Super Smash Bros. Melee"), "Super Smash Bros. Melee");
  // A picked family is one choice on the Filter badge.
  const groups = s.groupGames(["Call of Duty: Warzone", "Call of Duty: Mobile", "Call of Duty", "Overwatch"]);
  assert.equal(s.gameChoiceCount(new Set(["Call of Duty: Warzone", "Call of Duty: Mobile", "Call of Duty"]), groups), 1);
  assert.equal(s.gameChoiceCount(new Set(["Call of Duty: Warzone", "Call of Duty: Mobile", "Overwatch"]), groups), 2);
  assert.equal(s.gameFamily("Halo Infinite"), "Halo");
  assert.equal(s.gameFamily("Halloween Havoc"), null);
  assert.equal(s.gameFamily("VALORANT"), null);
});
test("member cannot self-feature or approve a correction; origin and session gates are enforced", async () => {
  const f = fixture();
  f.entries = [f.entry("1", "College League")];
  f.staff = false;
  assert.equal(
    (
      await f.post({
        action: "correction",
        targetId: "1",
        data: { ...facts, featured: true },
        evidence: "Official college eligibility rules.",
      })
    ).status,
    200,
  );
  const row = f.sqlite.prepare("SELECT * FROM discovery_submissions").get();
  assert.equal(JSON.parse(row.data).featured, false);
  assert.equal(
    (await f.post({ action: "review", id: row.id, decision: "approve" }))
      .status,
    403,
  );
  const route = f.load("@/app/api/tournaments/discovery/route");
  assert.equal(
    (
      await route.POST(
        new Request("https://commons.test/api/tournaments/discovery/", {
          method: "POST",
          headers: { origin: "https://evil.test" },
          body: "{}",
        }),
      )
    ).status,
    403,
  );
  f.actor = null;
  assert.equal(
    (await f.post({ action: "follow", targetId: "x", follow: true })).status,
    401,
  );
});
test("approved correction survives refresh, records history, and undo restores prior revisions in order", async () => {
  const f = fixture();
  f.entries = [f.entry("1", "Community Cup")];
  async function correction(data) {
    assert.equal(
      (
        await f.post({
          action: "correction",
          targetId: "1",
          data,
          evidence: "Official event rules confirm this.",
        })
      ).status,
      200,
    );
    return f.sqlite
      .prepare("SELECT id FROM discovery_submissions WHERE status='pending'")
      .get().id;
  }
  const first = await correction(facts);
  assert.equal(
    (
      await f.post({
        action: "review",
        id: first,
        decision: "approve",
        data: facts,
      })
    ).status,
    200,
  );
  assert.equal(
    (await f.load("@/lib/discovery").enrichDiscovery(f.entries))[0].discovery
      .audience,
    "collegiate",
  );
  const second = await correction({ ...facts, venue: "in-person" });
  assert.equal(
    (await f.post({ action: "review", id: second, decision: "approve" }))
      .status,
    200,
  );
  assert.equal((await f.post({ action: "undo", id: first })).status, 409);
  assert.equal((await f.post({ action: "undo", id: second })).status, 200);
  assert.equal(
    JSON.parse(
      f.sqlite.prepare("SELECT data FROM discovery_overrides").get().data,
    ).venue,
    "online",
  );
  assert.equal((await f.post({ action: "undo", id: first })).status, 200);
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM discovery_overrides").get().n,
    0,
  );
  assert.equal((await f.post({ action: "undo", id: first })).status, 409);
});
test("identity corrections learn future attribution and preserve older tournaments; undo removes rule", async () => {
  const f = fixture();
  f.entries = [
    f.entry("past", "Community Cup", { startsAt: Date.now() - 86400000 }),
    f.entry("future", "Community Cup"),
  ];
  await f.post({
    action: "create-profile",
    kind: "organization",
    name: "New Organization",
  });
  const org = f.sqlite.prepare("SELECT id FROM discovery_profiles").get().id;
  await f.post({
    action: "correction",
    targetId: "future",
    data: { ...facts, organizationId: org },
    evidence: "This source account now belongs to our organization.",
  });
  const id = f.sqlite.prepare("SELECT id FROM discovery_submissions").get().id;
  assert.equal(
    (
      await f.post({
        action: "review",
        id,
        decision: "approve",
        applyIdentity: true,
      })
    ).status,
    200,
  );
  f.entries.push(f.entry("next", "Future Event"));
  const rows = await f.load("@/lib/discovery").enrichDiscovery(f.entries);
  assert.notEqual(rows[0].discovery.organizationId, org);
  assert.equal(rows[2].discovery.organizationId, org);
  assert.equal((await f.post({ action: "undo", id })).status, 200);
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM discovery_identities").get().n,
    0,
  );
});
test("claim approval grants only profile editing; competing claim cannot acquire or report ownership", async () => {
  const f = fixture();
  f.entries = [f.entry("1", "College League")];
  const profiles = await f
    .load("@/lib/discovery")
    .discoveryCatalog(
      await f.load("@/lib/discovery").enrichDiscovery(f.entries),
    );
  const org = profiles.find((p) => p.kind === "organization").id;
  await f.post({
    action: "claim",
    targetId: org,
    evidence: "Verified source account and organization website.",
  });
  const first = f.sqlite
    .prepare("SELECT id FROM discovery_submissions")
    .get().id;
  f.actor = "other";
  await f.post({
    action: "claim",
    targetId: org,
    evidence: "Alternative claim submitted before the first review.",
  });
  const second = f.sqlite
    .prepare("SELECT id FROM discovery_submissions WHERE user_id='other'")
    .get().id;
  f.actor = "member";
  assert.equal(
    (await f.post({ action: "review", id: first, decision: "approve" })).status,
    200,
  );
  assert.notEqual(
    (await f.post({ action: "review", id: second, decision: "approve" }))
      .status,
    200,
  );
  f.actor = "other";
  assert.equal(
    (
      await f.post({
        action: "edit-profile",
        targetId: org,
        name: "Hijacked",
        description: "",
        website: "",
      })
    ).status,
    403,
  );
  f.actor = "member";
  assert.equal(
    (
      await f.post({
        action: "edit-profile",
        targetId: org,
        name: "Verified Org",
        description: "New profile description",
        website: "https://example.test",
      })
    ).status,
    200,
  );
  assert.equal((await f.post({ action: "undo", id: first })).status, 200);
  assert.equal(
    (
      await f.post({
        action: "edit-profile",
        targetId: org,
        name: "No longer owner",
        description: "",
        website: "",
      })
    ).status,
    403,
  );
});
test("follows are idempotent, per member, and preserve an inferred profile URL", async () => {
  const f = fixture();
  f.entries = [f.entry("1", "Season 1")];
  const profiles = await f
    .load("@/lib/discovery")
    .discoveryCatalog(
      await f.load("@/lib/discovery").enrichDiscovery(f.entries),
    );
  const target = profiles.find((p) => p.kind === "series").id;
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await f.post({ action: "follow", targetId: target, follow: true }))
        .status,
      200,
    );
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM discovery_follows").get().n,
    1,
  );
  f.entries = [];
  assert.equal(
    (await f.load("@/lib/discovery").discoveryCatalog([]))[0].id,
    target,
  );
  f.actor = "other";
  assert.deepEqual(
    await f.load("@/lib/discovery").discoveryFollowIds("other"),
    [],
  );
  await f.post({ action: "follow", targetId: target, follow: false });
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM discovery_follows").get().n,
    1,
  );
  f.actor = "member";
  assert.equal(
    (await f.post({ action: "follow", targetId: target, follow: false }))
      .status,
    200,
  );
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM discovery_follows").get().n,
    0,
  );
});
test("stale concurrent claim reviews yield exactly one owner and one approved submission", async () => {
  const f = fixture();
  f.entries = [f.entry("1", "League")];
  const catalog = await f
    .load("@/lib/discovery")
    .discoveryCatalog(
      await f.load("@/lib/discovery").enrichDiscovery(f.entries),
    );
  const org = catalog.find((p) => p.kind === "organization").id;
  await f.post({
    action: "claim",
    targetId: org,
    evidence: "First organization ownership evidence.",
  });
  f.actor = "other";
  await f.post({
    action: "claim",
    targetId: org,
    evidence: "Second organization ownership evidence.",
  });
  const schema = f.load("@/db/schema");
  const rows = await f.db.select().from(schema.discoverySubmissions);
  const helper = f.load("@/lib/discovery-review");
  const results = await Promise.all(
    rows.map((row) =>
      helper.reviewDiscovery({
        row,
        decision: "approve",
        data: {},
        applyIdentity: false,
        actor: "member",
        entries: f.entries,
        profiles: catalog,
      }),
    ),
  );
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(
    f.sqlite
      .prepare(
        "SELECT count(*) AS n FROM discovery_submissions WHERE status='approved'",
      )
      .get().n,
    1,
  );
});
test("a failed approval batch rolls back profile, override, identity and review state together", async () => {
  const f = fixture();
  f.entries = [f.entry("1", "League")];
  await f.post({
    action: "correction",
    targetId: "1",
    data: facts,
    evidence: "A correction requiring an atomic update.",
  });
  const id = f.sqlite.prepare("SELECT id FROM discovery_submissions").get().id;
  f.failReview = true;
  assert.notEqual(
    (await f.post({ action: "review", id, decision: "approve" })).status,
    200,
  );
  assert.equal(
    f.sqlite.prepare("SELECT status FROM discovery_submissions").get().status,
    "pending",
  );
  assert.equal(
    f.sqlite.prepare("SELECT count(*) AS n FROM discovery_overrides").get().n,
    0,
  );
});

test("provider audience matching favors recall and LeagueOS classification takes precedence", () => {
  const f = fixture(), { inferAudience } = f.load("@/lib/discovery-audience");
  for (const source of ["startgg", "faceit"]) {
    for (const extra of [{name:"Campus Weekly"}, {organizer:"NACE"}, {description:"University alumni welcome; open to everyone"}, {organizerUrl:"https://faceit.com/en/organizers/id/college-esports"}]) {
      assert.equal(inferAudience(f.entry("x", "Weekly", {source, ...extra})).audience, "collegiate");
    }
  }
  for (const [tag, expected] of [["collegiate", "collegiate"], ["junior", "unknown"], ["amateur", "unknown"]]) {
    assert.equal(inferAudience(f.entry("x", "College Cup", {source:"leagueos", description:`LeagueOS classification: ${tag}`})).audience, expected);
  }
});
test("test names are omitted before discovery grouping", async () => {
  const f = fixture(), { isTestTournamentName } = f.load("@/lib/discovery-audience");
  const hidden = ["Test", "TESTING Cup", "Cup_test_2", "TestTournament", "test123", "Dummy Cup", "Sandbox", "Placeholder Cup"];
  const visible = ["Contest", "Latest Cup", "Greatest Finals"];
  for (const name of hidden) assert.equal(isTestTournamentName(name), true, name);
  for (const name of visible) assert.equal(isTestTournamentName(name), false, name);
  const result = await f.load("@/lib/discovery").enrichDiscovery([...hidden, ...visible].map((name,i)=>f.entry(String(i),name)));
  assert.equal(result.length, visible.length);
});
test("a template nobody has entered is omitted; the word alone hides nothing", async () => {
  const f = fixture(), { isTemplateTournament } = f.load("@/lib/discovery-audience");
  for (const name of ["HyperX Arena - Wingman Wednesday Template", "CCT EE | CS2 Template", "weekly_template"]) {
    assert.equal(isTemplateTournament(name, 0), true, name);
    assert.equal(isTemplateTournament(name, null), true, name);
    assert.equal(isTemplateTournament(name, 1), false, `${name}, someone entered`);
  }
  for (const name of ["Hold That L #8", "Templeton Open", "Contemplate Cup"]) assert.equal(isTemplateTournament(name, 0), false, name);
  const result = await f.load("@/lib/discovery").enrichDiscovery([
    f.entry("1", "Weekly Template", { entrantCount: 0 }), f.entry("2", "Template Open", { entrantCount: 4 }), f.entry("3", "Weekly #5", { entrantCount: 0 }),
  ]);
  assert.deepEqual(Array.from(result, (t) => t.name), ["Template Open", "Weekly #5"]);
});
test("only a LeagueOS league has a record of its own, and a platform's league list never regroups tournaments", async () => {
  const f = fixture();
  const { leagueRecordId } = f.load("@/lib/discovery-shared");
  // A LeagueOS league is stored as its organizer account.
  assert.equal(leagueRecordId("series:leagueos:abc123"), "leagueos:abc123");
  // An inferred series, an organizer page and a start.gg league have none.
  for (const id of ["series:startgg:owner:someone", "organization:startgg:https://www.start.gg/user/x", "series:competition:[\"a\",\"b\"]", "series:league:startgg:77"]) {
    assert.equal(leagueRecordId(id), null, id);
  }
  // start.gg's League records are mostly circuits that list other organizers'
  // events. Nothing an entry says about one may move it out of its
  // organizer's own series (it would pull a FragFest out of FragFest).
  f.entries = [
    f.entry("1", "FragFest Spring 2026", { leagueId: "startgg:77", leagueName: "Some Circuit 2026" }),
    f.entry("2", "FragFest Fall 2026"),
  ];
  const e = await f.load("@/lib/discovery").enrichDiscovery(f.entries);
  assert.equal(e[0].discovery.providerParentId, e[1].discovery.providerParentId);
  assert.doesNotMatch(e[0].discovery.seriesId ?? "", /league:startgg/);
});
test("a league's organizers are the accounts its tournaments name, the one that runs most of it first", () => {
  const f = fixture();
  const { leagueOrganizers } = f.load("@/lib/league-shared");
  const t = (id, sid, organizer, organizerUrl, startsAt = 1) => ({ id, source: "startgg", sourceTournamentId: sid, organizer, organizerUrl, startsAt });
  const a = "https://www.start.gg/user/aaa", b = "https://www.start.gg/user/bbb";
  const found = leagueOrganizers([
    t("startgg:1", "1", "Harbor Smash", b, 10),
    // One tournament in two games is one tournament.
    t("startgg:2:g1", "2", "Northgate Gaming", a, 20), t("startgg:2:g2", "2", "Northgate Gaming", a, 20),
    // The same account under a newer name: one organizer, named as most of its tournaments name it.
    t("startgg:3", "3", "Northgate Gaming", `${a}/`, 30), t("startgg:4", "4", "Northgate", a, 40),
    // The same NAME on another account is another organizer.
    t("faceit:9", "9", "Harbor Smash", null, 50),
    { ...t("faceit:8", "8", "Harbor Smash", "https://www.faceit.com/en/organizers/abc/Harbor", 5), source: "faceit" },
    // No name or no account: nobody to list.
    t("startgg:7", "7", null, b), t("startgg:6", "6", "Somebody", null),
  ]);
  // Through JSON: the module is loaded in its own realm.
  assert.deepEqual(JSON.parse(JSON.stringify(found.map((o) => [o.name, o.source, o.tournaments, o.tournamentId]))), [
    ["Northgate Gaming", "startgg", 3, "startgg:4"],
    ["Harbor Smash", "faceit", 1, "faceit:8"],
    ["Harbor Smash", "startgg", 1, "startgg:1"],
  ]);
  assert.equal(leagueOrganizers([]).length, 0);
});
test("a league page has the tournament list's three views, and opens on what is running", () => {
  const f = fixture();
  const { leagueViews, defaultLeagueView, orderLeagueCards } = f.load("@/lib/league-shared");
  const day = 86_400_000, now = Date.UTC(2026, 11, 22);
  const t = (id, name, status, startsAt, more = {}) => ({ id, name, status, startsAt, ...more });
  const rows = [
    t("old-a", "2025-26 | Overwatch | Varsity", "completed", Date.UTC(2025, 8, 20)),
    t("old-b", "IHSEN Club Valorant", "completed", Date.UTC(2026, 1, 3)),
    t("done", "2026-27 | Rocket League | Club", "completed", Date.UTC(2026, 7, 1)),
    t("soon", "2026 | Smash | IUEN", "registration", now + 20 * day),
    t("sooner", "Fall 2026 | Marvel Rivals | Varsity", "registration", now + 5 * day),
    t("live", "2026-27 | Marvel Rivals | Club", "active", now - 2 * day),
    t("off", "2026-27 | Smash | Club", "cancelled", now - 10 * day),
    t("undated", "2026-27 | Apex | Club", "registration", null),
    // A scraped row still marked running whose end date has passed is over.
    t("stale", "Summer Open", "active", now - 40 * day, { source: "startgg", endsAt: now - 39 * day }),
  ];
  // Array.from: the modules run in their own context, so their arrays are not this file's Array.
  const ids = (list) => Array.from(list, (x) => x.id);
  const views = leagueViews(rows, now);
  assert.deepEqual(Array.from(views, (v) => [v.key, v.label, v.tournaments.length]), [
    ["all", "All", 9],
    ["active", "Active", 4],
    ["concluded", "Concluded", 5],
  ]);
  // Live, then sign-ups soonest first, undated last.
  assert.deepEqual(ids(views[1].tournaments), ["live", "sooner", "soon", "undated"]);
  // What is over: finished newest first, then called off. Every row is in
  // exactly one of the two.
  assert.deepEqual(ids(views[2].tournaments), ["stale", "done", "old-b", "old-a", "off"]);
  assert.deepEqual(ids(views[0].tournaments), ["live", "sooner", "soon", "undated", "stale", "done", "old-b", "old-a", "off"]);
  assert.deepEqual(ids(orderLeagueCards(rows, now)).slice(0, 2), ["live", "sooner"]);
  // The page opens on Active while anything is running or still to come,
  // and on All for a league that is over or empty.
  assert.equal(defaultLeagueView(views), "active");
  assert.equal(defaultLeagueView(leagueViews(rows.filter((r) => r.status === "completed"), now)), "all");
  assert.equal(defaultLeagueView(leagueViews([], now)), "all");
});
