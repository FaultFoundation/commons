// Regions: what a tournament's stored `country` means, and the six region
// groups the public tournament list is organized by (North America, Europe…).
// Pure and import-free (the `*-shared.ts` rule): the discovery filter, the SEO
// vocabulary, the client list and the sitemap all read places through here, so
// a tournament is in the same region wherever it is counted, filtered, titled
// or linked.
//
// The projection's `country` column mixes two vocabularies. start.gg writes the
// venue's ISO country code (US, CA, FR…); FACEIT writes its own server regions
// (EU, NA, SA, SEA, GLOBAL…). Until December 2026 each stored value was its own
// "region", so /tournaments/?region=na, titled North America, listed FACEIT's
// 171 tournaments and none of the 3,000 start.gg places in the United States,
// Canada and Mexico. A region group fixes that: it is a fixed list of countries
// plus the FACEIT regions that mean the same place.
//
// Nothing here is inferred. A tournament is in a group because of the value its
// provider stored, read through the tables below, and never because of its
// name, organizer or language. A value with no entry belongs to no group.

/** The groups, in the order they are listed wherever order is ours to choose.
    `name` stands alone (a breadcrumb step, a link, a filter option); `phrase`
    sits inside a sentence ("tournaments in the Middle East and Africa"). */
export const REGION_GROUPS = [
  { slug: "north-america", name: "North America", phrase: "North America" },
  { slug: "europe", name: "Europe", phrase: "Europe" },
  { slug: "south-america", name: "South America", phrase: "South America" },
  { slug: "asia", name: "Asia", phrase: "Asia" },
  { slug: "oceania", name: "Oceania", phrase: "Oceania" },
  {
    slug: "middle-east-and-africa",
    name: "Middle East and Africa",
    phrase: "the Middle East and Africa",
  },
] as const;

export type RegionGroupSlug = (typeof REGION_GROUPS)[number]["slug"];

/**
 * Which group each ISO 3166-1 country belongs to. The split is the United
 * Nations geoscheme's continents, with the choices a tournament list needs
 * made once, here:
 *
 * - North America is Northern America, Central America and the Caribbean.
 * - The Middle East and Africa is Africa plus the Arab states, Israel and Iran.
 * - Cyprus, Turkey, Armenia, Azerbaijan and Georgia are under Europe, the
 *   region their players compete in on every platform listed here; Russia is
 *   under Europe as the geoscheme has it.
 *
 * NA, SA and ME are in here as Namibia, Saudi Arabia and Montenegro. The same
 * three letters are FACEIT regions, which is why `readRegion` asks for the
 * source before it reads them.
 */
const GROUP_COUNTRIES: Record<RegionGroupSlug, string> = {
  "north-america":
    "US CA MX GL BM PM BZ CR SV GT HN NI PA AG AI AW BB BL BQ BS CU CW DM DO GD GP HT JM KN KY LC MF MQ MS PR SX TC TT VC VG VI",
  europe:
    "AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK",
  "south-america": "AR BO BR CL CO EC FK GF GY PE PY SR UY VE",
  asia: "AF BD BN BT CN HK ID IN JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN",
  oceania:
    "AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS",
  "middle-east-and-africa":
    "AE BH EG IL IQ IR JO KW LB OM PS QA SA SY YE AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW",
};

const COUNTRY_GROUP = new Map<string, RegionGroupSlug>(
  (Object.entries(GROUP_COUNTRIES) as [RegionGroupSlug, string][]).flatMap(
    ([slug, codes]) => codes.split(" ").map((code) => [code, slug] as const),
  ),
);

/**
 * FACEIT's server regions. `phrase` is the label, written to sit inside a
 * sentence. `group` is the region group it falls in; `whole` marks a region
 * that IS that group (NA is North America), which then has no page or filter
 * option of its own beneath it. A region with no `group` spans several
 * (EMEA, LATAM, APAC) or is no place at all (GLOBAL): it stays its own filter
 * and its own page, in no group.
 */
const PROVIDER_REGIONS: Record<
  string,
  { phrase: string; group?: RegionGroupSlug; whole?: boolean }
> = {
  NA: { phrase: "North America", group: "north-america", whole: true },
  SA: { phrase: "South America", group: "south-america", whole: true },
  EU: { phrase: "Europe", group: "europe", whole: true },
  OCE: { phrase: "Oceania", group: "oceania", whole: true },
  OCEANIA: { phrase: "Oceania", group: "oceania", whole: true },
  EUW: { phrase: "Western Europe", group: "europe" },
  EUNE: { phrase: "Nordic and Eastern Europe", group: "europe" },
  SEA: { phrase: "Southeast Asia", group: "asia" },
  ME: { phrase: "the Middle East", group: "middle-east-and-africa" },
  EMEA: { phrase: "Europe, the Middle East and Africa" },
  LATAM: { phrase: "Latin America" },
  APAC: { phrase: "Asia-Pacific" },
  GLOBAL: { phrase: "Global" },
};

const GROUP_BY_SLUG = new Map<string, (typeof REGION_GROUPS)[number]>(
  REGION_GROUPS.map((group) => [group.slug, group]),
);

/** True for a region group's key ("north-america"), which is also its slug. */
export function isRegionGroup(key: string | null | undefined): key is RegionGroupSlug {
  return typeof key === "string" && GROUP_BY_SLUG.has(key);
}

const isIsoShape = (upper: string) => /^[A-Z]{2}$/.test(upper);

/** FACEIT is the one source that writes server regions; every other source
    writes ISO countries (or nothing). */
const writesProviderRegions = (source: string | null | undefined) => source === "faceit";

/**
 * Whether a stored value is read as a FACEIT region. Only NA, SA and ME need
 * the source to answer: they are countries too, so they are FACEIT's only
 * when FACEIT wrote them. Every other region code (EU, OCE, GLOBAL…) is no
 * country's and reads the same from any source.
 */
function readsAsProviderRegion(upper: string, source: string | null | undefined): boolean {
  return upper in PROVIDER_REGIONS && (!COUNTRY_GROUP.has(upper) || writesProviderRegions(source));
}

export type RegionReading = {
  /** The region group the tournament is in, or null: no place stored, a value
      nothing here knows, or a region that spans groups. */
  group: RegionGroupSlug | null;
  /**
   * The narrower place as a filter key (the stored value, as stored): a
   * country, or a FACEIT region inside a group or outside all of them. Null
   * when the stored value IS the group, and for NA / SA / ME from a source
   * that writes countries: there those letters are Namibia, Saudi Arabia and
   * Montenegro, but as a filter key they already mean FACEIT's regions, so
   * such a tournament is placed in its group and has no country key.
   */
  code: string | null;
};

const NO_REGION: RegionReading = { group: null, code: null };

/** What one tournament's stored `country` says about where it is. */
export function readRegion(
  country: string | null | undefined,
  source?: string | null,
): RegionReading {
  const stored = country?.trim();
  if (!stored) return NO_REGION;
  const upper = stored.toUpperCase();
  if (readsAsProviderRegion(upper, source)) {
    const region = PROVIDER_REGIONS[upper];
    return { group: region.group ?? null, code: region.whole ? null : stored };
  }
  // A country: in its group, under its own key unless the letters are taken
  // (above). Anything else is a value nothing here knows: its own key, no group.
  const group = COUNTRY_GROUP.get(upper) ?? null;
  return { group, code: upper in PROVIDER_REGIONS ? null : stored };
}

/**
 * The Region filter's keys for one tournament: its group and its narrower
 * place. A tournament matches the filter when any selected key is one of
 * these, and it is counted under each (lib/discovery-shared.ts).
 */
export function regionKeys(t: {
  country?: string | null;
  source?: string | null;
  name?: string | null;
}): string[] {
  const { group, code } = readRegion(t.country, t.source);
  if (group || code) return group && code ? [group, code] : group ? [group] : [code as string];
  // No stored place: the region the organizer wrote in the title (owner,
  // 2026-12-22). A stored place always wins; see `titleRegion`.
  const key = titleRegionKey(t.name);
  return key ? [key] : [];
}

/**
 * The group a filter KEY sits beneath: a country's or a FACEIT sub-region's.
 * Null for a group itself and for a key in no group. Keys never carry the
 * NA / SA / ME ambiguity (`readRegion` gives those no country key), so no
 * source is needed here.
 */
export function regionGroupOfKey(key: string): RegionGroupSlug | null {
  if (isRegionGroup(key)) return null;
  const upper = key.toUpperCase();
  const provider = PROVIDER_REGIONS[upper];
  if (provider) return provider.whole ? null : (provider.group ?? null);
  return COUNTRY_GROUP.get(upper) ?? null;
}

/**
 * A key as it should be stored and linked: a FACEIT region that is a whole
 * group becomes the group ("NA" → "north-america"), so an address or a
 * remembered filter from before the groups existed lands on the group's page.
 * Anything else is returned as given.
 */
export function canonicalRegionKey(key: string): string {
  const provider = PROVIDER_REGIONS[key.toUpperCase()];
  return provider?.whole && provider.group ? provider.group : key;
}

let countryNames: Intl.DisplayNames | null | undefined;

/** An ISO country's English name, or null when the runtime knows none. */
function isoCountryName(upper: string): string | null {
  if (!isIsoShape(upper)) return null;
  if (countryNames === undefined) {
    try {
      countryNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      countryNames = null;
    }
  }
  try {
    const name = countryNames?.of(upper);
    return name && name !== upper ? name : null;
  } catch {
    // Not a code the runtime knows.
    return null;
  }
}

/** A region KEY inside a sentence: "the Middle East and Africa", "United
    States", "Europe". Anything unknown stays as written. A key's letters are
    read as FACEIT's wherever the two vocabularies collide (NA, SA, ME),
    because a country with those letters never becomes a key (`readRegion`). */
export function regionLabel(key: string): string {
  const group = GROUP_BY_SLUG.get(key);
  if (group) return group.phrase;
  const upper = key.toUpperCase();
  return PROVIDER_REGIONS[upper]?.phrase ?? isoCountryName(upper) ?? key;
}

/** A country code from a source that writes countries (a venue's address):
    "SA" is Saudi Arabia here, whatever FACEIT uses the letters for. */
export function countryLabel(code: string): string {
  return isoCountryName(code.toUpperCase()) ?? regionLabel(code);
}

/** One tournament's stored `country`, named for the source that wrote it. */
export function storedRegionLabel(
  country: string,
  source: string | null | undefined,
): string {
  return readsAsProviderRegion(country.trim().toUpperCase(), source)
    ? regionLabel(country)
    : countryLabel(country);
}

/** A region standing alone: a breadcrumb step, a link, a filter option. */
export function regionName(key: string): string {
  const group = GROUP_BY_SLUG.get(key);
  if (group) return group.name;
  const label = regionLabel(key);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** True for a two-letter ISO country (not a FACEIT server region), the only
    kind that belongs in a postal address. */
export function isCountryCode(code: string): boolean {
  return /^[A-Z]{2}$/.test(code) && !(code in PROVIDER_REGIONS);
}

/** GLOBAL means "anywhere": a filter worth offering, not a place anyone
    searches for, so its page is never indexed and it is never a breadcrumb
    step of a tournament. */
export function isPlace(key: string): boolean {
  return key.toUpperCase() !== "GLOBAL";
}

/** A key in an address: a group's slug as it is, a code in lower case. */
export function regionSlug(key: string): string {
  return key.toLowerCase();
}

/**
 * The region a tournament's TITLE names, for a tournament whose platform
 * stores no place: an online event's regional edition ("Club Championship -
 * Asia-Pacific Club League Open"). Returns the region as a display name, or
 * null.
 *
 * Kept apart from `readRegion` on purpose: that is what the platform STORED,
 * this is the organizer's wording, and it is used only where `country` is
 * empty. It feeds a league's region count and names, and (owner, 2026-12-22)
 * the Region filter and its pages through `regionKeys`. A tournament's own
 * breadcrumb and Location line still show only a stored place. Whole phrases and
 * capital-letter codes only, longest first, so "North Africa" inside "Middle
 * East & North Africa" is not read as a second region.
 */
const TITLE_REGIONS: readonly { phrase: RegExp; code: string | null; name: string; key: string }[] = [
  { phrase: /middle east (?:&|and) north africa/i, code: "MENA", name: "Middle East & North Africa", key: "middle-east-and-africa" },
  { phrase: /sub-saharan africa/i, code: "SSA", name: "Sub-Saharan Africa", key: "middle-east-and-africa" },
  { phrase: /asia[- ]pacific/i, code: "APAC", name: "Asia-Pacific", key: "APAC" },
  { phrase: /north america/i, code: "NA", name: "North America", key: "north-america" },
  { phrase: /south america/i, code: "SAM", name: "South America", key: "south-america" },
  { phrase: /latin america/i, code: "LATAM", name: "Latin America", key: "LATAM" },
  { phrase: /(?!)/, code: "EMEA", name: "EMEA", key: "EMEA" },
  { phrase: /\beurope\b/i, code: "EU", name: "Europe", key: "europe" },
  { phrase: /\boceania\b/i, code: "OCE", name: "Oceania", key: "oceania" },
  { phrase: /\bmiddle east\b/i, code: null, name: "Middle East", key: "middle-east-and-africa" },
  { phrase: /\bafrica\b/i, code: null, name: "Africa", key: "middle-east-and-africa" },
  { phrase: /\basia\b/i, code: null, name: "Asia", key: "asia" },
];

function titleRegionEntry(name: string | null | undefined) {
  if (!name) return null;
  for (const entry of TITLE_REGIONS) {
    if (entry.phrase.test(name)) return entry;
    // A code counts only as written, in capitals and standing alone.
    if (entry.code && new RegExp(`(?<![A-Za-z0-9])${entry.code}(?![A-Za-z0-9])`).test(name)) return entry;
  }
  return null;
}

export function titleRegion(name: string | null | undefined): string | null {
  return titleRegionEntry(name)?.name ?? null;
}

/** The Region filter's key for a title-named region: its region group, or
    the spanning region (APAC, EMEA, LATAM) the filter already lists. */
export function titleRegionKey(name: string | null | undefined): string | null {
  return titleRegionEntry(name)?.key ?? null;
}

/** The regions a set of tournaments spans, as display names: the stored place
    where the platform gives one (its region group, as the filter groups it),
    else the region the title names. `fromTitles` says whether any came from
    a title, so a page can tell the two apart. */
export function regionsOf(
  tournaments: readonly { name: string; country?: string | null; source?: string | null }[],
): { names: string[]; fromTitles: boolean } {
  const names = new Set<string>();
  let fromTitles = false;
  for (const t of tournaments) {
    const { group, code } = readRegion(t.country, t.source);
    const stored = group ?? code;
    if (stored) {
      names.add(regionLabel(stored));
      continue;
    }
    const read = titleRegion(t.name);
    if (read) {
      names.add(read);
      fromTitles = true;
    }
  }
  return { names: [...names].sort(), fromTitles };
}
