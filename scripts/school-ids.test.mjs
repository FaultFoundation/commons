import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { assignSchoolIds, schoolKey, serializeSchoolIds } from './school-ids.mjs';

// School ids are stored by other rows (colleges.school_id here, entrants in
// cen-sql), so an id is given out once and kept. The directory is regenerated
// from a dataset that reorders, renames and corrects its records; this pins
// what each of those does to an id, and that the committed registry and seeds
// are the ones production holds.

const root = resolve(import.meta.dirname, '..');
const school = (name, domain, alphaTwoCode = 'US') => ({ name, alphaTwoCode, domains: domain ? [domain] : [] });
const A = school('Alpha University', 'alpha.edu');
const B = school('Beta College', 'beta.edu');
const C = school('Gamma Institute', 'gamma.edu', 'CA');
const first = assignSchoolIds([A, B, C], {});

test('a first run numbers the schools in order, and the same list keeps every id', () => {
  assert.deepEqual(first.ids, [1, 2, 3]);
  assert.deepEqual(first.registry, { 'US|alpha university|alpha.edu': 1, 'US|beta college|beta.edu': 2, 'CA|gamma institute|gamma.edu': 3 });
  const again = assignSchoolIds([A, B, C], first.registry);
  assert.deepEqual(again.ids, [1, 2, 3]);
  assert.deepEqual(again.registry, first.registry);
});

test('an id follows its school through a reorder, a rename and a new domain', () => {
  assert.deepEqual(assignSchoolIds([C, A, B], first.registry).ids, [3, 1, 2]);
  // Renamed, same domain. Its new key is added and the old one stays.
  const renamed = assignSchoolIds([school('Alpha State University', 'alpha.edu'), B, C], first.registry);
  assert.deepEqual(renamed.ids, [1, 2, 3]);
  assert.equal(renamed.registry['US|alpha state university|alpha.edu'], 1);
  assert.equal(renamed.registry['US|alpha university|alpha.edu'], 1);
  // New domain, same name and country.
  assert.deepEqual(assignSchoolIds([A, school('Beta College', 'betacollege.edu'), C], first.registry).ids, [1, 2, 3]);
  // Spelling that normalizes the same is the same school.
  assert.deepEqual(assignSchoolIds([school('ALPHA  University', 'ALPHA.edu'), B, C], first.registry).ids, [1, 2, 3]);
  // The same name in another country is another school.
  assert.deepEqual(assignSchoolIds([A, B, C, school('Alpha University', 'alpha.ac.uk', 'GB')], first.registry).ids, [1, 2, 3, 4]);
});

test('a new school takes the next number, and a number is never given out twice', () => {
  const D = school('Delta Academy', 'delta.edu');
  const grown = assignSchoolIds([D, A, B, C], first.registry);
  assert.deepEqual(grown.ids, [4, 1, 2, 3]);
  // Gamma (the highest id at first) leaves the dataset; a later new school
  // must not take its number.
  const withoutGamma = assignSchoolIds([A, B], first.registry);
  assert.deepEqual(withoutGamma.ids, [1, 2]);
  assert.equal(withoutGamma.registry['CA|gamma institute|gamma.edu'], 3, 'a school that leaves keeps its entry');
  const later = assignSchoolIds([A, B, D], withoutGamma.registry);
  assert.deepEqual(later.ids, [1, 2, 4]);
  // And when Gamma returns, it returns under its id.
  assert.deepEqual(assignSchoolIds([A, B, D, C], later.registry).ids, [1, 2, 4, 3]);
});

test('nothing is guessed: a half that names two schools matches neither, and a twin gets its own id', () => {
  // Two registered schools share a domain; a renamed record on that domain
  // could be either, so it is new.
  const shared = assignSchoolIds([school('North Campus', 'state.edu'), school('South Campus', 'state.edu')], {});
  assert.deepEqual(shared.ids, [1, 2]);
  assert.deepEqual(assignSchoolIds([school('Central Campus', 'state.edu')], shared.registry).ids, [3]);
  // The dataset lists one school twice: the first keeps the id.
  const twins = assignSchoolIds([A, A], first.registry);
  assert.deepEqual(twins.ids, [1, 4]);
  // A rename and a real newcomer in one run: the rename is found by its
  // domain, the newcomer is numbered after every id ever given.
  const mixed = assignSchoolIds([school('Alpha Polytechnic', 'alpha.edu'), school('Epsilon School', 'epsilon.edu'), B, C], first.registry);
  assert.deepEqual(mixed.ids, [1, 4, 2, 3]);
  assert.throws(() => assignSchoolIds([A], { 'US|x|x.edu': 0 }), /bad id/);
});

test('the committed registry is the ids production holds, and the seeds upsert without deleting', () => {
  const registry = JSON.parse(readFileSync(resolve(root, 'db/seed/school-ids.json'), 'utf8'));
  const ids = Object.values(registry);
  assert.ok(ids.length >= 10270);
  assert.ok(ids.every((id) => Number.isInteger(id) && id >= 1));
  // Stored the way the generator writes it, so a regeneration diffs cleanly.
  assert.equal(readFileSync(resolve(root, 'db/seed/school-ids.json'), 'utf8'), serializeSchoolIds(registry));
  // Every school the search offers has its id in the registry, once.
  const directory = JSON.parse(readFileSync(resolve(root, 'public/schools.json'), 'utf8'));
  const known = new Set(ids);
  assert.equal(new Set(directory.map((entry) => entry.id)).size, directory.length);
  assert.ok(directory.every((entry) => known.has(entry.id)));
  // The seeds: same ids as the directory, upserted, nothing deleted.
  for (const [file, table] of [['db/seed/schools.sql', 'schools'], ['db/seed/school-favicons.sql', 'school_favicons']]) {
    const sql = readFileSync(resolve(root, file), 'utf8');
    assert.doesNotMatch(sql, /^\s*DELETE\b/im, `${file} deletes nothing`);
    const inserts = sql.match(new RegExp(`^INSERT INTO ${table} `, 'gm')) ?? [];
    const upserts = sql.match(/^ON CONFLICT\(id\) DO UPDATE SET /gm) ?? [];
    assert.ok(inserts.length > 0);
    assert.equal(upserts.length, inserts.length, `${file}: every statement upserts`);
    const seeded = new Set((sql.match(/^\((\d+),/gm) ?? []).map((row) => Number(row.slice(1, -1))));
    assert.equal(seeded.size, directory.length, `${file} holds one row a school`);
    assert.ok(directory.every((entry) => seeded.has(entry.id)), `${file} holds the directory's ids`);
  }
  assert.equal(schoolKey({ name: 'Université  Côte d’Azur', alphaTwoCode: 'fr', domains: [' Univ-CoteDAzur.fr '] }), 'FR|universite cote d azur|univ-cotedazur.fr');
});
