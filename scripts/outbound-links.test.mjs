import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Links that leave the site (lib/outbound-links.ts): which go straight
// through (listed), which open the leaving-the-site warning first (unlisted)
// and which are never rendered (blocked); what the Markdown renderer does with
// each; and which clicks OutboundLinkGuard holds. The cases are the ways a
// lookalike domain gets past a check that reads the text instead of the host.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const modules = new Map();
// OutboundLinkGuard reads `window.location` when a link is clicked.
globalThis.window = { location: { origin: "https://commons.fault.foundation" } };
function load(id) {
  if (!id.startsWith("@/")) return require(id);
  if (modules.has(id)) return modules.get(id);
  const base = resolve(root, id.slice(2));
  let path = `${base}.ts`;
  let source;
  try {
    source = readFileSync(path, "utf8");
  } catch {
    path = `${base}.tsx`;
    source = readFileSync(path, "utf8");
  }
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  modules.set(id, exports);
  runInNewContext(code, { exports, require: load, URL, console, window: globalThis.window }, { filename: path });
  return exports;
}
const links = load("@/lib/outbound-links");
const { leaveCheck } = load("@/components/OutboundLinkGuard");
const { Markdown } = load("@/components/dashboard/tournaments/Markdown");
const { renderToStaticMarkup } = require("react-dom/server");
const { createElement } = require("react");
const render = (source) => renderToStaticMarkup(createElement(Markdown, { source }));

const BLOCKED = "https://faceitplay.net/cs2.html"; // one of the stored fakes
const UNLISTED = "https://www.marriott.com/event-reservations/x"; // a real site nobody listed

test("a link's standing comes from the host the browser will open, not from what the text looks like", () => {
  const { linkStanding, isListedLink, outboundLink } = links;
  for (const url of [
    "https://www.start.gg/tournament/x",
    "https://help.start.gg/en/articles/1",
    "https://START.GG/tournament/x",
    "http://faceit.com/en/championship/1",
    "https://necc.leagueos.gg/schedule/overwatch/1/standings",
    "https://docs.google.com/document/d/1/edit",
    "https://discord.gg/abc",
    "https://www.twitch.tv/somebody",
    "https://commons.fault.foundation/tournaments/",
    "https://faceit.com./x", // a trailing dot is the same host
  ]) {
    assert.equal(linkStanding(url), "listed", url);
    assert.equal(isListedLink(url), true, url);
    assert.equal(outboundLink(url), url, url);
  }
  // Any other site: a link, behind the warning. A lookalike nobody has
  // reported yet lands here too, under the name the browser resolves.
  for (const url of [
    UNLISTED,
    "https://faceit.com.evil.example/login", // the real name as a subdomain of another
    "https://evilfaceit.com/", // the real name as a suffix of another
    "https://xn--fceit-3ve.com/", // an internationalised lookalike
    "https://f\u0430ceit.com/", // the same lookalike typed with a Cyrillic letter
    "https://bit.ly/abc", // shorteners hide where a link goes: never listed
    "https://tinyurl.com/abc",
    "https://goo.gl/abc",
    "https://t.co/abc",
    "https://i.imgur.com/a.png",
  ]) {
    assert.equal(linkStanding(url), "unlisted", url);
    assert.equal(isListedLink(url), false, url);
    assert.equal(outboundLink(url), url, url);
  }
  assert.match(links.outboundHost("https://f\u0430ceit.com/"), /^xn--[a-z0-9-]+\.com$/, "the warning shows the resolved name, not the lookalike letters");
  // Never a link: a blocked site, or an address that is not a plain web address.
  for (const url of [
    "https://verifyourfaceit.com/cs2", // the lookalike that was live
    BLOCKED,
    "https://www.faceitplay.net/", // and its subdomains
    "https://strart.gg/magiccityrok", // a platform's name misspelt
    "https://faceit.com@evil.example/", // the real name as a username
    "https://user:pass@faceit.com/", // no credentials in a link, wherever it goes
    "https://faceit.com:8443/", // nor a port
    "https://93.184.216.34/", // an address, not a site
    "//faceit.com/x", // reads as relative, leaves the site
    "/tournaments/", // a path is not an outbound link
    "faceit.com/x", // no scheme
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "ftp://faceit.com/x",
    "",
    "   ",
    null,
    undefined,
  ]) {
    assert.equal(linkStanding(url), "blocked", String(url));
    assert.equal(outboundLink(url), null, String(url));
  }
  assert.equal(outboundLink("  https://www.start.gg/x  "), "https://www.start.gg/x", "returned trimmed, otherwise as stored");
});

test("a picture in text loads from any site that is not blocked", () => {
  const { outboundImage } = links;
  for (const url of [
    "https://images.start.gg/images/tournament/1/image.png",
    "https://i.imgur.com/a.png",
    "https://static.wixstatic.com/media/a.png", // an organizer's own site builder
    "https://qrch.pro/t0rb36u82b5k?s=url", // no file extension either
  ]) {
    assert.equal(outboundImage(url), url, url);
  }
  for (const url of ["https://verifyourfaceit.com/cs2", "https://css-invite.online/en/invite/1", "https://user@i.imgur.com/a.png", "/a.png"]) {
    assert.equal(outboundImage(url), null, url);
  }
});

test("the lists: plain domains, no shortener listed, nothing on both", () => {
  const listed = links.OUTBOUND_LINK_DOMAINS;
  const blocked = links.OUTBOUND_BLOCKED_DOMAINS;
  for (const domain of [...listed, ...blocked]) {
    assert.match(domain, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, `${domain} is a plain lower-case domain`);
  }
  // Listing one of these would take the warning off every link through it.
  for (const shortener of ["bit.ly", "tinyurl.com", "goo.gl", "t.co", "ow.ly", "is.gd", "rebrand.ly", "cutt.ly"]) {
    assert.equal(listed.includes(shortener), false, shortener);
  }
  // Hosting anyone can put a page on, by subdomain.
  for (const shared of ["github.io", "cloudfront.net", "amazonaws.com", "netlify.app", "vercel.app", "pages.dev", "workers.dev", "onrender.com", "herokuapp.com", "web.app"]) {
    assert.equal(listed.includes(shared), false, shared);
  }
  assert.equal(new Set(listed).size, listed.length, "no listed domain twice");
  assert.equal(new Set(blocked).size, blocked.length, "no blocked domain twice");
  for (const domain of blocked) {
    assert.equal(links.linkStanding(`https://${domain}/`), "blocked", domain);
    assert.equal(links.isListedLink(`https://${domain}/`), false, `${domain} is not also listed`);
  }
  // Blocked wins over a listed parent, should one ever sit under a listed name.
  for (const domain of listed) assert.equal(links.linkStanding(`https://${domain}/`), "listed", domain);
});

test("the description that was live renders with no picture, no link and no trace of the domain", () => {
  const html = render(
    [
      ">![JOIN TOURNAMENT](https://verifyourfaceit.com/cs2)",
      "",
      "**ANTI-CHEAT DOWNLOAD AND REMINDERS**",
      "Please make sure that you download the Anti-Cheat and verify your CS2 prior to the event starting.",
      "You can find the link here ---> [Official FACEIT verification](https://verifyourfaceit.com/cs2)",
    ].join("\n"),
  );
  assert.equal(html.includes("verifyourfaceit"), false, html);
  assert.equal(html.includes("<img"), false, "the picture is not loaded");
  assert.equal(html.includes("<a"), false, "nothing to click");
  assert.equal(html.includes("JOIN TOURNAMENT"), false, "a lure's alt text goes with it");
  assert.ok(html.includes("Official FACEIT verification"), "the label stays as plain words");
  assert.ok(html.includes("ANTI-CHEAT DOWNLOAD AND REMINDERS"));
});

test("listed and unlisted links both render; the unlisted one is marked as not ours", () => {
  const html = render(
    `Rules: [the ruleset](https://docs.google.com/document/d/1/edit) and https://discord.gg/abc\n\nBook [the hotel](${UNLISTED}) or see https://bit.ly/abc\n\n![bracket](https://i.imgur.com/a.png)\n\n![map](https://static.wixstatic.com/media/a.png)\n\nMail [us](mailto:someone@example.org).`,
  );
  assert.ok(html.includes('<a href="https://docs.google.com/document/d/1/edit" target="_blank" rel="noopener noreferrer">the ruleset</a>'), html);
  assert.ok(html.includes('<a href="https://discord.gg/abc" target="_blank" rel="noopener noreferrer">'), html);
  assert.ok(html.includes(`<a href="${UNLISTED}" target="_blank" rel="noopener noreferrer nofollow ugc">the hotel</a>`), html);
  assert.ok(html.includes('<a href="https://bit.ly/abc" target="_blank" rel="noopener noreferrer nofollow ugc">'), html);
  assert.ok(html.includes('<img class="ff-md__img" src="https://i.imgur.com/a.png" alt="bracket"'), html);
  assert.ok(html.includes('<img class="ff-md__img" src="https://static.wixstatic.com/media/a.png" alt="map"'), html);
  assert.ok(html.includes('<a href="mailto:someone@example.org"'), html);
  assert.equal(html.includes("[link removed]"), false, html);
});

test("a blocked address is taken out wherever it is written", () => {
  // A bare address.
  assert.equal(render("Go to https://faceitplay.net/join now"), "<p>Go to [link removed] now</p>");
  // A link whose label is the address itself, with or without a scheme.
  assert.equal(render("[https://faceitplay.net/join](https://faceitplay.net/join)"), "<p>[link removed]</p>");
  assert.equal(render("[faceitplay.net/join](https://faceitplay.net/join)"), "<p>[link removed]</p>");
  // A blocked address inside the label of a blocked link.
  assert.equal(render("[click https://faceitplay.net/a here](https://faceitplay.net/b)"), "<p>click [link removed] here</p>");
  // A label in words stays, without the link.
  assert.equal(render("[Register here](https://faceitplay.net/join)"), "<p>Register here</p>");
  // An address that hides where it goes is blocked whatever site it names.
  assert.equal(render("[Register here](https://faceit.com@evil.example/join)"), "<p>Register here</p>");
  // The same in the raw HTML start.gg descriptions carry.
  assert.equal(render('<a href="https://faceitplay.net/join" style="color:red">Register <b>here</b></a>'), "<p>Register <strong>here</strong></p>");
  assert.equal(render('<img src="https://faceitplay.net/banner.png" alt="JOIN">'), "");
  // A picture that links somewhere collapses to the picture; a blocked one is gone.
  assert.equal(render('<a href="https://faceitplay.net/join"><img src="https://faceitplay.net/b.png"></a>'), "");
  // A picture from elsewhere inside a link to a blocked site: the picture
  // stays, the link does not.
  const kept = render('<a href="https://faceitplay.net/join"><img src="https://i.imgur.com/b.png" alt="b"></a>');
  assert.ok(kept.includes('src="https://i.imgur.com/b.png"') && !kept.includes("<a"), kept);
  // Addresses that only look relative, or use another scheme, are not links.
  for (const target of ["//evil.example/x", "/tournaments/", "javascript:void0", "data:text/html,x"]) {
    assert.equal(render(`[words](${target})`), "<p>words</p>", target);
  }
  // An address inside a link's label is text, not a second link.
  assert.equal(
    render("[https://start.gg/x](https://start.gg/x)"),
    '<p><a href="https://start.gg/x" target="_blank" rel="noopener noreferrer">https://start.gg/x</a></p>',
  );
});

test("the warning holds a click on an unlisted site's link, and only that", () => {
  const anchor = (href, { confirmed = false } = {}) => {
    let origin = "null";
    try {
      origin = new URL(href).origin;
    } catch {}
    return { href, origin, hasAttribute: (name) => confirmed && name === "data-leave-confirmed" };
  };
  // Our own pages, listed sites and mail links open as they always did.
  for (const href of [
    "https://commons.fault.foundation/tournaments/",
    "https://www.start.gg/tournament/x",
    "https://discord.gg/abc",
    "mailto:someone@example.org",
    "tel:+15555550100",
  ]) {
    assert.equal(leaveCheck(anchor(href)), null, href);
  }
  for (const href of [UNLISTED, "https://bit.ly/abc", "https://evilfaceit.com/"]) {
    assert.equal(leaveCheck(anchor(href)), "warn", href);
    // The click the guard makes after "I understand" goes through.
    assert.equal(leaveCheck(anchor(href, { confirmed: true })), null, href);
  }
  // A blocked address that reached the page anyway is refused, not warned about.
  for (const href of [BLOCKED, "https://faceit.com@evil.example/", "https://93.184.216.34/"]) {
    assert.equal(leaveCheck(anchor(href)), "refuse", href);
  }
});

test("a label is called an address only when it is one", () => {
  const { looksLikeAddress } = links;
  for (const label of ["https://evil.example", "www.evil.example/x", "evil.example", "evil.example/join?x=1", "  verifyourfaceit.com/cs2 "]) {
    assert.equal(looksLikeAddress(label), true, label);
  }
  for (const label of ["Official FACEIT verification", "Register here", "v1.2 rules", "our site: evil.example", "e.g. this"]) {
    assert.equal(looksLikeAddress(label), false, label);
  }
});
