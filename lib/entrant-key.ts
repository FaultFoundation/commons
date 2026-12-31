import type { ExternalTournamentMatch } from "@/lib/external-tournaments";

/** Collector keys already include the event. Never attach a name-only
 * appearance to a known entrant by guessing. Keep the namespaces disjoint. */
export function entrantKey(name: string | null, id?: string | null): string | null {
  const label = name?.trim();
  if (!label || /^(bye|tbd)$/i.test(label)) return null;
  // Uppercase prefix cannot collide with a lowercased legacy label.
  return id ? "ID:" + id : label.toLowerCase();
}

export function matchKeys(m: ExternalTournamentMatch): [string | null, string | null] {
  return [entrantKey(m.entrant1Name, m.entrant1Id), entrantKey(m.entrant2Name, m.entrant2Id)];
}
