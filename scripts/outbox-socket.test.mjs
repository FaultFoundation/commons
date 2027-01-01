import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

test("ticket socket requires a bearer and wakes on connect, enqueue and reconnect", { timeout: 15000 }, async t => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    compatibilityDate: "2026-07-15",
    compatibilityFlags: ["nodejs_compat"],
    modules: [
      { type: "ESModule", path: "worker.mjs", contents: readFileSync("worker.mjs", "utf8") },
      { type: "ESModule", path: "edge/outbox.mjs" },
      { type: "ESModule", path: "edge/tournaments.mjs" },
      { type: "ESModule", path: ".open-next/worker.js", contents: "export default {}" },
    ],
    durableObjects: { OUTBOX_SIGNAL: { className: "OutboxSignal", useSQLite: true } },
    bindings: { BOT_API_SECRET: "local-test" },
  }));
  t.after(() => mf.dispose());
  const url = "https://example.org/api/bot/outbox/subscribe";
  assert.equal((await mf.dispatchFetch(url)).status, 401);
  const listen = socket => new Promise(resolve =>
    socket.addEventListener("message", event => resolve(event.data), { once: true }));
  async function connect() {
    const response = await mf.dispatchFetch(url, {
      headers: { Upgrade: "websocket", Authorization: "Bearer local-test" },
    });
    assert.equal(response.status, 101);
    const socket = response.webSocket;
    const message = listen(socket);
    socket.accept();
    assert.equal(await message, "ready");
    return socket;
  }
  const socket = await connect();
  const message = listen(socket);
  const ns = await mf.getDurableObjectNamespace("OUTBOX_SIGNAL");
  await ns.get(ns.idFromName("tickets")).fetch("https://signal/wake", { method: "POST" });
  assert.equal(await message, "ready");
  socket.close();
  (await connect()).close();
});
