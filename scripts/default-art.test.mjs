import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Default banner art (lib/default-art.ts): one stable look per id, an even
// spread, and colors that all match the blue's brightness.
const root = resolve(import.meta.dirname, "..");
const read = (name) => readFileSync(resolve(root, name), "utf8");
const module = { exports: {} };
runInNewContext(
  ts.transpileModule(read("lib/default-art.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { module, exports: module.exports },
);
const { ART_COLORS, ART_PATTERNS, defaultLook } = module.exports;
const nameOf = (id) => {
  const { pattern, color } = defaultLook(id);
  return `${pattern.name}-${color.name}`;
};

test("an id always has the same look, and every id has one", () => {
  for (const id of ["startgg:12345", "series:league:9", "organizer:7", "", "é"]) {
    assert.ok(defaultLook(id).pattern && defaultLook(id).color);
    assert.equal(nameOf(id), nameOf(id));
  }
});

test("neighboring ids spread evenly over every pattern and color", () => {
  const seen = new Map();
  const total = 16000;
  for (let i = 0; i < total; i += 1) {
    const look = nameOf(`startgg:${1000000 + i}`);
    seen.set(look, (seen.get(look) ?? 0) + 1);
  }
  const looks = ART_PATTERNS.length * ART_COLORS.length;
  assert.equal(seen.size, looks);
  for (const [look, n] of seen) {
    assert.ok(Math.abs(n / (total / looks) - 1) < 0.2, `${look}: ${n}`);
  }
});

test("every color is as bright as the blue", () => {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const blue = ART_COLORS.find((c) => c.name === "blue");
  for (const color of ART_COLORS) {
    for (const part of ["ground", "shape"]) {
      const off = Math.abs(luminance(color[part]) - luminance(blue[part]));
      assert.ok(off < 0.004, `${color.name} ${part} is off by ${off}`);
    }
  }
});

test("a tile and the page it opens pick their art from the same id", () => {
  const list = read("components/dashboard/tournaments/TournamentList.tsx");
  assert.equal(list.match(/lookId=\{t\.league\?\.id \?\? t\.id\}/g)?.length, 2);
  assert.match(read("components/dashboard/tournaments/ExternalTournamentView.tsx"), /lookId=\{tournament\.id\}/);
  assert.match(read("components/dashboard/tournaments/InternalTournamentView.tsx"), /<DefaultArt id=\{tournament\.id\} \/>/);
  assert.match(read("components/dashboard/series/SeriesList.tsx"), /lookId=\{g\.id\}/);
  assert.match(read("components/dashboard/series/ProfilePage.tsx"), /lookId=\{profile\.id\}/);
});
