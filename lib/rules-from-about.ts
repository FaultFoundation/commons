// Rules an organizer wrote on the tournament's own page instead of in the
// platform's rules fields.
//
// Most start.gg organizers leave the rules fields empty and write the rules
// on the Details page: a titled box, a heading inside the text, a picture of
// the stage list, a link to a Google Doc. FACEIT's keyed API has no rules
// text at all, but its description often holds the format and settings under
// headings. Both texts are already stored (`about_layout`, `description`),
// so this reads them when the page is drawn: no request, no database change.
//
// THE BAR (owner, 2026-12-27): what the Rules tab shows must be rules, as
// near to always as plain matching gets. So nothing here guesses:
//   - a passage counts only under a heading, or in a titled box, whose own
//     words name rules, the format, the stage or map list, or conduct;
//   - a link counts only when its own text or its line names rules, or it is
//     a document inside such a passage, and never when it names a waiver, a
//     form, a map, a schedule or a sign-up;
//   - a picture counts only inside such a box or straight under such a
//     heading.
// Two facts have to agree before a passage is shown: a title (or a rulebook's
// own numbering) says it is rules, and the text itself holds what only rules
// hold (formats, stocks, bans, disqualification). Parts of a titled box that
// are about something else (prizes, schedule, venue, sign-up) are left out.
// Lines with no title are taken only when they carry that evidence by
// themselves. Pictures are returned too, but lib/external-tournaments.ts
// shows only the ones lib/rules-links.ts vouches for by their caption: an
// uncaptioned picture under "Ruleset" can be a banner.
//
// Pure and import-free (like lib/outbound-links.ts): the page, the scraper's
// tests and scripts/rules-from-about.test.mjs all run it. The caller checks
// every address against the outbound link rules before it is drawn.

export type AboutRulesWidget =
  | { type: "md"; content: string; title?: string | null }
  | { type: "img"; url: string; caption: string | null; link?: string | null; title?: string | null }
  | { type: "vid"; url: string; title?: string | null };

/** `titleFrom` says whose title `title` is: the row's own ("row"), or the
    first titled box's ("box", which then carries it too). Rows stored before
    the scraper kept each box's title have neither. */
export type AboutRulesRow = { title: string | null; titleFrom?: "row" | "box" | null; columns: AboutRulesWidget[][] };

export type AboutRulePicture = { url: string; caption: string | null; link: string | null };

export type AboutRuleSection = {
  /** `rules`: rules, format, stages, maps, settings. `conduct`: conduct,
      venue and lateness rules, shown under their own title. */
  kind: "rules" | "conduct";
  /** The organizer's own heading or box title. */
  heading: string;
  /** The passage as written (markdown), without its heading. */
  text: string;
  pictures: AboutRulePicture[];
  /** Read from a box whose title names more than rules ("Info & Rules"). */
  strict?: boolean;
  /** Found by what the lines say, with no title over them. */
  loose?: boolean;
};

export type AboutRuleLink = {
  url: string;
  label: string;
  /** `gdoc` and `pdf` can be read into our own format; `drive` and `page`
      stay links. */
  kind: "gdoc" | "pdf" | "drive" | "page";
};

export type AboutRules = { sections: AboutRuleSection[]; links: AboutRuleLink[] };

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

// Heading words that name rules. English first, then the languages the stored
// pages use most (Spanish, French, German, Norwegian, Italian, Portuguese,
// Japanese).
const RULES_WORDS: RegExp[] = [
  /\b(?:match|set|game|stage|stage (?:pick|select|strik|ban)\w*|(?:pick|veto|ban|strik)\w*) (?:procedures?|process)\b/,
  /\brule(?:s|set|sets|book|books)?\b/,
  /\bregla(?:s|mento)?\b/,
  /\br[eéè]gle(?:s|ments?)?\b/,
  /\bparam[eè]tres (?:de|du) (?:jeu|match|partie)\b/,
  /\bconfigura(?:ci[oó]n|ç[aã]o) (?:de|da|del|do) (?:la )?(?:partida|jogo|juego|lobby)\b/,
  /\bregel(?:n|s|werk|sett|verk)?\b/,
  /\p{L}{3,}regeln\b/u,
  /\btaisykl/,
  /\bspelregels\b/,
  /\bsäännöt\b/,
  /\breglur\b/,
  /\bszabály/,
  /规则|規則|规定|규칙/,
  /\bregler\b/,
  /\bregol(?:e|a|amento)\b/,
  /\bregra(?:s)?\b/,
  /\bregulamento\b/,
  /\bregulamin\b/,
  /\bnormativa\b/,
  /\bnormas\b/,
  /\bpravidla\b/,
  /\bpravila\b/,
  /\bzasady\b/,
  /правил/,
  /регламент/,
  /\bkural(?:lar|ları)\b/,
  /ルール/,
  /ステージリスト|スターターステージ|カウンター(?:ピック)?ステージ|ステージ選択/,
  /\bstage ?lists?\b/,
  /^(?:legal )?stages$/,
  /\b(?:legal|starter|counter[- ]?pick|banned) stages?\b/,
  /\bcounter[- ]?picks?\b/,
  /\bstage (?:striking|bans?|banning|selection)\b/,
  /\bmap (?:pool|picks?|bans?|veto|selection)\b/,
  /\bpick ?(?:\/|and|&)? ?bans?\b/,
  /\bmap list\b/,
  /\bbanned (?:operators|agents|characters|heroes|weapons|champions|legends|items|maps)\b/,
  /\b(?:game|match|lobby|tournament) settings\b/,
  /^settings$/,
  /\bgame ?mode(?:s)? and map/,
  /\bformat(?:o|s|ting)?\b/,
  /\b(?:hero|champion|agent|operator|character) (?:pool|bans?)\b/,
  /\bstructure\b.*\bformat\b/,
  /\b(?:point )?scoring\b/,
  /\btie-?break(?:er|ers)?\b/,
  /\bstalling\b/,
  // A house rule by the name of what it settles.
  /^(?:planking|wobbling|(?:input )?delay mod|region[- ]?lock(?: ?(?:\+|&|and) lan)?)$/,
  /\bcoaching\b/,
  /\bcontroller (?:rules|policy)\b/,
  /^maps$/,
  /\bmap order\b/,
  /\b(?:mode|map)s? (?:&|and) (?:mode|map)s?\b/,
  /\bpaus(?:e|es|ing)\b/,
  /\bdisqualif/,
  /\bdisputes?\b/,
  /\bpenalt(?:y|ies)\b/,
  /\bforfeits?\b/,
  /\bno[- ]shows?\b/,
  /\bsubstitut/,
  /\beligib/,
  /\bclauses?\b/,
];

const CONDUCT_WORDS: RegExp[] = [
  /\bcode of conduct\b/,
  /\bconduct\b/,
  /\bc[oó]digo de conducta\b/,
  /\bcodice di condotta\b/,
  /\bcode de conduite\b/,
  /\bverhaltens(?:kodex|regeln)\b/,
  /\b(?:venue|house|building|library|store|shop|bar) rules\b/,
  /\breglas de la casa\b/,
  /\b(?:reglas|normas|regole|regras) (?:del|de la|do|da) (?:venue|local|lugar|recinto|establecimiento|sala|bar)\b/,
  /\br[eè]gles (?:du|de la|de) (?:venue|lieu|local|salle|bar)\b/,
  /\bhuisregels\b/,
  /\bhausordnung\b/,
  /\bnormas de convivencia\b/,
  /\b(?:dq|disqualification|lateness|tardiness|late) (?:rule|rules|policy)\b/,
  /\b(?:general|event|community|venue|tournament|covid(?:-19)?|health|safety) polic(?:y|ies)\b/,
  /\blag ?\/ ?dq\b/,
  /\bharassment\b/,
  /\bsafety (?:policy|rules)\b/,
];

const WEAK_WORDS = /\bforfeits?\b|\bno[- ]shows?\b|\bpaus(?:e|es|ing)\b|\bdisputes?\b|\bpenalt(?:y|ies)\b|\bsubstitut\w*|\bcoaching\b|\bstalling\b|\bscoring\b/;
const STRONG_WORDS = /\brule|\bregl|\br[eè]gle|\bregel|\bregra|\bregol|\bstage|\bmap\b|\bsettings\b|\beligib|ルール/;
// "General Rules" says rules and nothing else; "General" beside any other
// word is the page's general text.
const MIXED_TITLE = /\bnew\b|\bnuevo\b|\bnouveau\b|\bneues?\b|\binfo(?:s|rmation|rmaci[oó]n|rmations|rmazioni)?\b|\bdetails\b|\bgeneral\b(?! (?:rules?|ruleset|guidelines|conduct)\b)|\babout\b|\bwelcome\b|\b(?:and|&|y|et|und|e) (?:schedule|prizes|prizing|payouts?|registration|horarios?|premios)\b/;
const STAGE_CONTEXT = /counter[- ]?pick|stage/i;

// A heading with one of these is something else, whatever other word it has.
const NOT_RULES_HEADING: RegExp[] = [
  /\bfaq\b/,
  /\bfrequently asked\b/,
  /\bpriz/,
  /\bpayouts?\b/,
  /\bfound here\b/,
  /\bsee\b.*\b(?:below|above|link)\b/,
  /\bschedule\b/,
  /\bhorario\b/,
  /\bregist(?:er|ration)\b/,
  /\bsign-?ups?\b/,
  /\bentry\b/,
  /\bstream(?:ing)?\b/,
  /\bwaiver\b/,
  /\bformat(?:o)? (?:de |of )?(?:pago|payment)\b/,
  // A CSS property ("column-rule"), not a rule.
  /[a-z]-rule\b/,
];

// Where a link or its line says one of these, it is not a ruleset: the forms,
// maps and schedules that sit beside rules on the same pages (2026-12-27).
const NOT_RULES_LINK: RegExp[] = [
  /\bwaiver/,
  /\bconsent\b/,
  /\brelease form\b/,
  /\bw-?9\b/,
  /\btax\b/,
  /\bforms?\b/,
  /\bformulario\b/,
  /\bsign-?ups?\b/,
  /\bregist/,
  /\bvods?\b/,
  /\btickets?\b/,
  /\bhotel\b/,
  /\bdonat/,
  /\bpower rankings?\b/,
  /\bresults\b/,
];

// These veto only a document that has no rules word of its own beside it
// ("rules and maps" is a ruleset; "campus map" inside a rules box is not).
const NOT_RULES_DOCUMENT: RegExp[] = [
  /\bmaps?\b(?! (?:pool|pick|ban|veto))/,
  /\bparking\b/,
  /\bdirections\b/,
  /\bschedule\b/,
  /\bbrackets?\b/,
  /\bmenu\b/,
  /\bfaq\b/,
];

const NOT_RULES_HOST = /(?:^|\.)(?:forms\.gle|discord\.gg|discord\.com|discordapp\.com|twitch\.tv|youtube\.com|youtu\.be|twitter\.com|x\.com|facebook\.com|instagram\.com|tiktok\.com|paypal\.com|paypal\.me|venmo\.com|cash\.app|maps\.app\.goo\.gl|goo\.gl|braacket\.com|challonge\.com|start\.gg|smash\.gg)$/;

// Link words are narrower than heading words: "format" beside a link says
// little, "rules" says what the link is.
const RULES_LINK_WORDS: RegExp[] = [
  /\brule(?:s|set|sets|book|books)\b/,
  /\breglas\b/,
  /\breglamento\b/,
  /\br[eéè]gles\b/,
  /\br[eéè]glement\b/,
  /\bregeln\b/,
  /\p{L}{3,}regeln\b/u,
  /\bregelsett\b/,
  /\btaisykl/,
  /\bregelwerk\b/,
  /\bregler\b/,
  /\bregole\b/,
  /\bregolamento\b/,
  /\bregras\b/,
  /\bregulamento\b/,
  /\bregulamin\b/,
  /\bnormativa\b/,
  /\bpravidla\b/,
  /правил/,
  /\bszabályzat\b/,
  /ルール/,
  /\bstage ?list\b/,
  /\bcode of conduct\b/,
];

// The text start.gg puts in a new page's first box, and passages that only
// send the reader somewhere else.
const PLACEHOLDER = /this page is fully customizable|add (?:a )?description here|lorem ipsum/i;
// "See the bottom of this page" in the other languages the pages use.
const POINTER_ELSEWHERE = /ご覧ください|下記|参照|\bver (?:m[aá]s )?abajo\b|\bvoir (?:ci-dessous|plus bas)\b|\bsiehe unten\b|\bzie hieronder\b|\bvedi sotto\b|\bveja abaixo\b|\bsee below\b|\bfurther down\b|\bbottom of (?:the|this) page\b|\bcan be found (?:here|below)\b/;
const POINTER_ONLY = /^(?:please )?(?:read|see|check|view|refer to|find)\b[^.]{0,80}\b(?:tab|below|above|page|here|discord)\b/i;

// ---------------------------------------------------------------------------
// Lines and headings
// ---------------------------------------------------------------------------

/** A line's words with the markup taken off: tags, emphasis marks, link
    targets, pictographs. Lower case, for matching. */
export function plainWords(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/&nbsp;|&amp;/g, (entity) => (entity === "&amp;" ? "&" : " "))
    .replace(/[*_`~#>|]+/g, " ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** A heading as the page shows it: markup off, case kept, no colon. */
function headingLabel(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~#]+/g, " ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:•■●◆▶►]+|[\s\-–—:•■●◆]+$/g, "")
    .replace(/^\(([^()]*)$/, "$1")
    .replace(/^([^()]*)\)$/, "$1")
    .trim();
}

// A passage has no closing mark, so a part that is plainly about something
// else ends it, at any depth: "## Schedule" under "# Format", "Prizes:" on a
// line of its own, a "Setups" line led by a pictograph. Ending early only
// shows less; running on showed prizes and food under a rules title
// (round 4, 2026-12-27).
const STOP_WORDS = /^(?:prize ?pool|priz(?:e|es|ing)|premios?|pr[eê]mios?|preisgeld|payouts?|schedule|horarios?|timetable|zeitplan|registration|sign-?ups?|entry fees?|fees?|pricing|venue|parking|food|setups?|sponsors?|contact)\b/;
function endsPassage(line: string): boolean {
  const words = plainWords(line);
  if (!STOP_WORDS.test(words)) return false;
  // "Sign-up rules" is a part of the rules.
  const label = words.split(":")[0];
  if (RULES_WORDS.some((pattern) => pattern.test(label)) || CONDUCT_WORDS.some((pattern) => pattern.test(label))) return false;
  if (/^\s{0,3}#{1,6}\s|^\s*<h[1-6]/i.test(line)) return words.length <= 30;
  if (/^\s*[\p{Extended_Pictographic}]/u.test(line)) return true;
  if (/^(?:prize ?pool|prizes|prizing|premios?|payouts?|schedule|registration|entry fees?|parking|contact)$/.test(words)) return true;
  // A label, not a sentence that begins with the word: "Registration closes
  // at 5:00 PM" is a rule about check-in, "Registration:" is a new part.
  return /^[^:\d]{0,28}:(?:\s|$)/.test(words) || /^\s*(?:\*\*|__)[^*_]{1,30}(?:\*\*|__)\s*$/.test(line);
}

type Heading = { level: number; text: string; rest: string };

// Levels: 1 to 6 are markdown and HTML headings, 7 a line that is all bold, 8
// a label with its text on the same line ("**Format:** Bo3", "- Formato:
// doble eliminación"), 9 a plain line that is only a label ("Ruleset:").
// Plain lines count only when the label names rules: an ordinary sentence
// with a colon is not a heading.
function headingOf(line: string, alone: boolean): Heading | null {
  line = line.replace(/^\s*\(([^()]*:[^()]*)\)\s*$/, "$1");
  const hash = /^\s{0,3}(#{1,6})\s*(\S.*?)\s*#*\s*$/.exec(line);
  if (hash) return { level: hash[1].length, text: hash[2], rest: "" };
  const html = /^\s*(?:<(?:div|center|p|span)[^>]*>\s*)*<h([1-6])[^>]*>(.*?)<\/h\1>(.*)$/i.exec(line);
  if (html) return { level: Number(html[1]), text: html[2], rest: html[3].replace(/^(?:\s*<br\s*\/?>)+/i, "").trim() };
  const bold = /^\s*(?:[-*•●]\s+)?(\*\*|__)(.+?)\1\s*:?\s*$/.exec(line);
  if (bold && !/\*\*|__/.test(bold[2])) return { level: 7, text: bold[2], rest: "" };
  const halfBold = /^\s*(\*\*|__)([^*_]{3,60})\s*$/.exec(line);
  if (halfBold && ruleHeadingKind(halfBold[2])) return { level: 7, text: halfBold[2], rest: "" };
  const label = /^\s*(?:[-*•●]\s+)?(\*\*|__)([^*_]{2,40}?):?\1\s*:?\s+(\S.*)$/.exec(line);
  if (label && /:/.test(line.slice(0, line.indexOf(label[3])))) return { level: 8, text: label[2], rest: label[3] };
  const plainLabel = /^\s*(?:[-*•●]\s+)?([^:*_#<>|\[\]]{3,28}):\s+(\S.{2,})$/.exec(line);
  if (plainLabel && !/https?$/i.test(plainLabel[1]) && ruleHeadingKind(plainLabel[1])) return { level: 8, text: plainLabel[1], rest: plainLabel[2] };
  // "Rules! 📄": a mark or a pictograph after the label is still the label.
  // Three words at most: a sentence with a mark after it stays a sentence.
  const stripped = line.replace(/[\s!\p{Extended_Pictographic}\u{FE0F}\u{200D}]+$/u, "");
  const unmarked = stripped.trim().split(/\s+/).length <= 3 ? stripped : line;
  // "Rules - No yelling, clean up after yourself": the label with a dash.
  const dashed = /^\s*[*_]*([^\s:*_#<>|\[\]-]{4,20})\s+[-–—]\s+(\S.{11,})$/.exec(line);
  if (dashed && RULES_LINK_WORDS.some((pattern) => pattern.test(dashed[1].toLowerCase()))) return { level: 8, text: dashed[1], rest: dashed[2] };
  // "Code of Conduct (taken from another event's rulebook)".
  const noted = alone ? /^\s*([^:*_#<>|\[\]()]{4,36}?)\s*\([^()]{12,60}\)\s*$/.exec(line) : null;
  if (noted && RULES_LINK_WORDS.some((pattern) => pattern.test(noted[1].toLowerCase())) && isPureRulesTitle(noted[1])) return { level: 9, text: noted[1], rest: "" };
  const bare = /^\s*([^:*_#<>|\[\]]{3,36}?)\s*(:|-)?\s*$/.exec(unmarked);
  const pictographLed = /^\s*\p{Extended_Pictographic}/u.test(line) || /\p{Extended_Pictographic}[\s\u{FE0F}]*$/u.test(line);
  if (bare && (bare[2] === ":" || alone || pictographLed) && bare[1].trim().split(/\s+/).length <= 5 && !/[.!?,。、！？]/.test(bare[1].trim()) && !(/[\u3040-\u30ff\u4e00-\u9fff]/.test(bare[1]) && bare[1].trim().length > 12) && ruleHeadingKind(bare[1])) {
    return { level: 9, text: bare[1], rest: "" };
  }
  return null;
}

const POINTER_TITLE = /\b(?:please |must )?(?:read|see|check|find|visit|scroll)\b.*\b(?:rules?|page|below|bottom|here)\b|^(?:verifique|confira|leia|lee|lean|lea|consulta|consulte|lisez|consultez|lest|bitte)\b/;

/** What a heading names, or null. Long headings are sentences an organizer
    made large, not titles. */
export function ruleHeadingKind(heading: string, around?: string): AboutRuleSection["kind"] | null {
  const words = plainWords(heading).replace(/:$/, "").trim();
  if (!words || words.length > 60) return null;
  // A question is an FAQ entry ("Where do I find the rules?").
  // Neither is a line that sends the reader to the rules ("Please read the
  // rules at the bottom of the page").
  if (POINTER_TITLE.test(words)) return null;
  if (/[?？]\s*$/.test(heading.replace(/[*_#\s]+$/g, ""))) return null;
  // "Starters" is a stage list beside counterpicks and a team's first
  // players anywhere else.
  if (/^starters?(?: picks?)?$/.test(words)) return around && STAGE_CONTEXT.test(around) ? "rules" : null;
  if (NOT_RULES_HEADING.some((pattern) => pattern.test(words))) return null;
  // "Booster eligibility" is about a vaccine.
  if (/\bbooster|\bvaccin/.test(words) && !CONDUCT_WORDS.some((pattern) => pattern.test(words))) return null;
  if (CONDUCT_WORDS.some((pattern) => pattern.test(words))) return "conduct";
  // A word that is also an ordinary word or a name ("$100 Forfeit Veyl 3v3
  // Launch Tournament") names rules only in a short heading.
  if (/\bpr\b.*\beligib|\b(?:power )?rankings?\b.*\beligib|\beligible\b/.test(words) && !/\bplayers?\b/.test(words)) return null;
  const count = words.split(/[^\p{L}]+/u).filter(Boolean).length;
  if (count > 4 && !STRONG_WORDS.test(words) && WEAK_WORDS.test(words)) {
    return RULES_WORDS.some((pattern) => pattern.test(words.replace(new RegExp(WEAK_WORDS.source, "g"), " "))) ? "rules" : null;
  }
  if (RULES_WORDS.some((pattern) => pattern.test(words))) return "rules";
  return null;
}

/** Whether a passage says anything: some words, a picture or a link. */
function hasSubstance(text: string): boolean {
  if (PLACEHOLDER.test(text)) return false;
  if (/!\[[^\]]*\]\([^)]+\)|<img\b/i.test(text)) return true;
  const words = plainWords(text);
  // "(See stage list above)"
  if (words.length < 60 && /^\W*(?:please )?see\b.*\babove\W*$/.test(words)) return false;
  // A few words are a passage only as a list (a counterpick list can be one
  // stage); a lone word after a label is a schedule entry or "TBA".
  const least = /^\s*(?:[-*•●]|\d+[.)])\s/.test(text) ? 4 : 12;
  if (words.length < least && !/https?:\/\//.test(text)) return false;
  if (words.length < 110 && POINTER_ONLY.test(words) && !/https?:\/\//.test(text)) return false;
  if (words.length < 60 && POINTER_ELSEWHERE.test(words) && !/https?:\/\//.test(text)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// The second fact: what the passage itself says
// ---------------------------------------------------------------------------
//
// A heading is one fact, and organizers use a rules word for something else
// in about one page in eleven, a different way each time. So a passage also
// has to READ like rules: it must name things only rules name (stocks, a time
// limit, best of three, a stage, a ban, a disqualification, what is not
// allowed). The passage is taken apart into its parts first, and a part about
// something else (prizes, the schedule, the venue) is left out.

// Each entry is one kind of evidence; a passage's score is how many different
// kinds it holds, so one word repeated counts once.
const RULE_EVIDENCE: RegExp[] = [
  /\bbest (?:of|out of|\d)|\bbest[- ]of[- ]|\bbo ?\d\b|\bb0\d\b|\bmejor(?:es)? de\b|\b(?:mejor|melhor) \d|\bmelhor(?:es)? de\b|\bmeilleur des?\b|\b\d ?out of ?\d\b|\bft ?\d\b|\bfirst to\b|\bto \d wins\b|\bwins? \d\b|\bprimero a\b|\ba \d (?:rondas|victorias)\b|\bal meglio\b|\bbeste? (?:of|van|av)\b|\bmd ?\d\b|(?<![а-яё])бо ?\d|先取|本先|本勝負|三先|五先|전 ?\d선/,
  /\b(?:double|single|triple)[- ]elim|\bdoble elim|\beliminaci[oó]n (?:doble|simple|directa)|\b(?:double|simple) [ée]limination|\belimina(?:ç|c)[aã]o (?:dupla|simples)|\bround[- ]robin\b|\bswiss\b|\bsuizo\b|(?<!prize |prizes? )\bpools?\b|\bdoppel-?k\.?o|\bmata-mata\b|\bfase de grupos\b|фаза групп|\belimina(?:cja|ce|tion)|ダブルイリミネーション|ダブルエリミネーション|シングルイリミネーション|シングルエリミネーション|トーナメント形式|総当たり|予選/,
  /\b\d+[- ]?(?:stocks?|vidas|vies|leben|stk)\b|\bstocks?\b|\bvidas\b|ストック|\d ?スト\b/,
  /\btime ?limit\b|\btimer?\b.{0,12}\d|\b\d+(?::00)?[- ]?(?:min(?:ute|uto|uten)?s?|mins)\b|\b\d:00\b|\b\d+ ?(?:seconds?|segundos|sec)\b|制限時間|\d ?分|\d+カウント/,
  /\bitems?\b|\bhazards?\b|\bobjetos\b|\bobjets\b|\bfinal smash\b|\bspirits?\b|\bhandicap\b|\blaunch rate\b|アイテム|ギミック|チャージ切り札/,
  /\bstarters?\b|\bcounter[- ]?picks?\b|\bstage ?(?:list|strik|select|ban|hazard)|\bneutral stages?\b|\blegal stages?\b|\bescenarios?\b|\bstages? (?:legal|starter|inicial)|ステージ/,
  /\bbattlefield\b|\bfinal destination\b|\bsmashville\b|\btown (?:and|&|y) city\b|\bpok[eé]mon stadium\b|\bkalos\b|\bhollow bastion\b|\byoshi'?s\b|\bdream ?land\b|\bfountain of dreams\b|\bgreen hill\b|\bcampo de batalla\b|\bdestino final\b|\bps2\b|\bt&c\b|戦場|終点/,
  /\bban(?:s|ned|ning|near|nea|neo|neos|nir|nis|nen)?\b|\bbane(?:a|an|ar|o|os|ara)\b|\bstrik(?:e|es|ing)\b|\bveto|\bdsr\b|\bblind ?picks?\b|\bbanla|\bprohib[eií]|\bproibid|\binterdit|\bverboten\b|\bgebannt\b|\bnicht (?:erlaubt|gestattet)\b|\bforbidden\b|\bprohibited\b|\bnot (?:be )?(?:allowed|permitted|tolerated|legal)\b|\billegal\b|\bnon (?:è|sono) (?:permess|consentit|ammess)|\bvietat|\bno (?:se )?(?:permit|toler|pued)|\bno est[aá][a-záéíóú]* permit|запрещ|заборон|\bzabrani|\bzabronion|\bzakazan|\bzakázán|\bzabranjen|\btiltott|\bpas (?:autoris|permis|le droit)|禁止|不可|금지|拒否/,
  /\bdq(?:'?e?d|s)?\b|\bdisq\w+|\bdescalific|\bdesqualific|\bdescalif|\bsqualific|\bforfeit|\bloss of (?:the )?(?:game|set|match|stock)|\bgame loss\b|\blose (?:a|the|one) (?:game|set|stock|match)|\bpenalt|\bpenaliz|\bwarning\b|\badvertencia|\bsanci[oó]n|\bsanction\w*|\bavertissement|\bkick(?:ed)?\b|\bexpuls|\bdyskwalifik|дисквалиф|дискваліф|поражени|поразк|\bwalkower|\bdiskvalif|\bdiskalif|失格|不戦敗|退場|敗北|\bviolat|\bdisciplin|\bsuspen[ds]|\bremov(?:ed|al) from\b|\bfinal (?:say|decision)|\bdecisions? (?:is|are) final/,
  /\bmust\b|\bhave to\b|\bmay not\b|\bcan ?not\b|\bcan't\b|\bdo not\b|\bdon't\b|\brequired\b|\bshould\b|\bdebe(?:n|r[aá]n?)?\b|\bdeve(?:m|r[aã]o)?\b|\bdoit\b|\bdoivent\b|\bmuss\b|\bm[uü]ssen\b|\bd[uü]rfen\b|\bdarf\b|\bobligat|\ballowed\b|\bpermitid|\bautoris[ée]|\berlaubt\b|\breserves? the right\b|\breserva el derecho|\bmusi(?:cie|sz)?\b|\bmuszą\b|\bzakaz|\bmora(?:ju|jo)?\b|\bzorunlu|\byasak|должн|обязат|только|повинн|обов.?язков|зобов.?язан|\bobowiązk|\bobowiązuj|\bpowinn|\bdevem\b|してください|しないで|とします|許可|認め|必ず/,
  /\bcontrollers?\b|\bcontrol(?:es)?\b|\bmandos?\b|\bmanettes?\b|\badapters?\b|\bkeyboards?\b|\bmacros?\b|\bturbo\b|\bwired\b|\bethernet\b|\blan (?:connection|cable|adapter)|\bdelay ?mod\b|\binputs?\b|\bteam attack\b|コントローラー?|アダプター?|有線/,
  /\bharass|\bbigot|\bdiscriminat|\bracis[mt]|\bsexis[mt]|\bhomophob|\btransphob|\bslurs?\b|\bhate ?speech|\bt[oó]xic|\bunsportsman|\b(?:dis)?respect|\brespekt|\bfair ?play\b|\bbeleidig|\bacoso\b|\binsult|\bcheat|\bhack|\btrampa|\btriche|\bcollu|\bmatch[- ]?fix|\bsmurf|\bwulgarn|\bobraźliw|оскорб|чит(?:ы|ов|ів|ерств)|токсич|неспортивн|誹謗|迷惑行為|暴言|チート/,
  /\bcoach|\bpaus(?:e|es|ed|ing|a|ar|as)\b|\bstall|\bplanking\b|\bwobbling\b|\binfinites?\b|\bmid-?set\b|\brematch|\breplay(?:ed)?\b|\brestart|\brehost|\bsubstitut|\broster|\bside select|\bcharacter (?:first|select|choice|lock)|\bpersonajes?\b|\bpersonnages?\b|\bcharakter|\brezerwow|запасн|\bпауз|паузи|паузы|キャラ|ポーズ|再試合/,
  /\bmaps?\b.{0,30}\b(?:pool|pick|ban|veto|list|chosen|select)|\bmap (?:pool|veto|pick)|\bde_\w+|\b(?:mirage|inferno|nuke|dust ?(?:2|ii)|ancient|anubis|overpass|vertigo|train|haven|ascent|icebox|lotus|sunset|abyss|corrode)\b.{0,40}\b(?:mirage|inferno|nuke|dust ?(?:2|ii)|ancient|anubis|overpass|vertigo|train|haven|bind|split|ascent|icebox|lotus|sunset|abyss|corrode)\b|\bovertime\b|\bmr ?\d+\b|\bknife round\b|\bhardpoint\b|\bsearch (?:and|&) destroy\b|\bctf\b|\bfriendly fire\b|\b\d ?v ?\d\b/,
  /\b(?:at least|minimum|under|over|aged?|ages) \d+|\b\d+ years? (?:old|of age)|\b\d+\+|\beligib|\bmayor(?:es)? de\b|\bregion ?(?:lock|locked)?\b|\brank(?:ed|s)?\b.{0,20}\b(?:or|and) (?:above|below|higher|lower|under)|\bmmr\b|\belo\b|\bresid|歳/,
  // A house rule: what may be done in the room.
  /\bno (?:smoking|vaping|alcohol|outside (?:food|drinks?)|weapons?|drugs|food|drinks?|refunds?|pets)\b|\b(?:smoking|vaping|alcohol|weapons|drugs)\b|\bclean up\b|\b(?:valid|government|photo) id\b|\b(?:be|sean) (?:kind|nice|respectful|amables)\b|\bhygiene\b|\bdeodorant\b|\bbring your own\b|\bfumar\b|\bfumer\b|\brauchen\b|飲酒|喫煙|禁酒|禁煙|飲食|ゴミ/,
  // A ruleset named instead of written out ("We use the standard UKIE ruleset").
  /\bcompetitive settings\b|\b(?:standard(?:i[sz]ed)?|official|offiziell\w*|officiel\w*|same|follow(?:s|ing)?|uses?|using|under|usaremos|usamos|utilisons|selon|nach dem)\b.{0,60}\b(?:rule ?set|rules|rulebook|stage ?list|reglamento|reglas|r[eè]glement|r[eè]gles|regelwerk)\b/,
  /\b(?:team|player|equipo|jugador|winner|loser|ganador|perdedor|gagnant|perdant) (?:[ab12] )?(?:bans?|picks?|removes?|chooses?|selects?|elige|escoge|banea|choisit)\b|\bhigher seed\b|\brock,? paper|\bpiedra,? papel|\bpierre,? (?:papier|feuille)|\bcoin ?(?:flip|toss)\b|じゃんけん/,
  /\bchampionship ?points?\b|\bpoints? (?:per|for) |\bpts?\b|\bpuntos\b|\bplacement\b|\bkills?\b|\btie-?break|\bround(?:s)?\b.{0,16}\d|\b\d+ ?rounds?\b|\brondas?\b|\bラウンド|ラウンド|\bversion\b|\bpatch\b|\bdlc\b|\bmods?\b/,
];

// What the other parts of a page are about. A heading or label with one of
// these starts a part that is not rules.
const OTHER_TOPIC =
  /\bpri(?:z|c)(?:e|es|ing)\b|\bpremi(?:o|os|aci[oó]n|a[cç][aã]o)\b|\bpr[eê]mios?\b|\bprix\b|\bcash ?prix|\bpreis(?:e|geld|pool)?\b|\bpayouts?\b|\bpula nagr[oó]d\b|\bnagrod[ay]\b|\bmontepremi\b|\bprijzen\w*|\bnagrad\w*|(?<!\p{L})(?:призов|призы(?!\p{L})|призи(?!\p{L})|нагород|наград|контакт|реєстрац|регистрац|розклад|расписани|трансляц)|\bpot (?:bonus|split)\b|\bpot\b|\bschedules?\b|\btime ?(?:table|line)\b|\bhorarios?\b|\bhoraires?\b|\bcronograma\b|\bzeitplan\b|\bprogramme?\b|\bagenda\b|\bregist(?:er|ration)\b|\binscri(?:p|ç|c)\w*|\banmeldung\b|\bsign-?ups?\b|\b(?:entry|venue|event) fees?\b|\bfees?\b|\bcosts?\b|\btarifs?\b|\bcostos?\b|\bvenue\b|\blocation\b|\baddress\b|\bdirecci[oó]n\b|\bubicaci[oó]n\b|\blieu\b|\badresse\b|\bparking\b|\bfood\b|\bdrinks?\b|\bcomida\b|\bhotels?\b|\btravel\b|\btransport\w*|\bsponsors?\b|\bpatrocin|\bsocials?\b|\bcontacts?\b|\bcontacto\b|\bcredits\b|\bcash\b|\bpay(?:ments?|ing|pal)?\b|\bpago\b|\bspectat|\bhow to (?:get|enter|join)\b|\bupcoming\b|\bwhat to bring\b|\bstreams?\b|\bvods?\b|\bdiscord\b|\bfaq\b|\bwelcome\b|\babout us\b|\bstaff\b|\bthank|\bgiveaways?\b|\braffles?\b|賞金|賞品|景品|スケジュール|タイムテーブル|日程|会場|アクセス|参加費|参加方法|エントリー方法|配信|協賛|お問い合わせ|注意事項/u;

// Lines about something else inside a passage: prize shares, a timetable, a
// call to follow or join.
const PRIZE_LINE = /(?:\b(?:1st|2nd|3rd|[4-8]th|first|second|third|1er|2do|3er|1[°º]|top ?\d+)\b|🥇|🥈|🥉|\d位|優勝).{0,24}(?:[$€£¥]\s?\d|\d+(?:[.,]\d+)?\s?(?:%|[$€£¥]|円|usd|cad|eur|mxn|clp|cop|ars|pesos|soles))|(?:[$€£¥]\s?\d[\d,.]*|\d[\d,.]*\s?[$€£¥]).{0,24}\b(?:pot|prize|bonus|pool|payout|premio|cash|venue|entry|entrada|door|fee|inscripci[oó]n)\b|\b(?:pot|prize|payout|premio|attendance|admission|entry|venue fee|entrada|inscripci[oó]n|cost)\w*\b.{0,24}(?:[$€£¥]\s?\d|\d\s?[$€£¥])/;
const CLOCK = /\b\d{1,2}(?::\d{2})?\s?[ap]\.?m\b|\b(?:[01]?\d|2[0-3])[:h][0-5]\d\b(?! ?(?:min|timer|stock))|\d{1,2}時/;
const SOCIAL_LINE = /\b(?:follow|like|subscribe|join|s[ií]guenos|sigue|rejoign|rejoins)\b.{0,60}\b(?:discord|twitter|twitch|instagram|facebook|youtube|tiktok|us|server|redes)\b|(?:discord\.gg|twitch\.tv|twitter\.com|instagram\.com|facebook\.com|youtube\.com)/i;

/** Kinds that ordinary text about an event uses too: "must", a number of
    minutes, an age, points, the house. They count, but not on their own
    where nothing else says the text is rules. */
const COMMON_EVIDENCE = new Set([3, 9, 14, 15, 18]);
/** Kinds only a game's own rules have: sets, stocks, items, stages, bans,
    disqualification, coaching and pauses, maps. */
const PLAY_EVIDENCE = new Set([0, 2, 4, 5, 6, 7, 8, 12, 13]);

function gameEvidence(text: string): number {
  const words = plainWords(text);
  return RULE_EVIDENCE.reduce((count, pattern, index) => count + (!COMMON_EVIDENCE.has(index) && pattern.test(words) ? 1 : 0), 0);
}

export function playEvidence(text: string): number {
  const words = plainWords(text);
  return RULE_EVIDENCE.reduce((count, pattern, index) => count + (PLAY_EVIDENCE.has(index) && pattern.test(words) ? 1 : 0), 0);
}

export function ruleEvidence(text: string): number {
  const words = plainWords(text);
  return RULE_EVIDENCE.reduce((count, pattern) => count + (pattern.test(words) ? 1 : 0), 0);
}

// "Entry Fee: $10 When: Every Saturday Venue: 3 Coleman Street": the event's
// facts on one line.
const FACT_LABEL = /\b(?:when|where|venue|location|address|date|time|entry(?: fee)?|venue fee|cost|fecha|hora|lugar|entrada|costo|datum|kotizacija|quand|lieu)\s*:/g;
const PRICE_PER = /[$€£¥]\s?\d[\d.,]*\s?(?:per|a|each|\/)\s?(?:team|player|person|sub|head)\b/;

function isFactLine(line: string): boolean {
  return new Set(plainWords(line).match(FACT_LABEL) ?? []).size >= 2;
}

function isPrizeLine(line: string): boolean {
  if (isFactLine(line) || PRICE_PER.test(plainWords(line))) return true;
  return PRIZE_LINE.test(plainWords(line)) || PRIZE_LINE.test(line.toLowerCase());
}

/** A title that says rules and nothing else ("Ultimate Ruleset", "Reglas",
    "大会ルール"). Such a box needs less from its text. */
export function isPureRulesTitle(title: string): boolean {
  const words = plainWords(title);
  return words.length <= 48 && ruleHeadingKind(title) !== null && !OTHER_TOPIC.test(words) && !MIXED_TITLE.test(words);
}

/** A title that says rules and something else ("Rules & Prizing", "Info and
    Rules"), and is not a pointer to rules kept somewhere else. */
function isMixedRulesTitle(title: string): boolean {
  const words = plainWords(title);
  if (words.length > 60 || POINTER_TITLE.test(words) || /[?？]\s*$/.test(words) || linksIn(title).length) return false;
  if (!RULES_LINK_WORDS.some((pattern) => pattern.test(words))) return false;
  if (/\b(?:read|see|check|find|found|visit|scroll|below|above|here|link|following|aqu[ií]|abajo)\b/.test(words)) return false;
  return /&|\+|\/|,|\b(?:and|y|et|und|e|con|with|info\w*)\b/.test(words);
}

/** "All Bo5", "Winners side DQ timer is 7 minutes", "Losers side DQ timer is 5
    minutes": three or more short lines in a row where every line is a rule. */
function shortRules(text: string): string | null {
  let run: string[] = [];
  let best: string | null = null;
  let ended = false;
  let core: string[] = [];
  let facts: string[] = [];
  const finish = () => {
    // A heading left at the end belongs to what came next.
    while (run.length && /^\s*(?:#{1,6}\s|[A-Z][.)]\s)/.test(run[run.length - 1]) && ruleEvidence(run[run.length - 1]) < 2) run.pop();
    const out = run.join("\n");
    if (core.length >= 3 && playEvidence(core.join("\n")) >= 2 && ruleEvidence(facts.join("\n")) >= 3 && (!best || out.length > best.length)) best = out;
    run = [];
    core = [];
    facts = [];
    ended = false;
  };
  for (const line of text.split("\n")) {
    const words = plainWords(line);
    if (!words) {
      ended = true;
      continue;
    }
    // The rest of the same list belongs to it ("These steps continue until a
    // player has won the set").
    const same = run.length >= 3 && !ended && /^\s*(?:[-*•●]|\d+[.)])\s/.test(line) && /^\s*(?:[-*•●]|\d+[.)])\s/.test(run[run.length - 1]);
    if (same && !OTHER_TOPIC.test(words) && !isPrizeLine(line) && !CLOCK.test(words) && !SOCIAL_LINE.test(line)) {
      run.push(line);
      continue;
    }
    if ((words.length <= 90 || (words.length <= 320 && ruleEvidence(line) >= 2)) && playEvidence(line) >= 1 && !OTHER_TOPIC.test(words) && !isPrizeLine(line) && !CLOCK.test(words) && !SOCIAL_LINE.test(line)) {
      run.push(line);
      core.push(line);
      facts.push(line);
    } else if (run.length && !ended && words.length <= 40 && (ruleEvidence(line) >= 1 || /\b(?:on|off|none)\W*$/.test(words)) && !OTHER_TOPIC.test(words) && !isPrizeLine(line) && !CLOCK.test(words) && !SOCIAL_LINE.test(line)) {
      // "7 minutes", "Spirits off": a setting among the settings.
      run.push(line);
      facts.push(line);
    } else finish();
  }
  finish();
  return best;
}

/** The game named over rules that have no heading of their own ("ULTIMATE
    SINGLES" over "3 stocks, 7 minutes"), so two games' rules stay apart. */
function titleOver(lines: string[], first: string): string | null {
  const before = lines.slice(0, Math.max(0, lines.indexOf(first))).reverse().find((line) => plainWords(line));
  const heading = before && partsOf(before)[0]?.heading;
  return heading ? gameTitle(heading) : null;
}

const NOT_A_TITLE = /\b(?:carpool|discounts?|date|time|announcement|bring|set-?ups?|cap|please|attention)\b/;
function gameTitle(heading: string): string | null {
  const words = plainWords(heading).replace(/:$/, "");
  const titled = words.length >= 3 && words.length <= 40 && !/^\W*\d/.test(words) && !OTHER_TOPIC.test(words) && !NOT_A_TITLE.test(words) && !MIXED_TITLE.test(words) && !/[?!.]$/.test(words);
  return titled ? headingLabel(heading) : null;
}

/** Rules with no title: the run of parts that each say rules, when together
    they hold at least four kinds of evidence only a game's rules have. */
function looseRules(text: string): string | null {
  const parts = partsOf(text);
  let best: { text: string; score: number } | null = null;
  let run: string[] = [];
  const finish = () => {
    const out = run.join("\n").trim();
    const score = playEvidence(out);
    if ((score >= 4 || (score >= 3 && ruleEvidence(out) >= 5)) && (!best || score > best.score)) best = { text: out, score };
    run = [];
  };
  for (const part of parts) {
    const own = part.lines.join("\n");
    if (!plainWords(own)) { if (run.length) run.push(own); continue; }
    const other = OTHER_TOPIC.test(plainWords(own)) || part.lines.some((line) => isPrizeLine(line) || CLOCK.test(plainWords(line)) || SOCIAL_LINE.test(line));
    if (gameEvidence(own) >= 1 && ruleEvidence(own) >= 2 && !other) run.push(own);
    else finish();
  }
  finish();
  if (!best) return null;
  const out = (best as { text: string; score: number }).text.split("\n");
  // A last line that only leads into what was left out ("The legal maps are
  // listed as followed"), or a heading with nothing under it, goes too.
  while (out.length > 1 && (!plainWords(out[out.length - 1]) || /\b(?:follow(?:ed|ing|s)|below)\W*$|:\s*$/.test(plainWords(out[out.length - 1])) || (/^\s{0,3}#{1,6}\s/.test(out[out.length - 1]) && ruleEvidence(out[out.length - 1]) === 0))) out.pop();
  return playEvidence(out.join("\n")) >= 3 ? out.join("\n") : null;
}

/** An untitled list of what is not allowed and what it costs: at least three
    points that ban something, disqualify, or name conduct, and two in five of
    the whole list. */
function prohibitions(text: string): string | null {
  const FORBIDS = [7, 8, 11];
  let best: string | null = null;
  let most = 0;
  let run: string[] = [];
  let items = 0;
  let said = 0;
  let barred = 0;
  let forbids = 0;
  const finish = () => {
    const out = run.join("\n").trim();
    const words = plainWords(out);
    const kinds = FORBIDS.filter((index) => RULE_EVIDENCE[index].test(words)).length;
    const mostly = forbids >= items * 0.4 && kinds >= 2 && ruleEvidence(out) >= 3;
    if (forbids >= 3 && (mostly || (barred >= 3 && said >= items * 0.6 && ruleEvidence(out) >= 5)) && forbids > most) {
      best = out;
      most = forbids;
    }
    run = [];
    items = 0;
    said = 0;
    barred = 0;
    forbids = 0;
  };
  for (const line of text.split("\n")) {
    const words = plainWords(line);
    if (!words || /^\s*[-=_*#]{4,}/.test(line)) {
      if (run.length) run.push(line);
      continue;
    }
    if (!/^\s*(?:[-*•●]|\d+[.)])\s?\S/.test(line)) {
      finish();
      continue;
    }
    if (isPrizeLine(line) || SOCIAL_LINE.test(line) || /\bvaccin|\bbooster/.test(words) || ((OTHER_TOPIC.test(words) || /https?:\/\//.test(line)) && ruleEvidence(line) === 0)) continue;
    run.push(line);
    items += 1;
    if (ruleEvidence(line) >= 1) said += 1;
    if (RULE_EVIDENCE[7].test(words) || RULE_EVIDENCE[8].test(words)) barred += 1;
    if (FORBIDS.some((index) => RULE_EVIDENCE[index].test(words))) forbids += 1;
  }
  finish();
  return best;
}

const REGULATION = /\bregulamin|регламент|правил|\bzasady\b|\brules\b|\brulebook\b|\breglamento\b|\bregulamento\b|\br[eè]glement\b|\bregolamento\b|\bregelwerk\b|\bpravidla\b|\bpravila\b|\bkurallar|\bszabályzat/;
/** "GLAVA I. RULES", "Rozdział 2: Zasady": the chapter's own name. */
const CHAPTER = /^\s*(?:\p{L}+\s+)?(?:[IVXLC]+|\d{1,2})\s?[.:)]\s+/u;
const CLAUSE = /^\s*\d{1,2}\.\d{1,2}\.?\)?\s+\S/;
const CLAUSE_HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?\d{1,2}\s?[.)]\s?(?!\d)[^.!?]{3,60}[:*_\s]*$/;

/**
 * A rulebook typed out in full: numbered parts ("2. Teams") over numbered
 * clauses ("2.1 …"), or a title naming rules over at least four numbered
 * parts. The numbering says where it begins and ends in any language. Its
 * parts about something else (prizes, contacts) are left out.
 */
function regulation(text: string): { heading: string; text: string } | null {
  const lines = text.split("\n");
  const starts = lines.map((line, index) => (!CLAUSE.test(line) && CLAUSE_HEADING.test(line) ? index : -1)).filter((index) => index >= 0);
  const clauses = lines.map((line, index) => (CLAUSE.test(line) ? index : -1)).filter((index) => index >= 0);
  const next = (index: number) => lines.findIndex((line, later) => later > index && line.trim() !== "");
  const title = lines.findIndex((line, index) => {
    const name = line.replace(CHAPTER, "").replace(/[\s!:]+$/, "");
    const words = plainWords(name);
    return words.length > 0 && words.length <= 48 && words.split(" ").length <= 6 && REGULATION.test(words) && !POINTER_TITLE.test(words) && !MIXED_TITLE.test(words) && !OTHER_TOPIC.test(words) && !linksIn(line).length && (starts.includes(next(index)) || clauses.includes(next(index)));
  });
  if (clauses.length < 6 && (title < 0 || starts.length < 4)) return null;
  if (title < 0 && !REGULATION.test(plainWords(text))) return null;
  // "1. General: ..." may be a sentence and not a heading.
  const first = Math.min(...starts, ...clauses);
  const opening = lines.findIndex((line, index) => index < first && /^\s*1\s?[.)]\s?\D/.test(line));
  const from = title >= 0 ? title + 1 : opening >= 0 ? opening : first;
  let to = lines.length;
  if (clauses.length >= 6) {
    // The last clause runs to the next numbered part, or through the list
    // straight under it.
    const last = Math.max(...clauses);
    const after = starts.find((index) => index > last);
    to = last + 1;
    while (to < lines.length && to !== after && (after !== undefined || lines[to].trim() || /^\s*[-*•●]\s/.test(lines[to + 1] ?? ""))) to += 1;
    // A part numbered on after the clauses ("5. Penalties") is still in.
    if (after !== undefined) to = lines.length;
  }
  const kept: string[] = [];
  let part: string[] = [];
  const finish = () => {
    if (part.length && !(part[0].trim().length <= 70 && OTHER_TOPIC.test(plainWords(part[0])))) kept.push(...part);
    part = [];
  };
  for (let index = from; index < to; index += 1) {
    const line = lines[index];
    // The next chapter's title belongs to what follows it.
    if (starts.includes(index) || (CHAPTER.test(line) && !CLAUSE.test(line) && line.trim().length <= 60 && /^\s*\p{L}/u.test(line))) finish();
    if (!isPrizeLine(line) && !SOCIAL_LINE.test(line)) part.push(line);
  }
  finish();
  // What follows the last rule after a gap and says none is the page's own.
  let paragraphs = kept.join("\n").trim().split(/\n\s*\n/);
  while (paragraphs.length > 1 && ruleEvidence(paragraphs[paragraphs.length - 1]) === 0) paragraphs = paragraphs.slice(0, -1);
  const out = paragraphs.join("\n\n");
  if (ruleEvidence(out) < 4 || gameEvidence(out) < 2) return null;
  return { heading: title >= 0 ? headingLabel(lines[title].replace(CHAPTER, "").replace(/[\s!]+$/, "")) : "Rules", text: out };
}

/** The number a point begins with ("3.", "3)", "3️⃣"), or null. */
function pointNumber(line: string): number | null {
  const match = /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?(\d{1,2})(?:[.)](?!\d)|\u{FE0F}?\u{20E3})/u.exec(line);
  return match ? Number(match[1]) : null;
}

const BULLET = /^\s*(?:[-*•●・])\s?[^\s\-*]/;

/**
 * A list shown with a point missing from its middle reads as if the organizer
 * wrote it that way, so a point left out for its words goes back when the
 * points on both sides of it were kept: the numbers say it belongs, or the
 * whole gap is points of the same list. The same for the one text under a
 * heading that was kept with nothing under it.
 */
function wholeLists(out: string, text: string, mixed = false): string {
  const source = text.split("\n");
  const shown = out.split("\n");
  const at: number[] = [];
  let from = 0;
  for (const line of shown) {
    if (!line.trim()) continue;
    const found = source.indexOf(line, from);
    if (found < 0) return out;
    at.push(found);
    from = found + 1;
  }
  if (!at.length) return out;
  const keep = new Set(at);
  const fill = (start: number, end: number) => {
    for (let index = start; index < end; index += 1) if (!/^\s*(?:[-*_=~—–]\s*)+$/.test(source[index])) keep.add(index);
  };
  const aside = (line: string) => isPrizeLine(line) || SOCIAL_LINE.test(line) || CLOCK.test(plainWords(line));
  let last: { at: number; number: number } | null = null;
  for (let index = 0; index < at.length; index += 1) {
    const here = at[index];
    const number = pointNumber(source[here]);
    if (number !== null) {
      if (last && number > last.number + 1) {
        const between = source.slice(last.at + 1, here).map(pointNumber).filter((value) => value !== null);
        const wanted = Array.from({ length: number - last.number - 1 }, (_, step) => (last as { number: number }).number + 1 + step);
        if (between.join() === wanted.join()) fill(last.at, here);
      }
      last = { at: here, number };
    }
    if (index === 0) continue;
    const before = at[index - 1];
    const gap = source.slice(before + 1, here).filter((line) => line.trim());
    if (!gap.length || gap.some(aside)) continue;
    const lists = BULLET.test(source[before]) && BULLET.test(source[here]) && gap.every((line) => BULLET.test(line));
    const label = (line: string) => /^\s{0,3}#{1,6}\s/.test(line);
    const emptied = label(source[before]) && label(source[here]) && gap.length <= 3 && !gap.some(label) && !OTHER_TOPIC.test(plainWords(source[before]));
    // In a box about rules and something else, a few lines between two kept
    // ones that name nothing else are the rules' own ("Game 1" and its steps).
    const between = mixed && gap.length <= 6 && !gap.some((line) => OTHER_TOPIC.test(plainWords(line)));
    if (lists || emptied || between) fill(before, here);
  }
  if (keep.size === at.length) return out;
  // What was shown keeps its own gaps; only the points put back bring theirs.
  return source.filter((line, index) => keep.has(index) || (!line.trim() && index > at[0] && index < at[at.length - 1])).join("\n").replace(/\n{3,}/g, "\n\n");
}

/** "2. … 3. …" found without its "1. …": the list from its first point. */
function fromFirstPoint(out: string, text: string): string {
  const source = text.split("\n");
  const first = out.split("\n").findIndex((line) => line.trim());
  const line = out.split("\n")[first];
  let number = line === undefined ? null : pointNumber(line);
  let index = source.indexOf(line ?? "");
  const added: string[] = [];
  while (number !== null && number > 1 && index > 0) {
    index -= 1;
    if (!source[index].trim()) continue;
    if (pointNumber(source[index]) !== number - 1) return out;
    added.unshift(source[index]);
    number -= 1;
  }
  return number === 1 && added.length ? [...added, out].join("\n") : out;
}

/** A numbered list found only as far as its fourth point: the rest of it, for
    as long as the numbers run on. */
function toLastPoint(out: string, text: string): string {
  const source = text.split("\n");
  const shown = out.split("\n").filter((line) => line.trim());
  const line = shown[shown.length - 1] ?? "";
  let number = pointNumber(line);
  if (number === null || number < 2) return out;
  const added: string[] = [];
  for (const next of source.slice(source.lastIndexOf(line) + 1)) {
    if (!next.trim()) continue;
    if (pointNumber(next) !== (number as number) + 1 || isPrizeLine(next) || SOCIAL_LINE.test(next)) break;
    added.push(next);
    number = (number as number) + 1;
  }
  return added.length ? [out, ...added].join("\n") : out;
}

type Part = { heading: string | null; level: number; lines: string[] };

/** The passage's parts: a heading (or an all-bold line, or a short label
    ending in a colon) and what is under it, split again at dividers and at
    gaps between paragraphs. */
function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let part: Part = { heading: null, level: 9, lines: [] };
  const push = () => {
    if (part.heading !== null || part.lines.some((line) => line.trim())) parts.push(part);
  };
  for (const line of text.split("\n")) {
    const hash = /^\s{0,3}(#{1,6})\s*(\S.*?)\s*#*\s*$/.exec(line);
    const html = /^\s*(?:<(?:div|center|p|span)[^>]*>\s*)*<h([1-6])[^>]*>(.*?)<\/h\1>/i.exec(line);
    const bold = /^\s*(\*\*|__)([^*_].*?)\1\s*:?\s*$/.exec(line);
    const plain = plainWords(line);
    const label = !hash && !html && !bold && plain.length <= 40 && /[:：]\s*$/.test(plain) && !/^\s*(?:[-*•●]|\d+[.)])\s/.test(line);
    const pictured = /^\s*\p{Extended_Pictographic}/u.test(line) && plain.length <= 40;
    if (hash || html || bold || label || pictured) {
      push();
      const level = hash ? hash[1].length : html ? Number(html[1]) : bold ? 7 : 8;
      part = { heading: hash?.[2] ?? html?.[2] ?? bold?.[2] ?? line, level, lines: [line] };
      continue;
    }
    if (/^\s*(?:[-*_=~—–]\s*){3,}$/.test(line)) {
      push();
      part = { heading: null, level: 9, lines: [line] };
      continue;
    }
    if (!line.trim()) {
      part.lines.push(line);
      push();
      part = { heading: null, level: 9, lines: [] };
      continue;
    }
    part.lines.push(line);
  }
  push();
  return parts;
}

/** "1. … 2. … 3. …": numbered points, the way house rules are written. */
function numbered(lines: string[]): boolean {
  return lines.filter((line) => /^\s*\d+[.)]\s/.test(line)).length >= 3;
}

const SETTLED = /^(?:planking|wobbling|(?:input )?delay mod|region[- ]?lock)/;
const STAGE_TITLE = /\bbanned\b|\bstages?\b|\bmaps?\b|\bstarters?\b|counter|ステージ|\bescenarios?\b/;

/**
 * The passage with the parts about something else left out, or null when what
 * is left does not read like rules. `pure` is whether its title says rules
 * and nothing else.
 */
export function onlyRules(text: string, options: { title: string; pure: boolean; boxed: boolean; pictures: boolean; conduct?: boolean; strict?: boolean }): string | null {
  if (!text.trim()) return options.pictures && options.pure ? "" : null;
  const kept: { text: string; evidence: number }[] = [];
  let skipping: number | null = null;
  for (const part of partsOf(text)) {
    if (part.heading !== null && skipping !== null && part.level <= skipping) skipping = null;
    if (part.heading !== null) {
      const words = plainWords(part.heading);
      if (words.length <= 60 && OTHER_TOPIC.test(words) && !ruleHeadingKind(part.heading) && ruleEvidence(part.heading) === 0) {
        skipping = part.level;
      }
    }
    // A numbered rule or a list that names rules is taken back in only under
    // a heading of its own.
    if (skipping !== null) continue;
    // A prize share or a fee is dropped; a written-out rule that names a sum
    // ("Late teams pay $5 and must check in") stays.
    const lines = part.lines.filter((line) => !isPrizeLine(line) || (!options.strict && (ruleEvidence(line) >= 2 || (ruleEvidence(line) === 1 && plainWords(line).length >= 110 && !isFactLine(line)))))
      // One line about something else among the rules.
      .filter((line, index, all) => all.length === 1 || (index === 0 && part.heading !== null) || options.conduct || !OTHER_TOPIC.test(plainWords(line)) || ruleEvidence(line) > 0);
    const said = lines.filter((line) => line.trim() && !/^\s*(?:[-*_=~—–]\s*){3,}$/.test(line));
    if (!said.length) {
      if (part.lines.every((line) => !line.trim())) kept.push({ text: lines.join("\n"), evidence: 0 });
      continue;
    }
    const evidence = ruleEvidence(lines.join("\n"));
    // Lateness rules are written in times; a timetable is short lines.
    const clocks = options.conduct ? 0 : said.filter((line) => CLOCK.test(plainWords(line)) && (said.length > 1 || plainWords(line).length <= 60 || evidence === 0)).length;
    const social = said.some((line) => SOCIAL_LINE.test(line));
    if (evidence === 0 && (clocks > 0 || social)) continue;
    if (evidence <= 1 && clocks > 0 && clocks >= said.length / 2 && gameEvidence(lines.join("\n")) === 0) continue;
    const about = plainWords(lines.join(" "));
    const before = kept.length > 0 && kept[kept.length - 1].evidence > 0;
    const listed = said.every((line) => /^\s*(?:[-*•●・]|\d+[.)])\s?/.test(line));
    const short = said.every((line) => plainWords(line).length <= 45 && !/[.!?]\s*$/.test(line.trim()));
    // A list carries on the list above it (the rest of a stage list).
    const carriesOn = before && part.heading === null && (listed || short) && !OTHER_TOPIC.test(about);
    // Text that names something else and no rule at all: "Questions? Contact
    // the staff", "Nintendo is not a sponsor".
    if (evidence === 0 && OTHER_TOPIC.test(about) && !(part.heading !== null && said.length === 1)) continue;
    if (options.strict && !carriesOn && (evidence < 2 || (gameEvidence(lines.join("\n")) < 1 && !numbered(said))) && !(part.heading !== null && said.length === 1 && ruleHeadingKind(part.heading))) continue;
    kept.push({ text: lines.join("\n"), evidence: evidence || (carriesOn ? 1 : 0) });
  }
  // Under a heading (no box to end it), loose text after the last rule is
  // whatever came next on the page.
  const names = STAGE_TITLE.test(plainWords(options.title));
  if (!options.boxed && !names) while (kept.length && kept[kept.length - 1].evidence === 0) kept.pop();
  let out = kept.map((part) => part.text).join("\n").replace(/^\s*\n+|\s+$/g, "").replace(/(?:\n\s*[-*_=~—–]{3,}\s*)+$/, "").replace(/\n{3,}/g, "\n\n");
  // "Join the organizer's server:" with its address left out says nothing.
  if (/[:：]\s*[*_]*$/.test(out) && !text.trimEnd().endsWith(out)) out = out.replace(/(?:^|\n)[^\n]*$/, "").trimEnd();
  out = wholeLists(out, text, options.strict);
  // The title counts as part of what is said: "Starters" over five stages.
  const evidence = plainWords(out) ? ruleEvidence(`${options.title}\n${out}`) : 0;
  if (options.strict) return evidence >= 3 && (gameEvidence(out) >= 2 || numbered(out.split("\n"))) ? out : null;
  if (options.conduct && evidence >= 1) return out;
  // A stage or map list is names, and the title says what they are.
  const items = out.split(/\n|,|、|\//).filter((item) => plainWords(item));
  if (options.pure && names && items.length >= 3 && items.every((item) => plainWords(item).length <= 40)) return out;
  // Longer names ("Domination: Intergalactic Empire of Wakanda").
  if (options.pure && names && items.length >= 3 && !OTHER_TOPIC.test(plainWords(out)) && items.every((item) => plainWords(item).length <= 70)) return out;
  // The text has to say one of them itself.
  if ((evidence >= 2 || (evidence === 1 && options.pure)) && ruleEvidence(out) >= 1) return out;
  return options.pictures && options.pure ? "" : null;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

function hostOf(url: string): string | null {
  const match = /^https?:\/\/([^/?#\s]+)/i.exec(url);
  return match ? match[1].toLowerCase().replace(/^www\./, "") : null;
}

function linkKind(url: string): AboutRuleLink["kind"] {
  const host = hostOf(url) ?? "";
  const path = url.replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0].toLowerCase();
  if (host === "docs.google.com" && path.startsWith("/document/")) return "gdoc";
  if (host === "drive.google.com" || host === "docs.google.com") return "drive";
  if (path.endsWith(".pdf")) return "pdf";
  return "page";
}

type FoundLink = { url: string; text: string };

function linksIn(line: string): FoundLink[] {
  const found: FoundLink[] = [];
  let rest = line;
  const take = (pattern: RegExp, url: number, text: number | null) => {
    rest = rest.replace(pattern, (...groups: string[]) => {
      found.push({ url: groups[url].replace(/[.,;:!?)\]>'"]+$/, ""), text: text == null ? "" : groups[text] });
      return " ";
    });
  };
  take(/!\[([^\]]*)\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)/g, 2, null); // pictures are not links
  found.length = 0;
  take(/\[([^\]]*)\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)/g, 2, 1);
  take(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>(.*?)<\/a>/gi, 1, 2);
  take(/(https?:\/\/[^\s<>"')\]]+)/g, 1, null);
  return found;
}

const GENERIC_LINK_TEXT = /^(?:here|link|click here|this|this link|aqui|aquí|ici|hier|read more|more)$/;

function linkLabel(link: FoundLink, line: string, heading: string | null): string {
  const own = headingLabel(link.text);
  if (own && !/^https?:/i.test(own) && !GENERIC_LINK_TEXT.test(own.toLowerCase().replace(/[^\p{L} ]/gu, "").trim())) return own.slice(0, 80);
  const around = headingLabel(line.replace(/^\s*(?:[-*•●]\s+)?\d+[.)]\s+/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, " "));
  if (around && around.length <= 80 && RULES_LINK_WORDS.some((pattern) => pattern.test(around.toLowerCase()))) return around;
  return heading ?? "Rules";
}

function isRulesLink(link: FoundLink, line: string, inRulesSection: boolean): boolean {
  const host = hostOf(link.url);
  if (!host || NOT_RULES_HOST.test(host)) return false;
  if (host === "docs.google.com" && /^https?:\/\/[^/]+\/forms\//i.test(link.url)) return false;
  const text = plainWords(link.text);
  const around = plainWords(line);
  if (NOT_RULES_LINK.some((pattern) => pattern.test(text))) return false;
  if (RULES_LINK_WORDS.some((pattern) => pattern.test(text))) return true;
  if (NOT_RULES_LINK.some((pattern) => pattern.test(around))) return false;
  if (RULES_LINK_WORDS.some((pattern) => pattern.test(around)) && around.length <= 200) return true;
  // Inside a rules passage, a document is the ruleset; any other site is not
  // assumed to be.
  const kind = linkKind(link.url);
  if (NOT_RULES_DOCUMENT.some((pattern) => pattern.test(text) || pattern.test(around))) return false;
  return inRulesSection && (kind === "gdoc" || kind === "pdf");
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/** Text as the page shows it: line ends evened out, and what an organizer
    commented out (hidden on their page) taken away. */
function clean(content: string): string {
  return content
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    // A tag written over several lines, on one.
    .replace(/<[a-z][a-z0-9]*\b[^<>\n]*(?:\n[^<>\n]*){1,12}>/gi, (tag) => tag.replace(/\s*\n\s*/g, " "))
    // An HTML heading nobody closed ends with its line.
    .replace(/(^|\n)([ \t]*)<h([1-6])\b([^>]*)>([^<\n]{2,80})(?=\n|$)(?![\s\S]{0,200}?<\/h\3>)/gi, "$1$2<h$3$4>$5</h$3>")
    // An HTML heading written over several lines, on one.
    .replace(/<h([1-6])\b([^>]*)>\s*([^<\n]{1,120}?)\s*<\/h\1>/gi, "<h$1$2>$3</h$1>")
    // A bullet alone on its line, with its text on the next.
    .replace(/(^|\n)([ \t]*[-•])[ \t]*\n(?=[ \t]*[\p{L}\d])/gu, "$1$2 ")
    // A line with a row of = or - straight under it is a heading.
    .replace(/(^|\n[ \t]*\n)([^\n|>#\s*•\-][^\n|]{1,59})\n(=+|-+)[ \t]*(?=\n|$)/g, (all, gap: string, title: string, rule: string) => (rule[0] === "=" ? `${gap}# ${title}` : /[:：]\s*$/.test(title) ? all : `${gap}## ${title}`));
}

type Open = { kind: AboutRuleSection["kind"]; heading: string; level: number; lines: string[]; pictures: AboutRulePicture[]; indent?: number; strict?: boolean; tight?: boolean; byRow?: boolean };

/**
 * The rules on a tournament's own page: passages under a rules heading or in
 * a rules box, with their pictures, and the links that name rules.
 * `description` is read only when there is no layout (FACEIT).
 */
export function rulesFromAbout(layout: readonly AboutRulesRow[] | null | undefined, description?: string | null): AboutRules {
  const rows: AboutRulesRow[] =
    layout && layout.length
      ? [...layout]
      : description && description.trim()
        ? [{ title: null, columns: [[{ type: "md", content: description }]] }]
        : [];
  const sections: AboutRuleSection[] = [];
  const labels = new Set<AboutRuleSection>();
  const links = new Map<string, AboutRuleLink>();

  const addLink = (link: FoundLink, line: string, heading: string | null, inRulesSection: boolean) => {
    if (!isRulesLink(link, line, inRulesSection)) return;
    const key = link.url.replace(/[?#].*$/, "").replace(/\/+$/, "");
    if (!links.has(key)) links.set(key, { url: link.url, label: linkLabel(link, line, heading), kind: linkKind(link.url) });
  };

  const close = (open: Open | null) => {
    if (!open) return;
    // A heading underlined with === leaves its underline as the first line.
    // A row of stars or dashes under the last line is the organizer's divider.
    const text = open.lines.join("\n").replace(/^\s*\n+|\s+$/g, "").replace(/^(?:=+|-{3,})\s*\n/, "").replace(/(?:\n\s*[-*_=~—–]{3,}\s*)+$/, "");
    if (!open.pictures.length && !hasSubstance(text)) return;
    // "Coaching" over a list of coaches and their hourly prices is an offer.
    if (/\bcoaching\b/i.test(open.heading) && /[$€£]\s?\d|\d\s?[$€£]|\/\s?(?:hour|hr|h)\b/i.test(text)) return;
    // "Pause: Off" is one line of a settings list.
    if (/^paus(?:e|es|ing)$/i.test(open.heading.trim()) && /^\s*(?:on|off|disabled|enabled)\b/i.test(text)) return;
    // A passage that is only its rules link is the link, shown once as a card.
    const withoutLinks = plainWords(text.replace(/\[[^\]]*\]\([^)]*\)/g, " "));
    const onlyLinks = !open.pictures.length && withoutLinks.length < 12 && linksIn(text).some((link) => isRulesLink(link, `${open.heading} ${text}`, true));
    if (onlyLinks) return;
    const rules = onlyRules(text, { title: open.heading, pure: isPureRulesTitle(open.heading), boxed: open.level === 0, pictures: open.pictures.length > 0, conduct: open.kind === "conduct", strict: open.strict });
    if (rules === null) return;
    // What is left at the end once a part is taken out: an empty bullet, a tag.
    const ends = rules.split("\n");
    while (ends.length > 1 && !plainWords(ends[ends.length - 1]).replace(/^[-–—•·.\s]+$/, "") && !/\]\(|<img|\|/i.test(ends[ends.length - 1])) ends.pop();
    // A coach's offer again, without a price: a rule about coaching says what
    // is allowed, or what it costs a player.
    if (/\bcoaching\b/i.test(open.heading) && !STRONG_WORDS.test(plainWords(open.heading)) && ![7, 8, 9].some((index) => RULE_EVIDENCE[index].test(plainWords(rules)))) return;
    // A box that only its row calls rules has to say how the game is played.
    if (open.byRow && playEvidence(rules) < 2) return;
    while (ends.length > 1 && /^\s*[-–—•·.]?\s*$/.test(ends[0])) ends.shift();
    const section: AboutRuleSection = { kind: open.kind, heading: open.heading, text: ends.join("\n"), pictures: open.pictures, ...(open.strict ? { strict: true } : {}) };
    sections.push(section);
    if (open.level === 8 && open.kind === "rules") labels.add(section);
  };

  let heads: Open | null = null;

  const hasRulesHeading = (content: string) =>
    content.split("\n").some((line, index, all) => {
      const heading = headingOf(line, !all[index - 1]?.trim() && !all[index + 1]?.trim());
      return heading !== null && ruleHeadingKind(heading.text, content) !== null;
    });

  const scan = (content: string, boxed: Open | null): Open | null => {
    // Inside a rules box everything belongs to the box; only links are read.
    let open: Open | null = null;
    let pointer: { heading: string; lines: number } | null = null;
    const lines = content.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const blankBefore = index === 0 || !lines[index - 1].trim();
      const blankAfter = index === lines.length - 1 || !lines[index + 1].trim();
      const indent = /^\s*/.exec(line)?.[0].replace(/\t/g, "    ").length ?? 0;
      // A list item that is only a rules label, with its points listed
      // under it: the passage is the nested list and ends where the list
      // comes back out to the label's depth.
      if (open && open.level === 10 && line.trim() && indent <= (open.indent ?? 0)) {
        close(open);
        open = null;
      }
      if (open?.tight && !line.trim()) open.tight = false;
      const item: RegExpExecArray | null = boxed || open ? null : /^\s*[-*•●]\s+([^:*_#<>|\[\]]{3,36}?)\s*:?\s*$/.exec(line);
      if (item && index + 1 < lines.length) {
        const nextLine = lines[index + 1];
        const nextIndent = /^\s*/.exec(nextLine)?.[0].replace(/\t/g, "    ").length ?? 0;
        const kind: AboutRuleSection["kind"] | null = item[1].trim().split(/\s+/).length <= 5 ? ruleHeadingKind(item[1], content) : null;
        if (kind && nextIndent > indent && /^\s*[-*•●]\s/.test(nextLine)) {
          open = { kind, heading: headingLabel(item[1]), level: 10, lines: [], pictures: [], indent };
          continue;
        }
      }
      // A plain label's passage is over at the page's next divider.
      if (open && !boxed && open.level === 9 && open.lines.some((kept) => kept.trim()) && /^\s*[-*_=~—–]{5,}\s*$/.test(line)) {
        close(open);
        open = null;
        continue;
      }
      if (open && !boxed && endsPassage(line)) {
        close(open);
        open = null;
        continue;
      }
      // "All matches use the following settings:" with the list under it.
      if (!open && !boxed && (/:\s*$/.test(line) || (/!\s*$/.test(line) && isPureRulesTitle(line.replace(/[\s!]+$/, "")))) && line.trim().length <= 80) {
        const words = plainWords(line).replace(/[:!\s]+$/, "").trim();
        const next = lines.slice(index + 1).find((later) => later.trim() && !/^\s*[-=]+\s*$/.test(later));
        const names = RULES_LINK_WORDS.some((pattern) => pattern.test(words)) && !/^\s*(?:#|<|\*\*|__|[-*•●]\s)/.test(line) && !linksIn(line).length && !NOT_RULES_HEADING.some((pattern) => pattern.test(words)) && !MIXED_TITLE.test(words) && !headingOf(line, false);
        if ((names || /\bfollowing (?:rules|settings|ruleset|regulations|restrictions)\b/.test(words)) && next && /^\s*(?:[-*•●]|\d+[.)])\s/.test(next)) {
          open = { kind: "rules", heading: names && (words.length > 45 || words.split(" ").length > 6 || POINTER_TITLE.test(words)) ? "Rules" : headingLabel(line), level: 9, lines: [], pictures: [] };
          continue;
        }
      }
      // "Game settings" with its lines straight under it and a gap above.
      const over: boolean = blankBefore && !blankAfter && /^\s*[^\s:.,!?]+(?:\s+[^\s:.,!?]+){0,2}\s*$/.test(line) && (STRONG_WORDS.test(plainWords(line)) || (!open && /^format(?:o|s)?$/.test(plainWords(line)) && ruleEvidence(lines[index + 1]) >= 1)) && plainWords(lines[index + 1]).length <= 90;
      const heading: Heading | null = boxed ? null : headingOf(line, blankBefore && (blankAfter || over));
      // A passage under a plain label has no heading to end it: it ends at
      // the first gap that is followed by running text.
      // A list under a label ("Counterpick Stages:") is over at the gap after
      // it, when plain text follows: a date, a sign-off, a channel link.
      if (open && open.level >= 7 && open.level <= 9 && !heading && !line.trim()) {
        const kept = open.lines.filter((keptLine) => keptLine.trim());
        const next = lines.slice(index + 1).find((later) => later.trim());
        const listLine = /^\s*(?:[-*•●>]|\d+[.)])\s?/;
        const aside = next != null && (/https?:\/\//.test(next) || /^\s*\p{Extended_Pictographic}/u.test(next) || /\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}|\b\d{1,2}[./]\d{1,2}\b/i.test(next));
        if (kept.length && kept.every((keptLine) => listLine.test(keptLine)) && next != null && aside && !listLine.test(next) && !headingOf(next, false)) {
          close(open);
          open = null;
        }
      }
      if (open && open.level === 9 && !heading && !line.trim() && open.lines.some((kept) => kept.trim())) {
        const next = lines.slice(index + 1).find((later) => later.trim());
        const saysRules = next != null && gameEvidence(next) >= 1 && !OTHER_TOPIC.test(plainWords(next)) && !CLOCK.test(plainWords(next));
        if (next == null || (next.trim().length > 90 && !saysRules && !/^\s*(?:[-*•●]|\d+[.)])\s/.test(next))) {
          close(open);
          open = null;
        }
      }
      // A picture named for the stage list, on a line of its own.
      const picture = /^\s*(?:<a\b[^>]*>\s*)?\[?!\[([^\]]+)\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)(?:\]\([^)]*\))?\s*(?:<\/a>)?\s*$/.exec(line);
      if (!boxed && !open && picture) {
        const kind = ruleHeadingKind(picture[1]);
        if (kind) {
          sections.push({ kind, heading: headingLabel(picture[1]), text: "", pictures: [{ url: picture[2], caption: null, link: null }] });
          continue;
        }
      }
      if (heading) {
        // A sentence set large ("Staff have final say in disputes.") is the
        // rule itself, and what follows it is whatever came next.
        const sentence: boolean = /[a-z]\.$/.test(plainWords(heading.text)) && plainWords(heading.text).split(" ").length > 5;
        // "Event Details & Format" heads a table of prize, date and format.
        const mixed: boolean = MIXED_TITLE.test(plainWords(heading.text)) && !STRONG_WORDS.test(plainWords(heading.text));
        const named: AboutRuleSection["kind"] | null = sentence ? null : ruleHeadingKind(heading.text, content);
        // "Tournament Info and Rules" is the page's general text, whatever
        // else the heading says.
        const general = /\binfo(?:s|rmation|rmaci[oó]n|rmations)?\b/.test(plainWords(heading.text));
        // Such a heading that still says rules ("Rules and Registration") is
        // read strictly, like a box with such a title.
        const strict: boolean = !open && !sentence && (named === null || ((mixed || general) && named === "rules")) && isMixedRulesTitle(heading.text) && heading.level <= 7;
        if (open && named && SETTLED.test(plainWords(heading.text).replace(/:$/, ""))) {
          open.lines.push(line);
          continue;
        }
        const kind: AboutRuleSection["kind"] | null = strict ? "rules" : (mixed || general) && named === "rules" ? null : named;
        // "Match Format: Best of three" on the lines straight under "Quick
        // Rules" is one of those rules, not the next passage.
        const lastKept = open ? [...open.lines].reverse().find((kept) => kept.trim()) : undefined;
        const labelled = open?.level === 9 && lastKept !== undefined && /^\s*(?:[-*•●]\s+)?[^:]{2,36}:\s*\S/.test(lastKept) && ruleHeadingKind(heading.text) === "rules";
        if (open && (open.tight || labelled) && heading.level === 8) {
          open.lines.push(line);
          continue;
        }
        // "# FORMAT" over "# Best of 3 until top 8": every line set large.
        if (open && heading.level <= 6 && heading.level <= open.level && !named && open.lines.every((kept) => !kept.trim() || /^\s*#/.test(kept)) && playEvidence(heading.text) >= 1 && !OTHER_TOPIC.test(plainWords(heading.text))) {
          open.lines.push(line);
          continue;
        }
        // "**Format**" with "**Playoffs:**" straight under it.
        if (open && open.level === 7 && heading.level === 7 && !named && !open.lines.some((kept) => kept.trim()) && !OTHER_TOPIC.test(plainWords(heading.text))) {
          open.lines.push(line);
          continue;
        }
        if (open && heading.level <= open.level) {
          close(open);
          open = null;
        }
        if (!open && kind && linksIn(heading.text).length) {
          // A heading that is itself a link to the rules: the link, not a
          // passage (what follows it is whatever came next on the page).
          for (const link of linksIn(heading.text)) addLink(link, line, null, kind === "rules");
          continue;
        }
        if (!open && kind) {
          pointer = { heading: headingLabel(heading.text), lines: 0 };
          open = { kind, heading: headingLabel(heading.text), level: heading.level, lines: heading.rest ? [heading.rest] : [], pictures: [], ...(strict ? { strict: true } : {}), ...(over && heading.level === 9 ? { tight: true } : {}) };
          for (const link of linksIn(heading.rest)) addLink(link, line, open.heading, kind === "rules");
          // A label with its text on one line is that one line, and the rest
          // of its sentence when the organizer broke the line by hand.
          if (heading.level === 8 && heading.rest) {
            while (/[\p{L},]\s*$/u.test(open.lines[open.lines.length - 1]) && /^\s*\p{Ll}/u.test(lines[index + 1] ?? "") && !headingOf(lines[index + 1], false)) {
              index += 1;
              open.lines.push(lines[index]);
            }
            // "Format: Swiss" and on the next line "Matches: Best of One": the
            // labels that say rules too, up to the first that does not.
            for (let later = lines[index + 1] ?? ""; /^\s*(?:[-*•●]\s+)?(?:\*\*|__)?[^:*_#<>|\[\]]{2,36}(?:\*\*|__)?:/.test(later) && !ruleHeadingKind(later.split(":")[0]) && ruleEvidence(later) > 0 && !OTHER_TOPIC.test(plainWords(later)) && !CLOCK.test(plainWords(later)) && !isPrizeLine(later); later = lines[index + 1] ?? "") {
              index += 1;
              open.lines.push(later);
            }
            close(open);
            open = null;
          }
          continue;
        }
        const headingWords = plainWords(heading.text);
        if (!open && !kind && RULES_LINK_WORDS.some((pattern) => pattern.test(headingWords)) && /\b(?:below|here|link|following|see|found|read|aqu[ií]|abajo)\b|:$/.test(headingWords)) {
          pointer = { heading: headingLabel(heading.text), lines: 0 };
          continue;
        }
        if (open) {
          open.lines.push(line);
          for (const link of linksIn(line)) addLink(link, line, open.heading, open.kind === "rules");
        }
        // "Rules below" as one heading and the address as the next.
        else {
          // The line after "Rules:" counts as its link only when it is the
          // address alone, not a sentence about something else.
          const own = plainWords(line.replace(/\[[^\]]*\]\([^)]*\)/g, " "));
          const pointed = pointer && pointer.lines < 2 && own.length < 12;
          for (const link of linksIn(line)) addLink(link, pointed && pointer ? `${pointer.heading} ${line}` : line, pointed && pointer ? pointer.heading : null, false);
        }
        if (pointer && plainWords(line)) pointer.lines += 1;
        continue;
      }
      if (pointer && line.trim()) pointer.lines += 1;
      const target = boxed ?? open;
      if (target) target.lines.push(line);
      // "Read the rules:" on one line and the address alone on the next.
      let context = line;
      if (/^\s*https?:\/\/\S+\s*$/.test(line)) {
        const before = lines.slice(0, index).reverse().find((earlier) => earlier.trim()) ?? "";
        if (/:$/.test(plainWords(before)) && plainWords(before).length <= 90) context = `${before} ${line}`;
      }
      for (const link of linksIn(line)) addLink(link, context, target?.heading ?? null, target?.kind === "rules");
    }
    return open;
  };

  for (const row of rows) {
    // "Info & Rules" over a box says the box is not only rules: it is read
    // by its own headings instead of taken whole.
    const boxKind = (title: string | null | undefined) => (title && !MIXED_TITLE.test(plainWords(title)) ? ruleHeadingKind(title) : null);
    // Such a title still says rules are in the box ("Rules & Prizing"): the
    // box is read strictly, keeping only the parts that say rules themselves.
    const mixedBox = (title: string | null | undefined): title is string =>
      Boolean(title) && !boxKind(title) && RULES_LINK_WORDS.some((pattern) => pattern.test(plainWords(title ?? ""))) && plainWords(title ?? "").length <= 60;
    const rowKind = boxKind(row.title);
    const texts = row.columns.flat().filter((widget) => widget.type === "md");
    const titled = row.columns.flat().some((widget) => widget.title);
    // A row's title is the title of ONE of its boxes (rows stored before
    // each box kept its own title). With one text box it is that box. With
    // several, it is the box that opens by naming it; if none does, no box
    // is taken whole and each is read by its own headings.
    const titleWords = row.title ? plainWords(row.title) : "";
    const rowTitleOwner =
      !rowKind
        ? null
        : row.titleFrom === "row"
          ? "row"
          : titled || row.titleFrom === "box"
            ? null
            : texts.length <= 1
              ? "row"
              : (texts.find((widget) => widget.type === "md" && plainWords(clean(widget.content).slice(0, 160)).slice(0, 90).includes(titleWords)) ?? null);
    const rowBox: Open | null =
      rowKind && row.title && rowTitleOwner === "row" ? { kind: rowKind, heading: headingLabel(row.title), level: 0, lines: [], pictures: [] } : null;
    for (const column of row.columns) {
      // The passage a column's text ended in: a picture straight under a
      // rules heading belongs to it.
      let trailing: Open | null = null;
      // "Stagelist below:" as a box's last line, and the picture after it.
      let pointing: { kind: AboutRuleSection["kind"]; heading: string } | null = null;
      for (const widget of column) {
        const ownKind = !rowBox ? boxKind(widget.title) : null;
        const ownsRowTitle = rowKind && row.title && rowTitleOwner === widget;
        const box: Open | null =
          rowBox ??
          (ownKind && widget.title
            ? { kind: ownKind, heading: headingLabel(widget.title), level: 0, lines: [], pictures: [] }
            : ownsRowTitle && rowKind && row.title
              ? { kind: rowKind, heading: headingLabel(row.title), level: 0, lines: [], pictures: [] }
              : widget.type === "md" && (mixedBox(widget.title) || (rowKind && row.title && rowTitleOwner === null && !titled && !hasRulesHeading(clean(widget.content))))
                ? { kind: "rules", heading: headingLabel(widget.title ?? row.title ?? "Rules"), level: 0, lines: [], pictures: [], strict: true, byRow: !mixedBox(widget.title) }
                : null);
        if (widget.type === "md") {
          close(trailing);
          trailing = null;
          pointing = null;
          const content = clean(widget.content);
          const before = sections.length;
          if (box) heads = null;
          if (box) {
            if (box.lines.length) box.lines.push("");
            // Several titled boxes under one rules title ("Rules" over a box
            // for each game): each keeps its name, and one about something
            // else is left out.
            if (box === rowBox && widget.title && plainWords(widget.title) !== plainWords(row.title ?? "")) {
              if (OTHER_TOPIC.test(plainWords(widget.title)) && !ruleHeadingKind(widget.title)) continue;
              box.lines.push(`### ${headingLabel(widget.title)}`, "");
            }
            scan(content, box);
            if (box !== rowBox) close(box);
          } else {
            trailing = scan(content, null);
            // A box that is only the rules heading: the next box is what it
            // heads.
            if (heads && !widget.title && plainWords(content)) {
              if (gameEvidence(content) >= 1 && ruleEvidence(content) >= 2) close({ ...heads, lines: content.split("\n"), level: 0 });
              heads = null;
              if (sections.length > before) { close(null); trailing = null; }
            }
            heads = trailing && !trailing.lines.join(" ").trim() && !trailing.pictures.length ? trailing : null;
            const last = content.split("\n").filter((line) => line.trim()).pop() ?? "";
            const lastWords = plainWords(last);
            if (lastWords.length <= 120 && /\bbelow\b|:\s*$|[\u{1F447}\u{2B07}\u{2193}]/u.test(last) && RULES_LINK_WORDS.some((pattern) => pattern.test(lastWords)) && !NOT_RULES_LINK.some((pattern) => pattern.test(lastWords))) {
              const label = headingLabel(last);
              pointing = { kind: /conduct/.test(lastWords) ? "conduct" : "rules", heading: label.length <= 60 ? label : "Rules" };
            }
          }
        } else if (widget.type === "img") {
          heads = null;
          const picture = { url: widget.url, caption: widget.caption ?? null, link: widget.link ?? null };
          const captionKind = widget.caption ? ruleHeadingKind(widget.caption) : null;
          if (box) {
            box.pictures.push(picture);
            if (box !== rowBox) close(box);
          } else if (trailing && !plainWords(trailing.lines.join(" ")) && (!widget.caption || captionKind)) {
            // Straight under a rules heading with nothing between (and not
            // captioned as something else).
            trailing.pictures.push(picture);
          } else if (captionKind && widget.caption) {
            close(trailing);
            trailing = null;
            sections.push({ kind: captionKind, heading: headingLabel(widget.caption), text: "", pictures: [picture] });
          } else if (pointing) {
            close(trailing);
            trailing = null;
            const before = sections[sections.length - 1];
            if (before && before.heading === pointing.heading && !before.text) before.pictures.push(picture);
            else sections.push({ kind: pointing.kind, heading: pointing.heading, text: "", pictures: [picture] });
          } else {
            close(trailing);
            trailing = null;
          }
          // A picture that clicks through to a ruleset document.
          if (widget.link) addLink({ url: widget.link, text: widget.caption ?? "" }, widget.caption ?? "", box?.heading ?? null, (box?.kind ?? null) === "rules");
        } else {
          close(trailing);
          trailing = null;
          pointing = null;
        }
      }
      close(trailing);
    }
    close(rowBox);
  }

  // Rules with no title or heading of their own: a part of the page that
  // plainly reads like rules by itself, with several different kinds of
  // evidence. Read from what no passage above already holds.
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md" || (widget.title && OTHER_TOPIC.test(plainWords(widget.title)))) continue;
    const content = clean(widget.content);
    const rulebook = sections.some((section) => section.kind === "rules" && section.text.length > 600) ? null : regulation(content);
    if (rulebook) {
      // Pieces of it found by their own labels give way to the whole.
      const within = new Set(content.split("\n").map((line) => plainWords(line)));
      for (const piece of sections.filter((section) => !section.pictures.length && section.text.split("\n").every((line) => within.has(plainWords(line))))) sections.splice(sections.indexOf(piece), 1);
      sections.push({ kind: "rules", heading: rulebook.heading, text: rulebook.text, pictures: [] });
      continue;
    }
    const whole = looseRules(content);
    // A lone label ("Stage Selection: Anyone") out of such a run gives way to it.
    if (whole && !sections.some((section) => section.kind === "rules" && !labels.has(section))) {
      const within = plainWords(whole);
      for (const label of [...labels]) {
        if (!within.includes(plainWords(label.text.split("\n")[0]))) continue;
        sections.splice(sections.indexOf(label), 1);
        labels.delete(label);
      }
    }
    const shown = new Set(sections.flatMap((section) => [section.heading, ...section.text.split("\n")]).map((line) => plainWords(line).replace(/:$/, "")));
    const lines = content.split("\n");
    const left = lines.map((line) => {
      const words = plainWords(line).replace(/:$/, "");
      const after = words.replace(/^[^:]{2,40}:\s*/, "");
      // A dash alone on its line is an underline or an empty point.
      return (words && (shown.has(words) || shown.has(after))) || /^\s*[-–—]\s*$/.test(line) ? "" : line;
    });
    const partial = looseRules(left.join("\n")) ?? shortRules(left.join("\n")) ?? (sections.length ? null : prohibitions(left.join("\n")));
    if (!partial) continue;
    const page = left.join("\n");
    const found = wholeLists(toLastPoint(fromFirstPoint(partial, page), page), page);
    // Its own first line is its title when that is a heading.
    const [first, ...rest] = found.split("\n");
    const own = rest.length && ruleEvidence(first) === 0 ? partsOf(first)[0]?.heading : null;
    const title = own ? gameTitle(own) : null;
    sections.push({ kind: "rules", heading: title ?? titleOver(lines, first) ?? (widget.title && ruleHeadingKind(widget.title) ? headingLabel(widget.title) : "Rules"), text: title ? rest.join("\n").trim() : found, pictures: [], loose: true });
  }

  // "Starters: ..." on the line over "Counterpicks: ...": the other half of
  // the same stage list.
  const counter = sections.findIndex((section) => /^counter[- ]?picks?$/.test(plainWords(section.heading)));
  if (counter >= 0 && !sections.some((section) => /starter/.test(plainWords(`${section.heading} ${section.text}`)))) {
    for (const widget of rows.flatMap((row) => row.columns.flat())) {
      const line = widget.type === "md" ? clean(widget.content).split("\n").find((candidate) => /^\s*(?:[-*•●]\s+)?starters?:\s+\S/i.test(candidate)) : undefined;
      if (!line || playEvidence(line) < 1) continue;
      sections.splice(counter, 0, { kind: "rules", heading: "Starters", text: line.replace(/^[^:]*:\s*/, "").trim(), pictures: [] });
      break;
    }
  }

  // The same passage twice (an organizer's page in two languages keeps both;
  // a passage pasted twice does not).
  const seen = new Set<string>();
  const unique = sections.filter((section) => {
    const key = `${section.kind}|${plainWords(section.text)}|${section.pictures.map((picture) => picture.url).join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // One passage held whole inside another ("Rules" over a box that has its own
  // heading) is shown once, the first time.
  const held = unique.map((section) => new Set([section.heading, ...section.text.split("\n")].map((line) => plainWords(line)).filter(Boolean)));
  const whole = (inner: number, outer: number) => !unique[inner].pictures.length && unique[inner].text.trim() !== "" && unique[inner].text.split("\n").every((line) => !plainWords(line) || held[outer].has(plainWords(line))) && (held[outer].has(plainWords(unique[inner].heading)) || plainWords(unique[inner].heading) === "rules");
  const kept = unique.filter((section, index) => !unique.some((other, at) => at !== index && other.text && whole(index, at) && (at < index || !whole(at, index))));
  // A box taken whole can end on the title of the next box ("Turnier Regeln",
  // "Other Info"), which says nothing by itself.
  for (const section of kept) {
    const lines = section.text.trimEnd().split("\n");
    const last = lines[lines.length - 1].trim();
    const words = plainWords(last);
    const title = /^[^-*•●\d|<>!\[]/.test(last) && !/https?:|:\s*\S|[\u3040-\u30ff\u4e00-\u9fff]/.test(last) && !/[.!?,;)]$/.test(last) && words.split(" ").length <= 3 && (MIXED_TITLE.test(words) || RULES_LINK_WORDS.some((pattern) => pattern.test(words)));
    if (lines.length > 2 && title) section.text = lines.slice(0, -1).join("\n").trimEnd();
  }
  return { sections: kept, links: [...links.values()] };
}
