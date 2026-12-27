import {
  SITEMAP_FILES,
  SITE_ORIGIN,
  sitemapFilePath,
  sitemapIndexXml,
} from "@/lib/seo-shared";

// The same three lines on every request: nothing to read, so it is built once.
export const dynamic = "force-static";

/**
 * /sitemap.xml: the sitemap INDEX, naming the three files
 * app/sitemap/[file]/route.ts serves (lib/seo-shared.ts, "The sitemap's
 * files").
 *
 * It keeps this address because it is the one robots.txt names and the one
 * Search Console was given while the sitemap was a single file: a search
 * engine that already has it follows the index to the files, and nothing has
 * to be resubmitted for them to be read.
 */
export function GET(): Response {
  const xml = sitemapIndexXml(
    SITEMAP_FILES.map((file) => `${SITE_ORIGIN}${sitemapFilePath(file)}`),
  );
  return new Response(xml, { headers: { "Content-Type": "application/xml" } });
}
