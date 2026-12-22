// Google Analytics: what is measured, and where. Client-safe and pure, no
// server-only imports and no browser globals at module scope:
// lib/analytics-client.ts (the only place the Google tag is loaded and the only
// sender) is its consumer, and scripts/analytics.test.mjs runs every rule here.
//
// The rule is an ALLOWLIST of public pages. Member pages are never sent, and
// neither are /join/<token>/, /consent/<token>/ or /f/<id>/: on those the URL
// itself is a credential or a private link. Fragments are never sent, and of
// the query string only the campaign tags (`utm_source`, `utm_medium`,
// `utm_campaign`, `utm_content`) are, each reduced to a short lowercase slug
// (`campaignFromSearch`): `?next=` can carry one of those private paths, and
// a tag's value is whatever the person who built the link typed.
//
// Everything an EVENT carries is built here too (`eventParams`,
// `outboundLink`), because nothing pins event parameters the way the page
// fields are pinned: a parameter is only as clean as what is put in it.

import { isPublicPortalPath } from "@/lib/public-paths";

/** The Google tag loader. */
export const GA_SCRIPT_SRC = "https://www.googletagmanager.com/gtag/js";

/**
 * The measurement ID of the Commons' own web data stream. The Foundation has
 * one GA4 property with two streams: this one, and the marketing site's
 * (`G-Z2WXL1G9FP`). Which is which was confirmed by the owner in December
 * 2026, after this code had them the other way round. Loaded by this ID the
 * Google tag delivers to this stream alone. Public by design — it ships in
 * every page that loads the tag. Set to "" to turn analytics off entirely.
 *
 * This stream has been seen to send an automatic page view as the tag loads
 * even with `send_page_view: false` on the page, so nothing relies on that
 * setting: the off switch (lib/analytics-client.ts) is what keeps anything but
 * our own events from leaving.
 */
export const GA_MEASUREMENT_ID = "G-30LNQEGVTY";

/**
 * Data streams that must receive nothing from the Commons, their off switch
 * (`window['ga-disable-<ID>']`) held on for good: the marketing site's.
 *
 * The marketing site's Google tag (`GT-TNSMBN4N`, the one the old WordPress
 * Site Kit snippet loaded here too) delivers to BOTH streams. While the
 * Commons loaded the tag by the marketing stream's ID, each Commons page view
 * reached the property twice: ours in the marketing stream, and in the
 * Commons' own stream the page view the tag sends by itself, with the real
 * URL in the address bar, because it ignores the page's configuration. Loaded
 * by `GA_MEASUREMENT_ID` the tag has one destination today (checked against
 * the live tag, December 2026). A tag's destinations are set in Google's
 * admin, not here, so this list is the guard against the marketing stream
 * being added back.
 */
export const GA_BLOCKED_DESTINATION_IDS: readonly string[] = ["G-Z2WXL1G9FP"];

/** Only the production host is measured — never localhost, previews or
    workers.dev. */
export const ANALYTICS_HOSTNAME = "commons.fault.foundation";
export const ANALYTICS_ORIGIN = `https://${ANALYTICS_HOSTNAME}`;

/** Cross-domain measurement with the marketing site, carried over from the
    Site Kit snippet so a visit that crosses between the two stays one session
    (both streams belong to one property, and the marketing site's tag reports
    to the Commons' stream as well). */
export const GA_LINKER_DOMAINS = ["fault.foundation"];

/** The bare path with its trailing slash, no query or fragment. */
function barePath(pathname: string): string {
  const path = pathname.split(/[?#]/, 1)[0] ?? "";
  return path.endsWith("/") ? path : `${path}/`;
}

/**
 * Whether a page may be measured: the landing page, sign-in, sign-up, the public
 * `/t/<id>/` brackets and the public portal pages (lib/public-paths.ts: the
 * tournament pages and the Weekly Roundup) — nothing else. Accepts the path with or without a trailing slash (paths with a
 * dot skip middleware's slash redirect).
 */
export function isTrackedPath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) return false;
  const path = barePath(pathname);
  return (
    path === "/" ||
    path === "/login/" ||
    path === "/signup/" ||
    (path.startsWith("/t/") && path.length > "/t/".length) ||
    isPublicPortalPath(path)
  );
}

/** The bare path to report for a tracked page, or null when it must not be sent. */
export function analyticsPath(pathname: string | null | undefined): string | null {
  return isTrackedPath(pathname) ? barePath(pathname as string) : null;
}

/**
 * The page title reported for a tracked path — a fixed label per kind of page,
 * never `document.title`. On a client-side navigation the new page's title can
 * land after the pathname changes, so `document.title` may still be the previous
 * (member) page's; the specific tournament is already in the reported path.
 */
export function analyticsPageTitle(path: string): string {
  if (path === "/") return "Home";
  if (path === "/login/") return "Sign in";
  if (path === "/signup/") return "Sign up";
  if (path.startsWith("/t/")) return "Bracket";
  if (path === "/weekly/") return "Weekly Roundup";
  if (path === "/schedule/") return "Schedule";
  if (path === "/tournaments/") return "Tournaments";
  if (path.startsWith("/tournaments/discovery/")) return "Series";
  return "Tournament";
}

// ---------------------------------------------------------------------------
// Campaign tags
//
// A link we post is tagged so Google can say where its clicks came from:
//   /weekly/?utm_source=discord&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50
// Google reads campaign tags only out of the page URL it is SENT, and that URL
// is ours to build (`pageLocation`), so the tags go back onto it — these four
// keys only, and only as slugs.
// ---------------------------------------------------------------------------

export type Campaign = {
  source: string;
  medium: string | null;
  campaign: string | null;
  content: string | null;
};

/** A tag's value: a short lowercase slug. Anything else is dropped, so free
    text from an address bar never reaches Google. Lowercasing is also what
    makes a mixed-case token (an invite link's, say) useless if someone pastes
    one into a tag. */
const CAMPAIGN_VALUE = /^[a-z0-9][a-z0-9._-]{0,49}$/;

function campaignValue(raw: string | null): string | null {
  if (raw == null) return null;
  const value = raw.trim().toLowerCase();
  return CAMPAIGN_VALUE.test(value) ? value : null;
}

/**
 * The campaign a URL's query names, or null. A campaign needs a source:
 * Google has nothing to file a medium or a campaign name under without one,
 * so a link with no usable `utm_source` is treated as untagged.
 */
export function campaignFromSearch(search: string | null | undefined): Campaign | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const source = campaignValue(params.get("utm_source"));
  if (!source) return null;
  return {
    source,
    medium: campaignValue(params.get("utm_medium")),
    campaign: campaignValue(params.get("utm_campaign")),
    content: campaignValue(params.get("utm_content")),
  };
}

/** The validated tags as a query string, in a fixed order. Slugs need no
    escaping. */
function campaignQuery(campaign: Campaign): string {
  const parts = [`utm_source=${campaign.source}`];
  if (campaign.medium) parts.push(`utm_medium=${campaign.medium}`);
  if (campaign.campaign) parts.push(`utm_campaign=${campaign.campaign}`);
  if (campaign.content) parts.push(`utm_content=${campaign.content}`);
  return parts.join("&");
}

/**
 * The page URL reported for a tracked path: the production origin and the bare
 * path, plus the validated campaign tags on the one page view that lands a
 * tagged link. Never built from `window.location.href`.
 */
export function pageLocation(path: string, campaign: Campaign | null = null): string {
  return `${ANALYTICS_ORIGIN}${path}${campaign ? `?${campaignQuery(campaign)}` : ""}`;
}

/**
 * A query string with every `utm_*` parameter removed (`""` when nothing is
 * left), or null when it holds none. The other parameters are kept byte for
 * byte. Used to take the tags out of the address bar once they are read, so a
 * visitor who copies the URL from the bar doesn't pass our Discord tag on to
 * wherever they paste it.
 */
export function stripCampaignParams(search: string): string | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (!raw) return null;
  const parts = raw.split("&");
  const kept = parts.filter((part) => {
    let key = part.split("=", 1)[0] ?? "";
    try {
      key = decodeURIComponent(key.replace(/\+/g, " "));
    } catch {
      /* malformed escape: compare it as written */
    }
    return !key.toLowerCase().startsWith("utm_");
  });
  if (kept.length === parts.length) return null;
  return kept.length > 0 ? `?${kept.join("&")}` : "";
}

// ---------------------------------------------------------------------------
// Where a visit came from
//
// Google's own session source answers this for most visits, but not the three
// questions asked of it here. A Discord click carries no referrer (so only the
// tag says "Discord"), Google files a tagged Discord link under "Organic
// Social" with every other network, and a hop from the marketing site
// continues the same session rather than naming a source. So each event also
// carries our own reading of the visit's entry, as two parameters
// (`entry_channel`, `entry_source`), decided once per visit.
// ---------------------------------------------------------------------------

export const ENTRY_CHANNELS = [
  "discord",
  "social",
  "search",
  "website",
  "share",
  "email",
  "campaign",
  "referral",
  "direct",
] as const;
export type EntryChannel = (typeof ENTRY_CHANNELS)[number];
export type Entry = { channel: EntryChannel; source: string };

const DIRECT: Entry = { channel: "direct", source: "direct" };

/** `utm_medium` values that mean a social network (Google's own list, in the
    forms a slug can take). */
const SOCIAL_MEDIUMS = new Set(["social", "social-network", "social-media", "sm"]);

/** `utm_source` spellings of one network, as the name reported. */
const SOCIAL_SOURCES: Record<string, string> = {
  x: "x",
  twitter: "x",
  bluesky: "bluesky",
  bsky: "bluesky",
  facebook: "facebook",
  fb: "facebook",
  instagram: "instagram",
  ig: "instagram",
  linkedin: "linkedin",
  reddit: "reddit",
  threads: "threads",
  tiktok: "tiktok",
  youtube: "youtube",
  twitch: "twitch",
  mastodon: "mastodon",
};

/** Referring sites, by domain (the domain itself or any subdomain). */
const SOCIAL_HOSTS: Record<string, string> = {
  "t.co": "x",
  "x.com": "x",
  "twitter.com": "x",
  "bsky.app": "bluesky",
  "facebook.com": "facebook",
  "instagram.com": "instagram",
  "linkedin.com": "linkedin",
  "lnkd.in": "linkedin",
  "reddit.com": "reddit",
  "threads.net": "threads",
  "threads.com": "threads",
  "tiktok.com": "tiktok",
  "youtube.com": "youtube",
  "twitch.tv": "twitch",
};

const SEARCH_HOSTS: Record<string, string> = {
  "bing.com": "bing",
  "duckduckgo.com": "duckduckgo",
  "search.yahoo.com": "yahoo",
  "search.brave.com": "brave",
  "ecosia.org": "ecosia",
  "startpage.com": "startpage",
  "kagi.com": "kagi",
  "baidu.com": "baidu",
};

/** Android apps name themselves as the referrer (`android-app://<package>/`)
    when they open a link in the browser. */
const ANDROID_APPS: Record<string, Entry> = {
  "com.discord": { channel: "discord", source: "discord" },
  "com.twitter.android": { channel: "social", source: "x" },
  "xyz.blueskyweb.app": { channel: "social", source: "bluesky" },
  "com.facebook.katana": { channel: "social", source: "facebook" },
  "com.instagram.android": { channel: "social", source: "instagram" },
  "com.linkedin.android": { channel: "social", source: "linkedin" },
  "com.reddit.frontpage": { channel: "social", source: "reddit" },
  "com.google.android.googlequicksearchbox": { channel: "search", source: "google" },
  "com.google.android.gm": { channel: "email", source: "gmail" },
};

/**
 * Sites a visitor comes BACK from rather than arrives from: the sign-in
 * providers (a Discord or Battle.net login returns with that site as the
 * referrer), the account-connect providers and the donation checkout. Read as
 * a source, every member who signs in with Discord would count as a Discord
 * click. A Discord link click sends no web referrer at all, so nothing real is
 * lost: Discord is counted from the tag on the link.
 */
const RETURN_HOSTS = [
  "discord.com",
  "discordapp.com",
  "battle.net",
  "blizzard.com",
  "faceit.com",
  "start.gg",
  "challonge.com",
  "givebutter.com",
];

/**
 * Apps a visitor can be coming back from, as `RETURN_HOSTS` is for sites. The
 * Discord app answers a Discord sign-in itself and hands the browser back with
 * the app as the referrer, exactly as it does for a link tapped in a channel.
 * The two are told apart by whether a visit is already under way (`readLanding`).
 */
const RETURN_APPS = new Set(["com.discord"]);

/** The Foundation's own sites (this one excluded by the caller: a same-site
    referrer is never a source). */
const WEBSITE_HOST = "fault.foundation";

function under(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function lookup(host: string, table: Record<string, string>): string | null {
  for (const domain of Object.keys(table)) {
    if (under(host, domain)) return table[domain] ?? null;
  }
  return null;
}

/** A source worth reporting: a hostname, package or slug, never free text. */
const ENTRY_SOURCE = /^[a-z0-9][a-z0-9._-]{0,62}$/;

/**
 * The referring site as `classifyEntry` reads it: the hostname of an http(s)
 * referrer, `android-app:<package>` for an Android app, null for anything
 * else — and null for a page of `pageOrigin` itself. Only ever the host: a
 * same-site referrer is a full URL, and after a sign-in hop it can be a
 * private one.
 */
export function referrerHost(referrer: string | null | undefined, pageOrigin: string): string | null {
  if (!referrer) return null;
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!host) return null;
  if (url.protocol === "android-app:") return `android-app:${host}`;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.origin === pageOrigin ? null : host;
}

/**
 * The referrer a landing page view reports: another site's ORIGIN, never more
 * and never `document.referrer` itself — a same-site referrer is a full URL,
 * and after a navigation from `/join/<token>/` to `/login/?next=…` it is the
 * invite link. Null for our own pages and for the sites a visitor only comes
 * back from (`RETURN_HOSTS`): reported, a Discord sign-in would show up in
 * Google's own reports as a referral from Discord.
 */
export function landingReferrer(referrer: string | null | undefined, pageOrigin: string): string | null {
  const host = referrerHost(referrer, pageOrigin);
  if (!host || host.startsWith("android-app:")) return null;
  if (RETURN_HOSTS.some((domain) => under(host, domain))) return null;
  try {
    return `${new URL(referrer as string).origin}/`;
  } catch {
    return null;
  }
}

/**
 * Where a visit came from: the tag on the link when there is one, else the
 * referring site, else "direct". Pure — `host` is `referrerHost`'s result.
 */
export function classifyEntry(campaign: Campaign | null, host: string | null): Entry {
  if (campaign) {
    const { source, medium } = campaign;
    if (source === "discord") return { channel: "discord", source };
    if (source === "share") return { channel: "share", source };
    if (medium === "email" || source === "newsletter") return { channel: "email", source };
    const network = SOCIAL_SOURCES[source];
    if (network) return { channel: "social", source: network };
    if (medium && SOCIAL_MEDIUMS.has(medium)) return { channel: "social", source };
    if (source === "website" || source === WEBSITE_HOST) return { channel: "website", source };
    return { channel: "campaign", source };
  }
  if (!host) return DIRECT;
  if (host.startsWith("android-app:")) {
    const app = host.slice("android-app:".length);
    return ANDROID_APPS[app] ?? (ENTRY_SOURCE.test(app) ? { channel: "referral", source: app } : DIRECT);
  }
  if (RETURN_HOSTS.some((domain) => under(host, domain))) return DIRECT;
  if (under(host, WEBSITE_HOST)) return { channel: "website", source: WEBSITE_HOST };
  const network = lookup(host, SOCIAL_HOSTS);
  if (network) return { channel: "social", source: network };
  if (host === "mail.google.com") return { channel: "email", source: "gmail" };
  // google.com, google.co.uk, google.com.au…: Search on any Google country
  // domain. Google's other sites (Docs, Classroom, Sites) are plain referrals.
  if (/^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)) return { channel: "search", source: "google" };
  if (/^(www\.)?yandex\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)) return { channel: "search", source: "yandex" };
  const engine = lookup(host, SEARCH_HOSTS);
  if (engine) return { channel: "search", source: engine };
  const site = host.replace(/^www\./, "");
  return ENTRY_SOURCE.test(site) ? { channel: "referral", source: site } : DIRECT;
}

/** How long a visit's entry is remembered across page loads: Google's own
    session timeout, sliding with each page view. */
export const ENTRY_TTL_MS = 30 * 60 * 1000;

export type StoredEntry = Entry & { at: number };

/** A stored entry read back, or null when it is missing or not one of ours
    (browser storage is the visitor's to edit). */
export function parseStoredEntry(raw: string | null | undefined): StoredEntry | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { channel, source, at } = value as Record<string, unknown>;
    if (typeof channel !== "string" || !(ENTRY_CHANNELS as readonly string[]).includes(channel)) return null;
    if (typeof source !== "string" || !ENTRY_SOURCE.test(source)) return null;
    if (typeof at !== "number" || !Number.isFinite(at)) return null;
    return { channel: channel as EntryChannel, source, at };
  } catch {
    return null;
  }
}

/**
 * The entry a page load belongs to. A load that names a source (a tagged
 * link, a referring site) starts a new one. A load that names none — a
 * reload, a sign-in round trip, a link opened in a new tab — continues the
 * remembered one while it is fresh, so the visit keeps the source it arrived
 * with.
 */
export function resolveEntry(fresh: Entry, stored: StoredEntry | null, now: number): Entry {
  if (fresh.channel !== "direct") return fresh;
  return liveEntry(stored, now) ?? fresh;
}

/** The remembered entry, while it is still fresh. */
function liveEntry(stored: StoredEntry | null, now: number): Entry | null {
  if (!stored || now < stored.at || now - stored.at >= ENTRY_TTL_MS) return null;
  return { channel: stored.channel, source: stored.source };
}

export type Landing = {
  /** Where the visit came from. */
  entry: Entry;
  /** What the document's first page view may report as its referrer. */
  referrer: string | null;
  /**
   * Whether the document was reached by a link followed from somewhere else
   * (or a typed address), as opposed to a step inside a visit: a page of this
   * site opened in a new tab or by a full navigation, or the way back from a
   * sign-in. Only the first kind is a click on a link TO the site.
   */
  followed: boolean;
};

/**
 * What one document load says about the visit, from the tags on its URL, its
 * referrer and the entry remembered from earlier loads. One function so the
 * source a visit is credited to and whether the load counts as an arrival are
 * decided together and can't disagree.
 *
 * - A tagged link is always a link, and its tag is the source.
 * - A referrer on this site is a step inside a visit (a page opened in a new
 *   tab, the way back from `/login/`): it continues the remembered entry and
 *   is not an arrival. Without this, signing in from the roundup — a full
 *   navigation to `/login/` and back — counted the same Discord click twice.
 * - A referrer a visitor comes BACK from (`RETURN_HOSTS`, `RETURN_APPS`) is
 *   read by whether a visit is under way. With one, it is the way back — from
 *   a sign-in, or from the organizer's page a tournament linked out to — and
 *   continues it. With none, it is a link followed from there. A sign-in
 *   always has one: `/login/` and `/signup/` are measured pages, so they leave
 *   a fresh entry behind. (Not when storage is blocked; such a return then
 *   reads as a link.) This is what tells a Discord sign-in answered by the
 *   Discord app from a link tapped in it: both arrive with the app as the
 *   referrer.
 */
export function readLanding(load: {
  campaign: Campaign | null;
  /** `document.referrer`. */
  referrer: string | null | undefined;
  pageOrigin: string;
  stored: StoredEntry | null;
  now: number;
}): Landing {
  const { campaign, pageOrigin, stored, now } = load;
  const host = referrerHost(load.referrer, pageOrigin);
  const referrer = landingReferrer(load.referrer, pageOrigin);
  if (campaign) return { entry: classifyEntry(campaign, host), referrer, followed: true };

  const continued = liveEntry(stored, now);
  if (sameOrigin(load.referrer, pageOrigin)) {
    return { entry: continued ?? DIRECT, referrer, followed: false };
  }
  if (continued && host !== null && comesBack(host)) {
    return { entry: continued, referrer, followed: false };
  }
  return { entry: resolveEntry(classifyEntry(null, host), stored, now), referrer, followed: true };
}

/** Whether `host` (a `referrerHost` result) is somewhere a visit returns from. */
function comesBack(host: string): boolean {
  return host.startsWith("android-app:")
    ? RETURN_APPS.has(host.slice("android-app:".length))
    : RETURN_HOSTS.some((domain) => under(host, domain));
}

function sameOrigin(referrer: string | null | undefined, pageOrigin: string): boolean {
  if (!referrer) return false;
  try {
    return new URL(referrer).origin === pageOrigin;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** The events sent by hand, beside the page views. None is a name Google
    reserves (`click`, `page_view`…) or one its Enhanced measurement uses
    (`click` again, `scroll`, `form_start`…), so a report can't mix the two. */
export type AnalyticsEvent =
  /** A visit that LANDS on the roundup: a click on a link to it. */
  | "roundup_arrival"
  /** A tournament link followed from a list (today: the roundup's). */
  | "tournament_click"
  /** The roundup's "+N more" and "See ongoing" links. */
  | "roundup_more_click"
  /** A tournament page opened, however it was reached. The page view names
      only the path; this names the tournament and its organizer. */
  | "tournament_view"
  /** A link followed from a tournament page out to another site. */
  | "outbound_click"
  /** Google's recommended name for a use of a share control. */
  | "share";

export type EventParams = Record<string, string | number | null | undefined>;

/** Google keeps 100 characters of a parameter value. */
const EVENT_TEXT_MAX = 100;

/** A parameter value: one line, trimmed, at most 100 characters (cut on a
    whole character). */
export function eventText(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, EVENT_TEXT_MAX).join("");
}

/** An event's parameters as sent: empty values dropped, text cut to length. */
export function eventParams(params: EventParams): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
    } else if (typeof value === "string") {
      const text = eventText(value);
      if (text) out[key] = text;
    }
  }
  return out;
}

/** The week a `/weekly/#2026-w50` link names, or null. The shape is the whole
    check: a fragment is the visitor's to type. */
export function weekIdFromHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  const id = hash.startsWith("#") ? hash.slice(1) : hash;
  return /^\d{4}-w\d{2}$/.test(id) ? id : null;
}

/** Which week a landing on the roundup was for: the one the link names (its
    fragment, else its `utm_content` tag), else the newest. */
export function arrivalWeek(hash: string | null | undefined, campaign: Campaign | null): string {
  return weekIdFromHash(hash) ?? weekIdFromHash(campaign?.content) ?? "latest";
}

/** Whose tournament an event is about. The id is the Commons id (the one in
    the page URL), so a click, the page view it leads to and a click out all
    name the same tournament. */
export type TournamentRef = {
  id: string;
  name: string;
  game?: string | null;
  organizer?: string | null;
};

/** Where a tournament is run, read off its id: `startgg:…`, `faceit:…`,
    `leagueos:…`, or a bare id for one the Foundation runs itself. */
export function tournamentPlatform(id: string): string {
  const colon = id.indexOf(":");
  const source = colon > 0 ? id.slice(0, colon) : "";
  return /^[a-z]+$/.test(source) ? source : "commons";
}

/** The parameters every tournament event shares. */
export function tournamentParams(tournament: TournamentRef): EventParams {
  return {
    tournament_id: tournament.id,
    tournament_name: tournament.name,
    game: tournament.game,
    organizer: tournament.organizer,
    platform: tournamentPlatform(tournament.id),
  };
}

export const OUTBOUND_KINDS = [
  /** The tournament's own page on its platform ("View on start.gg"). */
  "provider",
  /** A match or set page on the platform. */
  "match",
  "stream",
  "organizer",
  "rules",
  "social",
  "contact",
  "other",
] as const;
export type OutboundKind = (typeof OUTBOUND_KINDS)[number];

/** The platforms tournaments are run on. An untagged link to one of them (in
    an organizer's About text, say) still counts as a click to the platform. */
const PROVIDER_HOSTS = ["start.gg", "smash.gg", "faceit.com", "challonge.com", "leagueos.gg"];

/**
 * A link followed out of a tournament page, as reported: the site it goes to
 * and what kind of link it was — never the URL. Null for anything that isn't
 * a web link to another site (`mailto:` holds an address; a same-site link is
 * a page view of its own).
 */
export function outboundLink(
  href: string,
  pageOrigin: string,
  hint?: string | null,
): { domain: string; kind: OutboundKind } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.origin === pageOrigin) return null;
  const domain = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!ENTRY_SOURCE.test(domain)) return null;
  const kind: OutboundKind = (OUTBOUND_KINDS as readonly string[]).includes(hint ?? "")
    ? (hint as OutboundKind)
    : PROVIDER_HOSTS.some((host) => under(domain, host))
      ? "provider"
      : "other";
  return { domain, kind };
}
