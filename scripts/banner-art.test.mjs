import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Which stored pictures count as a tournament's banner (lib/banner-art.ts).
const root = resolve(import.meta.dirname, "..");
const module = { exports: {} };
runInNewContext(
  ts.transpileModule(readFileSync(resolve(root, "lib/banner-art.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { module, exports: module.exports, URL },
);
const { firstBanner, isLogoShaped, isStandInBanner } = module.exports;

const faceit = (path) => `https://assets.faceit-cdn.net/${path}/a_1.jpg`;
const startgg = "https://images.start.gg/images/tournament/1/image-a.png?ehk=b";
const leagueos = "https://images.leagueos.gg/league/a/b";

test("FACEIT avatars and organizer pictures are not banners; covers are", () => {
  for (const path of ["avatars", "championships/avatar", "organizer_avatar", "organizer_cover"])
    assert.equal(isStandInBanner(faceit(path)), true, path);
  assert.equal(isStandInBanner(faceit("championships/cover")), false);
  for (const url of [startgg, leagueos, "/api/avatars/tournament/1", "not a url"])
    assert.equal(isStandInBanner(url), false, url);
});

test("a square start.gg or FACEIT picture is a logo; other shapes stay", () => {
  assert.equal(isLogoShaped(startgg, 280, 280), true);
  assert.equal(isLogoShaped(startgg, 1644, 1640), true);
  assert.equal(isLogoShaped("https://distribution.faceit-cdn.net/images/a.jpg", 500, 500), true);
  for (const [w, h] of [[1997, 1731], [1600, 1200], [1920, 1080], [800, 1200], [0, 0]])
    assert.equal(isLogoShaped(startgg, w, h), false, `${w}x${h}`);
});

test("LeagueOS art and our own uploads are kept at any shape", () => {
  assert.equal(isLogoShaped(leagueos, 500, 500), false);
  assert.equal(isLogoShaped("/api/avatars/tournament/1", 500, 500), false);
});

test("a league takes the first real banner among its tournaments", () => {
  const of = (...urls) => firstBanner(urls.map((bannerUrl) => ({ bannerUrl })));
  assert.equal(of(null, faceit("organizer_cover"), faceit("championships/cover")), faceit("championships/cover"));
  assert.equal(of(null, faceit("avatars")), null);
});
