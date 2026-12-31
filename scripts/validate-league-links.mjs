import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Independent, adjudicated review of sampled links. Keep each stratum separate
// because equal-size samples do not represent the provider's population mix.
export function evaluate(rows) {
  const seen = new Set(), groups = new Map();
  for (const row of rows) {
    const {source, source_tournament_id, league_id, flag, basis, verdict} = row;
    if (![source,source_tournament_id,league_id].every(id =>
      (typeof id === "string" && id.trim()) || Number.isSafeInteger(id)) ||
      !["declared","inferred"].includes(basis) ||
      !["confirmed","corroborated","probable","possible"].includes(flag) ||
      !["correct","incorrect","uncertain"].includes(verdict)) throw Error("Invalid review row");
    const key = JSON.stringify([source,String(source_tournament_id),String(league_id)]);
    if (seen.has(key)) throw Error("Duplicate review");
    seen.add(key);
    const stratum = JSON.stringify([source,flag,basis]);
    const g = groups.get(stratum) ?? {source,flag,basis,correct:0,incorrect:0,uncertain:0};
    g[verdict]++;
    groups.set(stratum,g);
  }
  return Array.from(groups.values(), g => {
    const n = g.correct + g.incorrect;
    if (!n) return {...g, correctFraction:null, wilson95:null};
    const z = 1.959964, p = g.correct/n;
    const center = (g.correct + z*z/2)/(n+z*z);
    const d = z*Math.sqrt(n*p*(1-p)+z*z/4)/(n+z*z);
    return {...g, correctFraction:p, wilson95:[Math.max(0,center-d),Math.min(1,center+d)]};
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (!Array.isArray(rows) || !rows.length) throw Error("Expected a nonempty JSON review array");
  console.log(JSON.stringify(evaluate(rows),null,2));
}
