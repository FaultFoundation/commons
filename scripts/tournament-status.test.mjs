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
const mocks = {
  react: { cache: (f) => f },
  "@/lib/cen-db": { getCenDb: () => null },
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
  runInNewContext(code, { exports, require: load, Date, console, URL }, { filename: path });
  return exports;
}
const { deriveStatus, uploadedAt } = load("@/lib/external-tournaments");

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
