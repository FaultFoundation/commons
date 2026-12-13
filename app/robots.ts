import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // /tournaments/ is public and crawlable (lib/public-paths.ts). Its
        // series pages under /tournaments/discovery/ stay crawlable too: they
        // are noindex in their own metadata, which a crawler can only read on
        // a page it is allowed to fetch.
        disallow: ["/home/", "/schedule/", "/teams/", "/account/", "/login/", "/signup/", "/api/"],
      },
    ],
    sitemap: "https://commons.fault.foundation/sitemap.xml",
  };
}
