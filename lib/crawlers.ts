// Which clients are answered the way a crawler needs: the page's `<head>`
// whole before anything else, and a real status code.
//
// Pure and dependency-free: next.config.ts hands the pattern to Next
// (`htmlLimitedBots`), and the portal layout matches the same pattern to decide
// whether a tournament URL that names nothing gets a 404 (lib/seo.ts
// `tournamentPageIsMissing`). One pattern, so "the clients that wait for the
// head" and "the clients that get the status" are the same clients.

/**
 * Next's own list (next/dist/shared/lib/router/utils/html-bots, which setting
 * `htmlLimitedBots` replaces) plus Googlebot and anything that calls itself a
 * bot, crawler or spider.
 *
 * Next's default streams `<title>`, the canonical and the robots tag into the
 * body once `generateMetadata` resolves, and counts Googlebot among the
 * clients that can take that because it runs JavaScript. But Google reads the
 * raw HTML first, a canonical outside `<head>` is one it may disregard, and on
 * our streamed pages the tags used to arrive after the page's data (on the
 * tournaments list, after 5 MB of it).
 *
 * A match costs that client nothing but a later first byte: the response waits
 * for `generateMetadata`. Next keeps only the pattern's source and always
 * matches case-insensitively, hence the `i` here too.
 */
export const HEAD_FIRST_CLIENTS =
  /Googlebot|[\w-]+-Google|Google-[\w-]+|GoogleOther|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|bot\b|crawler|spider/i;

/** True for a user agent Next serves the whole `<head>` to first. */
export function isHeadFirstClient(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && HEAD_FIRST_CLIENTS.test(userAgent);
}
