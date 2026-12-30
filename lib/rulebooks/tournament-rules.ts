import type { RuleLink, RuleSection } from "@/lib/external-tournaments";
import { outboundLink } from "@/lib/outbound-links";
import { faceitRulebookId, rulebookAddress } from "@/lib/rulebooks/address";
import type { SavedRulebook } from "@/lib/rulebooks/store";
import { ruleLinksFromAbout } from "@/lib/rules-links";

// Which rules documents a tournament links to, and its Rules tab once their
// saved text is put in. Pure: the page and the check route both ask the same
// function, so the documents checked are the documents shown.

export type RuleDocument = { id: string; url: string; label: string };

/** Documents read for one tournament. The most seen on one page is five. */
export const MAX_DOCUMENTS = 8;

/** The address of a rules field that holds nothing else: the bare address, or
    one link ("[Fall Rulebook](https://…)", as LeagueOS rulebooks are often
    written). Null for a field with rules in it. */
function onlyAddress(text: string): string | null {
  const field = text.trim();
  if (/^https?:\/\/\S+$/.test(field)) return field;
  return /^\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)$/.exec(field)?.[1] ?? null;
}

/** A document's heading: the words of its link, or the file's own name when
    those only point at it ("Full ruleset is available HERE.") or when several
    links on the page say the same. */
function headingOf(label: string, shared: boolean, name: string | null): string {
  const points = /\b(?:here|aqu[ií]|ici|hier)\W*$/i.test(label);
  if (!shared && !points) return label;
  return name?.replace(/_+/g, " ").trim() || (points ? "Rules" : label);
}

/**
 * The documents behind a tournament's rules, each once, in the order the tab
 * shows them:
 * - a rules field that is only an address;
 * - FACEIT's own rules document for the championship;
 * - the rules links of the tournament's own page (`links`);
 * - the links inside its rules text that name rules, by the same words.
 */
export function ruleDocuments(
  platform: readonly RuleSection[],
  links: readonly RuleLink[],
  faceit: { rulesId: unknown; url: string | null } | null,
): RuleDocument[] {
  const out = new Map<string, RuleDocument>();
  const add = (url: string, label: string) => {
    const allowed = outboundLink(url);
    const address = allowed && rulebookAddress(allowed);
    if (address && !out.has(address.id)) out.set(address.id, { id: address.id, url: allowed, label });
  };
  for (const section of platform) {
    const url = onlyAddress(section.text);
    if (url) add(url, section.title ?? "Rules");
  }
  const own = faceit?.url ? faceitRulebookId(faceit.rulesId) : null;
  if (own) out.set(own, { id: own, url: faceit!.url!, label: "Rules" });
  for (const link of links) add(link.url, link.label);
  const written = platform.filter((section) => !onlyAddress(section.text) && !section.parts);
  const inText = ruleLinksFromAbout(
    written.map((section) => ({ title: null, columns: [[{ type: "md" as const, content: section.text }]] })),
    null,
  );
  for (const link of inText.links) add(link.url, link.label);
  return [...out.values()].slice(0, MAX_DOCUMENTS);
}

/**
 * The Rules tab's sections and link cards with each document's saved text in
 * place: a rules field that is only an address becomes the text at that
 * address, and a linked document gets a section of its own instead of its
 * card. A document with no saved text stays the link it was.
 */
export function withSavedRules(
  platform: readonly RuleSection[],
  page: { sections: readonly RuleSection[]; links: readonly RuleLink[] },
  documents: readonly RuleDocument[],
  saved: ReadonlyMap<string, SavedRulebook>,
): { rules: RuleSection[]; links: RuleLink[] } {
  const seen = new Set(platform.map((section) => section.text.trim()));
  const placed = new Set<string>();
  /** The section for a document's text, or null where there is none to show
      or the same text is on the tab already. */
  const sectionFor = (document: RuleDocument, as: Pick<RuleSection, "kind" | "title">): RuleSection | null => {
    const row = saved.get(document.id);
    const text = row?.text?.trim();
    if (!row || !text) return null;
    placed.add(document.id);
    if (seen.has(text)) return null;
    seen.add(text);
    return {
      ...as,
      text,
      document: { url: document.url, pictures: row.pictures, lastMatched: row.failing ? row.readAt : null },
    };
  };
  const idOf = (url: string) => rulebookAddress(url)?.id;

  const rules = platform.flatMap((section): RuleSection[] => {
    const url = onlyAddress(section.text);
    if (!url) return [section];
    const document = documents.find((candidate) => candidate.id === idOf(url));
    if (!document || !saved.get(document.id)?.text) return [section];
    const shown = sectionFor(document, { kind: section.kind, title: section.title });
    return shown ? [shown] : [];
  });
  const names = documents.map((document) => document.label.toLowerCase());
  for (const document of documents) {
    if (placed.has(document.id)) continue;
    const shared = names.filter((name) => name === document.label.toLowerCase()).length > 1;
    const title = headingOf(document.label, shared, saved.get(document.id)?.title ?? null);
    const section = sectionFor(document, document.id.startsWith("faceit:") ? { kind: "tournament", title: null } : { kind: "document", title });
    if (section) rules.push(section);
  }
  return {
    rules: [...rules, ...page.sections],
    links: page.links.filter((link) => !placed.has(idOf(link.url) ?? "")),
  };
}
