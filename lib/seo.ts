// Server-side search markup: schema.org JSON-LD (rendered by
// components/JsonLd.tsx) and the metadata the tournament routes share. The
// client-safe vocabulary — titles, descriptions, filter URLs, region labels —
// is lib/seo-shared.ts.
//
// Structured data describes; it never decides. Every value here is one the
// page already shows, from our own structured facts — never provider prose —
// and a fact the data doesn't carry (an entry fee, a venue address) is left
// out rather than guessed. Google's Event rich results need a physical venue
// with its street address, so an in-person tournament gives the address the
// platform stored; online tournaments still get Event markup (with a
// VirtualLocation) for understanding, but should not be expected to earn a
// rich result.

import type { Metadata } from "next";
import { cache } from "react";

import { sourceKey } from "@/components/brand/SourceLogo";
import { SOURCE_LABELS } from "@/components/dashboard/tournaments/tournament-view-shared";
import { isTemplateTournament, isTestTournamentName } from "@/lib/discovery-audience";
import {
  readExternalTournament,
  type ExternalTournamentDetail,
} from "@/lib/external-tournaments";
import { getGameName } from "@/lib/games";
import { isListedLink } from "@/lib/outbound-links";
import {
  DEFAULT_OG_IMAGE,
  SITE_NAME,
  SITE_ORIGIN,
  isRegistrationOpen,
  placeText,
  previewMetadata,
  tournamentCrumbs,
  tournamentDescription,
  tournamentTitle,
  openTournamentTitle,
  tournamentVenue,
  type Crumb,
  type TournamentVenue,
} from "@/lib/seo-shared";
import { countryLabel } from "@/lib/regions-shared";
import { getTournament, type TournamentRow } from "@/lib/tournaments";
import {
  canonicalTournamentPath,
  isDiscordSourced,
  isPublic,
  isTournamentId,
  tournamentIdFromParam,
  tournamentParamFromPath,
} from "@/lib/tournaments-shared";

export type JsonLdObject = Record<string, unknown>;

const ORGANIZATION_ID = "https://fault.foundation/#organization";

/** The Foundation's own profiles — the same set the fault.foundation site
    links. Keep the two in step. */
const ORGANIZATION_PROFILES = [
  "https://x.com/FaultFoundation",
  "https://www.linkedin.com/company/faultfoundation/",
  "https://www.instagram.com/faultfoundation/",
  "https://bsky.app/profile/faultfoundation.bsky.social",
  "https://github.com/FaultFoundation",
];

const absolute = (path: string) => (/^https?:\/\//.test(path) ? path : `${SITE_ORIGIN}${path}`);
const httpUrl = (value: string | null | undefined) =>
  value && /^https?:\/\//i.test(value) ? value : null;

/** The publisher of everything here. Homepage only — one declaration is enough
    for search engines to connect the rest by `@id`. */
export function organizationJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "NGO",
    "@id": ORGANIZATION_ID,
    name: "The Fault Foundation",
    url: "https://fault.foundation/",
    logo: `${SITE_ORIGIN}/wp-content/uploads/2025/10/Blue-white-border-1-scaled.png`,
    slogan: "Gamers Supporting Students",
    sameAs: ORGANIZATION_PROFILES,
  };
}

/** Tells search engines this site's name is "Esports Commons", not the
    hostname or the root layout's "The Fault Foundation" title suffix. */
export function websiteJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: SITE_NAME,
    alternateName: "The Commons",
    url: `${SITE_ORIGIN}/`,
    inLanguage: "en-US",
    publisher: { "@id": ORGANIZATION_ID },
  };
}

/** A trail (lib/seo-shared.ts `tournamentCrumbs`, `listCrumbs`, `pageCrumbs`)
    as a schema.org BreadcrumbList: the same steps the page shows. */
export function breadcrumbJsonLd(items: Crumb[]): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absolute(item.path),
    })),
  };
}

/**
 * The street and postal code inside a venue's stored address, read without
 * guessing. The platform stores the address as one line ("6210 200th St SW,
 * Lynnwood, WA 98036, USA") and the city and state beside it, so the line is
 * cut only where it repeats those exactly: what stands before the part that
 * IS the city is the street, and what follows the state in the next part is
 * the postal code. Where the line does not read that way (the city written
 * another way, "St Paul" for "Saint Paul"; a country that puts the postal
 * code before the city) nothing is cut and `whole` says to give the line as
 * it stands. In December 2026, 252 of 272 upcoming in-person tournaments
 * with an address split as street, city, and 12 had no part that is exactly
 * the city.
 */
export function venueAddressParts(
  line: string,
  city: string,
  state: string | null,
): { street: string | null; postalCode: string | null; whole: boolean } {
  const parts = line.split(",").map((part) => part.trim());
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const at = parts.findLastIndex((part) => same(part, city.trim()));
  if (at < 0) return { street: null, postalCode: null, whole: true };
  const street = parts.slice(0, at).filter(Boolean).join(", ") || null;
  // "WA 98036": the stored state, then the code. A code holds a digit, and
  // none is longer than a dozen characters.
  let postalCode: string | null = null;
  const next = parts[at + 1];
  const region = state?.trim();
  if (region && next && same(next.slice(0, region.length + 1), `${region} `)) {
    const rest = next.slice(region.length).trim();
    if (rest.length <= 12 && /\d/.test(rest)) postalCode = rest;
  }
  return { street, postalCode, whole: false };
}

function eventLocation(venue: TournamentVenue, onlineUrl: string): JsonLdObject {
  if (venue.kind === "online") return { "@type": "VirtualLocation", url: onlineUrl };
  const country = venue.country;
  const address: JsonLdObject = { "@type": "PostalAddress" };
  if (venue.kind === "in-person") {
    // Google's Event guidelines ask for the venue's street address, not just
    // its city. The stored line is given as a street (and postal code) where
    // it can be read exactly. Where it cannot, the whole line stands as the
    // street address: it repeats the city, but it is the venue's address as
    // the platform stores it, and never a guess at which part is which.
    if (venue.address) {
      const { street, postalCode, whole } = venueAddressParts(venue.address, venue.city, venue.state);
      if (whole) address.streetAddress = venue.address;
      else if (street) address.streetAddress = street;
      if (postalCode) address.postalCode = postalCode;
    }
    address.addressLocality = venue.city;
    if (venue.state) address.addressRegion = venue.state;
  }
  // A venue's country comes from a source that writes ISO countries (FACEIT,
  // whose "NA" and "SA" are server regions, is always online), so two letters
  // here are a country code whatever FACEIT uses them for.
  if (country) {
    if (/^[A-Z]{2}$/.test(country)) address.addressCountry = country;
    else if (!address.addressRegion) address.addressRegion = countryLabel(country);
  }
  return {
    "@type": "Place",
    // The venue's own name where the platform has one; else the place.
    name:
      venue.kind === "in-person"
        ? (venue.name ?? placeText(venue.city, venue.state))
        : countryLabel(venue.country),
    address,
  };
}

/**
 * Where to sign up, as a schema.org Offer: Google recommends one on an Event
 * (`offers.url`, "a page providing the ability to buy tickets"), and for a
 * tournament that page is the provider's, where registration happens.
 *
 * Null unless someone could still act on it: its page on the provider is one
 * we link, and the tournament can still be signed up for
 * (`isRegistrationOpen`, lib/seo-shared.ts) or has a stored opening time still
 * ahead.
 *
 * Every field is a stored fact. "InStock" only while the stored closing time
 * is still ahead, "PreOrder" while a stored opening time is; with neither
 * stored the offer is the link and no claim about availability. A price only
 * when the provider states both a fee and its currency: the lowest of its
 * events' fees, which is what the Details panel shows. An unknown fee is
 * never 0, and neither is a LeagueOS fee of 0: `tournamentFacts` leaves it
 * out, so `fee` is null here and no price is given.
 */
function registrationOffer(e: {
  /** The tournament can be signed up for now (`isRegistrationOpen`). */
  open: boolean;
  status: string;
  sourceUrl: string | null;
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
  fee: { min: number; currency: string | null } | null;
  now: number;
}): JsonLdObject | null {
  const closes = e.registrationClosesAt?.getTime() ?? null;
  if (!e.sourceUrl) return null;
  const opens = e.registrationOpensAt?.getTime() ?? null;
  const opensLater =
    e.status === "registration" && opens != null && opens > e.now && (closes == null || closes > e.now);
  if (!e.open && !opensLater) return null;
  const availability = opensLater ? "PreOrder" : closes != null ? "InStock" : null;
  const currency = e.fee?.currency?.trim().toUpperCase() ?? "";
  return {
    "@type": "Offer",
    url: e.sourceUrl,
    ...(availability ? { availability: `https://schema.org/${availability}` } : {}),
    ...(e.fee && /^[A-Z]{3}$/.test(currency) ? { price: e.fee.min, priceCurrency: currency } : {}),
    ...(e.registrationOpensAt ? { validFrom: e.registrationOpensAt.toISOString() } : {}),
  };
}

const ATTENDANCE: Partial<Record<TournamentVenue["kind"], string>> = {
  online: "https://schema.org/OnlineEventAttendanceMode",
  "in-person": "https://schema.org/OfflineEventAttendanceMode",
};

/** One tournament as a schema.org Event; null without a start date, which the
    type requires. */
function eventJsonLd(e: {
  name: string;
  game: string | null;
  url: string;
  description: string;
  startAt: Date | null;
  endAt: Date | null;
  status: string;
  venue: TournamentVenue;
  image: string | null;
  organizer: { name: string; url: string | null } | null;
  /** The tournament on its provider (start.gg, FACEIT…). */
  sourceUrl: string | null;
  /** Where to sign up while registration is open (`registrationOffer`). */
  offer?: JsonLdObject | null;
}): JsonLdObject | null {
  if (!e.startAt) return null;
  const name =
    e.game && !e.name.toLowerCase().includes(e.game.toLowerCase())
      ? `${e.name} – ${e.game}`
      : e.name;
  const mode = ATTENDANCE[e.venue.kind];
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name,
    url: e.url,
    description: e.description,
    startDate: e.startAt.toISOString(),
    ...(e.endAt && e.endAt.getTime() >= e.startAt.getTime()
      ? { endDate: e.endAt.toISOString() }
      : {}),
    eventStatus:
      e.status === "cancelled"
        ? "https://schema.org/EventCancelled"
        : "https://schema.org/EventScheduled",
    ...(mode ? { eventAttendanceMode: mode } : {}),
    location: eventLocation(e.venue, e.sourceUrl ?? e.url),
    // Google flags an Event without an image; one without art of its own gets
    // the default preview, the same picture its link preview uses.
    image: [e.image ?? absolute(DEFAULT_OG_IMAGE.url)],
    ...(e.organizer
      ? {
          organizer: {
            "@type": "Organization",
            name: e.organizer.name,
            ...(e.organizer.url ? { url: e.organizer.url } : {}),
          },
        }
      : {}),
    ...(e.offer ? { offers: e.offer } : {}),
    ...(e.sourceUrl ? { sameAs: e.sourceUrl } : {}),
  };
}

export type TournamentSeo = {
  metadata: Metadata;
  jsonLd: JsonLdObject[];
  /** The page's visible breadcrumb; the BreadcrumbList in `jsonLd` is made
      from this same list. */
  crumbs: Crumb[];
};

/** Discord-sourced tournaments are experimental and series-only; test events
    and templates are dropped from the list. All stay reachable by URL, out of the index.
    So does a history-only tile (`listedOnly`, by decision 2026-12-27): it
    fills out an organizer's page, is not on the list or in the sitemap, and
    nearly always has no description, so indexed it would be thousands of thin
    pages. Its links are still followed. So does one its platform has deleted,
    unless it was played (`offSearch`, owner, 2026-12-30): it outranked the
    tournament that replaced it. Any other cancelled or no-entrant tournament
    on the list is NOT one of these and stays indexed (decision 2026-12-18). */
const NOINDEX: Metadata = { robots: { index: false } };

/** Metadata + JSON-LD for a scraped (start.gg / FACEIT / LeagueOS) tournament,
    canonical at its readable portal page. */
export function externalTournamentSeo(t: ExternalTournamentDetail): TournamentSeo {
  const canonical = canonicalTournamentPath(t.id, t.name, t.game);
  const venue = tournamentVenue({
    source: t.source,
    city: t.city,
    state: t.state,
    country: t.country,
    venueName: t.facts?.venueName,
    venueAddress: t.facts?.venueAddress,
  });
  const platform = SOURCE_LABELS[sourceKey(t.source)] ?? t.source;
  // One rule for "can still be signed up for": this title and description,
  // the Event's registration offer below, and the sitemap's `open` file.
  const now = Date.now();
  const open = isRegistrationOpen(
    {
      status: t.status,
      registrationOpensAt: t.facts?.registrationOpensAt?.getTime() ?? null,
      registrationClosesAt: t.registrationClosesAt?.getTime() ?? null,
      signUps: t.signUps,
    },
    now,
  );
  const title = open
    ? openTournamentTitle(t.name, t.game, venue, t.startAt)
    : tournamentTitle(t.name, t.game);
  const description = tournamentDescription({
    game: t.game,
    startAt: t.startAt,
    venue,
    organizer: t.organizer,
    platform,
    entrants: t.numAttendees,
    registration: open ? { closesAt: t.registrationClosesAt ?? null } : null,
  });
  // Provider CDNs only; anything else falls back to the default preview.
  const banner = t.bannerUrl && /^https:\/\//i.test(t.bannerUrl) ? t.bannerUrl : null;
  const sourceUrl = isListedLink(t.url) ? httpUrl(t.url) : null;
  const event = eventJsonLd({
    name: t.name,
    game: t.game,
    url: absolute(canonical),
    description,
    startAt: t.startAt,
    endAt: t.endAt,
    status: t.status,
    venue,
    image: banner,
    organizer: t.organizer
      ? {
          name: t.organizer,
          // Structured data is the Commons stating a fact to a search engine,
          // so it names an organizer's page only on a listed site
          // (lib/outbound-links.ts); the page itself may still link another
          // site, behind the leaving-the-site warning.
          url: isListedLink(t.organizerUrl) ? httpUrl(t.organizerUrl) : null,
        }
      : null,
    sourceUrl,
    offer: registrationOffer({
      open,
      status: t.status,
      sourceUrl,
      registrationOpensAt: t.facts?.registrationOpensAt ?? null,
      registrationClosesAt: t.registrationClosesAt ?? null,
      fee: t.facts?.fee ?? null,
      now,
    }),
  });
  // The region step is the group the stored country / provider region falls
  // in, read for the source that stored it, or no step at all.
  const crumbs = tournamentCrumbs({
    name: t.name,
    game: t.game,
    region: t.country,
    source: t.source,
    path: canonical,
  });
  return {
    crumbs,
    metadata: {
      title: { absolute: title },
      description,
      alternates: { canonical },
      ...previewMetadata({
        title: t.game && !t.name.toLowerCase().includes(t.game.toLowerCase())
          ? `${t.game} – ${t.name}`
          : t.name,
        description,
        url: canonical,
        image: banner ? { url: banner, alt: t.name } : null,
      }),
      ...(isDiscordSourced(t) || isTestTournamentName(t.name) || isTemplateTournament(t.name, t.numAttendees) || t.listedOnly || t.offSearch ? NOINDEX : {}),
    },
    jsonLd: [...(event ? [event] : []), breadcrumbJsonLd(crumbs)],
  };
}

/** The game registry is a small seeded table; one read per request, shared by
    a page and its metadata. */
export const gameName = cache(async (gameId: string): Promise<string | null> => {
  try {
    return await getGameName(gameId);
  } catch {
    return null;
  }
});

/** Metadata + JSON-LD for one of our own (Challonge-backed) tournaments,
    canonical at its short public bracket `/t/<id>/`. */
export async function internalTournamentSeo(t: TournamentRow): Promise<TournamentSeo> {
  const game = t.gameId ? await gameName(t.gameId) : null;
  const canonical = canonicalTournamentPath(t.id);
  const title = tournamentTitle(t.name, game);
  const venue = tournamentVenue({ source: "commons", city: null, country: null });
  const description = tournamentDescription({
    game,
    startAt: t.startsAt,
    venue,
    organizer: SOURCE_LABELS.commons,
    platform: null,
    entrants: null,
  });
  // The banner is an /api/avatars/… path; metadataBase makes it absolute for
  // the preview, and JSON-LD gets it spelled out.
  const event = eventJsonLd({
    name: t.name,
    game,
    url: absolute(canonical),
    description,
    startAt: t.startsAt,
    endAt: t.endsAt,
    status: t.status,
    venue,
    image: t.bannerUrl ? absolute(t.bannerUrl) : null,
    organizer: { name: SOURCE_LABELS.commons, url: "https://fault.foundation/" },
    sourceUrl: null,
  });
  // Our own tournaments record no place, so their trail has no region step.
  const crumbs = tournamentCrumbs({ name: t.name, game, region: null, path: canonical });
  return {
    crumbs,
    metadata: {
      title: { absolute: title },
      description,
      alternates: { canonical },
      ...previewMetadata({
        title: game && !t.name.toLowerCase().includes(game.toLowerCase())
          ? `${game} – ${t.name}`
          : t.name,
        description,
        url: canonical,
        image: t.bannerUrl ? { url: t.bannerUrl, alt: t.name } : null,
      }),
      ...(isTestTournamentName(t.name) ? NOINDEX : {}),
    },
    jsonLd: [...(event ? [event] : []), breadcrumbJsonLd(crumbs)],
  };
}

/**
 * True when `pathname` is a tournament page (`/tournaments/<id>/`) whose
 * tournament definitely does not exist: the address of one the provider
 * deleted, or one that was never there. The portal layout turns that into a
 * 404 status for crawlers (app/(dashboard)/layout.tsx says why it has to be
 * the layout, and why only crawlers).
 *
 * "Definitely" is the whole contract. A 404 tells a search engine to drop the
 * page, so only the database answering "no such row" counts: an unbound or
 * failing cen-sql (`readExternalTournament` → "unavailable") and a failed
 * website-sql read both return false, and the page renders whatever it would
 * have. A draft internal tournament counts as missing, as it does on the page.
 *
 * Costs a crawler's request nothing extra: these are the page's own
 * React-`cache`d reads, keyed through the same `tournamentIdFromParam`.
 */
export async function tournamentPageIsMissing(
  pathname: string | null | undefined,
): Promise<boolean> {
  const param = tournamentParamFromPath(pathname);
  if (!param) return false;
  const id = tournamentIdFromParam(param);
  try {
    if (!isTournamentId(id)) return (await readExternalTournament(id)) === "missing";
    const tournament = await getTournament(id);
    return !tournament || !isPublic(tournament.status);
  } catch (error) {
    console.error("tournamentPageIsMissing failed:", error);
    return false;
  }
}
