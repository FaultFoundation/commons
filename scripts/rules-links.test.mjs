import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The reader that finds rules links and rules pictures on a tournament's own
// page (lib/rules-links.ts). Each case is a shape stored About text has, taken
// from the pages it was hand-checked on (2026-12-27): what it must take, and
// the things beside rules on the same pages that it must leave.
const source = readFileSync(resolve(import.meta.dirname, "../lib/rules-links.ts"), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const lib = {};
runInNewContext(code, { exports: lib });
const { ruleLinksFromAbout } = lib;

const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected) => assert.deepEqual(plain(actual), expected);
const page = (...widgets) => [{ title: null, columns: [widgets] }];
const md = (content) => ({ type: "md", content });
const img = (url, caption = null, extra = {}) => ({ type: "img", url, caption, link: null, ...extra });
const links = (content) => ruleLinksFromAbout(page(md(content))).links;
const pictures = (layout) => ruleLinksFromAbout(layout).pictures;
const DOC = "https://docs.google.com/document/d/1abc/edit";

test("a link whose own words say rules is taken, labelled by those words, and said to be what it is", () => {
  eq(links(`Please read the [Rulebook](${DOC}).`), [{ url: DOC, label: "Rulebook", kind: "gdoc" }]);
  eq(links("* [**Melee Ruleset**](https://drive.google.com/file/d/1xyz/view)"), [{ url: "https://drive.google.com/file/d/1xyz/view", label: "Melee Ruleset", kind: "drive" }]);
  eq(links("- [Règles Rivals Championship Series](https://rivalsofaether.com/RCS-Rules.pdf)"), [{ url: "https://rivalsofaether.com/RCS-Rules.pdf", label: "Règles Rivals Championship Series", kind: "pdf" }]);
  eq(links('<a href="https://example.org/reglamento">Consultar el Reglamento Oficial →</a>'), [{ url: "https://example.org/reglamento", label: "Consultar el Reglamento Oficial", kind: "page" }]);
  eq(links("[Fighting Game Code of Conduct](https://fgcoc.com/)").map((link) => link.label), ["Fighting Game Code of Conduct"]);
});

test("a bare address is taken when its own line says rules, and is labelled by the line", () => {
  eq(links(`Rulebook: ${DOC}`), [{ url: DOC, label: "Rulebook", kind: "gdoc" }]);
  eq(links("**Official rules:** https://example.org/files/rulebook"), [{ url: "https://example.org/files/rulebook", label: "Official rules", kind: "page" }]);
  // A link named "here" is labelled by its line, not by "here".
  eq(links(`Find the full set of rules [here!](${DOC})`).map((link) => link.label), ["Find the full set of rules here!"]);
  eq(links(`* Règlement SVB en rigueur [(Voir ici)](${DOC})`).map((link) => link.label), ["Règlement SVB en rigueur (Voir ici)"]);
  // A long line keeps the link and gets the plain label.
  const long = `For player eligibility, please see section 5 of the Spring 2027 Official Rules as published by the league office this season (https://example.org/competitive/rules)`;
  eq(links(long).map((link) => link.label), ["Rules"]);
  // A broken link mark still reads cleanly.
  eq(links(`*[Altre regole] ⚠️\u200B(${DOC})`).map((link) => link.label), ["Altre regole"]);
});

test("'Ruleset:' on one line and the address alone on the next is that link", () => {
  eq(links(`Smash Ultimate Ruleset:\n\n${DOC}`), [{ url: DOC, label: "Smash Ultimate Ruleset", kind: "gdoc" }]);
  // Not when the line before is a sentence about something else.
  eq(links(`Thanks for coming.\n\n${DOC}`), []);
});

test("a heading, a bold line or the box's title that names the rules speaks for the lone link under it", () => {
  const label = "Official Event Guidelines and Ruleset";
  eq(links(`# ${label} #\n\n${DOC}`), [{ url: DOC, label, kind: "gdoc" }]);
  eq(links(`**${label}**\n[here](${DOC})`), [{ url: DOC, label, kind: "gdoc" }]);
  eq(ruleLinksFromAbout(page({ ...md(DOC), title: "Rulebook" })).links, [{ url: DOC, label: "Rulebook", kind: "gdoc" }]);
  // Only the line right above, and only a heading that names rules.
  eq(links(`# Rules\n\nBe on time.\n\n${DOC}`), []);
  eq(links(`# Venue\n\n${DOC}`), []);
  eq(links(`# Rules waiver\n\n${DOC}`), []);
  eq(ruleLinksFromAbout(page({ ...md(`Be on time.\n\n${DOC}`), title: "Rulebook" })).links, []);
  // A link with words of its own, or with others beside it, speaks for itself.
  eq(links(`# Rules\n\n[Venue map](${DOC})`), []);
  eq(links(`# Rules\n\n${DOC} https://example.com/shop`), []);
  // A picture written in HTML is not a link.
  eq(links(`# Rules\n\n<img src="https://example.com/a.png">`), []);
});

test("links that sit beside rules on the same pages are left", () => {
  // No rules word of its own or on its line.
  eq(links(`# Rules\n\nBe on time.\n\n[Venue map](${DOC})`), []);
  eq(links(`Bracket: ${DOC}`), []);
  // Forms, waivers, sign-ups and results, whatever else the line says.
  eq(links("Rules acknowledgement form: https://docs.google.com/forms/d/1abc/viewform"), []);
  eq(links(`[Waiver and rules agreement](${DOC})`), []);
  eq(links(`Register here and read the rules: ${DOC}`), []);
  eq(links(`[Sign up](${DOC}) (rules apply)`), []);
  // Chat, video, social, payment and bracket sites are never a ruleset.
  eq(links("Rules are in our Discord: https://discord.gg/abc123"), []);
  eq(links("[Rules video](https://www.youtube.com/watch?v=abc)"), []);
  eq(links("Ruleset: https://start.gg/tournament/x/details"), []);
  // "Format" beside a link says little.
  eq(links(`Format: ${DOC}`), []);
  // What the organizer commented out is not on their page.
  eq(links(`<!-- [Old ruleset](${DOC}) -->\nSee you there.`), []);
  // A line that runs on for a paragraph says "rules" about something else.
  eq(links(`${"We had a great season and want to thank everyone who came out to play. ".repeat(3)}Remember the venue rules. Photos: ${DOC}`), []);
});

test("one address is one card, however often the page gives it", () => {
  eq(links(`[Ruleset](${DOC})\n\nAgain, the [full ruleset](${DOC}?usp=sharing).`).length, 1);
});

test("a picture captioned as rules is taken: a picture box, its box title, a lone picture under a row title, a captioned picture in text", () => {
  eq(pictures(page(md("Welcome!"), img("https://images.start.gg/a.png", "MISU Stagelist"))), [{ url: "https://images.start.gg/a.png", label: "MISU Stagelist", link: null }]);
  eq(pictures(page(img("https://images.start.gg/b.png", null, { title: "Ruleset" }))).map((picture) => picture.label), ["Ruleset"]);
  eq(pictures([{ title: "Stagelist:", columns: [[img("https://images.start.gg/c.png")]] }]).map((picture) => picture.label), ["Stagelist"]);
  eq(pictures(page(md("# Stages\n\n![Legal Stages](https://i.imgur.com/d.png)"))).map((picture) => picture.label), ["Legal Stages"]);
  // Wrapped in a link, as organizers do to make it open the document.
  const wrapped = ruleLinksFromAbout(page(md(`<a href="${DOC}">![Ruleset](https://i.imgur.com/e.png)</a>`)));
  eq(wrapped.pictures.map((picture) => picture.label), ["Ruleset"]);
  eq(wrapped.links.map((link) => link.url), [DOC]);
  // Other languages the pages use.
  eq(pictures(page(img("https://images.start.gg/f.png", "DACH-Regelwerk"), img("https://images.start.gg/g.png", "試合ルール"), img("https://images.start.gg/h.png", "Map pool"))).length, 3);
});

test("pictures with no caption, another caption, or a row title shared with other boxes are left", () => {
  eq(pictures(page(md("# Stage List"), img("https://images.start.gg/a.png"))), []);
  eq(pictures(page(img("https://images.start.gg/b.png", "Our sponsors"), img("https://images.start.gg/c.png", "Bracket format"))), []);
  eq(pictures([{ title: "Rules", columns: [[md("Be nice."), img("https://images.start.gg/d.png")]] }]), []);
  eq(pictures(page(img("https://images.start.gg/e.png", "Rules sign-up form"))), []);
  eq(pictures(page(md("![banner](https://i.imgur.com/f.png)\n\nRules below."))), []);
});

test("a picture that clicks through to a ruleset gives its link too, by its caption", () => {
  const found = ruleLinksFromAbout(page(img("https://images.start.gg/a.png", "Stage list", { link: "https://bans.page/index.html#1-2-3" })));
  eq(found.links, [{ url: "https://bans.page/index.html#1-2-3", label: "Stage list", kind: "page" }]);
  eq(found.pictures.map((picture) => picture.link), ["https://bans.page/index.html#1-2-3"]);
  eq(ruleLinksFromAbout(page(img("https://images.start.gg/b.png", null, { link: DOC }))).links, []);
});

test("rules written out as text are never taken, and a description is read only when there is no layout", () => {
  eq(ruleLinksFromAbout(page(md("# Ruleset\n\n3 stocks, 7 minutes.\n\n# Code of Conduct\n\nBe respectful."))), { pictures: [], links: [] });
  eq(ruleLinksFromAbout(null, `Regulamin - ${DOC}`).links.map((link) => link.label), ["Regulamin"]);
  eq(ruleLinksFromAbout(page(md("Hello")), `Regulamin - ${DOC}`), { pictures: [], links: [] });
  eq(ruleLinksFromAbout(null, null), { pictures: [], links: [] });
  eq(ruleLinksFromAbout([], "   "), { pictures: [], links: [] });
});

test("a link with other words of its own is not rules because its line mentions them", () => {
  eq(links(`[Rules](${DOC}) | [Schedule](https://example.org/schedule) | [Merch](https://shop.example.com/tees)`).map((link) => link.label), ["Rules"]);
  eq(links("Our venue is [The Arena](https://thearena.example.com), please follow all house rules."), []);
  eq(links("Rules are in our Discord: https://dsc.gg/abc"), []);
  eq(links("Read the rules before you join our [Patreon](https://patreon.com/x)"), []);
  // A bare address or "here" has no words of its own, so the line still speaks for it.
  eq(links(`The rules are [here](${DOC})`).length, 1);
  eq(links(`Rules: [here](${DOC}) and the bracket is [here](https://example.org/b)`), []);
  eq(links(`[Schedule and rules](${DOC})`), []);
  eq(links("House rules at the venue: https://www.google.com/maps/place/x"), []);
  // LeagueOS writes several lines as one, broken by tags.
  eq(links("<p>Rulebook: https://bit.ly/RocketLeagueRulebook</p><p>Discord: https://discord.gg/x<br>Site: https://example.org</p>").map((link) => link.url), ["https://bit.ly/RocketLeagueRulebook"]);
});

test("two documents that differ only by the id in the query are two links; a share tag is not a difference", () => {
  const A = "https://drive.google.com/open?id=AAA", B = "https://drive.google.com/open?id=BBB";
  eq(links(`[Melee Ruleset](${A})\n[Ultimate Ruleset](${B})`).map((link) => link.url), [A, B]);
  eq(links(`[Rules](${DOC}?usp=sharing)\n[Full Rules](${DOC}#heading=h.1)`).length, 1);
});

test("a link drawn as a picture is labelled by its caption, and an HTML address is the one the page opens", () => {
  eq(links(`[![Ruleset](https://i.imgur.com/e.png)](${DOC})`), [{ url: DOC, label: "Ruleset", kind: "gdoc" }]);
  eq(links('<a href="https://example.org/doc?id=1&amp;v=2">Rules</a>').map((link) => link.url), ["https://example.org/doc?id=1&v=2"]);
});

test("an address in bold text ends before the stars", () => {
  const { links } = ruleLinksFromAbout([{ title: null, columns: [[{ type: "md", content: "**The tournament rules are here: https://example.org/rules/en.pdf**" }]] }], null);
  assert.equal(links[0].url, "https://example.org/rules/en.pdf");
});
