import { timingSafeEqual } from "node:crypto";
import next from "./.open-next/worker.js";
import { tournamentRequest } from "./edge/tournaments.mjs";
export * from "./.open-next/worker.js";
export { OutboxSignal } from "./edge/outbox.mjs";

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/bot/outbox/subscribe") {
      const expected = Buffer.from("Bearer " + env.BOT_API_SECRET);
      const actual = Buffer.from(request.headers.get("Authorization") ?? "");
      if (!env.BOT_API_SECRET || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        return new Response(null, { status: 401 });
      }
      if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response(null, { status: 426 });
      }
      return env.OUTBOX_SIGNAL.getByName("tickets").fetch(request);
    }
    const render = req => next.fetch(req, env, ctx);
    return url.pathname.startsWith("/tournaments/")
      ? tournamentRequest(request, url, render, caches.default, ctx)
      : render(request);
  },
};
