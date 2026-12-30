import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The Markdown renderer (components/dashboard/tournaments/Markdown.tsx) on
// the shapes rules text really has. Every source below is cut from a stored
// start.gg ruleset or LeagueOS rulebook (2026-12-26): a list straight under
// the line that introduces it, lists nested by tabs and by spaces, tables,
// a table pasted as HTML from a document editor, footnote stars that are not
// italics. What the renderer does with links that leave the site is in
// outbound-links.test.mjs.
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "..");
const modules = new Map();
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
  runInNewContext(code, { exports, require: load, URL, console }, { filename: path });
  return exports;
}
const { Markdown } = load("@/components/dashboard/tournaments/Markdown");
const { renderToStaticMarkup } = require("react-dom/server");
const { createElement } = require("react");
const render = (source) => renderToStaticMarkup(createElement(Markdown, { source }));
const lines = (...parts) => parts.join("\n");

test("a list starts on the line under the sentence that introduces it", () => {
  // Read a blank-line-separated chunk at a time, this was one paragraph with
  // the dashes showing.
  assert.equal(
    render(lines("Game Rules:", "- 3 Stock", "- 7 Minutes", "Winner bans 2 stages.")),
    "<p>Game Rules:</p><ul><li>3 Stock</li><li>7 Minutes</li></ul><p>Winner bans 2 stages.</p>",
  );
  // A heading with no blank line after a list ends the list.
  assert.equal(
    render(lines("* Roster Maximum: Seven (7)", "## Matches", "* Standard 5v5")),
    "<ul><li>Roster Maximum: Seven (7)</li></ul><h4>Matches</h4><ul><li>Standard 5v5</li></ul>",
  );
  // A row of dashes is a divider wherever it sits, and what follows is text.
  assert.equal(
    render(lines("- Hazards Off", "", "-----------------------------", "Stage list:")),
    "<ul><li>Hazards Off</li></ul><hr/><p>Stage list:</p>",
  );
});

test("a list nests by its indent, in tabs or in spaces", () => {
  const nested = "<ul><li>Roles:<ul><li>Captain<ul><li>One per team</li></ul></li><li>Player</li></ul></li><li>Substitutes</li></ul>";
  assert.equal(render(lines("* Roles:", "\t* Captain", "\t\t* One per team", "\t* Player", "* Substitutes")), nested);
  assert.equal(render(lines("* Roles:", "    * Captain", "        * One per team", "    * Player", "* Substitutes")), nested);
  // A rulebook's table of contents: numbers at the margin, bullets under
  // them at three and five spaces.
  assert.equal(
    render(lines("1. Introduction", "2. Registration", "   - 2.1. Overview", "     - 2.1.1. Schools", "   - 2.2. Players", "3. Format")),
    "<ol><li>Introduction</li><li>Registration<ul><li>2.1. Overview<ul><li>2.1.1. Schools</li></ul></li><li>2.2. Players</li></ul></li><li>Format</li></ol>",
  );
});

test("a numbered list keeps its numbers across what interrupts it", () => {
  assert.equal(
    render(lines("1. Check in.", "", "Late teams forfeit.", "", "2. Report scores.", "3. Wait for an admin.")),
    '<ol><li>Check in.</li></ol><p>Late teams forfeit.</p><ol start="2"><li>Report scores.</li><li>Wait for an admin.</li></ol>',
  );
  // "1)" is a number too. A blank line between items is not the end of the
  // list; an indented line under an item is more of that item.
  assert.equal(
    render(lines("1) Ban a map", "   Home team first.", "", "2) Pick a side")),
    "<ol><li>Ban a map<br/>Home team first.</li><li>Pick a side</li></ol>",
  );
  // Bullets after numbers, or another bullet character, are the next list.
  assert.equal(render(lines("1. One", "- Two")), "<ol><li>One</li></ol><ul><li>Two</li></ul>");
  assert.equal(render(lines("- One", "", "* Two")), "<ul><li>One</li></ul><ul><li>Two</li></ul>");
  // A rule numbered by section ("3.11.1.") is a line of text, not item 3.
  assert.equal(render(lines("3.11.1. Schools may register.", "3.11.2. Each team is independent.")), "<p>3.11.1. Schools may register.<br/>3.11.2. Each team is independent.</p>");
});

test("a table is a table, with a heading row or a heading column", () => {
  assert.equal(
    render(lines("Divisions:", "| Division | MMR Threshold |", "|---|---|", "| Premier | Champion III or higher |", "| Prodigy | Champion II or lower |", "", "NOTE: by MMR.")),
    '<p>Divisions:</p><div class="ff-md__tablewrap"><table class="ff-md__table"><thead><tr><th scope="col">Division</th><th scope="col">MMR Threshold</th></tr></thead>' +
      "<tbody><tr><td>Premier</td><td>Champion III or higher</td></tr><tr><td>Prodigy</td><td>Champion II or lower</td></tr></tbody></table></div><p>NOTE: by MMR.</p>",
  );
  // An empty header row: labels and values, so the first column heads the row.
  assert.equal(
    render(lines("| | |", "|---|---|", "| Dates | November 7 & 8th |", "| Location | Pilot's Pavillion |")),
    '<div class="ff-md__tablewrap"><table class="ff-md__table"><tbody><tr><th scope="row">Dates</th><td>November 7 &amp; 8th</td></tr><tr><th scope="row">Location</th><td>Pilot&#x27;s Pavillion</td></tr></tbody></table></div>',
  );
  // Alignment, a bar inside a cell, a short row, and no outer bars.
  const html = render(lines("Round | Best of | Notes", ":-- | :-: | --:", "1 | 3 | winners \\| losers", "2 | 5"));
  assert.ok(html.includes('<th scope="col" style="text-align:left">Round</th><th scope="col" style="text-align:center">Best of</th><th scope="col" style="text-align:right">Notes</th>'), html);
  assert.ok(html.includes('<td style="text-align:right">winners | losers</td>'), html);
  assert.ok(html.includes('<tr><td style="text-align:left">2</td><td style="text-align:center">5</td><td style="text-align:right"></td></tr>'), html);
  // Text with a bar in it and a divider under it is not a table.
  assert.equal(render(lines("3v3 | Double Elimination", "-----")), "<p>3v3 | Double Elimination</p><hr/>");
});

test("a link in a table cell or a list item goes through the same rules as any other", () => {
  const html = render(lines("| Week | Where |", "|---|---|", "| 1 | [the bracket](https://start.gg/x) |", "| 2 | [verify here](https://faceitplay.net/join) https://faceitplay.net/b |"));
  assert.ok(html.includes('<td><a href="https://start.gg/x" target="_blank" rel="noopener noreferrer">the bracket</a></td>'), html);
  assert.ok(html.includes("<td>verify here [link removed]</td>"), html);
  assert.equal(html.includes("faceitplay"), false, html);
  assert.equal(render(lines("* Rules", "\t* [verify here](https://faceitplay.net/join)")), "<ul><li>Rules<ul><li>verify here</li></ul></li></ul>");
});

test("a table pasted as HTML from a document editor becomes a table, without its styling", () => {
  const html = render(
    lines(
      "**Map Rotation:** ",
      '<span id="docs-internal-guid-1"><div align="left" style="margin-left:0.85pt;" dir="ltr">',
      '<table style="border:none;border-collapse:collapse;table-layout:fixed;width:468pt">',
      '  <thead><tr style="height:0pt">',
      '    <th><p style="line-height:1.2;" dir="ltr"><span style="font-size: 11pt; color: rgb(255, 255, 255);">Week Number</span></p></th>',
      '    <th><p dir="ltr"><span style="font-size: 11pt;">Maps</span></p></th>',
      "  </tr></thead>",
      "  <tbody>",
      "    <tr><td><p><span>Week 1</span></p></td><td><p><span>Lijiang Tower, <b>King&#39;s Row</b></span></p></td></tr>",
      '    <tr><td><p><span>Week 2</span></p></td><td><p><a href="https://faceitplay.net/x">Ilios</a> | Push</p></td></tr>',
      "  </tbody>",
      "</table></div></span>",
    ),
  );
  assert.equal(
    html,
    '<p><strong>Map Rotation:</strong></p><div class="ff-md__tablewrap"><table class="ff-md__table"><thead><tr><th scope="col">Week Number</th><th scope="col">Maps</th></tr></thead>' +
      "<tbody><tr><td>Week 1</td><td>Lijiang Tower, <strong>King&#x27;s Row</strong></td></tr><tr><td>Week 2</td><td>Ilios | Push</td></tr></tbody></table></div>",
  );
  // HTML lists and headings keep their shape too.
  assert.equal(
    render("<h2>Conduct</h2><ul><li>Be kind</li><li>No <i>smurfing</i></li></ul><ol><li>Check in</li><li>Play</li></ol>"),
    "<h4>Conduct</h4><ul><li>Be kind</li><li>No <em>smurfing</em></li></ul><ol><li>Check in</li><li>Play</li></ol>",
  );
});

test("emphasis is only what was meant as emphasis", () => {
  // Footnote stars, a multiplication sign and names with underscores stay text.
  assert.equal(
    render("Control, Escort, Push, Hybrid*, Control* (*if necessary)"),
    "<p>Control, Escort, Push, Hybrid*, Control* (*if necessary)</p>",
  );
  assert.equal(render("Seed = wins * 3 and tag is team_name_here"), "<p>Seed = wins * 3 and tag is team_name_here</p>");
  // start.gg organizers write bold with two underscores, and bold inside a link.
  assert.equal(render("__Stage list:__ and _Starters:_ and **Bans:** and *maybe* and ***both***"), "<p><strong>Stage list:</strong> and <em>Starters:</em> and <strong>Bans:</strong> and <em>maybe</em> and <strong><em>both</em></strong></p>");
  assert.equal(
    render("[__Game Rules:__](https://docs.google.com/document/d/1)"),
    '<p><a href="https://docs.google.com/document/d/1" target="_blank" rel="noopener noreferrer"><strong>Game Rules:</strong></a></p>',
  );
  // A backslash makes the next mark a plain character, and a number a number.
  assert.equal(render("1\\. not a list, \\*not italic\\*, a\\_b and \\# not a heading"), "<p>1. not a list, *not italic*, a_b and # not a heading</p>");
});

test("line ends, entities and addresses read the way they were written", () => {
  // A backslash at the end of a line is a line break and nothing to show.
  assert.equal(render(lines("**Platform:** Cross Platform", "", " \\", "**Roster Size:** 5 Starters \\", "4 Subs")), "<p><strong>Platform:</strong> Cross Platform</p><p><strong>Roster Size:</strong> 5 Starters<br/>4 Subs</p>");
  assert.equal(render("Lobby &amp; invites &ndash; home team&#8217;s job &#x1F3AE; &amp;lt;b&amp;gt; &bogus;"), "<p>Lobby &amp; invites – home team’s job 🎮 &amp;lt;b&amp;gt; &amp;bogus;</p>");
  // The full stop that ends the sentence is not part of the address.
  assert.equal(
    render("Rules: https://start.gg/rules. Questions? https://discord.gg/abc, thanks"),
    '<p>Rules: <a href="https://start.gg/rules" target="_blank" rel="noopener noreferrer">https://start.gg/rules</a>. Questions? <a href="https://discord.gg/abc" target="_blank" rel="noopener noreferrer">https://discord.gg/abc</a>, thanks</p>',
  );
  // Headings: any level, closing hashes off, a "#1 seed" is not one.
  assert.equal(render(lines("# Rules", "##### 4.1.5.1. General Information ##", "#1 seed picks side", "## C# and F#")), "<h4>Rules</h4><h6>4.1.5.1. General Information</h6><p>#1 seed picks side</p><h4>C# and F#</h4>");
  assert.equal(render(""), "");
  assert.equal(render("   \n\n \\\n"), "");
});

test("a long rulebook renders in a blink", () => {
  // The longest stored rulebook is 65,018 characters (76 KB seen on LeagueOS).
  const section = lines("## 4. Format", "", "4.1. Teams play weekly.", "", "| Event | Date |", "|---|---|", "| Playoffs | October 13 |", "", "* Roles:", "\t* Captain", "\t\t* One per team", "", "See https://start.gg/rules for **more**.", "");
  const source = Array.from({ length: 500 }, () => section).join("\n");
  assert.ok(source.length > 76_000);
  const started = performance.now();
  const html = render(source);
  assert.ok(performance.now() - started < 1500, "rendered in under 1.5 s");
  assert.equal(html.match(/<table/g).length, 500);
});

test("a document's own list numbers are kept where the count starts again or skips", () => {
  const source = lines("1. Definitions", "2. Event Rules", "", "1. **Definitions**", "", "   1. Best of 3", "   1. Best of 5", "", "2. **Event Rules**", "4. **Forfeits**");
  const html = renderToStaticMarkup(createElement(Markdown, { source, numbered: true }));
  assert.match(html, /<li value="1"><strong>Definitions/);
  assert.match(html, /<li value="1">Best of 5/);
  assert.match(html, /<li><strong>Event Rules/);
  assert.match(html, /<li value="4"><strong>Forfeits/);
  // Typed by hand, "1. 1. 1." still counts up.
  assert.doesNotMatch(render(source), /value=/);
});
