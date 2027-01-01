import type { MetadataRoute } from "next";
import { excludedAgents } from "../edge/tournaments.mjs";

import { SITEMAP_FILES, SITE_ORIGIN, sitemapFilePath } from "@/lib/seo-shared";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: excludedAgents, disallow: "/" },
      {
        userAgent: "*",
        allow: "/",
        // /tournaments/ is public and crawlable (lib/public-paths.ts). Its
        // series pages under /tournaments/discovery/ stay crawlable too: they
        // are noindex in their own metadata, which a crawler can only read on
        // a page it is allowed to fetch.
        //
        // The member tabs are all here because every public page's rail links
        // to them: left crawlable, each one costs a Worker request to answer
        // with a redirect to /login/ and shows up in Search Console as "Page
        // with redirect". /cdn-cgi/ is Cloudflare's own path (its challenge
        // script is injected into every page); Cloudflare's advice is to
        // disallow it, since crawlers only meet errors there. /admin/ is
        // deliberately NOT listed: nothing public links to it, and naming it
        // here would advertise it. Neither is /go/ (the short links posts use,
        // lib/short-links.ts): a link-preview crawler that obeys robots.txt
        // would then post one without its card.
        disallow: [
          "/home/",
          "/teams/",
          "/account/",
          "/series/",
          "/statistics/",
          "/scouting/",
          "/overfault/",
          "/forms/",
          "/login/",
          "/signup/",
          "/api/",
          "/cdn-cgi/",
        ],
      },
    ],
    // The index first, at the address this file has always named, then the
    // three files it lists (lib/seo-shared.ts, "The sitemap's files"). The
    // index alone would be enough for them to be read. They are named too
    // because Search Console's page report filters by a sitemap submitted in
    // its Sitemaps report or named here, and the point of the split is to
    // filter by the `open` file.
    sitemap: [
      `${SITE_ORIGIN}/sitemap.xml`,
      ...SITEMAP_FILES.map((file) => `${SITE_ORIGIN}${sitemapFilePath(file)}`),
    ],
  };
}
