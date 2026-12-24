// Permanent school ids.
//
// The school directory (website-sql `schools`, cen-sql `school_favicons`) is
// regenerated from an upstream dataset that reorders, renames and corrects its
// records. An id made from a record's position changes whenever it does, and
// ids are stored: `colleges.school_id` points at a school, and cen-sql links
// entrants to one. So an id is given out once and kept.
//
// The registry (db/seed/school-ids.json) maps every key a school has ever had
// to its id. A key is `<country code>|<normalized name>|<primary domain>`.
// `assignSchoolIds` finds each generated school's id:
//   1. by its key, exactly;
//   2. else by its primary domain, when exactly one registered school that
//      this run has not placed has that domain (the dataset renamed it);
//   3. else by its country and name, on the same condition (its domain
//      changed);
//   4. else it is new and takes the next number.
// A school found by 2 or 3 gains its new key, and its old key stays, so the
// registry only grows and an id is never given to another school. A school
// that leaves the dataset keeps its entry: if it returns, it returns under
// its id.
//
// Pure, so scripts/school-ids.test.mjs can run it.

/** The name form two spellings of one school share. Must stay the same as
    gen-schools-seed.mjs's own (it is exported from here for that reason). */
export const normalizeSchoolName = (value) =>
  String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const primaryDomain = (domains) =>
  String((domains ?? []).find((domain) => typeof domain === "string" && domain.trim()) ?? "")
    .trim()
    .toLowerCase();

/** `<country code>|<normalized name>|<primary domain>`. */
export function schoolKey(school) {
  return [
    String(school.alphaTwoCode ?? "").trim().toUpperCase(),
    normalizeSchoolName(school.name),
    primaryDomain(school.domains),
  ].join("|");
}

/**
 * Give every school its id. `registry` is `{ key: id }` as stored; it is not
 * changed. Returns the ids in the schools' order and the registry to store.
 */
export function assignSchoolIds(schools, registry) {
  const next = { ...registry };
  const ids = new Array(schools.length).fill(null);
  const placed = new Set();
  let max = 0;
  for (const id of Object.values(registry)) {
    if (!Number.isInteger(id) || id < 1) throw new Error(`School id registry holds a bad id: ${id}`);
    if (id > max) max = id;
  }

  // 1. The key, exactly. Two generated schools can share a key (the dataset
  //    lists a school twice): the first keeps the id, the other is new.
  schools.forEach((school, index) => {
    const id = registry[schoolKey(school)];
    if (id == null || placed.has(id)) return;
    ids[index] = id;
    placed.add(id);
  });

  // 2 and 3. A registered school this run has not placed, found again by one
  // half of its key. Only when that half names exactly one such school.
  const unplaced = (part) => {
    const byPart = new Map();
    for (const [key, id] of Object.entries(registry)) {
      if (placed.has(id)) continue;
      const [country, name, domain] = key.split("|");
      const value = part === "domain" ? domain : `${country}|${name}`;
      if (!value || value === "|") continue;
      const found = byPart.get(value) ?? new Set();
      found.add(id);
      byPart.set(value, found);
    }
    return byPart;
  };
  for (const part of ["domain", "name"]) {
    const byPart = unplaced(part);
    schools.forEach((school, index) => {
      if (ids[index] != null) return;
      const [country, name, domain] = schoolKey(school).split("|");
      const candidates = byPart.get(part === "domain" ? domain : `${country}|${name}`);
      if (!candidates || candidates.size !== 1) return;
      const [id] = candidates;
      if (placed.has(id)) return;
      ids[index] = id;
      placed.add(id);
    });
  }

  // 4. New: the next number, never one that was ever given out.
  schools.forEach((school, index) => {
    if (ids[index] == null) {
      max += 1;
      ids[index] = max;
      placed.add(max);
    }
    next[schoolKey(school)] ??= ids[index];
  });

  // A key that already belonged to another school keeps its first owner (the
  // duplicate case in 1), so every id above is still unique.
  if (new Set(ids).size !== ids.length) throw new Error("Two schools were given the same id.");
  return { ids, registry: next };
}

/** The registry as stored: one key a line, by id then key, so a diff shows
    exactly the schools that were added or found again. */
export function serializeSchoolIds(registry) {
  const entries = Object.entries(registry).sort(([a, x], [b, y]) => x - y || a.localeCompare(b));
  return `{\n${entries.map(([key, id]) => `${JSON.stringify(key)}: ${id}`).join(",\n")}\n}\n`;
}
