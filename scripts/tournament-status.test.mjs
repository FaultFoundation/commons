import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// External tournament status and upload date (lib/external-tournaments.ts
// `deriveStatus`, `uploadedAt`). A tournament the provider called off — every
// known event state cancelled — is "cancelled", not folded into "completed";
// a provider creation date beats the scraper's first sighting. The module's D1
// and cache dependencies are mocked; both derivations are pure.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
/** The cen-sql handle the module sees; null is "no binding". */
let cenDb = null;
const mocks = {
  react: { cache: (f) => f },
  "@/lib/cen-db": { getCenDb: () => cenDb },
  "@/lib/public-schedule-cache": { cachedPublicSchedule: async (build) => build() },
  "@/lib/discord-tournaments": { discordSupplement: async () => null },
};
const modules = new Map();
function load(id) {
  if (id in mocks) return mocks[id];
  if (!id.startsWith("@/")) return require(id);
  if (modules.has(id)) return modules.get(id);
  const path = resolve(root, id.slice(2) + ".ts");
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  modules.set(id, exports);
  runInNewContext(
    code,
    { exports, require: load, Date, console: { ...console, error() {} }, URL },
    { filename: path },
  );
  return exports;
}
const { deriveStatus, uploadedAt, readExternalTournament, getExternalTournament } = load(
  "@/lib/external-tournaments",
);

const DAY = 86_400_000;
const future = () => new Date(Date.now() + 3 * DAY);
const past = () => new Date(Date.now() - 3 * DAY);

test("every event cancelled: the tournament is cancelled, whatever its dates", () => {
  assert.equal(deriveStatus(future(), null, ["cancelled"]), "cancelled");
  assert.equal(deriveStatus(past(), past(), ["CANCELLED", " canceled "]), "cancelled");
  assert.equal(deriveStatus(null, null, ["canceled"]), "cancelled");
});

test("a mix of cancelled and finished events is a tournament that happened", () => {
  assert.equal(deriveStatus(past(), past(), ["cancelled", "finished"]), "completed");
  assert.equal(deriveStatus(past(), null, ["completed", "canceled"]), "completed");
});

test("anything not entirely cancelled keeps the existing derivation", () => {
  assert.equal(deriveStatus(past(), past(), ["finished"]), "completed");
  assert.equal(deriveStatus(future(), null, ["join"]), "registration");
  assert.equal(deriveStatus(past(), future(), ["cancelled", "started"]), "active", "one live event keeps it live");
  assert.equal(deriveStatus(future(), null, []), "registration", "no known states: dates decide");
  assert.equal(deriveStatus(past(), future(), [null, ""]), "active");
});

test("upload date: the provider's creation date beats the scraper's first sighting", () => {
  const created = new Date(Date.UTC(2026, 10, 2));
  const seen = new Date(Date.UTC(2026, 11, 12));
  assert.equal(uploadedAt({ sourceCreatedAt: created, firstSeenAt: seen }), created);
  assert.equal(uploadedAt({ sourceCreatedAt: null, firstSeenAt: seen }), seen, "FACEIT / LeagueOS");
  assert.equal(uploadedAt({ sourceCreatedAt: null, firstSeenAt: null }), null, "pre-tracking: unknown");
});


// A page shows the same "not found" whether cen-sql says a tournament doesn't
// exist or cen-sql didn't answer, but only the first may become a 404 status
// for crawlers (lib/seo.ts `tournamentPageIsMissing`).
test("a tournament cen-sql doesn't have is missing; an unreachable cen-sql is not", async () => {
  // A stand-in for the Drizzle handle: any query builds, and the batch answers.
  const query = () =>
    new Proxy(function () {}, {
      get: (_, key) => (key === "then" ? undefined : query()),
      apply: () => query(),
    });
  const cen = (batch) => ({ select: () => query(), batch });

  cenDb = null;
  assert.equal(await readExternalTournament("startgg:1"), "unavailable", "no binding");
  assert.equal(await getExternalTournament("startgg:1"), null);

  cenDb = cen(async () => {
    throw new Error("D1_ERROR");
  });
  assert.equal(await readExternalTournament("startgg:1"), "unavailable", "the query failed");
  assert.equal(await getExternalTournament("startgg:1"), null);

  cenDb = cen(async () => [[], [], [], []]);
  assert.equal(await readExternalTournament("startgg:1"), "missing", "cen-sql answered: no row");
  assert.equal(await getExternalTournament("startgg:1"), null);

  cenDb = null;
});
