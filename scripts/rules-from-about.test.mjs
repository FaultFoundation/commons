import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The reader that finds rules typed out on a tournament's own page
// (lib/rules-from-about.ts). Each case is a shape stored text has, taken from
// the pages it was hand-checked on (2026-12-30): what it must take, and what
// sits beside rules on the same pages and must be left.
const source = readFileSync(resolve(import.meta.dirname, "../lib/rules-from-about.ts"), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const lib = {};
runInNewContext(code, { exports: lib, URL });
const { rulesFromAbout } = lib;

const md = (content, title = null) => ({ type: "md", content, title });
const page = (...widgets) => [{ title: null, columns: [widgets] }];
const read = (...widgets) => rulesFromAbout(page(...widgets), null).sections;
const headings = (sections) => [...sections].map((section) => section.heading);
const all = (sections) => sections.map((section) => section.text).join("\n");

test("a box titled Rules is copied whole, with its prizes and schedule", () => {
  const rules = "- 3 stocks, 7 minutes\n- Best of 3 until top 8\n- Players 10 minutes late are disqualified\n\n## Prizes\n1st: $50\n2nd: $20\n\n## Schedule\n6:00 PM doors open";
  const sections = read(md(rules, "Rules"));
  assert.deepEqual(headings(sections), ["Rules"]);
  assert.equal(all(sections), rules);
});

test("a Rules heading on a longer page ends where the next part begins", () => {
  const text = all(read(md("# Rules\n- 3 stocks, 7 minutes\n- Best of 3 until top 8\n\n# Prizes\n1st: $50\n2nd: $20\n\n# Schedule\n6:00 PM doors open")));
  assert.match(text, /3 stocks/);
  assert.doesNotMatch(text, /\$50|doors open/);
});

test("a Rules heading keeps the smaller headings under it", () => {
  const rules = "## Registration\nThis tournament is NA only. Join the Discord to enter.\n\n## Match format\nBest of 3 until top 8, then best of 5\n\n## Deciding winners\n\n#### Sudden death\nThe player with the lower percentage wins the match.\n\n## Settings\n3 stocks, 7 minutes, items off";
  const sections = read(md("# Rules\n" + rules + "\n\n## Parking\nParking is free behind the building."));
  assert.deepEqual(headings(sections), ["Rules"]);
  assert.equal(all(sections), rules);
});

test("a box alone in a row titled Rules is copied whole", () => {
  const rules = "- 3 stocks, 7 minutes\n- Best of 3 until top 8\n\n1st: $50\n2nd: $20";
  const sections = rulesFromAbout([{ title: "Rules", columns: [[md(rules)]] }], null).sections;
  assert.equal(all(sections), rules);
});

test("plain rules between other rules are not dropped", () => {
  const text = all(read(md("Counterpick Stages\n\nSmashville, Town and City, Kalos Pokemon League\n\nThe winner of the previous game bans 3 stages and the loser picks from the rest.\n\nThe same stage may be played again if both players agree to it.\n\nSudden Death\n\nIf a game goes to sudden death, the winner is determined by stocks and percentage.\n\nAnyone who is not present 10 minutes after the scheduled start is disqualified.")));
  assert.match(text, /goes to sudden death/);
});

test("a rule that does not say who it is about is left out", () => {
  assert.equal(all(read(md("# FAQ\n\n- **Can we leave our child by themselves?**\n  - If they are under the age of 13, they must be accompanied by an adult at all times."))).startsWith("- If they"), false);
});

test("a box with rules for two games is not named after one of them", () => {
  const box = "## Ultimate\n- 3 stocks\n- 7 minutes\n- Best of 3\n\n## Melee\n- 4 stocks\n- 8 minutes\n- Best of 3";
  assert.deepEqual(headings(read(md(box, "Rulesets"))), ["Rulesets"]);
});

test("a rules title over something that is not rules shows nothing", () => {
  assert.deepEqual(headings(read(md("Follow us on social media and join the Discord for news!", "Rules"))), []);
  assert.deepEqual(headings(read(md("# Rules\nDoors open at 6 PM. Parking is behind the building."))), []);
});

test("a page about a venue, prizes and sign-up shows nothing", () => {
  assert.deepEqual(headings(read(md("# Venue\n123 Main St. Doors open at 5 PM.\n\n# Entry\n$10 at the door.\n\n# Prizes\n1st 60%, 2nd 30%, 3rd 10%"))), []);
});

test("starters beside counterpicks are both read", () => {
  const sections = read(md("Starters: BF Smashville Town and City PS2 and Small BF\nCounterpicks: FD Hollow Bastion Kalos"));
  assert.match(all(sections), /Starters: BF[\s\S]*Counterpicks: FD/);
});

test("a section that only points at a list above it is not a section", () => {
  assert.doesNotMatch(all(read(md("# Stage List\n(See stage list above)\n\n# Rules\n- 3 stocks\n- 7 minutes\n- Best of 3"))), /See stage list above/);
});

test("rules in other languages are read", () => {
  assert.equal(read(md("# Règlement\n- 3 vies, 7 minutes\n- Bo3 jusqu'au top 8\n- 10 minutes de retard : disqualification")).length, 1);
  assert.equal(read(md("# 大会ルール\n- 3ストック\n- 制限時間7分\n- 2本先取")).length, 1);
});

test("a description is read when there is no layout", () => {
  const { sections } = rulesFromAbout([], "Welcome!\n\n### Rules\n* Single elimination, best of 1\n* Cheating means disqualification\n* Teams must be ready 10 minutes before the match\n\n### Prizes\n1st: 100 EUR");
  assert.deepEqual(headings(sections), ["Rules"]);
  assert.doesNotMatch(all(sections), /100 EUR/);
});

test("rules about the prizes are not rules of play", () => {
  assert.deepEqual(headings(read(md("Prizes are given after each match, to each player of the winning team, including a substitute player.", "REWARDS RULES"))), []);
});

test("a box about something else under a rules row is left out", () => {
  const row = (...boxes) => [{ title: "Event Rules", titleFrom: "row", columns: [boxes] }];
  assert.deepEqual(headings(rulesFromAbout(row(md("Want to support us while getting perks? All tiers get the preregistration perk!", "Patreon")), null).sections), []);
  assert.match(all(rulesFromAbout(row(md("- 3 stocks\n- 7 minutes\n- Best of 3", "Settings"), md("* If any unforeseen situations occur, judgement of the TOs is final!\n* The TO reserves the right to alter rules or format during the tournament.", "Final Rulings")), null).sections), /Final Rulings/);
});

test("a passage does not end on the title of a part that was left out", () => {
  const text = all(read(md("- 3 stocks, 7 minutes\n- Best of 3 until top 8\n\n**Cost**\n- $5 venue fee\n- $5 entry fee")));
  assert.match(text, /3 stocks/);
  assert.doesNotMatch(text, /Cost|venue fee/);
});

test("a numbered list starts at its first point", () => {
  const text = all(read(md("#### REGRAS\n1. O PC do stream fica com a mesa da organização\n2. Jogador ausente por 15 minutos toma DQ no set\n3. Partidas em melhor de 3")));
  assert.match(text, /^1\. O PC/);
});

test("the starters over a titled counterpick list are shown with it", () => {
  const sections = read(md("# Starting Stages:\n### Battlefield\n### Yoshi's Story\n### Dreamland 64\n# Counterpicks:\n### Pokemon Stadium\n# Other Rules:\nTimer MUST be set to 8 Minutes.\nWobbling is BANNED."));
  assert.deepEqual(headings(sections), ["Rules", "Counterpicks", "Other Rules"]);
  assert.match(sections[0].text, /Battlefield[\s\S]*Yoshi's Story[\s\S]*Dreamland 64/);
  assert.match(sections[1].text, /Pokemon Stadium/);
});

test("rules for two games on one page say which game each is for", () => {
  const rules = (stocks, minutes) => `# Rules\n- ${stocks} stocks\n- ${minutes} minutes\n- Best of 3 until top 8`;
  const found = headings(read(md(rules(3, 7), "Ultimate Information"), md(rules(4, 8), "Melee Information")));
  assert.equal(found.length, 2);
  assert.match(found[0], /^Ultimate: /);
  assert.match(found[1], /^Melee: /);
});

test("a contact line beside untitled rules is not taken in", () => {
  const text = all(read(md("Welcome to our local!\n###### | Connect with us. Reach out to the coach on **Discord** to learn more!\n**Information:**\n[Ruleset]  ***Riptide 2025***.\n-- 3 Stocks, 7 minutes, 1-2-1 Striking, Character First, No DSR, No Hazards.\n**Starters:**\n-\n- Battlefield, Small Battlefield, Pokemon Stadium 2, Smashville, Town & City\n**Counterpicks:**\n-\n- Final Destination, Hollow Bastion, Kalos Pokemon League")));
  assert.match(text, /3 Stocks/);
  assert.doesNotMatch(text, /coach/);
});

test("an invitation inside a passage is left out", () => {
  const text = all(read(md("- 3 stocks\n- 7 minutes\n- Best of 3 until top 8\n\n## Why play at our fest?\n- **Community:** Connect with fellow players and cheer on your friends.\n- **Glory:** Prove your skills in front of a crowd.")));
  assert.match(text, /7 minutes/);
  assert.doesNotMatch(text, /Community|Glory|Why play/);
});

test("a ruleset title over chat or a schedule shows nothing", () => {
  assert.deepEqual(headings(read(md("Every Other Thursday @ 7:00 EST (Registration closes 30 minutes prior)", "1v1 Coinbox Ruleset"))), []);
});

test("a section the organizer titled as rules is copied as written", () => {
  const rules = "This is our first time hosting. Come ready to have a fun time.\n\n- 3 stocks\n- 7 minutes\n- Best of 3 until top 8. The prize pool is $200.\n\nGood luck and have fun!!";
  assert.equal(all(read(md(rules, "Rules"))), rules);
});

test("plainly worded house rules under a rules title are kept", () => {
  assert.match(all(read(md("- 3 stocks\n- 7 minutes\n\n## Player Eligibility\nThis event is region locked to North America.\n\n## Mii Clause\nAny moveset may be used.", "Rules"))), /region locked[\s\S]*moveset/);
});

test("rules are shown whole, with nothing missing from the middle", () => {
  const rules = "- 3 stocks\n- 7 minutes\n- Keep the noise down after nine\n- Leave the chairs where they are\n- Best of 3 until top 8\n- Winner reports the score";
  assert.equal(all(read(md(rules, "Rules"))), rules);
});

test("a penalty stays though it names money", () => {
  assert.match(all(read(md("- 3 stocks\n- 7 minutes\n- Players caught splitting a payout are disqualified and banned", "Rules"))), /splitting a payout/);
});

test("a label in the middle of the settings does not split them", () => {
  const sections = read(md("# Rules\nStocks: 3\nTimer: 7 Minutes\nStage Selection:\nItems: Off and None\nStage Hazards: Off"));
  assert.deepEqual(headings(sections), ["Rules"]);
  assert.match(all(sections), /Stage Selection:\nItems: Off/);
});

test("a list the page leads in as its rules is read without a title", () => {
  const text = all(read(md("Welcome to our weekly!\n\nThe rules are strict here, these are the important ones:\n- Players under 16 must bring an adult\n- Insults are forbidden\n- Do not start a match before the organizer calls it, or you will be disqualified")));
  assert.match(text, /under 16[\s\S]*Insults[\s\S]*disqualified/);
  assert.doesNotMatch(text, /Welcome/);
});

test("a rules box that points at the picture after it shows the picture", () => {
  const sections = read(md("Please see the image below.", "Tournament Rules"), { type: "img", url: "https://example.com/rules.png", title: null });
  assert.deepEqual(headings(sections), ["Tournament Rules"]);
  assert.equal(sections[0].pictures.length, 1);
});

test("a rule keeps the sentence it speaks of", () => {
  assert.match(all(read(md("* **All high school students can participate!** You will be removed from bracket if you don't meet this requirement."))), /high school students/);
});

test("one plain rule in an invitation is read, and the invitation is not", () => {
  const text = all(read(md("Torneo quincenal con premio de $500 al primer lugar.\n\nProhibido el multitorneo o multicuentas.")));
  assert.match(text, /multicuentas/);
  assert.doesNotMatch(text, /quincenal/);
});

test("a captioned stage list picture on its own line stays with the rules", () => {
  assert.match(all(read(md("# Ruleset\n4 stocks, 8 minutes, items off.\n\n![Stagelist](https://example.com/stages.png)\n\n# Prizes\n1st: $50"))), /items off\.\n\n!\[Stagelist\]/);
});

test("a prize or closing line is left out where no title says rules", () => {
  const text = all(read(md("Double elimination, best of 3 until top 8.\nThe prize pool is $200 and first place takes sixty percent.\nGood luck and have fun!!")));
  assert.match(text, /best of 3 until top 8/);
  assert.doesNotMatch(text, /\$200|Good luck/);
});

test("a rule said in passing is read without the invitation around it", () => {
  const text = all(read(md("## Come join us at the library!\n\n### All sets will be best of 3s except for top 4, which will be best of 5s.\n\n### If you bring a setup you will get a cookie")));
  assert.match(text, /best of 3s except/);
  assert.doesNotMatch(text, /cookie|library/);
});

test("a list of ranking points is not rules", () => {
  assert.equal(read(md("### Each Best of 3 sets\n- 1st game won - 45 Pts\n- 2nd game won - 55 Pts", "Winners Side Points")).length, 0);
});

test("a setup wish list under the format is left out", () => {
  const text = all(read(md("* Double Elimination bracket.\n* BO5 all the way.\n***\n# PLEASE BRING YOUR SETUP\nTo get more friendlies, please bring your setup.\n## A setup generally includes:\nNintendo Switch with dock, HDMI cable", "Format")));
  assert.match(text, /BO5/);
  assert.doesNotMatch(text, /HDMI|friendlies/);
});

test("prizes in the middle of a rules list do not end it", () => {
  const text = all(read(md("REGLAS\nCada equipo debe hacer check-in 10 minutos antes.\n\nLos premios son:\n1vs1 - 30€\n\nSe dará un margen de 5 minutos, después el jugador será eliminado.\n\nNo está permitido el comportamiento tóxico.\n\nEstá prohibido fumar en el local.\n\nLos jugadores menores de 14 años deben venir acompañados de un adulto.\n\nNo se permite hacer trampas, el jugador será descalificado.")));
  assert.match(text, /30€[\s\S]*margen de 5 minutos[\s\S]*fumar/);
});

test("a box that only says Ruleset heads the titled boxes after it", () => {
  const text = all(read(md("# RULESET"), md("- 3 Stock\n- 8 Minutes\n- Items: Off", "Game Settings"), md("### Allowed Controllers:\n- Nintendo GameCube\n- SmashBox\n### Mii Fighters:\n- All moveset combinations are legal", "Generals")));
  assert.match(text, /SmashBox/);
});

test("a list of settings in tags is shown whole", () => {
  const text = all(read(md("Tous les sets sont en BO3.\n\n<ul>\n<li>3 STOCKS</li>\n<li>EJECTION 1.0</li>\n<li>PAS D'ITEMS</li>\n</ul>")));
  assert.match(text, /STOCKS[\s\S]*EJECTION 1\.0[\s\S]*ITEMS/);
});

test("the hours of the day are not rules", () => {
  assert.equal(read(md("1030 - 1100 hrs: Registration\n1100 - 1300 hrs: Four rounds of Swiss\n1300 - 1400 hrs: Lunch Break")).length, 0);
});

test("a rule about countries that are only in a picture is left out", () => {
  assert.equal(read(md("ONLY THE RESIDENTS OF THESE COUNTRIES CAN PARTICIPATE")).length, 0);
});

test("the word for rules is known in the languages seen less often", () => {
  const ka = read(md("მატჩები გაისტრიმება არხზე\nწესები:\n\nყველა მატჩი გაიმართება B.O 3 ფორმატში\nდაგვიანება ჩაითვლება ავტომატურ წაგებად"));
  assert.equal(ka.length, 1);
  assert.match(ka[0].text, /დაგვიანება/);
});

test("a rules title with only a note that the rules moved is left out", () => {
  assert.equal(read(md("# Rules\n* **Rules Have Been Moved To Individual Sections**")).length, 0);
});

test("an event said to have no rules is not a rule", () => {
  assert.equal(read(md("The ULTIMATE CHAOS bracket. A side event where there is no rules and everything is legal.")).length, 0);
});

test("a rules title in the middle of plain text heads the settings under it", () => {
  const text = all(read(md("Preise Turnier 1\n1.\n2.\nRegeln\nStart 13 uhr\n1 Vs. 1\nDouble elimination\nBest of 3\nZeit 7 Minuten\n3 Stocks\nStages\nBrücke von Eldin\nBoxring\nTurnier 2\n1Vs1\nBest of 3\nZeit 8min\n3 Stocks")));
  assert.match(text, /Double elimination[\s\S]*Boxring/);
});

test("a title with only a stand-in under it is left out", () => {
  assert.equal(read(md("TBD", "Covid rules")).length, 0);
  assert.equal(read(md("Will be offering $1 bo1, $2 bo3 and $3 bo5 coaching sessions to anyone", "Coaching")).length, 0);
});

test("a perk for the winner and a potluck are not rules", () => {
  assert.equal(read(md("**What do I get out of it?**\n-The winner will be able to choose their pool at NANG 5.")).length, 0);
  assert.equal(read(md("# If you are able to, please bring a Drink or Food item for a Potluck! Cutlery, Napkins, Cups, and Plates will be provided.")).length, 0);
});

test("one line with no title over it has to say a whole rule", () => {
  assert.equal(read(md("Prueba que eres el mejor de la ciudad compitiendo en el formato 1v1 donde se medirá tu habilidad como jugador.")).length, 0);
  assert.equal(read(md("Please make sure you respect the Venue!\nFailure to comply could result in a DQ or ban")).length, 0);
  assert.equal(read(md("<ul>\n<li><b>Tournament Starts :</b> 13h10</li>\n<li><b>Top 8 (BO5) :</b> 16h</li>\n</ul>")).length, 0);
  assert.match(all(read(md("Come play with us!\nAll sets are best of 5."))), /best of 5/);
});

test("a sentence that leans on the one before it brings it along", () => {
  assert.match(all(read(md("Masks are MANDATORY! From now on you may be asked to leave if you are not wearing one."))), /MANDATORY! From now on/);
});

test("what is prohibited is shown with its list", () => {
  const text = all(read(md("# Refund Policy\n* Refunds will be processed up until 11:59PM EST on 3/15\n# Prohibited items for this event\n* Weapons of any kind, including firearms, knives, and other sharp objects\n* Explosives, fireworks, and other hazardous materials\n* Outside food and drinks (empty water bottles are permitted)")));
  assert.match(text, /Weapons[\s\S]*Outside food/);
  assert.doesNotMatch(text, /refunds/i);
});

test("talk before the first rule and after the last one is cut when no title vouches for it", () => {
  const text = all(read(md("A last minute series created after I broke my monitor. I guess my monitor should have weaved.\nLAN ONLY\nIf you lag you will be asked to send a picture of your Lan adapter\nIf you enter knowing you do not have lan you will no longer be able to join future events.")));
  assert.match(text, /^LAN ONLY/);
  assert.doesNotMatch(text, /monitor/);
});

test("a format ends before the talk about the organizer", () => {
  const text = all(read(md("Format:\n- Single Elimination\n- bo3 Matches\n- bo5 Grand Final\nAcme Education includes turnkey esports coaching and education services geared to middle and high school students. Acme sought to provide a robust esports program. The focus would not simply be students having fun while playing video games together, rather an educational experience for all of them.")));
  assert.match(text, /bo5 Grand Final$/);
});

test("a list that is announced and never comes is left out", () => {
  assert.equal(read(md("Following players **are not allowed** to participate:")).length, 0);
});

test("what the venue sells is not a rule", () => {
  assert.equal(read(md("Venue sells food, drinks, and alcohol (Must be 21+ and have ID).")).length, 0);
});

test("everything between a rules title and the last rule is shown", () => {
  const text = all(read(md("Best of 5 begins in Top 12\n\nSWT Ruleset\n\nFor out of region players, please refer to our connection test rules below\n\n---------------------\n\nFor out of region players wanting to enter:\n\n-Max ping within region will be frame dropping with 64 ping/8 buffer\n-Out of region players will require a connection test. If you are dropping frames with 8 buffer, you will not be allowed to enter")));
  assert.match(text, /rules below[\s\S]*wanting to enter:[\s\S]*Max ping[\s\S]*not be allowed to enter/);
});

test("the settings after \"here are the rules\" are all shown", () => {
  const text = all(read(md("Y'all know the rules, but I'm gonna say them again. Here are the rules.\n\nStock: 3\n\nTime: 8 Minutes\n\nStages: Frostbite 2020\n\nItems: None\n\nHazards: Off")));
  assert.match(text, /Stock: 3[\s\S]*Time: 8[\s\S]*Frostbite[\s\S]*Hazards: Off/);
});

test("a table of results is not the scoring rules", () => {
  assert.equal(read(md("# Scoring\n## Group 1\n| # | TEAM | WIN | LOSS | TIES | RECORD | PTS |\n| --- | --- | --- | --- | --- | --- | --- |\n| 1 | Up and Coming | 2 | 0 | 1 | 2-0-1 | 7 |\n| 2 | Gucci | 0 | 0 | 3 | 0-0-3 | 3 |")).length, 0);
});

test("a round in the plan of the day is not a rule", () => {
  assert.equal(read(md("### ◆14:20〜16:20\nWAVE B\n### ◆16:30〜\nTOP8開始（BO5）\n### ◆〜21:00\n完全撤収")).length, 0);
});

test("where and when it is held is not a rule", () => {
  assert.equal(read(md("Il secondo torneo mensile si terrà a Bari, con Bracket di Guilty Gear Strive, Super Smash Bros. Ultimate e Round Robin di MBAACC!")).length, 0);
});

test("a list that untitled text calls these rules is shown whole", () => {
  const text = all(read(md("- Portez votre masque lorsque vous êtes à l'intérieur de la venue.\n- Appliquez du gel hydroalcoolique régulièrement.\n- L'emprunt de manette est strictement interdit\n\nEn cas de non respect d'une de ces règles, nous nous réservons le droit de vous expulser de l'enceinte de la venue.")));
  assert.match(text, /masque[\s\S]*gel[\s\S]*manette[\s\S]*expulser/);
});

test("a line about the winners brings its twin about the losers", () => {
  const text = all(read(md("### NOTE\n- End of the 1st round of winners to arrive for first match; will be sent to losers if fail to arrive within 5 mins by then\n- End of the 1st round of losers to arrive for losers match; will be DQ'ed if fail to arrive within 5 mins by then")));
  assert.match(text, /round of winners[\s\S]*round of losers/);
});

test("a format does not end on the title of the next part", () => {
  const text = all(read(md("Format\n\nEntrants: 8 or more; Double Elimination, under 8; Round Robin\n\nWhere\n\nMelee Discord, streamed on Twitch\n\nRules\n\nNo Wobbling, 60 LGL Limit\n\nStarts Bo3, Top 8 is Bo5.")));
  assert.doesNotMatch(text, /Where/);
  assert.match(text, /No Wobbling/);
});

test("a line that announces requirements has its list", () => {
  const text = all(read(md("Here are the requirements to enter, if you do not fulfil the criteria **you will be removed from the bracket**\n\n* You are a player from the EU\n* You have a **LAN cable** and a solid connection\n* You must join the Discord\n\nAll the sets until top 5 will be **Best of 3**.")));
  assert.match(text, /player from the EU[\s\S]*LAN cable[\s\S]*Best of 3/);
});

test("the winner's choice keeps the sentence before it", () => {
  const text = all(rulesFromAbout([...page(md("## Le choix des gentlemen stages se fait après le premier pierre-feuille-ciseaux. Le gagnant choisit un stage à rajouter à la liste, puis le perdant fait de même. Les stages sélectionnés restent les mêmes pour la durée du BO.")), { title: "Règlement", titleFrom: "box", columns: [[]] }], null).sections);
  assert.match(text, /gentlemen stages[\s\S]*gagnant choisit/);
});

test("talk under a format is not shown as the format", () => {
  const text = all(read(md("Formato: Singles - Doble eliminación\n\nYa seas un competidor buscando dejar tu huella o un fanático listo para vibrar con cada stock, este torneo será una experiencia inolvidable. ¡Demuestra tu habilidad, representa tu ciudad y conviértete en leyenda!")));
  assert.doesNotMatch(text, /inolvidable/);
});

test("one clear rule on a page with no other is found", () => {
  for (const [line, want] of [
    ["**Top 8 Is B05**", /B05/],
    ["DELAY MOD IS ALLOWED COMPLETELY", /DELAY MOD/],
    ["## Entrants must be aged 16+", /16\+/],
    ["Después de las 12pm, los participantes no presentes serán descalificados.", /descalificados/],
    ["Es wird mit Steveklausel gespielt. Das bedeutet, sobald jemand Steve auswählt, darf er keine Stages mehr bannen oder auswählen.", /Steveklausel[\s\S]*bannen/],
  ]) assert.match(all(read(md(`Welcome to our weekly!\n\n${line}\n\nSee you there!`))), want);
});

test("the day's plan is not one clear rule", () => {
  assert.equal(read(md("* 18h: Fim da Ladder, realiza-se um último set Bo5 entre o 1º e 2º lugar para determinar o vencedor.")).length, 0);
});

test("only a section the organizer titled as rules is marked for the site", () => {
  const marks = (...widgets) => [...read(...widgets)].map((section) => section.titled);
  assert.deepEqual(marks(md("- 3 stocks, 7 minutes\n- Best of 3 until top 8", "Venue & Tournament Rules")), [true]);
  assert.deepEqual(marks(md("Welcome!\n\n## Ruleset\n- 3 stocks, 7 minutes\n- Best of 3 until top 8")), [true]);
  assert.deepEqual(marks(md("- 3 stocks, 7 minutes\n- Best of 3 until top 8", "大会ルール")), [true]);
  assert.deepEqual(marks(md("Welcome to our weekly!\n\n**Top 8 Is B05**\n\nSee you there!")), [false]);
  assert.deepEqual(marks(md("- Best of 3 until top 8\n- Double elimination, top 8 best of 5", "Format")), [false]);
});

test("a titled section keeps its schedule and its age limit", () => {
  const rules = "13:00: Player meeting\n16:00: Brackets start\n\nMatches will be bo3 in pools then bo5 in top 8.\nAs this event is hosted at a bar it will be 18+\nRefunds will be unavailable after Sunday.";
  const sections = read(md(rules, "Schedule and Rules"));
  assert.equal(all(sections), rules);
  assert.equal(sections[0].titled, true);
});

test("pictures given by reference keep their address", () => {
  const text = all(read(md("- ![Battlefield][Battle] Battlefield\n- Final Destination\n- Smashville\n\n[Battle]: https://example.com/b.png", "Stagelist rules")));
  assert.match(text, /\(https:\/\/example\.com\/b\.png\)/);
  assert.doesNotMatch(text, /\[Battle\]:/);
});

test("the stage list under a titled section is marked with it, a price list is not", () => {
  const marks = (...widgets) => [...read(...widgets)].map((section) => [section.heading, section.titled]);
  assert.deepEqual(marks(md("Welcome!\n\n**Ruleset**\n- 3 stocks, 7 minutes\n- Items off\n\n**Counterpicks**\n- Final Destination\n- Kalos Pokemon League\n- Town and City")), [["Ruleset", true], ["Counterpicks", true]]);
  assert.deepEqual(marks(md("**Smash Realm Ruleset**\n\n## Venue Fee - $7\n## Division II - $3 (Current AND former PR players are BANNED)")).filter(([, titled]) => titled), []);
});
