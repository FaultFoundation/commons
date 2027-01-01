import test from "node:test";
import assert from "node:assert/strict";
import { tournamentRequest, excludedAgents } from "../edge/tournaments.mjs";

function fixture(status = 200, headers = {}) {
  const entries = new Map();
  const renders = [];
  const cache = {
    async match(key) { return entries.get(key.url)?.clone(); },
    async put(key, response) { entries.set(key.url, response); },
  };
  const render = request => {
    renders.push(request);
    return new Response("page " + renders.length, {
      status, headers: { "Content-Type": "text/html", ...headers },
    });
  };
  const visit = (agent, extra = {}, query = "") => {
    const url = new URL("https://commons.fault.foundation/tournaments/demo/" + query);
    const req = new Request(url, { headers: { "User-Agent": agent, ...extra } });
    return tournamentRequest(req, url, render, cache, { waitUntil() {} });
  };
  return { visit, renders, entries };
}

test("crawler HTML is anonymous and reused for five minutes only inside the Worker", async () => {
  const { visit, renders, entries } = fixture();
  await visit("SampleBot", { "x-forwarded-host": "elsewhere.example" });
  assert.equal(renders[0].headers.has("x-forwarded-host"), false);
  assert.equal([...entries.values()][0].headers.get("cache-control"), "public, max-age=300");
  const second = await visit("SampleSpider");
  assert.equal(second.headers.get("cache-control"), "private, no-store");
  assert.equal(await second.text(), "page 1");
  assert.equal(renders.length, 1);
});

test("Google, previews, people, sessions and Next navigations always render live", async () => {
  const { visit, renders } = fixture();
  await visit("SampleBot");
  for (const agent of ["Googlebot", "Google-InspectionTool", "GoogleOther", "Bingbot",
    "Discordbot", "facebookexternalhit", "Twitterbot", "Mozilla/5.0", "Slackbot"]) {
    await visit(agent);
    assert.equal(renders.at(-1).headers.get("user-agent"), agent);
  }
  for (const header of ["Cookie", "Authorization", "RSC", "Next-Router-Prefetch"]) {
    await visit("SampleBot", { [header]: "1" });
    assert.equal(renders.at(-1).headers.get(header), "1");
  }
  await visit("SampleBot", {}, "?page=2");
  assert.match(renders.at(-1).url, /page=2/);
});

test("excluded crawlers stop before Next and errors or cookies are never stored", async () => {
  const { visit, renders } = fixture();
  for (const agent of excludedAgents) assert.equal((await visit(agent + "/1.0")).status, 403);
  assert.equal(renders.length, 0);
  for (const f of [fixture(404), fixture(500), fixture(200, { "Set-Cookie": "private" }),
    fixture(200, { "Content-Type": "text/x-component" })]) {
    await f.visit("SampleBot");
    assert.equal(f.entries.size, 0);
  }
});
