// Short links for posts: `/go/<where>[/<what>]`.
//
// Pure, like the `*-shared.ts` modules: middleware resolves these on every
// request that names one, and the roundup's Share button builds one. Nothing
// here may import a server-only module, and it stays small on purpose because
// it ships in the middleware bundle.
//
// A link we post has to say where it was posted, or a click on it cannot be
// told from a typed address (lib/analytics-shared.ts, "Campaign tags"). Written
// out, that is about 130 characters with four `utm_` parameters in it: too long
// for a bio, and exactly what link-cleaning bots and browser extensions cut out
// of a post. A short link says the same thing in its PATH, and middleware
// answers it with one redirect to the tagged URL:
//
//   /go/x/2026-w50
//     → /weekly/?utm_source=x&utm_medium=social&utm_campaign=weekly-roundup&utm_content=2026-w50#2026-w50
//
// The page it lands on reads the tags and takes them back out of the address
// bar (lib/analytics-client.ts), so the visitor is left on the clean URL.
//
// **There is no table of links to keep up to date.** The target is computed
// from the path, so next week's link works before next week exists, and a
// bio link (`/go/ig`) never changes: the roundup opens its newest week by
// itself.
//
// Two rules that must survive any change here:
//   - A short link never fails. An unknown place still redirects, reported
//     under the name as typed; a destination that can't be read lands on the
//     roundup. A link already printed in a post must not become a 404 over a
//     typo.
//   - The target is a path on THIS site, assembled from pieces that each match
//     a pattern below. Nothing from the request is copied into it otherwise
//     (no query string, no host), so this can never be used to redirect a
//     visitor somewhere else.

import { isTournamentId } from "@/lib/tournaments-shared";

/** The path every short link starts with. */
export const SHORT_LINK_ROOT = "/go";

/** lib/weekly-shared.ts `WEEKLY_PATH` and `WEEKLY_CAMPAIGN`. Repeated, not
    imported: that module pulls the roundup's whole build into the middleware
    bundle. scripts/short-links.test.mjs fails if the two ever differ. */
const WEEKLY_PATH = "/weekly/";
const WEEKLY_CAMPAIGN = "weekly-roundup";
/** The campaign a link to a tournament, or to the list, is counted under. */
export const TOURNAMENT_LINK_CAMPAIGN = "tournaments";

/** Where a link was posted, as Analytics will be told. */
export type ShortLinkPlace = { source: string; medium: string };

const social = (source: string): ShortLinkPlace => ({ source, medium: "social" });
const EMAIL: ShortLinkPlace = { source: "newsletter", medium: "email" };

/**
 * The places a link can name, by the code in its path. A short code and the
 * full name both work (`/go/ig`, `/go/instagram`). The `source` is the name
 * `classifyEntry` (lib/analytics-shared.ts) files visits under, which the test
 * checks for every entry. A Map, not an object: the key comes from a URL, and
 * `constructor` must not find anything.
 */
export const SHORT_LINK_PLACES: ReadonlyMap<string, ShortLinkPlace> = new Map([
  ["dc", social("discord")],
  ["discord", social("discord")],
  ["x", social("x")],
  ["twitter", social("x")],
  ["bsky", social("bluesky")],
  ["bluesky", social("bluesky")],
  ["fb", social("facebook")],
  ["facebook", social("facebook")],
  ["ig", social("instagram")],
  ["instagram", social("instagram")],
  ["li", social("linkedin")],
  ["linkedin", social("linkedin")],
  ["yt", social("youtube")],
  ["youtube", social("youtube")],
  ["tt", social("tiktok")],
  ["tiktok", social("tiktok")],
  ["threads", social("threads")],
  ["reddit", social("reddit")],
  ["twitch", social("twitch")],
  ["email", EMAIL],
  ["newsletter", EMAIL],
  // The roundup's own Share button (`weeklyShareUrl`).
  ["share", { source: "share", medium: "referral" }],
]);

/** A place code or a label: short, lowercase, and nothing a path or a query
    string gives a meaning to. Every value Analytics accepts as a tag
    (`CAMPAIGN_VALUE`) is wider than this, so whatever passes here is read. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,29}$/;
/** A week of the roundup, as its share link's fragment names it. */
const WEEK = /^\d{4}-w\d{2}$/;
/** The last segment of a tournament page's address: its id, with or without
    the readable name in front (`winter-clash-overwatch-startgg_956899_g44087`,
    `startgg_956899_g44087`, `123456`). */
const TOURNAMENT = /^[A-Za-z0-9_-]{1,160}$/;

/** What a short link resolves to, before it is written out as a URL. */
export type ShortLink = {
  /** The page it opens. */
  path: string;
  /** Null when the link names no usable place: it still redirects, untagged. */
  place: ShortLinkPlace | null;
  campaign: string;
  /** The week, or the label the link carried (`bio`). */
  content: string | null;
  /** The fragment that opens a week of the roundup. */
  hash: string | null;
};

function placeFor(code: string): ShortLinkPlace | null {
  return SHORT_LINK_PLACES.get(code) ?? (SLUG.test(code) ? { source: code, medium: "referral" } : null);
}

/**
 * The page and the tags a short link stands for, or null when `pathname` isn't
 * one. The forms:
 *
 *   /go/<where>                 the roundup, newest week open
 *   /go/<where>/<week>          that week of the roundup (`2026-w50`)
 *   /go/<where>/<label>         the roundup, with a label to tell two links
 *                               posted in one place apart (`bio`, `pinned`)
 *   /go/<where>/t/<tournament>  a tournament page
 *   /go/<where>/t               the tournament list
 *
 * A trailing slash and upper case are accepted (a tournament's id keeps its
 * case). Anything after those segments is ignored.
 */
export function resolveShortLink(pathname: string): ShortLink | null {
  if (pathname !== SHORT_LINK_ROOT && !pathname.startsWith(`${SHORT_LINK_ROOT}/`)) return null;
  const [where = "", what = "", id = ""] = pathname.slice(SHORT_LINK_ROOT.length + 1).split("/");
  const place = placeFor(where.toLowerCase());
  const destination = what.toLowerCase();

  if (destination === "t") {
    const path = !TOURNAMENT.test(id)
      ? "/tournaments/"
      : isTournamentId(id)
        ? `/t/${id}/`
        : `/tournaments/${id}/`;
    return { path, place, campaign: TOURNAMENT_LINK_CAMPAIGN, content: null, hash: null };
  }

  const week = WEEK.test(destination) ? destination : null;
  return {
    path: WEEKLY_PATH,
    place,
    campaign: WEEKLY_CAMPAIGN,
    content: week ?? (SLUG.test(destination) ? destination : null),
    hash: week,
  };
}

/**
 * Where a short link redirects: a path on this site with its tags and
 * fragment, or null when `pathname` isn't a short link. The query goes BEFORE
 * the fragment, or the tags would be part of the fragment and never read.
 */
export function shortLinkTarget(pathname: string): string | null {
  const link = resolveShortLink(pathname);
  if (!link) return null;
  const tags = link.place
    ? [
        `utm_source=${link.place.source}`,
        `utm_medium=${link.place.medium}`,
        `utm_campaign=${link.campaign}`,
        ...(link.content ? [`utm_content=${link.content}`] : []),
      ]
    : [];
  return `${link.path}${tags.length > 0 ? `?${tags.join("&")}` : ""}${link.hash ? `#${link.hash}` : ""}`;
}

/** The short link for a place and, optionally, a week, a label or
    `t/<tournament>`: `shortLinkPath("share", "2026-w50")` → `/go/share/2026-w50`. */
export function shortLinkPath(where: string, what?: string | null): string {
  return `${SHORT_LINK_ROOT}/${where}${what ? `/${what}` : ""}`;
}
