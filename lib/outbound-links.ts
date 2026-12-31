// Which sites the Commons links out to, and how.
//
// The portal shows text and links it did not write: tournament descriptions
// and organizer links scraped from start.gg, FACEIT and LeagueOS, and links
// members type into teams, listings and sign-up forms. Anyone can create an
// organizer account on those platforms, and in December 2026 twenty-one FACEIT
// championships were found whose descriptions showed a "JOIN TOURNAMENT"
// picture and an "Official FACEIT verification" link, both on a lookalike
// domain. The Commons rendered both under its own name.
//
// THE RULE (owner, 2026-12-22). Every address that leaves the site has one of
// three standings (`linkStanding`):
//
//   listed    its host is on OUTBOUND_LINK_DOMAINS. An ordinary link.
//   unlisted  any other site. Still a link, but a click first opens a warning
//             that names the site, says it is not one we list and to take
//             care, and continues only on "I understand"
//             (components/OutboundLinkGuard.tsx).
//   blocked   a site on OUTBOUND_BLOCKED_DOMAINS, or an address that is not a
//             plain web address (`outboundHost`). Never a link and never a
//             picture, with no way through.
//
// The first version that day was a strict allowlist: a link off the list was
// removed. On the stored data that took out 3,712 links to 813 sites, nearly
// all of them real (venues, hotels, sponsors, an organizer's own site). So the
// list now decides whether a link carries the warning, not whether it exists:
// the sites stay reachable, the known fakes are gone, and the warning says
// plainly which links we stand behind.
//
// Pictures inside scraped text load from any site that is not blocked (owner,
// same day). A picture cannot be put behind a click, so there is no warning
// step for one: it loads or it does not.
//
// BOTH LISTS ARE THE OWNER'S TO APPROVE. Adding a site is one line; say why in
// the comment beside it. Do not add link shorteners (bit.ly, tinyurl.com,
// goo.gl, t.co) to the listed sites: a shortener hides where a link goes, so a
// link through one should keep its warning.
//
// Pure and import-free on purpose (like lib/crawlers.ts): the Markdown
// renderer, client components, server reads and the tests all use it.

/** Sites a link goes to with no warning. Each entry covers the domain and its
    subdomains (`start.gg` covers `www.start.gg` and `help.start.gg`), never a
    domain that merely contains it (`start.gg.example.com`, `verifystart.gg`). */
export const OUTBOUND_LINK_DOMAINS: readonly string[] = [
  // The Foundation's own sites. The news site is linked from this site's own
  // header and footer: a site our own pages link to belongs here, or its
  // link would open the warning.
  "fault.foundation",
  "collegeesportsnews.org",
  // Tournament platforms: the three the scraper reads, the one our own
  // tournaments run on, and the ones organizers most often link beside them.
  "start.gg",
  "smash.gg", // start.gg's old name; still redirects
  "faceit.com",
  "leagueos.gg", // every league portal is a subdomain
  "challonge.com",
  "battlefy.com",
  "matcherino.com",
  "liquipedia.net",
  // Chat.
  "discord.gg",
  "discord.com",
  "discordapp.com",
  // Streams and video.
  "twitch.tv",
  "youtube.com",
  "youtu.be",
  // Social.
  "x.com",
  "twitter.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "linkedin.com",
  "bsky.app",
  // Google: rules documents, sign-up forms, shared folders, maps, calendars.
  "google.com",
  "forms.gle",
  "maps.app.goo.gl", // Maps share links only; plain goo.gl is a shortener
  // Game publishers.
  "blizzard.com",
  "battle.net",
  "nintendo.com",
  "nintendo.co.jp",
  "nintendo.co.uk",
  "rocketleague.com",
  "riotgames.com",
  "leagueoflegends.com",
  "epicgames.com",
  "callofduty.com",
  "callofdutyleague.com",
  "steamcommunity.com",
  // Other well-known services organizers link.
  "github.com",
  "eventbrite.com",
  // Collegiate and scholastic leagues' own sites, as their LeagueOS league
  // profiles give them (the "Website" link of a league in the projection).
  "necc.gg",
  "oesl.org",
  "indianaesportsnetwork.com",
  "njcaaesports.org",
  "iahsea.org",
  "collegecod.com",
];

/** Sites nothing links to and no picture loads from. Each entry covers the
    domain and its subdomains. These were all found in stored tournament text;
    a new fake is not here until someone adds it, and until then its links
    carry the same warning as any other unlisted site. */
export const OUTBOUND_BLOCKED_DOMAINS: readonly string[] = [
  // Fake "join the match" and "verification" pages in FACEIT championship
  // descriptions (December 2026), each shown as a button-like picture or a
  // link styled as the way into the tournament.
  "verifyourfaceit.com",
  "faceitplay.net",
  "lkc-verefication.pro",
  "css-invite.online",
  "join-multihub.com",
  "leaguesem.com",
  "gaycup.com",
  // A misspelling of start.gg in three start.gg descriptions ("the short URL
  // for this event"). Whoever holds a platform's misspelt name is not the
  // platform.
  "strart.gg",
];

function onList(host: string, domains: readonly string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/**
 * The host of an http(s) address as the browser will resolve it, or null when
 * the address is not one we would ever link: not http(s), unparseable, with a
 * username or password in it (`https://faceit.com@evil.example/` goes to
 * evil.example), on a port, or an IP address. `URL` does the parsing, so the
 * host is what the browser connects to, not what the text looks like, and an
 * internationalised lookalike comes back in its `xn--` form: it matches
 * nothing on the lists, and that form is the name the warning shows.
 */
export function outboundHost(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text || !/^https?:\/\//i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  // A bare IP address (v4 or bracketed v6) names no site.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return null;
  return host.includes(".") ? host : null;
}

export type LinkStanding = "listed" | "unlisted" | "blocked";

/** How the Commons treats an address that leaves the site (see the top of
    this file). Blocked is checked first, so a blocked name can never be
    reached through a listed parent domain. */
export function linkStanding(value: string | null | undefined): LinkStanding {
  const host = outboundHost(value);
  if (host == null || onList(host, OUTBOUND_BLOCKED_DOMAINS)) return "blocked";
  return onList(host, OUTBOUND_LINK_DOMAINS) ? "listed" : "unlisted";
}

/** Whether `value` goes to a listed site: a link with no warning. Use this
    where the Commons itself vouches for an address, as in the structured data
    it gives search engines; use `outboundLink` to decide whether to render. */
export function isListedLink(value: string | null | undefined): boolean {
  return linkStanding(value) === "listed";
}

/**
 * `value` when a link to it may be rendered (listed or unlisted), else null.
 * THE gate for every outbound `href` that comes from data rather than from our
 * own code: pass the stored address through this and render a link only when
 * it comes back.
 *
 *   const href = outboundLink(tournament.streamUrl);
 *   return href ? <a href={href}>Watch</a> : null;
 *
 * Nothing more is needed at the link for the warning: OutboundLinkGuard
 * watches every click on the page and reads the standing from the address.
 */
export function outboundLink(value: string | null | undefined): string | null {
  return linkStanding(value) === "blocked" ? null : (value as string).trim();
}

/** `outboundLink` for a picture's address: any site that is not blocked, and
    the pictures this site keeps from linked rules documents. */
export function outboundImage(value: string | null | undefined): string | null {
  if (value && /^\/api\/avatars\/rules\/[a-f0-9]{32}$/.test(value)) return value;
  return outboundLink(value);
}

/** The `rel` for a rendered outbound link. A link to an unlisted site also
    tells search engines it is not our recommendation (`nofollow ugc`). */
export function outboundRel(value: string | null | undefined): string {
  return isListedLink(value) ? "noopener noreferrer" : "noopener noreferrer nofollow ugc";
}

/** What stands in for a link that was taken out of a piece of text. The
    address itself is not repeated: printing a blocked site's name would still
    send people to it. */
export const REMOVED_LINK_TEXT = "[link removed]";

/** Whether a link's label is itself an address or names a site (a bare URL,
    "example.com/join"), so that showing the label would show the destination. */
export function looksLikeAddress(label: string): boolean {
  const text = label.trim();
  return /^(https?:\/\/|www\.)/i.test(text) || /^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(text);
}
