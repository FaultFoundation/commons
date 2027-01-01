// Keep search indexing and social previews on the live rendering path.
export const excludedAgents = [
  "Epochal-Search", "SERankingBacklinksBot", "KeenableBot", "ExaSearchBot",
  "meta-externalagent", "GPTBot", "ClaudeBot", "CCBot", "Bytespider",
];
const excluded = new RegExp("\\b(?:" + excludedAgents.join("|") + ")\\b", "i");
const live = /google|bing|facebookexternalhit|facebookcatalog|meta-externalfetcher|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|telegrambot|redditbot|preview|applebot|duckduckbot/i;

export async function tournamentRequest(request, url, render, cache, ctx) {
  const h = request.headers;
  const agent = h.get("user-agent") ?? "";
  if (!["GET", "HEAD"].includes(request.method) || live.test(agent)) return render(request);
  if (excluded.test(agent)) return new Response(null, { status: 403 });
  if (!/bot\b|crawler|spider|meta-webindexer/i.test(agent) ||
      request.method !== "GET" || url.origin !== "https://commons.fault.foundation" ||
      url.search || !url.pathname.endsWith("/") ||
      ["cookie", "authorization", "rsc", "next-router-state-tree", "next-router-prefetch",
       "next-url", "range", "next-action"].some(name => h.has(name)) ||
      h.get("accept")?.includes("text/x-component")) return render(request);

  // A separate Cache API key prevents reuse by normal browser/CDN requests.
  const key = new Request(url.href + "?__crawler_html=v1");
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  // Render a known anonymous HTML request. Never forward arbitrary headers
  // into a shared entry. The crawler UA also requests non-streamed metadata.
  const response = await render(new Request(url, {
    headers: { Accept: "text/html", "User-Agent": "TournamentCrawler/1.0" },
    signal: request.signal,
  }));
  if (response.status === 200 && !response.headers.has("set-cookie") &&
      response.headers.get("content-type")?.startsWith("text/html")) {
    const copy = response.clone();
    const stored = new Response(copy.body, copy);
    stored.headers.set("Cache-Control", "public, max-age=300");
    ctx.waitUntil(cache.put(key, stored).catch(() => undefined));
  }
  return response;
}
