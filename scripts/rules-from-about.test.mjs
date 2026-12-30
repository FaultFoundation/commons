import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The reader that finds rules typed out on a tournament's own page
// (lib/rules-from-about.ts). Each case is a shape stored text has, taken from
// the pages it was hand-checked on (2026-12-30): what it must take, and what
// sits beside rules on the same pages and must be left.
const source = readFileSync(resolve(import.meta.dirname, "../lib/rules-from-about.ts"), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const lib = {};
runInNewContext(code, { exports: lib, URL });
const { rulesFromAbout } = lib;

const md = (content, title = null) => ({ type: "md", content, title });
const page = (...widgets) => [{ title: null, columns: [widgets] }];
const read = (...widgets) => rulesFromAbout(page(...widgets), null).sections;
const headings = (sections) => [...sections].map((section) => section.heading);
const all = (sections) => sections.map((section) => section.text).join("\n");

test("a box titled Rules is read, and its prizes and schedule are left out", () => {
  const sections = read(md("- 3 stocks, 7 minutes\n- Best of 3 until top 8\n- Players 10 minutes late are disqualified\n\n## Prizes\n1st: $50\n2nd: $20\n\n## Schedule\n6:00 PM doors open", "Rules"));
  assert.deepEqual(headings(sections), ["Rules"]);
  assert.match(all(sections), /3 stocks, 7 minutes[\s\S]*disqualified/);
  assert.doesNotMatch(all(sections), /\$50|doors open/);
});

test("a rules title over something that is not rules shows nothing", () => {
  assert.deepEqual(headings(read(md("Follow us on social media and join the Discord for news!", "Rules"))), []);
  assert.deepEqual(headings(read(md("# Rules\nDoors open at 6 PM. Parking is behind the building."))), []);
});

test("a page about a venue, prizes and sign-up shows nothing", () => {
  assert.deepEqual(headings(read(md("# Venue\n123 Main St. Doors open at 5 PM.\n\n# Entry\n$10 at the door.\n\n# Prizes\n1st 60%, 2nd 30%, 3rd 10%"))), []);
});

test("starters beside counterpicks are both read", () => {
  const sections = read(md("Starters: BF Smashville Town and City PS2 and Small BF\nCounterpicks: FD Hollow Bastion Kalos"));
  assert.deepEqual(headings(sections), ["Starters", "Counterpicks"]);
});

test("a section that only points at a list above it is not a section", () => {
  assert.doesNotMatch(all(read(md("# Stage List\n(See stage list above)\n\n# Rules\n- 3 stocks\n- 7 minutes\n- Best of 3"))), /See stage list above/);
});

test("rules in other languages are read", () => {
  assert.equal(read(md("# Règlement\n- 3 vies, 7 minutes\n- Bo3 jusqu'au top 8\n- 10 minutes de retard : disqualification")).length, 1);
  assert.equal(read(md("# 大会ルール\n- 3ストック\n- 制限時間7分\n- 2本先取")).length, 1);
});

test("a description is read when there is no layout", () => {
  const { sections } = rulesFromAbout([], "Welcome!\n\n### Rules\n* Single elimination, best of 1\n* Cheating means disqualification\n* Teams must be ready 10 minutes before the match\n\n### Prizes\n1st: 100 EUR");
  assert.deepEqual(headings(sections), ["Rules"]);
  assert.doesNotMatch(all(sections), /100 EUR/);
});
