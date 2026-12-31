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
// WHAT THE SITE SHOWS (owner, 2026-12-30): only sections marked `titled`,
// where the organizer's own box, row, heading or label says rules. Such a
// section is copied whole, so prizes, fees or times written inside it are
// shown too. `pageRules` (lib/external-tournaments.ts) leaves the rest out.
//
// The rest is still returned, for whoever takes it further: passages under
// other titles ("Format", "Stages") and lines with no title at all, taken
// only when the text itself holds what only rules hold (formats, stocks,
// bans, disqualification). About 5 in 100 of those are wrong, mostly half a
// sentence or list, so they are not shown. See CLAUDE.md for the counts.
//
// Pictures are returned too, but the site shows only the ones
// lib/rules-links.ts vouches for by their caption: an uncaptioned picture
// under "Ruleset" can be a banner.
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
  /** The organizer titled it as rules; only these are shown on the site. */
  titled?: boolean;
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
  /\bnoteikumi\b/,
  /\b(?:player|team|roster) restrictions\b/,
  /\bfair[- ]?play (?:requirements|policy)\b/,
  /(?<!\p{L})формат (?:турнир[ау]|проведени|матч|игр)/u,
  /правил/,
  /регламент/,
  /(?<!\p{L})kural(?:lar[ıi]?)?(?!\p{L})/u,
  /^\W*(?:формат|правила|ограничения)\W*$/u,
  // The one word for rules, alone, in the languages seen less often.
  /^[^\p{L}]*(?:κανόνες|κανονισμός|κανονισμοί|(?:ال)?قوانين|القواعد|חוקים|חוקי הטורניר|กติกา|กฎ(?:กติกา)?|წესები|regulament(?:ul)?|reguli|peraturan|luật(?: thi đấu)?|thể lệ|reeglid|pravidlá|pravilnik|normes|reglur|taisyklės)[^\p{L}]*$/u,
  /ルール/,
  /ステージリスト|スターターステージ|カウンター(?:ピック)?ステージ|ステージ選択/,
  /\bstage ?lists?\b/,
  /^(?:legal )?stages$/,
  /^legal maps$/,
  /\b(?:legal|starter|counter[- ]?pick|banned) (?:(?:omega|battlefield|singles|doubles|omega and battlefield) )?stages?\b/,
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
  /^set (?:length|count)s?$/,
  /\bpaus(?:e|es|ing)\b/,
  /\bdisqualif/,
  /\bdisputes?\b/,
  /\bpenalt(?:y|ies)\b/,
  /\bforfeits?\b/,
  /\bno[- ]shows?\b/,
  /\bsubstitut/,
  /\beligib/,
  /\bclauses?\b/,
  /^(?:dq|dqs|disqualifications?|descalificaci(?:[oó]n|ones))$/,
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
  /\bsafety (?:policy|rules|regulations|guidelines)\b/,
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
  /\bsign-?ups?\b(?! rules\b)/,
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
  /\bsign-?ups?\b(?! rules\b)/,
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

/** The same lines are looked at many times over in one reading. */
const plainSeen = new Map<string, string>();
/** A line's words with the markup taken off: tags, emphasis marks, link
    targets, pictographs. Lower case, for matching. */
export function plainWords(value: string): string {
  const known = plainSeen.get(value);
  if (known !== undefined) return known;
  if (plainSeen.size > 4000) plainSeen.clear();
  const words = wordsOf(value);
  plainSeen.set(value, words);
  return words;
}
function wordsOf(value: string): string {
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
    .toLowerCase()
    // An event called a strike ("Balkan Strike League").
    .replace(/\bstrike(?= (?:league|cup|series|season|duo|solo|club|hub|open|zone|tournament|championship|masters|arena|force|esports|premier)\b)/g, "")
    .replace(/\bcounter ?-?picks?(?= (?:series|\d+\s*$|is (?:a|back)\b))|(?<=\bwelcome to )counter ?-?pick\b/g, "")
    // The game's name, neither a counterpick nor a strike.
    .replace(/\bcounter[- ]?strike\b/g, "cs")
    // "Best of 3s".
    .replace(/\b(best of (?:\d|three|five)|bo\d)(?:'s|s|’s)\b/g, "$1");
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
// "1º Lugar", "🏆 2nd and 3rd places – ...", "1 vieta - ...": a place and what
// it wins, which starts a list of prizes in every language.
const PLACE_LINE = /^[^\p{L}\p{N}]*(?:(?:1|2|3)(?:st|nd|rd|er|re|ère|o|a|º|ª|°|\.)?(?:(?:\s*[-–,&/]\s*|\s+(?:and|ir|y|et|und|e|и|та)\s+)\d(?:st|nd|rd|th|º|ª|°|\.)?)?|first|primer|premi[eè]re?|erster)\s*(?:places?|lugar(?:es)?|puesto|vieta|vietos|vieta|koht|место|місце|miejsce|platz|plats|plass|plads|plaats|hely(?:ez[eé]s)?|m[ií]sto|miesto|mjesto|mesto|lo[cg]|yer|sija|posto|colocado|prize)(?!\p{L})\s*(?:$|[-–—:=(])/u;
const PRIZE_WORD = /^(?:prizai|apdovanojimai|balvas|auhinnad|ödüller?|palkinnot|priser|premier|ceny|nagrody|nagrade|nyerem[eé]ny(?:ek)?|premi|призы|призи|награды|нагороди|призовой фонд|призовий фонд)\s*:?$/;
/** Whether a line opens a list of prizes. */
function opensPrizes(line: string): boolean {
  const words = plainWords(line).replace(/^[^\p{L}\p{N}]+/u, "");
  // "1st place = 10 points" is how a match is scored.
  return (PLACE_LINE.test(words) && !/\d\s*(?:points?|pts?|puntos?|pontos?|punkte|очк|балл|ポイント)/u.test(words)) || PRIZE_WORD.test(words);
}

const STOP_WORDS = /^(?:descripci[oó]n|descriptions?|beschreibung|descri[cç][aã]o|descrizione|prize ?pool|priz(?:e|es|ing)|premios?|pr[eê]mios?|preisgeld|payouts?|r[eé]compenses?|recompensas?|rewards?|schedule|horarios?|timetable|zeitplan|registration|sign-?ups?|entry fees?|fees?|pricing|venue|parking|food|setups?|sponsors?|contact)\b/;
function endsPassage(line: string): boolean {
  const words = plainWords(line);
  if (opensPrizes(line)) return true;
  if (!STOP_WORDS.test(words)) return false;
  // "Sign-up rules" is a part of the rules.
  const label = words.split(":")[0];
  if (RULES_WORDS.some((pattern) => pattern.test(label)) || CONDUCT_WORDS.some((pattern) => pattern.test(label))) return false;
  if (/^\s{0,3}#{1,6}\s|^\s*<h[1-6]/i.test(line)) return words.length <= 30;
  if (/^\s*[\p{Extended_Pictographic}]/u.test(line)) return true;
  if (/^(?:prize ?pool|prizes|prizing|premios?|payouts?|r[eé]compenses?|recompensas?|rewards?|schedule|registration|entry fees?|parking|contact)[.!]?$/.test(words)) return true;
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
  // The same with its end tag mistyped or left out ("<h1>Rules<h1>").
  const open = /^\s*<h([1-4])[^>]*>([^<>]{3,60})(?:<h\1>)?\s*$/i.exec(line);
  if (open) return { level: Number(open[1]), text: open[2], rest: "" };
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

const POINTER_TITLE = /^\W*(?:rules?|rule ?set|regeln|reglas)\b.{0,12}\babove\b|\brules? (?:are|is) (?:down |listed |found )*(?:below|here)\b|\b(?:please |must )?(?:read|see|check|find|visit|scroll)\b.*\b(?:rules?|page|below|bottom|here)\b|^(?:verifique|confira|leia|lee|lean|lea|consulta|consulte|lisez|consultez|lest|bitte)\b/;

/** What a heading names, or null. Long headings are sentences an organizer
    made large, not titles. */
export function ruleHeadingKind(heading: string, around?: string): AboutRuleSection["kind"] | null {
  // "Rewards rules" is how the prizes are paid.
  if (/награжд|(?<!\p{L})(?:приз|выплат)/u.test(plainWords(heading))) return null;
  if (/\b(?:rewards?|prizes?|payouts?|giveaway|raffle|premios?|preis\w*) (?:rules?|format|structure)\b|\b(?:reglas|reglamento|regeln|regras) (?:de|der|dos?|für) (?:los? )?(?:premios?|preise|sorteo)\b/.test(plainWords(heading))) return null;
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
  /\bban(?:s|ned|ning|near|nea|neo|neos|nir|nis|nen)?\b|\bbane(?:a|an|ar|o|os|ara)\b|\bban(?:nit|nissent|nissement)\b|\bstrik(?:e|es|ing)\b|\bveto|\bdsr\b|\bblind ?picks?\b|\bbanla|\bprohib[eií]|\bproibid|\binterdit|\bverboten\b|\bgebannt\b|\bnicht (?:erlaubt|gestattet)\b|\bforbidden\b|\bprohibited\b|\bnot (?:be )?(?:allowed|permitted|tolerated|legal)\b|\billegal\b|\bnon (?:è|sono) (?:permess|consentit|ammess)|\bvietat|\bno (?:se )?(?:permit|toler|pued)|\bno est[aá][a-záéíóú]* permit|запрещ|заборон|\bzabrani|\bzabronion|\bzakazan|\bzakázán|\bzabranjen|\btiltott|\bpas (?:autoris|permis|le droit)|禁止|不可|금지|拒否/,
  /\bdq(?:'?e?d|s)?\b|\bdisq\w+|\bdescalific|\bdesqualific|\bdescalif|\bsqualific|\bforfeit|\bloss of (?:the )?(?:game|set|match|stock)|\bgame loss\b|\blose (?:a|the|one) (?:game|set|stock|match)|\bpenalt|\bpenaliz|\bwarning\b|\badvertencia|\bsanci[oó]n|\bsanction\w*|\bavertissement|\bkick(?:ed)?\b|\bexpuls|\bdyskwalifik|дисквалиф|дискваліф|поражени|поразк|\bwalkower|\bdiskvalif|\bdiskalif|失格|不戦敗|棄権|負け(?:と|に|た)|ペナルティ|退場|敗北|\bviolat|\bdisciplin|\bsuspen[ds]|\bremov(?:ed|al) from\b|\bfinal (?:say|decision)|\bdecisions? (?:is|are) final/,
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
  /\bpri(?:z|c)(?:e|es|ing)\b|\bpremi(?:o|os|aci[oó]n|a[cç][aã]o)\b|\bpr[eê]mios?\b|\bprix\b|\bcash ?prix|\bpreis(?:e|geld|pool)?\b|\bpayouts?\b|\bpula nagr[oó]d\b|\bnagrod[ay]\b|\bmontepremi\b|\bprijzen\w*|\bnagrad\w*|(?<!\p{L})(?:призов|призы(?!\p{L})|призи(?!\p{L})|нагород|наград|контакт|реєстрац|регистрац|розклад|расписани|трансляц)|\bpot (?:bonus|split)\b|\bpot\b|\bschedules?\b|\btime ?(?:table|line)\b|\bhorarios?\b|\bhoraires?\b|\bcronograma\b|\bzeitplan\b|\bprogramme?\b|\bagenda\b|\bregist(?:er|ration)\b|\binscri(?:p|ç|c)\w*|\banmeldung\b|\bsign-?ups?\b|\b(?:entry|venue|event) fees?\b|\bfees?\b|\bcosts?\b|\btarifs?\b|\bcostos?\b|\bvenue\b|\blocation\b|\baddress\b|\bdirecci[oó]n\b|\bubicaci[oó]n\b|\blieu\b|\badresse\b|\bparking\b|\bfood\b|\bdrinks?\b|\bcomida\b|\bhotels?\b|\btravel\b|\btransport\w*|\bsponsors?\b|\bpatrocin|\bsocials?\b|\bcontacts?\b|\bcontacto\b|\bcredits\b|\bcash\b|\bpay(?:ments?|ing|pal)?\b|\bpago\b|\bspectat|\bhow to (?:get|enter|join)\b|\bupcoming\b|\bwhat to bring\b|\bstreams?\b|\bvods?\b|\bdiscord\b|\bfaq\b|\bfrequently asked\b|\bwelcome\b|\babout us\b|\bstaff\b|\bthank|\bgiveaways?\b|\braffles?\b|賞金|賞品|景品|スケジュール|タイムテーブル|日程|会場|アクセス|参加費|参加方法|エントリー方法|配信|協賛|お問い合わせ|注意事項|持ち物/u;

// Lines about something else inside a passage: prize shares, a timetable, a
// call to follow or join.
const PRIZE_LINE = /(?:\b(?:1st|2nd|3rd|[4-8]th|first|second|third|1er|2do|3er|1[°º]|top ?\d+)\b|🥇|🥈|🥉|\d位|優勝).{0,24}(?:[$€£¥]\s?\d|\d+(?:[.,]\d+)?\s?(?:%|[$€£¥]|円|usd|cad|eur|mxn|clp|cop|ars|pesos|soles))|(?:[$€£¥]\s?\d[\d,.]*|\d[\d,.]*\s?[$€£¥]).{0,24}\b(?:pot|prize|bonus|pool|payout|premio|cash|venue|entry|entrada|door|fee|inscripci[oó]n)\b|\b(?:pot|prize|payout|premio|attendance|admission|entry|venue fee|entrada|inscripci[oó]n|cost)\w*\b.{0,24}(?:[$€£¥]\s?\d|\d\s?[$€£¥])/;
const CLOCK = /\b\d{1,2}(?::\d{2})?\s?[ap]\.?m\b|\b(?:[01]?\d|2[0-3])[:h][0-5]\d\b(?! ?(?:min|timer|stock))|\d{1,2}時/;
const SOCIAL_LINE = /\b(?:follow|suivez[- ]nous|folgt uns|siga-nos|seguici|like|subscribe|join|s[ií]guenos|sigue|rejoign|rejoins)\b.{0,60}\b(?:discord|twitter|twitch|instagram|facebook|youtube|tiktok|us|server|redes)\b|(?:discord\.gg|twitch\.tv|twitter\.com|instagram\.com|facebook\.com|youtube\.com)/i;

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
const PRICE_PER = /(?:[$€£¥]\s?\d[\d.,]*|\d[\d.,]*\s?[$€£¥])\s?(?:per|a|each|\/)\s?(?:team|player|person|sub|head|game|event|bracket)\b|\d\s?[$€£¥] (?:la )?(?:participation|inscription)\b/;

function isFactLine(line: string): boolean {
  return new Set(plainWords(line).match(FACT_LABEL) ?? []).size >= 2;
}

function isPrizeLine(line: string): boolean {
  if (isFactLine(line) || PRICE_PER.test(plainWords(line))) return true;
  // "$20 to first place"
  if (/[$€£¥]\s?\d[\d.,]*\s*(?:to|for|al?|pour|für|[-–:])?\s*(?:the )?(?:1st|2nd|3rd|first|second|third|winner|champion|primer|segundo|tercer)\b/.test(plainWords(line))) return true;
  return PRIZE_LINE.test(plainWords(line)) || PRIZE_LINE.test(line.toLowerCase());
}

/** "Round 2 Begin: 11AM-11:30AM", "Questions: someone@example.com": a line of
    the timetable or of who to ask, with no rule in it. */
function isArrangement(line: string): boolean {
  const words = plainWords(line);
  if (/\S@\S+\.\w{2,}/.test(words) && playEvidence(line) === 0) return true;
  if (words.length > 70 || playEvidence(line) > 0) return false;
  return /\d\s?(?:[ap]\.?m\.?)?\s*(?:-|–|—|to|a|à|bis|until)\s*\d/.test(words) && (words.match(new RegExp(CLOCK.source, "g")) ?? []).length >= 2;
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
/** The game a title names ("Melee Information"), as the title writes it. */
function gameOf(title: string): string | null {
  return /\b(?:ultimate|melee|brawl|project ?(?:\+|m\b|plus)|p\+|rivals(?: (?:of aether|2|ii))*|street fighter(?: 6)?|sf6|tekken(?: 8)?|guilty gear|strive|ssbu|ssbm|smash 64|64|rocket league|valorant|overwatch|league of legends|mario kart|multiversus|brawlhalla|hewdraw remix|hdr)(?!\w)/i.exec(title)?.[0] ?? null;
}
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
  const depth = (line: string) => (/^\s*/.exec(line)?.[0].replace(/\t/g, "    ").length ?? 0);
  for (let index = 0; index < at.length; index += 1) {
    const here = at[index];
    // The points of a list inside a point ("3." and under it "  1.", "  2.").
    const inner: boolean = last !== null && depth(source[here]) > depth(source[last.at]) + 1;
    const number: number | null = inner ? null : pointNumber(source[here]);
    if (number !== null) {
      if (last && number > last.number + 1) {
        const outer = depth(source[last.at]);
        const between = source.slice(last.at + 1, here).filter((line) => depth(line) <= outer + 1).map(pointNumber).filter((value) => value !== null);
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
    if (pointNumber(source[index]) !== number - 1 || isPrizeLine(source[index])) return out;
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

/** Everything between two dividers, after the first rules were given, that
    names something else and no rule at all is the page's own ("Follow us", "Also at the event"). */
function asideParts(parts: readonly Part[]): Set<Part> {
  const out = new Set<Part>();
  const divided = (part: Part) => /^\s*(?:[-*_=~—–]\s*){3,}$/.test(part.lines[0] ?? "");
  let group: Part[] = [];
  let given = false;
  const finish = () => {
    const body = group.map((part) => part.lines.join("\n")).join("\n");
    // A picture or a table is not read, so nothing is known against it.
    if (given && plainWords(body) && ruleEvidence(body) === 0 && (OTHER_TOPIC.test(plainWords(body)) || SOCIAL_LINE.test(body)) && !RULES_LINK_WORDS.some((pattern) => pattern.test(plainWords(body))) && !/!\[|<img|\|.*\|/i.test(body)) for (const part of group) out.add(part);
    if (ruleEvidence(body) >= 2) given = true;
    group = [];
  };
  for (const part of parts) {
    if (divided(part)) finish();
    group.push(part);
  }
  finish();
  return out;
}

/** "1. … 2. … 3. …": numbered points, the way house rules are written. */
function numbered(lines: string[]): boolean {
  return lines.filter((line) => /^\s*\d+[.)]\s/.test(line)).length >= 3;
}

// Marks organizers set in front of a title, the small and the large one alike.
const MARK = /^\s*[■◾◼▪◆♦●▼★]\u{FE0E}?\u{FE0F}?\s*/u;
function markOf(line: string): string | undefined {
  const mark = MARK.exec(line)?.[0].trim()[0];
  return mark && (/[■◾◼▪]/.test(mark) ? "■" : /[◆♦]/.test(mark) ? "◆" : mark);
}
// A title for the whole ruleset, whose neighbours can be its parts.
const RULESET_TITLE = /\brule(?:s|set|book)?\b|\breglas\b|\breglamento\b|\br[eè]gle(?:s|ment)\b|\bregeln\b|\bregelwerk\b|\bregras\b|\bregulamento\b|\bregole\b|\bregolamento\b|\bnormativa\b|\bnormas\b|правил|ルール/;
// "Was müssen wir mitbringen?", "Le matos": a part on what to bring.
const BRING_TITLE = /\bset-?ups? requirements?\b|\bmitbringen\b|\bmatos\b|\bmat[eé]riel\b|\bwhat to bring\b|\b(?:que|qué|o que) (?:traer|llevar|trazer)\b|\bcosa portare\b|持ち物/;
const SIDE_EVENT = /\bside\b|\bcrew|\bsquad\b|\bredemption\b|\bamateur\b|\bladder\b|\bfriendl/;
const SETTLED = /^(?:planking|wobbling|(?:input )?delay mod|region[- ]?lock)/;
const ARRANGEMENT = /\brefreshments?\b|\bsetups? available\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b.*\d|\bdoors?\b/;
const STAGE_TITLE = /\bbanned\b|\bstages?\b|\bmaps?\b|\bstarters?\b|counter|ステージ|\bescenarios?\b/;

const LATER_GAME = /\b(?:game|games|match|round|set|partie|partida|spiel) (?:2|two|deux|dos|zwei)\b|\b(?:second|subsequent|following|next|every other) (?:games?|matches|rounds)\b|2(?:戦目|試合目|本目)|二戦目/;
const FIRST_GAME = /\b(?:game|games|match|round|set|partie|partida|spiel) (?:1|one|un|uno|eins)\b|\b(?:first|1st) (?:game|match|round)\b|1(?:戦目|試合目|本目)|一戦目/;
/** Whether the part under the heading at `index`, or one of the parts beside
    it before the page turns to something else, holds rules. */
function holdsRules(lines: readonly string[], index: number, level: number): boolean {
  let body: string[] = [];
  const holds = () => {
    const said = body.filter((kept) => plainWords(kept));
    const timed = said.filter((kept) => CLOCK.test(plainWords(kept)) || isPrizeLine(kept)).length;
    if (said.length && timed * 3 > said.length) return null;
    return said.length > 0 && (playEvidence(body.join("\n")) >= 1 || ruleEvidence(body.join("\n")) >= 2);
  };
  for (const later of lines.slice(index + 1)) {
    const next = headingOf(later, false);
    if (endsPassage(later)) break;
    if (next && next.level <= level) {
      const found = holds();
      if (found !== false) return found === true;
      const words = plainWords(next.text);
      if (next.level < level || OTHER_TOPIC.test(words) || MIXED_TITLE.test(words) || SIDE_EVENT.test(words)) return false;
      body = [];
      continue;
    }
    body.push(later);
  }
  return holds() === true;
}

/**
 * Untitled rules are found by the lines that say rules by themselves, and the
 * steps between them often do not ("The loser picks a stage"). So the passage
 * is the whole run of lines around what was found: back and forward to the
 * next part about something else, with nothing left out in between.
 */
const CONTACT = /\b(?:reach out|connect with|contact|message|questions?)\b.{0,60}\b(?:discord|instagram|twitter|e-?mail|coach)\b/;
const DATED = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b|\b\d{1,2} de (?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|dez|jan|fev|abr|mai|set|out)\p{L}*|\d{1,2}月\s?\d{1,2}日|\b(?:date|check[- ]?in|team cap|free to enter|welcome|announcement|transporte?|equipment to bring)\b/u;
function wholeRun(found: string, lines: readonly string[], elsewhere: ReadonlySet<string>): string {
  const shown = found.split("\n").filter((line) => plainWords(line));
  if (!shown.length) return found;
  const first = lines.indexOf(shown[0]);
  let last = first;
  for (const line of shown.slice(1)) {
    const at = lines.indexOf(line, last + 1);
    if (at < 0) return found;
    last = at;
  }
  if (first < 0) return found;
  const aside = (line: string) => {
    const words = plainWords(line);
    return endsPassage(line) || CONTACT.test(words) || DATED.test(words) || isPrizeLine(line) || SOCIAL_LINE.test(line) || CLOCK.test(words) || ARRANGEMENT.test(words) || (OTHER_TOPIC.test(words) && playEvidence(line) === 0 && !/コントローラ/.test(words));
  };
  const near = (line: string) => {
    const words = plainWords(line);
    // Text a passage with its own title already shows ends the run.
    if (words && elsewhere.has(words.replace(/:$/, ""))) return false;
    return !words || (!aside(line) && !/https?:|<\/?(?:td|tr|table|div|li|span)\b/i.test(line) && (ruleEvidence(line) >= 1 || words.length <= 90 || pointNumber(line) !== null || BULLET.test(line)));
  };
  // A part of its own goes in only when it holds rules itself.
  const title = (line: string) => /^\s{0,3}#{1,6}\s|^\s*【[^】]+】\s*$|^\s*(?:\*\*|__)[^*_]+(?:\*\*|__):?\s*$/.test(line);
  let start = first;
  // Over a title only when the part under it says how the game is played.
  const body = (at: number) => {
    let to = at + 1;
    while (to < lines.length && !title(lines[to])) to += 1;
    return lines.slice(at, to).join("\n");
  };
  while (start > 0 && near(lines[start - 1]) && (plainWords(lines[start - 1]).length <= 90 || playEvidence(lines[start - 1]) >= 1 || pointNumber(lines[start - 1]) !== null) && (!title(lines[start]) || start === first || playEvidence(body(start)) >= 1)) start -= 1;
  let end = last;
  while (end + 1 < lines.length && near(lines[end + 1]) && (!title(lines[end + 1]) || ruleEvidence(body(end + 1)) >= 1)) end += 1;
  const says = (from: number, to: number) => ruleEvidence(lines.slice(from, to + 1).join("\n")) >= 1;
  // Lines taken in at either end with no rule beyond them are the page's own,
  // unless they finish the paragraph or the list the rules are in.
  while (start < first && ((!says(start, start) && !FIRST_GAME.test(plainWords(lines[start]))) || (title(lines[start]) && title(lines[start + 1] ?? "")))) start += 1;
  let kept = last;
  for (let index = last + 1; index <= end; index += 1) {
    if (!plainWords(lines[index])) {
      const rest = lines.slice(index + 1, end + 1);
      if (!rest.some((line) => playEvidence(line) >= 1)) break;
      continue;
    }
    if (title(lines[index]) && !lines.slice(index, end + 1).some((line) => playEvidence(line) >= 1)) break;
    kept = index;
  }
  // The title straight over the first line.
  if (start > 0 && title(lines[start - 1]) && !aside(lines[start - 1])) start -= 1;
  const run = lines.slice(start, kept + 1);
  // Something else in the middle: only the prizes, times and links go.
  return run.filter((line) => !plainWords(line) || !(isPrizeLine(line) || SOCIAL_LINE.test(line) || endsPassage(line))).join("\n").replace(/^\s*\n+|\s+$/g, "").replace(/\n{3,}/g, "\n\n");
}

/** "Counterpicks" as the last line: with the stages under it, or not at all. */
function toStageEnd(found: string, lines: readonly string[]): string {
  const kept = found.trimEnd().split("\n");
  const last = kept[kept.length - 1].trim();
  if (kept.length < 2 || last.length > 40 || /^[-*•●・\d]/.test(last) || !/\b(?:starters?|counters?|counter[- ]?picks?|stages?|maps?)\b|ステージ/.test(plainWords(last)) || /[.!?。]$/.test(last)) return found;
  const at = lines.findIndex((line) => line.trim() === last);
  const more: string[] = [];
  for (const line of at < 0 ? [] : lines.slice(at + 1, at + 14)) {
    if (!line.trim()) {
      if (more.length) break;
      continue;
    }
    if (plainWords(line).length > 40 || OTHER_TOPIC.test(plainWords(line)) || CLOCK.test(plainWords(line)) || /[.!?。]\s*$/.test(line)) break;
    more.push(line);
  }
  return more.length ? [...kept, ...more].join("\n") : kept.slice(0, -1).join("\n");
}

/** A numbered list that the passage breaks off in is finished. */
function toListEnd(found: string, lines: readonly string[]): string {
  const kept = found.split("\n").filter((line) => line.trim());
  const number = (line: string | undefined) => Number(/^\s*(\d{1,2})[.)]\s*\S/.exec(line ?? "")?.[1] ?? NaN);
  let at = lines.findIndex((line, index) => line.trim() === kept[kept.length - 1]?.trim() && (kept.length < 2 || lines.slice(0, index).some((earlier) => earlier.trim() === kept[kept.length - 2].trim())));
  const more: string[] = [];
  while (at >= 0 && number(lines[at + 1]) === number(lines[at]) + 1 && !isPrizeLine(lines[at + 1])) more.push(lines[(at += 1)]);
  return more.length ? [found.trimEnd(), ...more].join("\n") : found;
}

/** "Game 2 onward" without game 1 misleads: untitled lines that start in the
    later game's part are taken from the first game's label on. */
function fromFirstGame(found: string, lines: readonly string[]): string {
  const start = lines.findIndex((line) => line.trim() && line.trim() === found.split("\n").find((kept) => kept.trim())?.trim());
  if (start < 0 || FIRST_GAME.test(plainWords(found))) return found;
  let label = start;
  while (label >= 0 && start - label <= 3 && !LATER_GAME.test(plainWords(lines[label]))) label -= 1;
  if (label < 0 || start - label > 3) return found;
  for (let first = label - 1; first >= 0 && label - first <= 20; first -= 1) {
    if (FIRST_GAME.test(plainWords(lines[first])) && plainWords(lines[first]).length <= 60) return [...lines.slice(first, start), found].join("\n");
  }
  return found;
}

/**
 * The passage with the parts about something else left out, or null when what
 * is left does not read like rules. `pure` is whether its title says rules
 * and nothing else.
 */
export function onlyRules(text: string, options: { title: string; pure: boolean; boxed: boolean; pictures: boolean; conduct?: boolean; strict?: boolean }): string | null {
  if (!text.trim()) return options.pictures && options.pure ? "" : null;
  // Whether the event counts for a ranking, not who may play.
  if (/\beligib/.test(plainWords(options.title)) && /\b(?:power rank\w*|rankings?)\b/.test(plainWords(text)) && /\b(?:events?|weekl(?:y|ies)|tournaments?) (?:are|is|must|count)\b/.test(plainWords(text)) && !/\bineligible\b|\bplayers? (?:who|whose|must|are|may)\b/.test(plainWords(text))) return null;
  if (!options.conduct) {
    const written = text.split("\n").filter((line) => plainWords(line).length > 3);
    const arranged = written.filter((line) => isPrizeLine(line) || OTHER_TOPIC.test(plainWords(line)) || CLOCK.test(plainWords(line)) || ARRANGEMENT.test(plainWords(line))).length;
    // "Format" over "Online registration required" says nothing of the format.
    if (written.length === 1 && !/!\[|<img/i.test(text) && playEvidence(text) === 0 && ruleEvidence(text) <= 1 && written.every((line) => OTHER_TOPIC.test(plainWords(line)))) return null;
    // "Main rules" over the date, the fee, the drinks and the setups.
    if (arranged >= 3 && arranged * 3 > written.length * 2 && playEvidence(text) < 2 && written.filter((line) => ruleEvidence(line) >= 1).length <= 2) return null;
  }
  const kept: { text: string; evidence: number }[] = [];
  let skipping: number | null = null;
  const parts = partsOf(text);
  const aside = options.conduct ? new Set<Part>() : asideParts(parts);
  for (const part of parts) {
    if (part.heading !== null && skipping !== null && part.level <= skipping) skipping = null;
    if (part.heading !== null) {
      const words = plainWords(part.heading);
      if (words.length <= 60 && ((OTHER_TOPIC.test(words) && ruleEvidence(part.heading) === 0) || (BRING_TITLE.test(words) && playEvidence(part.lines.slice(1).join("\n")) === 0)) && !ruleHeadingKind(part.heading)) {
        skipping = part.level;
      }
    }
    // A numbered rule or a list that names rules is taken back in only under
    // a heading of its own.
    if (skipping !== null || aside.has(part)) continue;
    // A prize share or a fee is dropped; a written-out rule that names a sum
    // ("Late teams pay $5 and must check in") stays.
    const lines = part.lines.filter((line) => options.conduct || !isArrangement(line)).filter((line) => !isPrizeLine(line) || (!options.strict && (ruleEvidence(line) >= 2 || (ruleEvidence(line) === 1 && plainWords(line).length >= 110 && !isFactLine(line)))))
      // One line about something else among the rules.
      .filter((line, index, all) => all.length === 1 || (index === 0 && part.heading !== null) || options.conduct || !OTHER_TOPIC.test(plainWords(line)) || ruleEvidence(line) > 0 || (plainWords(line).length >= 90 && /\b(?:stages?|maps?|characters?|controllers?|opponents?|match(?:es)?)\b/.test(plainWords(line)) && !options.strict));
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
  // "**Clean-Up**" with the lines under it left out says nothing.
  while (/\n\s*(?:\*\*|__)[^*_\n]{2,50}(?:\*\*|__):?\s*$/.test(out) && !text.trimEnd().endsWith(out.trimEnd())) out = out.replace(/\n[^\n]*\s*$/, "").trimEnd();
  // "Join the organizer's server:" with its address left out says nothing.
  if (/[:：]\s*[*_]*$/.test(out) && !text.trimEnd().endsWith(out)) out = out.replace(/(?:^|\n)[^\n]*$/, "").trimEnd();
  out = wholeLists(fromFirstPoint(out, text), text, options.strict);
  // The title counts as part of what is said: "Starters" over five stages.
  const evidence = plainWords(out) ? ruleEvidence(`${options.title}\n${out}`) : 0;
  if (options.strict) return evidence >= 3 && (playEvidence(out) >= 1 || numbered(out.split("\n"))) && (gameEvidence(out) >= 2 || numbered(out.split("\n"))) ? out : null;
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
  // A piece of the platform's own page, pasted in with its boxes.
  const pasted = /<div\b[^>]*(?:bis_skin_checked|data-widget=|-sgg)/i.test(content) ? content.replace(/<\/?div\b[^>]*>?/gi, "\n").replace(/<(h[1-6])\b[^>]*>([^<\n]+)<\/\1>/gi, "\n### $2\n") : content;
  return pasted
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    // What the platform puts on a new page, and a bullet with nothing after it.
    .replace(/^.*(?:customizing-your-tournament-homepage|start editing by clicking).*$/gim, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    // "##会場ルール　…": the title, and the text that follows it.
    .replace(/(^|\n)(#{1,6})[ \t]*([^\s#。、]{0,8}(?:ルール|規約|注意事項))　+(?=[^\n]{20})/g, "$1$2 $3\n")
    // An HTML heading after line breaks starts its own line.
    .replace(/(<br\s*\/?>)[ \t]*(?=<h[1-6]\b)/gi, "$1\n")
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

/** A part inside a passage that is about something else: an invitation
    ("Why play at…"), privacy, testing for illness, paying. */
const ASIDE_TITLE =
  /^(?:why|ready to|join us|about (?:us|the event)|come (?:and|join)|what(?:'?s| is) (?:next|new|in it))\b|^(?:por qu[eé]|pourquoi|warum)\b|\bphotography\b|\bmedia (?:rights|release)\b|\bofficial broadcast\b|\bget tested\b|\bcovid|\bpaiements?\b|\bwaiting list\b|\bdisclaimer\b/;

/** A closing line that is not a rule: a wish, a thank you, whom to ask, the
    platform's licence number. */
const CLOSING_LINE =
  /^(?:please |pls |plz )?(?:let us know if you|feel free to|reach out to any)\b|\bany (?:suggestions|questions)\b|\bgood luck\b|\bhave fun i guess\b|\bbonne chance\b|\bbuena suerte\b|\bbest player win\b|^(?:thanks?|thank you|gracias|merci)\b|\bsee you (?:there|soon)\b|\blibres de registrarse\b|\bpersonal information collected\b|\bn[°º] de licence\b|\bwi-?fi\b.*\b(?:password|contrase[nñ]a|mot de passe|passwort)\b|^we'?ll always aim\b/;

/** Words of a rule that the evidence above does not count. */
const RULE_WORDING = /\bclause\b|\bmiis?\b|\bcharacters?\b|\bbracket reset\b|\blag\b|\bopponents?\b|\blobby\b|\bmust\b|\bregion\b/;

/**
 * The last look at a passage. What is clearly about something else is taken
 * out of it, and a passage whose title says rules over text that holds none
 * is not shown.
 */
function proven(section: AboutRuleSection): AboutRuleSection | null {
  if (!section.text.trim()) return section;
  const lines = section.text.split("\n");
  const heads = lines.flatMap((line, index) => {
    const hash = /^\s{0,3}(#{1,6})\s*\S/.exec(line);
    return hash ? [{ index, level: hash[1].length }] : [];
  });
  const drop = new Set<number>();
  for (const [at, head] of heads.entries()) {
    if (head.index === 0 || !ASIDE_TITLE.test(plainWords(lines[head.index]))) continue;
    const next = heads.slice(at + 1).find((later) => later.level <= head.level)?.index ?? lines.length;
    if (gameEvidence(lines.slice(head.index + 1, next).join("\n")) >= 2) continue;
    for (let index = head.index; index < next; index += 1) drop.add(index);
  }
  const kept = lines.filter((_, index) => !drop.has(index));
  const filled = () => kept.filter((line) => line.trim()).length;
  while (filled() > 1) {
    const last = kept[kept.length - 1];
    const words = plainWords(last);
    const blank = !last.trim() || /^\s*(?:<\/?[a-z][^>]*>\s*)+$/i.test(last);
    // A line that introduces something which was left out, or closes the text.
    if (!blank && !/[^*_\s]\s?:[*_\s]*$/.test(last) && !(CLOSING_LINE.test(words) && gameEvidence(last) === 0)) break;
    kept.pop();
  }
  const text = kept.join("\n").trimEnd();
  const words = plainWords(text);
  if (section.kind === "rules" && !section.pictures.length && gameEvidence(text) === 0 && !RULE_WORDING.test(words) && !/https?:|!\[|<img|^\s*\|/im.test(text)) {
    const about = CLOCK.test(words) && /\bregist|\bevery (?:other )?(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/.test(words);
    const seasons = /\bseasons?\b|\bseasonal\b/.test(plainWords(section.heading));
    const nothing = RULESET_TITLE.test(plainWords(section.heading)) && !/\d/.test(words) && !RULE_EVIDENCE.some((pattern, index) => index !== 18 && pattern.test(words)) && !structuralLines(text);
    if (about || seasons || nothing) return null;
  }
  return { ...section, text };
}

/** Whether a text is set out as a list, which a chat under a title is not. */
function structuralLines(text: string): boolean {
  return text.split("\n").filter((line) => BULLET.test(line) || pointNumber(line) !== null).length >= 2;
}

type Open = { kind: AboutRuleSection["kind"]; heading: string; level: number; lines: string[]; pictures: AboutRulePicture[]; indent?: number; strict?: boolean; tight?: boolean; mark?: string; byRow?: boolean };

/**
 * The rules on a tournament's own page: passages under a rules heading or in
 * a rules box, with their pictures, and the links that name rules.
 * `description` is read only when there is no layout (FACEIT).
 */
function findRules(layout: readonly AboutRulesRow[] | null | undefined, description?: string | null): AboutRules {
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
    while (ends.length > 1 && !plainWords(ends[ends.length - 1]).replace(/^[-–—•·.\s]+$/, "") && !/\]\(|<img|\||<\/(?:table|tbody|tr|td|ul|ol|li)/i.test(ends[ends.length - 1])) ends.pop();
    // The title of a part that was left out says nothing by itself.
    while (ends.length > 1 && /^\s{0,3}#{1,6}\s/.test(ends[ends.length - 1]) && ruleEvidence(ends[ends.length - 1]) === 0 && text.trimEnd().split("\n").pop()?.trim() !== ends[ends.length - 1].trim()) {
      ends.pop();
      while (ends.length > 1 && !ends[ends.length - 1].trim()) ends.pop();
    }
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
      // "◾ルール" ends at "◾概要": titles set off by the same mark.
      if (open?.mark && !boxed && markOf(line) === open.mark && line.trim().length <= 40 && ruleEvidence(line) === 0 && !ruleHeadingKind(line.replace(MARK, "")) && markOf(lines[index + 1] ?? "") !== open.mark) {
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
        // "**Behavior: No toxicity will be tolerated.**" under "**General
        // Rules:**": every rule set in bold is a rule, not the next title.
        if (open && open.level === 7 && heading.level === 7 && /[*_]{2}/.test(line)) {
          const words = plainWords(heading.text);
          const label = /^([^:]{2,40}):\s+\S/.exec(words)?.[1] ?? null;
          const spoken = label !== null || /[a-z][.!]$/.test(words) || words.length > 60;
          if (spoken && !OTHER_TOPIC.test(label ?? words) && (label !== null || ruleEvidence(heading.text) >= 1)) {
            open.lines.push(line);
            for (const link of linksIn(line)) addLink(link, line, open.heading, open.kind === "rules");
            continue;
          }
        }
        // "# Ruleset" with "# Stage bans" and "# Settings" beside it at the same
        // size: parts of one ruleset, as long as each holds rules itself.
        if (open && open.kind === "rules" && heading.level <= 6 && heading.level === open.level && isPureRulesTitle(open.heading) && RULESET_TITLE.test(plainWords(open.heading)) && !ruleHeadingKind(heading.text, content) && !OTHER_TOPIC.test(plainWords(heading.text)) && !MIXED_TITLE.test(plainWords(heading.text)) && !SIDE_EVENT.test(plainWords(heading.text))) {
          if (holdsRules(lines, index, heading.level)) {
            open.lines.push(line);
            continue;
          }
        }
        // "**Extra:**" or "**Timer 7 minutes**" beside "**Rules**".
        if (open && open.kind === "rules" && !open.strict && heading.level >= 7 && heading.level <= 9 && heading.level >= open.level && RULESET_TITLE.test(plainWords(open.heading)) && !ruleHeadingKind(heading.text, content) && !OTHER_TOPIC.test(plainWords(heading.text)) && !MIXED_TITLE.test(plainWords(heading.text)) && !SIDE_EVENT.test(plainWords(heading.text)) && !BRING_TITLE.test(plainWords(heading.text)) && !endsPassage(line)) {
          if (ruleEvidence(heading.text) >= 1 || holdsRules(lines, index, heading.level)) {
            open.lines.push(line);
            for (const link of linksIn(line)) addLink(link, line, open.heading, true);
            continue;
          }
        }
        // A sentence set large ("Staff have final say in disputes.") is the
        // rule itself, and what follows it is whatever came next.
        // "New year, new rules, new venue!" is a greeting.
        const greeting: boolean = /!$/.test(plainWords(heading.text)) && plainWords(heading.text).split(" ").length > 5 && /,.*,/.test(heading.text);
        const sentence: boolean = greeting || /(?:です|ます|ください)[。!！]?$/.test(plainWords(heading.text)) || /[a-z]\.$/.test(plainWords(heading.text)) && plainWords(heading.text).split(" ").length > 5;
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
          open = { kind, heading: headingLabel(heading.text), level: heading.level, lines: heading.rest ? [heading.rest] : [], pictures: [], ...(markOf(line) ? { mark: markOf(line) } : {}), ...(strict ? { strict: true } : {}), ...(over && heading.level === 9 ? { tight: true } : {}) };
          for (const link of linksIn(heading.rest)) addLink(link, line, open.heading, kind === "rules");
          // A label with its text on one line is that one line, and the rest
          // of its sentence when the organizer broke the line by hand.
          if (heading.level === 8 && heading.rest) {
            // "Who counts as low tier?" is answered in the next paragraph.
            if (/[?？]\s*$/.test(heading.rest)) {
              const answer = lines.findIndex((later, at) => at > index && later.trim() !== "");
              if (answer > 0 && !headingOf(lines[answer], false) && !/^[^:]{2,30}[:?]/.test(plainWords(lines[answer])) && !OTHER_TOPIC.test(plainWords(lines[answer])) && !isPrizeLine(lines[answer])) {
                open.lines.push(lines[answer]);
                index = answer;
              }
            }
            while (/[\p{L},]\s*$/u.test(open.lines[open.lines.length - 1]) && /^\s*\p{Ll}/u.test(lines[index + 1] ?? "") && !headingOf(lines[index + 1], false)) {
              index += 1;
              open.lines.push(lines[index]);
            }
            // "Format: Swiss" and on the next line "Matches: Best of One": the
            // labels that say rules too, up to the first that does not.
            for (let later = lines[index + 1] ?? ""; /^\s*(?:[-*•●]\s+)?(?:\*\*|__)?[^:*_#<>|\[\]]{2,60}(?:\*\*|__)?:/.test(later) && !ruleHeadingKind(later.split(":")[0]) && ruleEvidence(later) > 0 && !OTHER_TOPIC.test(plainWords(later)) && !CLOCK.test(plainWords(later)) && !isPrizeLine(later); later = lines[index + 1] ?? "") {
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
              if (!ruleHeadingKind(widget.title) && (OTHER_TOPIC.test(plainWords(widget.title)) || /\b(?:patreon|sponsor\w*|donat\w*|merch\w*|support us|partners?)\b/.test(plainWords(widget.title)) || ruleEvidence(content) === 0)) continue;
              box.lines.push(`### ${headingLabel(widget.title)}`, "");
            }
            scan(content, box);
            if (box !== rowBox) close(box);
            // "Tournament rules: please see the picture below."
            const says = plainWords(content);
            if (widget.title && isPureRulesTitle(widget.title) && (!says || (says.length <= 160 && /画像|\b(?:image|picture|graphic|imagen|bild|immagine|imagem|foto)s?\b/.test(says)))) {
              pointing = { kind: box.kind, heading: headingLabel(widget.title) };
            }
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
    // Not when a passage with a title of its own already holds the run.
    const apart = sections.filter((section) => section.kind === "rules" && !labels.has(section));
    if (whole && !apart.some((section) => section.text.split("\n").some((line) => plainWords(line).length > 8 && plainWords(whole).includes(plainWords(line))))) {
      const within = plainWords(whole);
      for (const label of [...labels]) {
        if (!within.includes(plainWords(label.text.split("\n")[0])) || !within.includes(plainWords(label.heading).replace(/:$/, ""))) continue;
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
    const found = toStageEnd(wholeRun(toListEnd(fromFirstGame(wholeLists(toLastPoint(fromFirstPoint(partial, page), page), page), lines), lines), lines, shown), lines);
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

  // Which game or event a passage is for, when its own title does not say:
  // "Counterpick" in the box "Melee Information", and the second "Rules" on
  // the page, under "Side Event: Random Dittos".
  const boxes = rows.flatMap((row) => row.columns.flat()).flatMap((widget) => (widget.type === "md" ? [{ title: widget.title ?? null, lines: clean(widget.content).split("\n") }] : []));
  const bare = (value: string) => plainWords(value).replace(/:$/, "");
  const named = sections.map((section) => bare(section.heading));
  const used = new Set<string>();
  for (const [index, section] of sections.entries()) {
    const first = section.text.split("\n").find((line) => plainWords(line));
    if (!first || section.loose) continue;
    const place = boxes.flatMap((box, number) => box.lines.flatMap((line, at) => {
      if (line !== first) return [];
      const over = box.lines.slice(0, at).map(bare).lastIndexOf(named[index]);
      return over >= 0 && at - over <= 4 ? [{ box, number, over }] : [];
    })).find((found) => !used.has(`${found.number}|${found.over}`));
    if (!place) continue;
    used.add(`${place.number}|${place.over}`);
    const { box, over } = place;
    // The starters over "Counterpick", in a box where only the counterpicks
    // had a title the reader takes.
    if (/^counter[- ]?picks?(?: stages?)?$/.test(named[index])) {
      const start = box.lines.slice(0, over).findIndex((line) => /^(?:starters?|start(?:er|ing) stages?|neutrals?(?: stages?)?)$/.test(bare(line)));
      const list = start < 0 ? [] : box.lines.slice(start + 1, over).filter((line) => plainWords(line));
      if (list.length >= 2 && list.length <= 12 && list.every((line) => plainWords(line).length <= 40) && !sections.some((other) => other !== section && other.text.includes(list[0]) && other.text.includes(list[list.length - 1]) && list.every((line) => other.text.includes(line)))) {
        section.text = [...box.lines.slice(start, over), box.lines[over], section.text].join("\n");
        section.heading = "Stage List";
      }
    }
    const game = box.title && !ruleHeadingKind(box.title) && boxes.filter((other) => other.title && gameOf(other.title)).length >= 2 ? gameOf(box.title) : null;
    if (game && !gameOf(section.heading)) {
      section.heading = `${game}: ${section.heading}`;
      continue;
    }
    if (named.filter((name) => name === named[index]).length < 2) continue;
    const level = headingOf(box.lines[over], true)?.level;
    if (level === undefined) continue;
    const above = box.lines.slice(0, over).reverse().map((line) => headingOf(line, true)).find((heading) => heading !== null && heading.level <= Math.min(level, 6) && (SIDE_EVENT.test(plainWords(heading.text)) || gameOf(heading.text) !== null));
    if (above) section.heading = `${headingLabel(above.text)}: ${section.heading}`;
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
  // A list of prizes that no earlier step ended.
  const clear = kept.filter((section) => {
    if (section.kind !== "rules" || !section.text) return true;
    const lines = section.text.split("\n");
    const from = lines.findIndex((line) => opensPrizes(line));
    if (from < 0) return true;
    const resumed = lines.findIndex((line, index) => index > from && headingOf(line, !lines[index - 1]?.trim()) !== null && ruleHeadingKind(headingOf(line, !lines[index - 1]?.trim())?.text ?? "") !== null);
    section.text = [...lines.slice(0, from), ...(resumed > 0 ? lines.slice(resumed) : [])].join("\n").trim();
    return section.text !== "" && ruleEvidence(section.text) >= 1;
  });
  // The counterpicks without the starters the page lists beside them would read
  // as the whole stage list.
  const written = boxes.some((box) => box.lines.some((line) => /^(?:starters?|start(?:er|ing) stages?)$/.test(bare(line))));
  const starters = clear.some((section) => /starter|neutral/.test(plainWords(`${section.heading} ${section.text}`)));
  // An organizer who pastes the same rules in two boxes is shown them once.
  const said = (section: AboutRuleSection) => plainWords(section.text).replace(/[\s・\-\[\]<>]+/g, "");
  const proved = clear
    .flatMap((section) => proven(section) ?? [])
    .filter((section, index, all) => {
      const words = said(section);
      return words.length < 80 || section.pictures.length > 0 || !all.some((other, at) => at !== index && (said(other).length > words.length || (said(other).length === words.length && at < index)) && said(other).includes(words));
    });
  return { sections: written && !starters ? proved.filter((section) => !/^counter[- ]?picks?(?: stages?)?$/.test(plainWords(section.heading).replace(/:$/, ""))) : proved, links: [...links.values()] };
}

// ---------------------------------------------------------------------------
// The rebuild: whole blocks instead of picked lines
// ---------------------------------------------------------------------------
//
// The reader above finds WHERE a page has rules, line by line. Shown as it
// finds them, lines get lost in between ("Counterpicks" without the starters,
// "Stages:" over the next paragraph). So what is shown is built again from the
// page itself, in whole blocks: a title with its paragraphs and lists, as the
// organizer wrote them. Only text that is clearly about something else (a
// prize, a price, the timetable, an invitation) is taken out, a whole sentence
// or list item at a time.

type Block = {
  title: string | null;
  /** 1 to 6 for headings, 7 bold or marked, 8 a label; 9 no title. */
  level: number;
  /** What the title names: rules, something else, or neither. */
  topic: "rules" | "conduct" | "other" | null;
  /** The titles over this one, outermost first, as indexes. */
  over: number[];
  /** Line numbers of the title and of each paragraph under it. */
  at: number | null;
  paragraphs: number[][];
};

const TITLE_MARK = /^\s*(?:【[^】]{1,40}】|[■◾◼▪◆♦▼★●◎○▶►✦✧☆]\s?\S.{0,38})\s*$/u;
const LIST_ITEM = /^\s*(?:[-•●○◦▪·‣–・+>]|\*(?!\*)|\d{1,2}\s?[.)-]|[a-z][.)]|<li>)\s?\S/i;

/** Titles about something else that the reader above has no word for. */
const OTHER_TITLE =
  /^\W*(?:please )?bring your (?:own )?set-?ups?\W*$|\b(?:side|series|season|league|ranking|circuit|finals?) points?\b|^\W*(?:important )?times\W*$|награжд|призов|\bstream(?:ed)? match|\bpatrocina|\bpromotore?s?\b|\bpartenaires?\b|\b(?:image|media|photo|video)\b.{0,12}\b(?:release|consent|waiver)\b|\bmembership\b|\bmembers?\b.{0,12}\b(?:info|perks|benefits)|\bcancel(?:l?ation|l?ed)?\b|\brefunds?\b|\babout\b|\bwho (?:are|is)\b|\bwhat is\b|\bdescripci[oó]n\b|\bdescription\b|\bannounce|\bnews\b|\bupdates?\b|\bpartners?\b|\bdonat|\bmerch|^\W*planning\b|\bgraph(?:s|ics?|iques?)?\b|\blinks?\b|\bprevious\b|\bpast (?:events|winners)\b|\bwinners\b|\bresults\b|\bpower rank|\bdate\b|\bfecha\b|\bdatum\b|\bwhen\b|\bwhere\b|\bdirections\b|\bdoors\b|\bhours\b|\bside (?:events?|activit)|\bset-?ups? (?:bonus|discount)|\bset-?ups?\b.{0,12}\bmonitors?\b|\bcasuals?\b|\bfriendlies\b|\bphotograph|\bcovid|キャンセル|概要|日時|日程|場所|会場(?!.*ルール)|開催|募集|参加資格|参加費|連絡|主催|協力|配信|交流|フリー対戦|観戦|備考|持参/;

function inLargeList(lines: readonly string[], index: number): boolean {
  const size = (at: number) => /^\s{0,3}(#{1,6})\s*\S/.exec(lines[at] ?? "")?.[1].length ?? 0;
  const own = size(index);
  // "------Venue------" names a part.
  const drawn = (line: string) => /[-=~–—]{4,}\s*[\p{L}][\p{L} /&]{2,30}\s*[-=~–—]{4,}/u.test(line);
  const plain = (at: number) => size(at) === own && !drawn(lines[at]) && ruleHeadingKind(lines[at]) === null && gameOf(lines[at]) === null && !/[:：]\W*$/.test(plainWords(lines[at]));
  if (!own || !plain(index)) return false;
  let count = 1;
  let end = index;
  for (let at = index - 1; at >= 0 && (!lines[at].trim() || plain(at)); at -= 1) if (lines[at].trim()) count += 1;
  for (let at = index + 1; at < lines.length && (!lines[at].trim() || plain(at)); at += 1) if (lines[at].trim()) [count, end] = [count + 1, at];
  if (count < 3) return false;
  // The last one may be the title of what comes after it.
  const next = lines.slice(end + 1).find((line) => line.trim());
  return end !== index || next === undefined || (/^\s{0,3}#/.test(next));
}


/** Names set in bold one after another ("**Hanenbow**", "**Pac-Land**"): a
    list, not titles with nothing under them. */
function inBoldList(lines: readonly string[], index: number): boolean {
  const plain = (at: number) => /^\s*(\*\*|__)[^*_]{2,40}\1\s*$/.test(lines[at] ?? "") && ruleHeadingKind(lines[at]) === null && !OTHER_TITLE.test(plainWords(lines[at])) && !OTHER_TOPIC.test(plainWords(lines[at])) && !/[:：]\W*$/.test(plainWords(lines[at]));
  if (!plain(index)) return false;
  let count = 1;
  let end = index;
  for (let at = index - 1; at >= 0 && (!lines[at].trim() || plain(at)); at -= 1) if (lines[at].trim()) count += 1;
  for (let at = index + 1; at < lines.length && (!lines[at].trim() || plain(at)); at += 1) if (lines[at].trim()) [count, end] = [count + 1, at];
  const next = lines.slice(end + 1).find((line) => line.trim());
  return count >= 4 && (end !== index || next === undefined || /^\s{0,3}#/.test(next));
}

function titleOf(lines: readonly string[], index: number): { text: string; level: number } | null {
  if (PICTURE_LINE.test(lines[index])) return null;
  const line = lines[index].replace(/^\s*[*_]{1,3}(?=\s*={2,})|(={2,})\s*[*_]{1,3}\s*$/g, "$1");
  if (!line.trim() || /^\s*\|.*\|\s*$/.test(line) || (/ [|·•] /.test(line) && /(?:^|[|·•])\W*(?:chat|discord|twitter|twitch|stream|facebook|brackets?|schedule|contact|register|faq)\b/.test(line.toLowerCase())) || /^\W*\[[^\]]*\]\([^)]*\)(?:\s*[|·•/,-]\s*\[[^\]]*\]\([^)]*\))+\W*$/.test(line)) return null;
  const words = plainWords(line);
  if (!words) return null;
  // "RULES ARE IN THE DISCORD" says where they are and is over none.
  if (/\b(?:rules?|rule ?set) (?:is|are) (?:in|on|at|posted|found|available)\b/.test(words) && !/[:：]\W*$/.test(words)) return null;
  if (/\b(?:rules?|rule ?set) (?:(?:is|are) )?(?:listed|posted|found|located|written) (?:in|on|at|below|above|under)\b/.test(words)) return null;
  const hash = /^\s{0,3}(#{1,6})\s*(\S.*?)\s*#*\s*$/.exec(line);
  const html = /^\s*(?:<(?:div|center|p|span)[^>]*>\s*)*<h([1-6])[^>]*>(.*?)<\/h\1>/i.exec(line);
  // A sentence set large is a sentence.
  const said = words.length > 70 || (words.split(" ").length >= 4 && /\p{L}\.[*_\s]*$/u.test(line) && ruleHeadingKind(line) !== null) || /\b(?:rules?|rule ?set) (?:is|are) (?:in|on|at|listed|posted|found|available)\b/.test(words) || (/^\W*(?:we|you|i)(?:['’](?:re|ll|m)| (?:are|will|use|do|have))\b/.test(words) && !/[:：]\W*$/.test(words)) || (/^\W*\d{1,2}[).]\s/.test(words) && words.split(" ").length > 7) || (words.split(" ").length > 6 && /[.!。]$/.test(words)) || (/[\u3040-\u30ff]/.test(words) && /(?:。|です|ます|ません|ください)$/.test(words) && words.length > 10);
  if (words.split(" ").length <= 4 && !hash && /\b(?:on|off)\W*$/.test(words) && playEvidence(line) + kindsIn(line) > 0) return null;
  // A whole rule set large ("USE CHAT FOR STAGE BANS, HIGHER SEED GETS 1ST BAN").
  if (words.split(" ").length > 6 && !/[:：]\W*$/.test(words) && saysOne(line) && !LIST_ITEM.test(lines.slice(index + 1).find((next) => next.trim()) ?? "")) return null;
  // "## 3 stocks", "##### Smashville" and "### - Items: Off" are rules set
  // large, not titles.
  const itself = (text: string) => {
    const plain = plainWords(text);
    if (/[:：]\s*[*_\]]*$/.test(plain)) return false;
    // "Stages (Starters)".
    if (/^\W*(?:legal )?stages?\W+(?:starters?|neutrals?|counter ?-?(?:picks?|s))\W*$/.test(plain)) return false;
    // "No Steve", "No indoor smoking", "Pausing off".
    if (plain.split(" ").length <= 6 && (/^\W*(?:no|sin|pas de|kein\w*|sem) (?!show)\S/.test(plain) || /\b(?:off|banned|allowed|legal|autoris[ée]e?s?|prohibid[oa]s?)\W*$/.test(plain)) && !/\b(?:policy|rules?|clause|johns?|stages?|list)\b/.test(plain)) return true;
    if (listsStages(text.replace(/・/g, ",")) || namesStages(plain) >= 3) return true;
    // One stage of a list ("### Dreamland 64").
    if (namesStages(plain) >= 1 && plain.replace(STAGE_NAMES, "").replace(/[\W\d]|\b(?:small|frozen|unfrozen|melee|league|pokemon|counter ?picks?|starters?|fd|ps|only)\b/g, "").length <= 3) return true;
    const body = /^[^:：]{2,30}[:：]\s*(\S.*)$/.exec(plain)?.[1];
    if (body !== undefined && playEvidence(body) >= 1) return true;
    return ruleHeadingKind(text) === null && gameOf(text) === null && playEvidence(text) >= 1;
  };
  // A list set large: line after line of the same size, nothing under them.
  if (hash && inLargeList(lines, index)) return null;
  if (hash) return said || itself(hash[2]) || (LIST_ITEM.test(hash[2]) && !ruleHeadingKind(hash[2].replace(/^\s*[-*•]\s*/, ""))) ? null : { text: hash[2].replace(/^\s*[-*•]\s*/, ""), level: hash[1].length };
  if (html) return said || itself(html[2]) ? null : { text: html[2], level: Number(html[1]) };
  // The same as a list item ("* # Reglas ROA2:").
  const listed = /^\s*[-*•]\s+(#{1,6})\s*(\S.*?)\s*#*\s*$/.exec(line);
  if (listed && !said && !itself(listed[2]) && ruleHeadingKind(listed[2])) return { text: listed[2], level: listed[1].length };
  const before = !lines[index - 1]?.trim();
  const after = !lines[index + 1]?.trim();
  const bold = /^\s*(?:<[^>]+>\s*)*(?:(\*\*|__)(.+?)\1|<(?:b|strong|u)>(.+?)<\/(?:b|strong|u)>)\s*:?\s*(?:<[^>]+>\s*)*$/i.exec(line);
  if (bold && inBoldList(lines, index)) return null;
  if (bold && !said && !itself(bold[2] ?? bold[3]) && words.length <= 50 && !/[^:]\.$/.test(words) && !(ruleHeadingKind(line) === null && ruleEvidence(line) >= 1 && gameOf(line) === null && !/:\W*$/.test(words))) return { text: bold[2] ?? bold[3], level: 7 };
  const slanted = /^\s*(?:\*([^*]{4,30})\*|_([^_]{4,30})_)\s*:?\s*$/.exec(line);
  if (slanted && !said && ruleHeadingKind(slanted[1] ?? slanted[2]) === "rules" && /\b(?:rules|rule ?set|reglas|reglamento|regeln|r[eè]gles|r[eè]glement|regole|regras)\b/.test(words)) return { text: slanted[1] ?? slanted[2], level: 7 };
  const rule = ruleHeadingKind(line) === null && ruleEvidence(line) >= 1 && gameOf(line) === null;
  if (TITLE_MARK.test(line) && !/[:：]\s*\S/.test(words) && !(rule && !/^\s*【/.test(line) && !/[\u3040-\u30ff\u4e00-\u9fff]/.test(line)) && !/[。.,、]$/.test(words) && words.length <= 40 && !TITLE_MARK.test(lines[index + 1] ?? "") && !TITLE_MARK.test(lines[index - 1] ?? "")) return { text: line, level: 7 };
  // The same drawn inside a tag, with a colon ("———— Reglas : ————").
  const drawn = /^\s*[-=~–—]{4,}\s*(\p{L}[\p{L} /&-]{2,30}?)\s*[:：]?\s*[-=~–—]{4,}\s*$/u.exec(line.replace(/<[^<>]*>/g, ""));
  if (drawn) return { text: drawn[1], level: 7 };
  if (/^\s*[-=~–—]{2,}\s*\p{L}[\p{L} /&-]{2,30}?\s*[-=~–—]{2,}\s*$/u.test(line)) return { text: line.replace(/[-=~–—]{2,}/g, "").trim(), level: 7 };
  if (LIST_ITEM.test(line) || /^\s*[①-⑳]/u.test(line)) return null;
  if (/[\u3040-\u30ff\u4e00-\u9fff]/.test(words) && (words.length > 16 || /(?:です|ます|こと|する|した|ない|ください)$/.test(words))) return null;
  const letters = line.replace(/[^\p{L}]/gu, "");
  if (before && !rule && letters.length >= 5 && letters === letters.toUpperCase() && letters !== letters.toLowerCase() && words.length <= 50 && words.split(" ").length >= 2 && !/[.!,]$/.test(words)) return { text: line, level: 7 };
  if (/[:：]\s*$/.test(words) && words.length <= 45 && words.split(" ").length <= 6 && !/[.,]/.test(words)) return { text: line, level: 8 };
  if (before && after && ruleHeadingKind(line) && !itself(line) && !/[:：]\s*\S/.test(words) && words.split(" ").length <= 5 && !/[.!?,]$/.test(words)) return { text: line, level: 8 };
  // "The tournament will be played with the following rule set:"
  if (before && words.length <= 110 && /[:：]\W*$/.test(words) && /\b(?:following|below|siguientes?|suivantes?|folgenden?|seguintes?|seguenti)\b.{0,20}\b(?:rules?|rule ?set|reglas?|normas?|reglamento|r[eè]gles?|r[eè]glement|regeln|regras|regole)\b|\b(?:rules?|reglas?|r[eè]gles?|regeln|regras|regole)\b.{0,20}\b(?:following|below|siguientes?|suivantes?|folgenden?|seguintes?|seguenti)\b/.test(words) && (lines.slice(index + 1, index + 4).some((other) => LIST_ITEM.test(other)) || lines.slice(index + 1, index + 9).filter((other) => plainWords(other).length <= 90 && (playEvidence(other) > 0 || kindsIn(other) > 0)).length >= 2) && !offTopicPart(line)) return { text: line, level: 8 };
  // "DQ Policy" right on top of its text.
  if (before && words.split(" ").length <= 5 && /^\p{L}/u.test(words) && /\b(?:policy|procedure|clause)$/.test(words)) return { text: line, level: 7 };
  // "PROMOTOR & PATROCINADORES", with no blank line before it.
  if (letters.length >= 5 && letters === letters.toUpperCase() && letters !== letters.toLowerCase() && words.split(" ").length <= 5 && !rule && !/[.!,]$/.test(words) && (OTHER_TITLE.test(words) || OTHER_TOPIC.test(words)) && !/\bno\b/.test(words)) return { text: line, level: 7 };
  // "REGLAMENTO" in capitals, with no blank line around it.
  if (letters.length >= 5 && letters === letters.toUpperCase() && letters !== letters.toLowerCase() && words.split(" ").length <= 3 && /^\W*(?:(?:game|tournament|general|official) )?(?:rules?|rule ?set|reglas|reglamento|normas|r[eè]gles|r[eè]glement|regeln|regolamento|regole|regras)(?: (?:del juego|del torneo|generales|du tournoi))?\W*$/.test(words)) return { text: line, level: 7 };
  // "Regeln" alone in the middle of the page, with settings right under it.
  if (/^\W*(?:rules|rule ?-?set|reglas|reglamento|normas|r[eè]gles|r[eè]glement|regeln|regolamento|regulamento|regulamin|regole|regras|regler)\W*$/.test(words) && lines.slice(index + 1, index + 14).filter((other) => plainWords(other).length <= 80 && (playEvidence(other) >= 1 || setsMatch(other))).length >= (line === line.toUpperCase() ? (plainWords(lines[index + 1] ?? "").length >= 40 ? 0 : 1) : 3)) return { text: line, level: 7 };
  // "Regeln" alone, right on top of its list.
  if (before && words.split(" ").length <= 3 && /^\W*(?:(?:game|tournament|general|official|event) )?(?:rules?|rule ?set|reglas|reglamento|normas|r[eè]gles|r[eè]glement|regeln|regolamento|regole|regras|regler)\W*$/.test(words) && LIST_ITEM.test(lines[index + 1] ?? "")) return { text: line, level: 7 };
  // "📜 Reglas competitivas de …" right on top of its first line.
  if (before && ruleHeadingKind(line) && /^\s*(?:\p{Extended_Pictographic}|regl|rules?\b|ruleset)/iu.test(line) && !itself(line) && !/[:：]\s*\S/.test(words) && words.split(" ").length <= 8 && !/[.!?,]$/.test(words)) return { text: line, level: lines.slice(0, index).some((other) => other.trim()) ? 7 : 2 };
  if (before && /^\s*\p{Extended_Pictographic}/u.test(line) && words.length <= 40 && !/[.!]$/.test(words) && playEvidence(line) === 0) return { text: line, level: 8 };
  return null;
}

const HOUR = /\b(?:[01]\d|2[0-3])[0-5]\d ?(?:hrs?|hours)\b|\b\d{1,2}(?::\d{2})?\s?(?:[ap]\.?m\b|uhr\b)|\b(?:[01]?\d|2[0-3])[:：h][0-5]\d(?!\d)/;

const ROUND_TITLE = /^\W*(?:試合の流れ|(?:使用)?(?:可能)?ステージ(?:リスト)?|.{0,8}ルール)\W*$/;
const STAGES_TITLE = /^\W*(?:banned|legal|allowed|illegal|prohibited|starter|counterpick)\b.{0,20}\bstages?\W*$/;

function topicOf(title: string, content: string): Block["topic"] {
  const words = plainWords(title);
  if (STAGES_TITLE.test(words)) return "rules";
  // "Game rules are at the bottom of this page" says where, and is over none.
  if (/\b(?:rules?|ruleset|stage ?list)\b.{0,25}\b(?:at the bottom|can be found|found (?:below|here)|further down|see below)\b/.test(words)) return null;
  if (/^\W*(?:rules?|rule ?set|regeln|reglas)\b.{0,12}\babove\b/.test(words)) return null;
  const kind = ruleHeadingKind(title, content);
  if (kind) return kind;
  if (/^\W*(?:(?:general |tournament )?terms (?:and|&) conditions|prohibited (?:actions?|behaviou?rs?|conduct)\b.{0,30}|(?:player |team )?streaming (?:guidelines|rules)|l[eé]gislation(?: des tournois)?|(?:just )?(?:(?:a few|some|our|the|general|event|tournament|basic) )?guidelines|acciones prohibidas)\W*$/.test(words) && ruleEvidence(content) >= 2) return "conduct";
  if (/^\W*(?:starters?|neutrals?|counter[- ]?picks?)(?: (?:stages?|picks?|list))?\W*$/.test(words) && listsStages(content)) return "rules";
  if (/^\W*(?:(?:late|lateness|tardiness|dq|disqualification|lag|ping|connection|latency) (?:tests?|policy|clause|rules?)|(?:good )?sportsmanship\b.{0,20}|penalt(?:y|ies)|.{0,20}ペナルティ.{0,10}|disqualifications?|p[eé]nalit[eé]s?|penalizaciones)\W*$/.test(words)) return "rules";
  if (/^\W*(?:(?:default|standard|basic|lobby|general) )?settings?\W*$/.test(words) && playEvidence(content) >= 2) return "rules";
  if (gameOf(title) === null && HOUR.test(words)) return "other";
  // "Who goes first?" is about the match; "Was?" and "Why play?" are not.
  if (/[?？]\W*$/.test(words)) return playEvidence(title) >= 1 || /\b(?:first|set|game|match|stage|round|win|loss)\b/.test(words) ? null : "other";
  if (playEvidence(title) >= 1 || /\bno (?:outside )?(?:food|drinks?|refunds?)\b/.test(words)) return null;
  if (isMixedRulesTitle(title)) return "rules";
  if (OTHER_TOPIC.test(words) || ASIDE_TITLE.test(words) || OTHER_TITLE.test(words) || BRING_TITLE.test(words) || opensPrizes(title)) return "other";
  return null;
}

function blocksOf(content: string): { lines: string[]; blocks: Block[] } {
  const lines = content.split("\n");
  const blocks: Block[] = [];
  let block: Block = { title: null, level: 9, topic: null, over: [], at: null, paragraphs: [] };
  let paragraph: number[] = [];
  let open: number[] = [];
  const endParagraph = () => {
    if (paragraph.length) block.paragraphs.push(paragraph);
    paragraph = [];
  };
  const endBlock = () => {
    endParagraph();
    if (block.title !== null || block.paragraphs.length) blocks.push(block);
  };
  lines.forEach((line, index) => {
    if (/^\s*(?:[-*_=~—–]\s*){3,}$/.test(line)) {
      endBlock();
      // A divider ends the labels and bold titles over it, not the headings.
      open = open.filter((at) => blocks[at].level <= 6);
      block = { title: null, level: 9, topic: null, over: [...open], at: null, paragraphs: [] };
      return;
    }
    const title = titleOf(lines, index);
    // "**Steve is banned**" under a bold "**Rules**" is one of the rules, not
    // the title of the next part.
    const stated = title !== null && title.level >= 7 && saysOne(title.text) && !/[:：]\W*$/.test(title.text) && (block.topic === "rules" || block.topic === "conduct") && block.level === title.level;
    if (title && !stated) {
      endBlock();
      open = open.filter((at) => blocks[at].level < title.level);
      block = { title: title.text, level: title.level, topic: topicOf(title.text, content), over: [...open], at: index, paragraphs: [] };
      open.push(blocks.length);
      return;
    }
    if (!line.trim()) return endParagraph();
    paragraph.push(index);
  });
  endBlock();
  return { lines, blocks };
}

const PENALTY = /\bbaneos?\b|\bban (?:within|from|for)\b|\bcobrar\w*|\bcollu|\bthrow(?:ing)? (?:a |the )?(?:game|match|set)|\bsplitting\b|\bcollusion|\bdeny\b|\bwithh[eo]ld|\breserves? the right\b|\breserva\w* el derecho\b|\bde lo contrario\b|\beligible for\b|\btricher\b|\bcheat|\bfine\b|\bfined\b|\blate fee\b|\bmulta\b|\brecargo\b|\brefund|\breembols|\bnon[- ]refund|\bforfeit|\bdisqualif|\bdq\b|\bcharged\b/;
/** A title whose part holds no rules, whatever words are in it. */
const NEVER = /^\W*(?:please )?bring your (?:own )?set-?ups?\W*$|\b(?:winners?|losers?) ?side ?points\b|\bfinals ?points\b|\b(?:side|series|season|league|ranking|circuit|finals) points?\b|награжд|призов|\bstream(?:ed)? match|\b(?:image|media|photo|video)\b.{0,12}\b(?:release|consent|waiver)\b|^\W*featuring\b|\bmembership\b|\bcancel|キャンセル|\babout\b|^\W*(?:was|why|warum|por qu[eé]|pourquoi)\b.*[?？]/;
/** What a sentence is about when it is not a rule. Each needs two words that
    belong together, so "bring your own controller" and "no outside food" stay. */
const OFF_TOPIC: RegExp[] = [
  // A street, with its number.
  /\b\d{1,4}(?: ?bis)?,? (?:rue|avenue|boulevard|quai|calle|avenida|via|viale|strasse|stra[sß]e)\b|\bse d[eé]roule(?:ra)? le (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/,
  /\bcan be (?:purchased|bought)\b|\bcarpool|\bstipends?\b|\breceive an? .{0,30}\bcode\b|\bwhere to get vaccinated\b|\bour goal is\b|\bin-?game title\b|\bcombined entry (?:money|fees?)\b|\b\d\d ?%? ?\/ ?\d\d ?%? ?\/ ?\d\d? ?%|\bfier(?:e|s)? de vous pr[eé]senter\b|\bproud to (?:present|announce)\b|ようこそ/,
  // A postal address, a hand-over to the channel, and the page's own community.
  /\bdiscord linked\b|^\W*(?:sign-?ups?|registration|tournament|brackets?|event)(?: will)? (?:ends?|closes?|opens?)\W*$/,
  /البطولة تبدأ|وقت التسجيل|ينتهي التسجيل/,
  // What is served.
  /\b(?:tartes?|bi[eè]res?|softs|pizzas?|burgers?|cocktails?|(?:per|each) serving)\b/,
  // Money: a prize, a fee, a discount.
  /[$€£¥]\s?\d|\d\s?[$€£¥]|\b\d+ ?(?:usd|cad|eur|euros?|dollars?|pesos|clp|mxn|円)\b/,
  /\b(?:receive|claim|win|reciben?) .{0,25}\b(?:rewards?|credits)\b|\b(?:credit|cash|prize) rewards?\b/,
  /\bprizing\b|\bwinners?\b.{0,40}\b(?:free|merch\w*|trophy|medal)\b|\bprize ?(?:pool|pot|s|money)?\b(?! ?(?:match|eligib))|\bpay ?-?outs?\b|\bwinner takes all\b|\bpot bonus|\bcash ?prize|\bpremiaci[oó]n\b|\bpremios?\b|\bles prix\b|\bpreisgeld\b|\bdiscounts?\b|\bdescuentos?\b|賞金|景品|賞品|参加費/,
  /\b(?:free|no) (?:entry|entrance|admission)\b|\btotally free\b|\bfree (?:event|tournament)\b|\bgratis\b|\bgratuit\b|\bflash tourney\b/,
  /\bmembership (?:info|fee|cost)|\bper month\b|\bpatreon\b|\bdonat(?:e|ion)|\bmerch(?:andise)? (?:table|store|stand|available|for sale)\b|\bsponsor/,
  // An invitation.
  /(?<!\p{L})(?:join|follow|subscribe|[uú]nete|s[ií]guenos|sigue|rejoign\w*|suivez|folgt|tretet)\b.{0,70}\b(?:discord|twitter|twitch|instagram|facebook|youtube|tiktok|server|servidor|serveur|us|nous|uns)\b|discord\.gg|twitch\.tv|\b(?:whatsapp|telegram)\b|\btwitch ?kan|\bprepara tus\b|\bnos vemos\b|^\W*sede\s*:|\bestar al tanto\b/u,
  /^\W*(?:welcome|bienvenid|bienvenue|willkommen|benvenut|bem[- ]vind)|\bbest one yet\b|\bbetter than ever\b|\bmejor que nunca\b|\bsont les bienvenus\b|\bbeginner[- ]friendly\b/,
  /\b(?:event|tournament|tourney) (?:is|has been|was) cancell?ed\b|\bcancell?ed due\b/,
  // The timetable.
  /\b(?:start(?:s|ing)?|begin(?:s|ning)?|opens?|open at|clos(?:es|ing|e)|ends?|doors?|friendlies|casuals|registration|check[- ]?in|empieza|comienza|inicia|abre|cierra|commence|d[eé]but\w*|beginn\w*|startet|inscri\w+)\b.{0,40}(?:\d{1,2}(?::\d{2})?\s?[ap]\.?m\b|\d{1,2}[:h]\d{2}\b|\d{1,2} uhr\b)/,
  /\b(?:ouvert\w*|ouvr\w*|d[eé]but\w*|commenc\w*|termin\w*|fin des inscriptions|empez\w*|comenz\w*|abrir\w*|abre|apertura|einlass|startet|beginnt)\b.{0,40}\b\d{1,2} ?(?:h(?:\d\d)?|uhr)\b|\bbuvette\b/,
  /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,? (?:the )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|^\W*(?:date|when|where|location|venue|address|fecha|lugar|direcci[oó]n|datum)\s*:/,
  /\b(?:hosted|held|located) (?:at|in|on)\b|\b(?:event|tournament|tourney|weekly|monthly|bracket)s? (?:will )?takes? place (?:at|in|on)\b|\b\d{2,5} [\p{L} .]{3,30}\b(?:rd|road|street|ave|avenue|blvd|drive)\b/u,
  /\d{1,2}:\d\d ?[ap]\.?m.{1,12}\d{1,2}:\d\d ?[ap]\.?m|\bdesde las? \d|^\W*(?:schedule|horario|horaires|zeitplan)\b/,
  /\binscri\w+ .{0,30}\b(?:abrem|abren|cierran|fecham)\b|\bregistration (?:opens|will go live|closes)\b/,
  /\b(?:tournoi|tournament|torneo|turnier|bracket) (?:est|is|es|ist|starts?|empieza) (?:[aà]|at|a las|um) \d{1,2}(?::\d\d)? ?(?:h|uhr|pm|am|p\.m)/,
  /^\W*\d{1,2} ?h ?[:：]/,
  /\b\d+ ?-?min(?:ute)?s?\b.{0,12}\b(?:walk|drive)\b|\b(?:free venue|venue (?:entrance|entry|fees?) waived|entrance waived)\b|(?<!\p{L})взнос|^\W*организатор\W*:|призов|приз[ыа]?(?!\p{L})|руб(?:л|\.)|гривен|депозит|промокод|подпис(?:ан|ат|ыв)|nagrod|premii|nagrad/u,
  /\bcash[- ]only\b|\bpago se har[aá]|\bpay at the door\b|\b(?:zelle|venmo|cash ?app)\b/,
  /^\W*(?:[01]?\d|2[0-3])[:：h][0-5]\d\s*(?:[-–—~～:]|(?!min|timer|time|stock)\p{L})/u,
  // A day, or an hour, at the front of its line.
  /^\W*(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? )?(?:\d{1,2}(?:st|nd|rd|th)?(?: of)?|\d{1,2}\s?[-–]\s?\d{1,2}(?:st|nd|rd|th)?) (?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|^\W*(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? \d{1,2}(?:st|nd|rd|th)?\b|^\W*dates?\s*:/,
  /\bwait(?:ing)?[- ]?list\b|\blista de espera\b|\bwarteliste\b|\bliste d'attente\b/,
  /^\W*time\s*:.{0,30}(?:\d ?[ap]\.?m\b|\bonce a\b)|\bregistration ends\b|\bpre-?registro termina\b|\bevery (?:mon|tues|wednes|thurs|fri|satur|sun)day\b/,
  /\b(?:entry|entrance|admission) (?:will be|is|costs?) (?:completely |totally )?(?:free|[$€£\d])|\bentrada .{0,20}gratuita\b|\bfree[- ]to[- ]enter\b|\bentry fees? goes?\b|\binstant pay-?out\b|\beventbrite\b/,
  /\bdiscords?\b.{0,40}\bfound below\b|\b(?:other|our) .{0,20}\btournament series\b|\bretransmit\w+|\b(?:hosted|streamed) (?:& streamed )?on (?:tiktok|twitch|youtube)\b|\bcome out,|\bget hyped\b|\btodo esto de ?parte\b|\bfees? waived\b|\bfees? can be paid\b|\boffers? a (?:wide |large )?variety\b|\bflash tourney\b/,
  /(?<!in the )(?<!the )\bparking\b(?! lot)|\bfast[- ]?foods?\b|\bfood time\b/,
  /\bstream(?:ing|ed)?\b.{0,40}\b(?:twitch|youtube|channel|link)\b|\bgraphics? by\b/,
  /\bcan(?:'t|not) wait to\b|^\W*come (?:to the|and join|join)\b|\bbest (?:players|collaboration)\b|\bscenic\b|\bjoin\. the\b|\bsupport the venue\b|\bhighly doubt\b/,
  /\b(?:full|complete) set-?up (?:consists?|includes?|means|is|=)|\bset-?up = /,
  /\bpagos? (?:hechos? )?(?:v[ií]a|por) |\bpaypal\b|^\W*(?:redes|socials?|our socials|nuestras redes)\b/,
  // A sign-off.
  /^\W*(?:good luck|have fun|(?:mucha|buena) suerte|[áa]nimo|thanks?|thank you|gracias|merci(?! de\b)|danke|suerte|see you|enjoy|bonne chance|viel (?:spa[sß]+|gl[uü]ck))\b/,
  /\bnot (?:sponsored|affiliated)\b|\bne sponsorise\b|協賛・提携/,
];
/** What sells the event or tells about it, whatever rule words are in it. */
const PITCH =
  /\bbefindet sich\b.{0,30}\b(?:location|venue|halle|adresse)\b|\bminuten (?:weg|zu fu[sß])\b|\bhandicap accessible\b|\baccessible parking\b|外出|決めました|\bven(?:id|gan)? a demostrar\b|\bdemostremos\b|\bwill be hosting (?:a|an|our)\b|\bkick some\b|\bunforgettable moments?\b|\bprove (?:themselves|yourself)\b|\bwe(?:'re| are) building\b|\bevery (?:match|round|game) matters\b|\bisn'?t (?:simply|just) about\b|\bis the name\b.{0,60}\bis the game\b|\b(?:pools?|brackets?|seeding|seeds|schedule)\b.{0,15}\bwill be (?:posted|published|released|announced)\b|\bhas been (?:moved|rescheduled|postponed|cancell?ed)\b|\bworkshopping\b|\bfeel free to provide\b|\blet'?s kick off\b|トラブルが頻発|\b(?:are|is|am) tired of\b|\bwhat does the community\b|\bis back for\b|^\W*example of\b|\bdemuestren\b|\bsaquen lo mejor\b|\bthank you all for\b|\bbest of luck\b|\bto grind\b|\bnotable differences\b|\b[a-z]\d[a-z] \d[a-z]\d\b|\b(?:main |official )(?:stream|twitch|youtube) channel\b|\b(?:created|built|have|part of) an? (?:\w+ )?(?:awesome|great|amazing) community\b|\bthe banner\b|^\W*an? (?:\w+ ){1,3}experience\b|^\W*(?:any )?questions\? ask\b|\bi will be needing\b|\bsometime in the future\b|\bbasically expect\b|^\W*this (?:is not|isn'?t) necessary but\b|\bthe more tournaments you\b|\byou don'?t need .{0,40}\bto (?:compete|have fun|enjoy)\b|^\W*p\.? ?s\.(?= )|^\W*ps ?[:,] |^\W*(?:want to|what about)\b.*[?？]|\bwhy the (?:heck|hell) not\b|\bif you want this to\b|\bnous (?:re)?voil[aà]|\bwe(?:'re| are) back\b|\b(?:estamos|volvemos) de (?:vuelta|regreso)\b|\bwir sind (?:wieder|zur[uü]ck)\b|\bun prix incroyable\b|\bpark\b.{0,60}\b(?:lots?|streets?|garages?|pass|avenue)\b|\bfor no reason\b|\bse llevar[aá] a cabo en\b|\bbring your a-game\b|^\W*inscr[ií]b(?:ete|ite|ase)\b|^\W*(?:affrontez|venez|viens|rejoignez|participez)\b|^\W*come (?!prepared|early|on time|with your)|\bin no way affiliated\b|\bnot affiliated with\b|\bsiempre y cuando\b.{0,30}\b(?:registr|inscri)\w*|\bhappy to (?:explain|answer|help)\b|\b(?:thrilling|heart-pounding|action-packed|electrifying|adrenaline|jaw-dropping)\b|^(?!.*\b(?:dsr|bans?|stocks?|characters?|stages?)\b).*\b(?:don'?t|no) worr(?:y|ies)\b|\bvolunteer (?:efforts?|run)\b|\blaid[- ]back (?:tournament|event)\b|\bfirst time hosting\b|\bflexibility\b.{0,30}\bappreciated\b|\bready to have\b.{0,15}\b(?:fun|good time)\b|\bcome one,? come all\b|^\W*hopefully\b|\bcash (?:rewards?|bonus)\b|\bi(?:'?m| am) running a (?:tournament|bracket|tourney)\b|\bset-?ups? (?:are|is) (?:required|needed) for the (?:event|tournament)\b|\bif you can bring (?:one|a set-?up)\b|\bplease (?:also )?bring (?:your |a |any )?(?:monitors?|set-?ups?)\b|^\W*(?:what|when|where|why|how) (?:(?:other|much|many) )?(?:\w+ )?(?:do|does|is|are) (?!.*\b(?:game|set|stage|match|win|round)s?\b)|^\W*(?:hi|hey|hello)\b.{0,30}\b(?:guys|everyone|all|i'?m|i am|this is)\b|\bwelcoming you\b|\bmembership\b.{0,80}\b(?:discount|credit|perks?)\b|\bje n'ai pas\b|\bphotographies?\b|\bpass inclu[ts]\b|\bpass includes\b|\bprep[aá]rate\b(?!.{0,20}\blag)|\bget ready (?:for|to)\b|\b(?:en|sur|on|in) (?:esta|cette|this) (?:p[aá]gina|page),? .{0,20}\b(?:trouverez|encontrar|find)|\bdemostrar (?:tus|tu|sus|el por)\b|\bprove (?:your|you|they)\b|\bshow off your\b|\bes para personas\b|\bit'?s time for\b|\bmissed out on\b|\bfarewell\b|\bset-?ups? (?:are|is) (?:always )?(?:very |greatly |highly )?(?:appreciated|welcome)\b|\bfree flight\b|\bwe hope\b(?! it goes without)|\besperamos (?:que|contar)\b|\b(?:is a|est la|est une|es un|es una|ist ein) (?:weekly|monthly|bi-?weekly|s[eé]rie|serie|torneo semanal) .{0,20}(?:tournament|event|tourno\w*|torneos?|semanal)\b|\buna serie di tornei\b|\bfor the .{0,12}\bfriendlies\b|\bse voit maintenant\b|^\W*we (?:are|will be) hosting\b|\bto show (?:our )?support\b|\bare you ready\b|\ba lot of interest\b|\bdecided to host\b|^\W*(?:torneo|tournament|tournoi|turnier) (?:de )?(?:singles?|doubles?|squad strike|amiibo)\b[^:]{0,30}$|\bevery (?:match|game|round) counts\b|\bepic\b|^\W*compete (?:with|against)\b|\bplay to win\b|\bonly one team\b|\bfor the grand prize\b|\bprove yourself\b|\btake (?:home )?the (?:crown|title|glory)\b|\b(?:willing|able) to bring\b|\bbring(?:ing)?\b.{0,80}\bappreciated\b|\b(?:stage ?list|rules?|ruleset)\b.{0,80}\b(?:has|have) (?:also )?been (?:updated|added|changed)\b/;

/** A line of the timetable: a name and an hour ("Top 8 (BO5): 10:00 PM"). */
const TIMETABLE = /\b\d{1,2}(?::\d\d)? ?[ap]m (?:first|1st) round\b|^[^.!?]{3,50}\b(?:tournament|bracket|singles|doubles|pools?)\b[^.!?\d]{0,10}: ?\d{1,2}:\d\d ?[ap]\.?m\b(?! (?:dq|or))[^.!?]{0,45}$|^(?!.*\b(?:must|late|dq|before|by|until|no|not|after|check[- ]?in|timer|limit)\b)[^.!?\d]{0,20}\b\d{1,2}(?::\d\d)? ?[ap]\.?m\W*$|^\W*(?:asap|\d{1,2}[.:h]\d\d(?: ?[a-z]{2,4})?) (?:ro ?\d+|round|top ?\d|(?:semi|quarter|grand)?-? ?finals?)\b|^(?!.*\b(?:must|late|dq|before|by|until|no|not)\b)[^.!?]{3,60}[:\-–—|]\s*(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? )?(?:\d{1,2}(?:st|nd|rd|th)? (?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? \d{1,2}(?:st|nd|rd|th)?)\.?(?:,? \d{4})?(?: (?:at )?\d{1,2}[:.]\d\d ?[a-z]{0,4})?\W*(?:\(?bo ?\d\)?)?\W*$|^(?!.*\b(?:timers?|times?|limit|temps|tiempo|tempo|zeit|must|late|dq|after|before|by|check[- ]?in|until|no|not)\b)[^.!?:]{2,40}(?:[:\-–—|]| at )\s*(?:\d{1,2}(?::\d{2})?\s?[ap]\.?m\.?|(?:[01]?\d|2[0-3])[:h][0-5]\d(?: ?uhr)?)(?: ?[a-z]{2,4})?\W*$/;

/** Whom to ask: no rule, unless the sentence says one too. */
const ASK = /\bfor (?:more|further|any) (?:info\w*|details|questions)\b.{0,30}\b(?:contact|ask|dm|message|join|visit|check|see)\b|\bif you have any (?:other |more |further )?(?:questions|suggestions)\b|\b(?:any|more|other) questions\b.{0,60}\b(?:ask|dm|contact|message|reach|discord)|\bsi vous avez des questions\b|\bsi tienes (?:alguna )?(?:dudas?|preguntas?)\b|\bfeel free to (?:ask|dm|contact|message|reach)|ご不明な点|お問い?合わせ(?:下さい|ください)/;
/** Kinds of evidence that make a sentence a rule whatever else it names. */
const RULE_KINDS = [0, 2, 4, 5, 6, 7, 8, 12, 13];
export function offTopic(sentence: string): boolean {
  const words = plainWords(sentence);
  if (!words) return false;
  const lower = sentence.toLowerCase();
  // Money inside the game.
  if (/^\W*(?:overtime |ot |half ?time )?(?:start(?:ing)?|max(?:imum)?|extra rounds restart) ?money\s*[:：=-]/.test(words)) return false;
  if ((PITCH.test(words) && !PENALTY.test(words)) || TIMETABLE.test(words)) return true;
  if (ASK.test(words) && playEvidence(sentence) === 0 && !RULE_EVIDENCE[10].test(words) && !PENALTY.test(words)) return true;
  if (!OFF_TOPIC.some((pattern) => pattern.test(words) || pattern.test(lower)) && !opensPrizes(sentence) && !isPrizeLine(sentence)) return false;
  if (PENALTY.test(words) || /^\W*(?:please )?(?:bring your|byoc|lleva|trae)\b.{0,20}\b(?:controller|control|mando)/.test(words)) return false;
  // "No outside food", "must check in by 7:00 PM": what may or must be done.
  if (/\b(?:must|not allowed|no outside|not permitted|have to|required to|obligat|deben?|prohib)\b/.test(words) && !/[$€£¥]|\bprize|\bpremio|\bpayout/.test(words)) return false;
  return !RULE_KINDS.some((index) => RULE_EVIDENCE[index].test(words));
}

/** A line's sentences. "p.m.", "7.30" and "vs." end none, and what stands in
    brackets stays in one piece. */
function sentencesOf(line: string): string[] {
  const out: string[] = [];
  let from = 0;
  let depth = 0;
  for (let at = 0; at < line.length; at += 1) {
    const sign = line[at];
    if (/[([（「『]/.test(sign)) depth += 1;
    if (/[)\]）」』]/.test(sign)) depth = Math.max(0, depth - 1);
    if (depth || !/[.!?。！？]/.test(sign) || /[.!?。！？]/.test(line[at + 1] ?? "")) continue;
    const word = /[\p{L}\d]+$/u.exec(line.slice(from, at))?.[0] ?? "";
    const next = line.slice(at + 1);
    const ends = /[。！？]/.test(sign) || /^(?:[*_~"'”»]|<[^>]*>)*(?:\s+["'“«(*_¡¿]*[\p{Lu}\p{Lo}\d\p{Extended_Pictographic}¡¿]|\s*$)/u.test(next) || (word.length >= 3 && /^\p{Lu}\p{Ll}/u.test(next));
    if (!ends || (sign === "." && (/^\p{L}$/u.test(word) || (/^\d+$/.test(word) && (!/\p{L}/u.test(line.slice(from, at)) || /^\s+(?:jan|feb|m[aä]r|apr|mai|juni|juli|aug|sept|okt|nov|dez|runde|platz|liga)/i.test(next))) || /^(?:vs|bros|etc|approx|min|max|no|nr|st|ave|blvd|rd|ul|al|str|bzw|ggf|ca\.?|incl|inkl|np|tzn|dr|mr|mrs|ms|sr|sra|av|avda|pza|av|bv|ex|esp|jr|ca|ул|им|г|др|т\.?д)$/i.test(word)))) continue;
    // The marks that close bold or a quote belong to the sentence they close.
    const closing = /^(?:\*{1,3}|_{1,3}|~~|["'”»])+(?=\s|$)/.exec(next)?.[0].length ?? 0;
    out.push(line.slice(from, at + 1 + closing));
    from = at + 1 + closing;
    at = from - 1;
  }
  if (line.slice(from).trim()) out.push(line.slice(from));
  return out;
}

/** A sentence that means nothing without the one before it. */
const THESE = /\b(?:violate|break|breaking|violating) any of the(?:se)? (?:guidelines|rules)\b|(?:^|\s)(?:à|a|de|con|with|by|follow|of|meet|meets|fulfil|fulfill) (?:any of )?(?:cette|cet|ces|esta|estas|estos|this|these) (?:consigne|r[eè]gle|norma|regla|rule|procedure|restriction|guideline|polic(?:y|ie)|requirement)s?\b/;
const LEANING = /^\W*if you prefer\b|^\W*as such\b|^\W*au[- ]del[aà][\s,]|^\W*(?:pass[eé] ce d[eé]lai|after th(?:at|is)|beyond th(?:at|is)|pasado (?:ese|este) tiempo|danach)\b|^\W*(?:donc|deshalb|daher|por lo tanto|por eso)\b|^\W*si no sabes cu[aá]l|^\W*if you (?:don'?t|do not) know (?:which|what)|^\W*(?:choosing|picking|using|playing) (?:any|an)(?:y)? ?other\b|^\W*(?:any(?:thing|one|body)|every(?:thing|one)|those|players?) (?:above|below|over|under|higher|lower|else)\b(?! (?:the )?(?:age|\d))|^\W*(?:this (?!tournament|tourney|event|bracket|week|month|year|season|edition|series|is\b|will\b|server|venue|league|weekly|monthly|competition|local|online|page|rule)\w+|this means|[eé]videmment|obviously|sinc[eè]rement|they|it(?! (?:will be|is) (?:best|bo|an?)\b)|both players must agree to it|if (?:they|it|not,)|however|but|mais|pero|aber|and|or|otherwise|then|using (?:this|these))\b|^[^,;:]{0,60}(?<!who )\b(?:do|does|did|doing) (?:so|this)\b|[aâ]ge inf[eé]rieur\b|^\W*(?:[aà] ce moment|dans ce cas|en (?:ese|este|dich[oa]s?|tal(?:es)?) |dich[oa]s?\b|estos|estas|ces |ce dernier|in diesem fall|dabei\b|such |same goes|the same)/;
const LEANS = /^\W*as such\b|\bby then\b|^\W*(?:this|that|these|those|they|it|otherwise|if (?:so|not)|in that case|also|so)\b/;
/** A line without its sentences about something else; null when none is left. */
function onTopic(line: string): string | null {
  if (!offTopicPart(line)) return line;
  if (offTopic(line) && plainWords(line).length < 90) return null;
  const pieces = sentencesOf(line);
  // Joined too closely to take apart ("7.30pm", an address).
  if (pieces.length < 2) return offTopic(line) ? null : line;
  const kept = pieces.filter((piece, at) => !offTopic(piece) && !(at > 0 && offTopic(pieces[at - 1]) && LEANS.test(plainWords(piece)) && playEvidence(piece) === 0));
  // "(The same account as before.)", about a sentence that was left out.
  while (kept.length && kept[0] !== pieces[0] && /^\s*[(（]/.test(kept[0])) kept.shift();
  if (!kept.length) return null;
  const out = kept.join("").replace(/\s{2,}/g, " ").trim();
  return plainWords(out).length < 4 ? null : out;
}

const CHATTER = /!\W*$|\b(?:fun|enjoy|snacks?|food|drinks?|getr[aä]nke|appreciat\w*|vibes?|stream\w*|broadcast|celebrate|bring|welcome|available|discord|thanks?|hope|see you)\b/;
/** What a rule right after it is about. */
const WHEN = /^\W*(?:in the event|in case|if|when|en caso|si|falls|wenn)\b|\b(?:lag|ping|late|tarde|retard)\b/;
/** A line without the sentences before its rules, nor the chat after them. */
function trimmed(line: string): string | null {
  const kept = onTopic(line);
  if (kept === null) return null;
  const pieces = sentencesOf(kept).filter((piece) => !/[?？][!?？\s]*[*_]*\s*$/.test(piece));
  if (!pieces.length) return null;
  const rule = pieces.map((piece) => ruleEvidence(piece) >= 1 && !NOT_ONE.test(plainWords(piece).replace(/:\W*$/, "")));
  if (pieces.length < 2 || !rule.includes(true)) return LEANING.test(plainWords(kept)) || (kept !== line && THESE.test(plainWords(pieces[0] ?? ""))) ? null : kept;
  let to = pieces.length;
  while (!rule[to - 1] && CHATTER.test(plainWords(pieces[to - 1]))) to -= 1;
  let from = rule.indexOf(true);
  // "If they do not, you will be out": with the sentence it leans on.
  while (from > 0 && (LEANING.test(plainWords(pieces[from])) || THESE.test(plainWords(pieces[from])) || WHEN.test(plainWords(pieces[from - 1]))) && !NOT_ONE.test(plainWords(pieces[from - 1]))) from -= 1;
  while (from < to && LEANING.test(plainWords(pieces[from]))) from += 1;
  return from < to ? pieces.slice(from, to).join("").trim() : null;
}

function offTopicPart(line: string): boolean {
  const words = plainWords(line);
  const lower = line.toLowerCase();
  return (PITCH.test(words) && !PENALTY.test(words)) || TIMETABLE.test(words) || ASK.test(words) || OFF_TOPIC.some((pattern) => pattern.test(words) || pattern.test(lower)) || opensPrizes(line) || isPrizeLine(line);
}

const DIRECTS = /^\W*(?:if|in case|en cas|en caso|si|falls|wenn|caso|se|in caso)\b|\b(?:rules?|rule ?set|r[eè]gles?|reglas?|reglamento|normas?|regole|regeln|regelwerk|reports?|lag|late)\b|[eé]limina|\b(?:must|please|may not|cannot|can'?t|do not|don'?t|no|not|only|required|allowed|banned|off|on|deben?|solo|obligat\w*|interdit\w*|merci de|bitte|nur|kein\w*)\b|[\u3040-\u30ff\u4e00-\u9fff]/;
/** Whether a sentence gives any reason to stand among the rules. */
/** A title worth keeping over a single rule: which event, or when it applies. */
function speaks(title: string): boolean {
  const words = plainWords(title);
  if (words.split(" ").length > 8 || offTopicPart(title) || /\b(?:tournaments?|tournoi|torneo|turnier|version|inscri\w*|registration)\b/.test(words)) return false;
  return NAMING.test(words) || kindsIn(title) > 0 || gameEvidence(title) > 0 || /\b(?:singles?|doubles?|squad|crew|redemption|r[eé]demption|bracket|pools?|melee|ultimate|rivals|project|\d ?v ?\d|dobles|late|lag|connections?|wi-?fi|minors?|mineurs?|menores)\b/.test(words) || /^(?:if|si|wenn|for|pour|para|für)\b.*:\W*$/.test(words);
}

function vouched(sentence: string): boolean {
  const words = plainWords(sentence);
  return kindsIn(sentence) > 0 || playEvidence(sentence) > 0 || gameEvidence(sentence) > 0 || saysOne(sentence) || saysLate(sentence) || namesStages(words) > 0 || DIRECTS.test(words);
}

/** The same without the small words any sentence has ("no", "only"). */
function reasoned(sentence: string): boolean {
  const words = plainWords(sentence);
  return kindsIn(sentence) > 0 || playEvidence(sentence) > 0 || gameEvidence(sentence) > 0 || saysOne(sentence) || saysLate(sentence) || namesStages(words) > 0 || /[\u3040-\u30ff\u4e00-\u9fff]|\b(?:rules?|rule ?set|r[eè]gles?|reglas?|reglamento|normas?|regeln|must|not allowed|required|prohib\w*|interdit\w*|lag|please|merci de|bitte|starters?|counter ?-?picks?|fd|ps2?|en cas|in case|in the event|retards?|late|deben?|obligat\w*|banned|if|si|falls|wenn)\b/.test(words);
}

/** Titles that say which rules follow. */
const NAMING = /\b(?:rules?|rule ?set|r[eè]gles?|reglas?|normas?|regole|regeln|stages?|settings?|singles?|doubles?|dobles|singolo|doppio|game \d|format\w*|late|lag|connections?|terrains?)\b|\br ?u ?l ?e ?s\b/;

/** Lines no title says are rules, without what stands before the first and
    after the last sentence that has a reason to be there. */
/** Nothing on the line but pictures. */
const PICTURE_LINE = /^\s*(?:<[a-z][^>]*>\s*)*(?:(?:\[?!\[[^\]]*\]\([^)]*\)(?:\]\([^)]*\))?|<img\b[^>]*>)\s*(?:<\/?[a-z][^>]*>\s*)*)+$/i;
const captionOf = (line: string) => plainWords([...line.matchAll(/!\[([^\]]*)\]|\balt="([^"]*)"/gi)].map((one) => one[1] ?? one[2] ?? "").join(" "));
function edged(lines: readonly string[]): string[] {
  const out = [...lines];
  const strip = (from: "start" | "end") => {
    while (out.length) {
      const at = from === "start" ? 0 : out.length - 1;
      if (PICTURE_LINE.test(out[at])) return;
      if (!plainWords(out[at])) { out.splice(at, 1); continue; }
      if (from === "start" && NAMING.test(plainWords(out[at])) && plainWords(out[at]).length <= 45 && out.slice(1).some((line) => plainWords(line))) return;
      const joined = from === "start" && out.length >= 3 && (plainWords(out[at]).length >= 55 || (plainWords(out[at]).length >= 40 && /^\s*\p{Ll}/u.test(out[at + 1] ?? ""))) && !/[.!?:;。,]\W*$/.test(out[at]) && /^\s*[\p{L}]/u.test(out[at + 1] ?? "") && !LIST_ITEM.test(out[at + 1] ?? "") && plainWords(out[at + 1] ?? "").length >= 40;
      if (joined) return;
      // The first half of a sentence that goes on in the next line.
      if (from === "start" && out.length >= 2 && goesOn(out[at + 1]) && !LIST_ITEM.test(out[at + 1]) && !/[.!?:;。,]\W*$/.test(out[at]) && plainWords(out[at]).length >= 35) {
        const parts = sentencesOf(out[at]);
        const from = parts.findIndex(reasoned);
        out[at] = parts.slice(from >= 0 ? from : -1).join("") || out[at];
        return;
      }
      // What leads into the list under it.
      if (from === "start" && /[:：][^\p{L}\d]*$/u.test(out[at]) && !offTopicPart(out[at]) && plainWords(out[at]).length <= 160 && out.slice(at + 1).filter((line) => plainWords(line)).length >= 2 && (LIST_ITEM.test(out.slice(at + 1).find((line) => plainWords(line)) ?? "") || /\b(?:toler|prohib|interdi|forbid|not allowed|verboten)/.test(plainWords(out[at])))) return;
      const pieces = sentencesOf(out[at]);
      const first = from === "start" ? pieces.findIndex(LIST_ITEM.test(out[at]) ? vouched : reasoned) : pieces.length - 1 - [...pieces].reverse().findIndex(vouched);
      // The end of a sentence that began on the line before.
      if (from === "end" && at > 0 && goesOn(out[at]) && !LIST_ITEM.test(out[at]) && plainWords(out[at - 1]).length >= 35 && !/[.!?:;。,]\W*$/.test(out[at - 1]) && !sentencesOf(out[at]).some(vouched) && !offTopicPart(sentencesOf(out[at])[0] ?? "")) {
        out[at] = (sentencesOf(out[at])[0] ?? out[at]).trim();
        return;
      }
      // One of the names under "Counterpicks:".
      if (from === "end" && plainWords(out[at]).length <= 30) {
        let up = at;
        while (up > 0 && plainWords(out[up - 1]) && plainWords(out[up]).length <= 30) up -= 1;
        if (up < at && /^\W*(?:starters?|neutrals?|counter ?-?picks?|cps?|stages?|stage ?list|legal stages)(?: stages?)?\W*$/.test(plainWords(out[up]))) return;
      }
      // An item of a list goes with its list, a bracket with what it is about.
      if (from === "end" && (LIST_ITEM.test(out[at]) || /^\s*[(（]/.test(out[at]))) return;
      if (!pieces.some(from === "start" && !LIST_ITEM.test(out[at]) ? reasoned : vouched)) { out.splice(at, 1); continue; }
      const until = from === "end" && first + 1 < pieces.length && /^\W*(?:if|when|si|wenn|falls)\b[^,;:]*$/.test(plainWords(pieces[first])) && !offTopic(pieces[first + 1]) ? first + 2 : first + 1;
      const next = from === "start" ? pieces.slice(LEANING.test(plainWords(pieces[first])) || THESE.test(plainWords(pieces[first])) ? 0 : first) : pieces.slice(0, until);
      if (next.length < pieces.length) out[at] = next.join("").trim();
      return;
    }
  };
  strip("start");
  strip("end");
  // "Failure to follow these rules …", with no rules beside it.
  return out.filter((line) => plainWords(line)).length === 1 && out.some((line) => THESE.test(plainWords(sentencesOf(line)[0] ?? ""))) ? [] : out;
}

const keySeen = new Map<string, string>();
const key = (value: string): string => {
  const known = keySeen.get(value);
  if (known !== undefined) return known;
  if (keySeen.size > 4000) keySeen.clear();
  const made = plainWords(value).replace(/[\s:：・\-–—.()（）]+/g, "");
  keySeen.set(value, made);
  return made;
};

const STAGE_NAMES = /northern caves?|lylat(?: cruise)?|battlefield|final destination|smashville|town (?:and|&|y) city|pok[eé]mon stadium|kalos|hollow bastion|yoshi'?s story|dream ?land|fountain of dreams|\bps2\b|小戦場|戦場|終点|村と街|村街|すま村|ホロウ?バス(?:ティオン)?|ポケ(?:モン)?スタ(?:ジアム)?/g;
function namesStages(words: string): number {
  return new Set(words.match(STAGE_NAMES) ?? []).size;
}

/** Whether a paragraph is a list of stages or maps: names, most of them known. */
function listsStages(text: string): boolean {
  const items = text.split(/\n|,|、|\/|\||(?<=[^\s#])・/).map((item) => plainWords(item).replace(/^\W+/, "")).filter(Boolean);
  if (items.length === 2 && namesStages(text.toLowerCase()) >= 2 && items.every((item) => item.length <= 25 && namesStages(item) >= 1)) return true;
  return items.length >= 3 && items.every((item) => item.length <= 45) && items.filter((item) => RULE_EVIDENCE[6].test(item)).length * 2 >= items.length;
}

/** Whether a paragraph says rules by itself, most of its lines at least. */
function saysRules(text: string): boolean {
  // "Squad strike" is an event, not a strike.
  const lines = text.replace(/squad strike/gi, "squad").split("\n").filter((line) => plainWords(line)).map((line) => (sentencesOf(line).length > 1 ? (onTopic(line) ?? line) : line));
  if (/\bside event\b/i.test(text)) return false;
  if (!lines.length || lines.some((line) => offTopicPart(line) || SOCIAL_LINE.test(line) || CLOCK.test(plainWords(line)))) return false;
  const said = lines.filter((line) => playEvidence(line) >= 1 || ruleEvidence(line) >= 2).length;
  return said * 5 >= lines.length * 3 && playEvidence(lines.join("\n")) >= 2 && gameEvidence(lines.join("\n")) >= 2;
}

/** A line that says when a player is out: how late, and what it costs. */
function saysLate(line: string): boolean {
  const words = plainWords(line);
  return RULE_EVIDENCE[8].test(words) && RULE_EVIDENCE[3].test(words) && words.length <= 500 && !offTopicPart(line) && !SOCIAL_LINE.test(line) && !CLOCK.test(words) && !/[?？]\s*$/.test(words);
}

/** What is a rule in one line, wherever on the page it stands. */
const ONE_RULE: RegExp[] = [
  // "Rules for the tournament: no toxicity, no subs …" in one line.
  /^\W*(?:the )?(?:tournament )?rules(?: (?:for|of) (?:the|this|our) (?:tournament|event|tourney))?\W+no \w+.{0,30}\bno \w+/,
  /\bsame (?:stage ?list|rule ?set|rules) as\b/,
  /\bcontrollers?\b.{0,20}\b(?:is|are) allowed\b/,
  /\blag\b.{0,40}\bkick (?:you|them|people|players)\b/,
  /\b(?:rules?|settings?|arena|lobby)\b.{0,40}\bset to\b.{0,10}\b\d ?stocks?\b/,
  /\ball (?:sets? |matches |games )?(?:are |is |will be )?bo ?\d\b.{0,20}\b(?:double|single) elim/,
  /\b(?:stadium|pokemon|ps\d?|fd|final destination)\b.{0,12}\bstarter\b.{0,24}\bcounter ?-?pick\b/,
  /\ball controller(?: type)?s are (?:allowed|legal)\b|\bcontroller sharing is (?:not|prohibited)\b/,
  /\bmust be (?:fully )?vaccinated\b/,
  /\b\d+ min(?:ute)?s?,? (?:and )?\d stocks?\b|\b\d stocks?,? (?:and )?\d+ min/,
  /^\W*(?:tournament )?legal stages only\W*$|\b(?:solo|only|just) (?:\p{L}+ ){0,2}(?:stages? legales|legal stages)\b/u,
  /\brestricted to\b.{0,60}\b(?:only|students?|players?|residents?)\b/,
  /^\W*(?:the )?(?:standard |current )?(?:genesis|frostbite|goml|vgbc|evo|shine|(?:the )?box|smash ?uk|eu|na|unified|socal|norcal|big house|supernova|collision)(?: [\p{L}\d]+){0,2} rule ?set(?: with [\p{L}\d ]{3,40})?\W*$/u,
  /\b(?:you )?have to be from\b/,
  /\bretards? .{0,40}\btol[eé]r[eé]s?.{0,20}\bd[eé]faite/,
  /\b(?:no|sin|sans|ohne) (?:stage )?(?:hazards?|items?|objetos|objets|al[eé]as)\b.{0,40}\b(?:no|sin|sans|ohne|\d stocks?|\d min\w*)\b/,
  // How many lives, and how the bracket runs.
  /^\W*[2-9] (?:stocks?|vidas?|vies|leben|vite|lives)\W*$/,
  /\b(?:rules?|rule ?set|stage ?list)\b.{0,15}\b(?:is |are )?in effect\b/,
  /\b\d{1,2}[- ]?min\w*\b.{0,12}\bdq timer\b|\bno wi-?fi\b|\bbest of \d starts? (?:in|at|from) \w+/,
  /\brounds? of \W?swiss\b|\bswiss(?: system| format)?\W{1,4}\d[-–\d]* rounds?\b/,
  /\bonly\b.{0,40}\bbest of \d\b|\b(?:played|run) (?:in|as|with) (?:a |an )?(?:round robin|swiss|double elim\w*|single elim\w*)\b|\bwill be an? \d+[- ](?:team|player|man) (?:single|double)[- ]elim/,
  /\bnot allowed to (?:consume|bring|eat|drink|smoke|use)\b/,
  /\b(?:rounds?|semi-?s?|semi ?finals?|finals?|sets|matches|games|bracket games)\b.{0,30}\b(?:will be|are|is) (?:a |played (?:as )?)?(?:best (?:of (?:\d|three|five|seven)|(?:two|2|three|3) out of (?:three|3|five|5))|(?:bo|ft)\d)\b/,
  /\b\d stocks?\b.{0,12}\b\d{1,2}[- ]?min\w*\b/,
  /\b\d+ ?min\w* or you (?:get|are|will be) (?:dq|disq)/,
  /\b\d+ ?min\w*\b.{0,30}\bhazards?\b|\bstage bans?\b.{0,40}\b(?:seed|winner|loser|first|1st)\b|\bfollows? the (?:\w+ ){0,3}rules and (?:guidelines|regulations) (?:for|of)\b/,
  /\bdq timers?\b.{0,60}\b\d+[- ]?min|\b\d+[- ]?min\w*\b.{0,20}\bdq timers?\b/,
  /\b(?:brackets?|tournament|tourney|singles|doubles|pools?)\b.{0,30}\b(?:will be|is|are|as) (?:a |an |run as |straight )*(?:double|single)[- ]elim|\b(?:double|single)[- ]elim\w*\W{1,4}bo ?\d|\bbo ?\d\W{1,4}(?:double|single)[- ]elim/,
  // Who may come in, and what may not.
  /\bno\b.{1,50}\b(?:is |are )?(?:allowed|permitted) (?:in|on|inside|at)\b/,
  /\bmust be (?:at least )?\d\d\b ?(?:\+|or older|or over|years)(?!.{0,20}\bto (?:purchase|order|buy|drink|smoke|vape)\b)|\bunder (?:the age of )?1\d\b.{0,60}(?<!\bnot )\b(?:must|required|need to)\b/,
  /^\W*must (?:be (?:within|on|in|from)|not)\b/,
  /\bpr[eê]t de manettes? interdit/,
  /\b(?:event|tournament|venue|tourney|bar)\b.{0,30}\b1[68]\+(?: only)?|\b(?:1[3-9]|21)\+ only\b/,
  /\bzero[- ]tolerance\b|\b(?:show|maintain|practi[cs]e) good sportsmanship\b/,
  // How long a set is, and which sets.
  /\b(?:all|every|pools?|top ?\d+|sets?|matche?s|games|bracket|finals?|until|rounds?|partidas|todos|todo|jusqu'au|tous|alle|tutt[ei])\b.{0,40}\b(?:bo ?\d|best of (?:\d|three|five)|ft ?\d|mejor de \d|md ?\d)\b|\b(?:bo ?\d|best of (?:\d|three|five)|ft ?\d|md ?\d)\b.{0,40}\b(?:until|pools?|top ?\d+|finals?|sets?|matche?s|hasta|jusqu'au|bis)\b/,
  /(?:матч|игр[аы]|финал|раунд|встреч|mecz|finał|eliminacj|me[cč]ev?i|zápas|meci|maçlar|jogos|partid[ao]s|spiele|kamper|matcher)[^.!?]{0,60}\b(?:bo ?\d|best of \d|md ?\d)\b|\b(?:bo ?\d|best of \d)\b[^.!?]{0,40}(?:матч|финал|раунд|mecz|finał|me[cč]ev?i|final[ei]?)/,
  /(?:^|[^\p{L}])(?:format\w*|formuła|формат)[^:]{0,20}:.{0,60}(?:\bbo ?\d|best of|\belimination|\bswiss\b|\bmr ?\d+)/u,
  /\b(?:single|double)[- ]elimination\b.{0,40}\bbest[- ]of[- ](?:\d|one|three)\b|\bbest[- ]of[- ](?:\d|one|three)\b.{0,40}\b(?:single|double)[- ]elimination\b/,
  /^\W*(?:na|eu|us|usa|europe|north america|mena|oce|latam|asia)\W* only\W*$|\bresidents only\b/,
  // What a player must do or may not, in Russian and Ukrainian.
  /(?:дисквалиф|дискваліф|техническ\S* поражен|технічн\S* поразк|запрещ|заборон|обязан[ыо]?(?!\p{L}))/u,
  // A rule with its own name ("Gentleman's rule: …").
  /^\W*(?:(?!the |this |our )[\p{L}'’ ]){3,40}\b(?:clause|rule)\s*:\s*\S+(?:\s+\S+){3}/u,
  // What is banned, and what is not.
  /\b(?:is|are|will be|est|sont|est[aá]n?|ist|sind|remains?|stays?) (?:also |not |strictly |totalmente |strictement |currently )?(?:banned|bann?i(?:e?s|e)?|ban|legal|illegal|baneado|prohibid[oa]s?|interdite?s?|verboten|gebannt|erlaubt|forbidden|prohibited|not allowed)\b/,
  /^\W*(?:no )?(?:wobbling|steve|planking|pmlg|coaching|ledge ?grab limit|lgl)\b.{0,30}\b(?:banned|legal|allowed|ban|\d+)\b/,
  /\bplayers?\b.{0,30}\bnot (?:be )?allowed to\b/,
  // The connection, and who may enter.
  /\b(?:ethernet|lan|wired)\b.{0,50}\b(?:required|must|mandatory|obligat\w+|necessary|only)\b|\bregion[- ]?lock/,
  /\b(?:lag|laggy|latency|connections?|ping|wi-?fi|internet)\b.{0,100}\b(?:dq\W?e?d?|disqualif\w*|banned|kicked|removed)\b|\b(?:dq\W?e?d?|disqualif\w*)\b.{0,60}\b(?:lag|latency|connections?|ping)\b/,
  /\b(?:only|must) .{0,30}\b(?:reside|residents?|live in)\b|\bmust (?:all )?reside\b/,
  // What costs a player the game or the event.
  /\b(?:will|may|can|could|shall) (?:also )?(?:be|result in|lead to|receive|get|cause)\b.{0,60}\b(?:dq\W?e?d?|disqualif\w*|banned|a ban|ejected|suspen\w+|asked to leave|forfeit\w*|blacklist\w*)\b/,
  /\b(?:recibir|ser[aá]n?|sera|seront|serez|werden|wird|saranno|sar[aà])\b.{0,60}\b(?:baneos?|banead\w+|descalific\w+|disqualifi[eé]\w*|dq|disqualifiziert|squalificat\w+|blacklist\w*)\b/,
  /^\W*(?:retards?|late(?:ness)?|dq|disqualifi\w*)\b.{0,30}\b(?:dq|disqualif\w*|[àa]|at)\b.{0,8}\d{1,2}[:h]\d\d\b/,
  /\b(?:result(?:ar[aá]n?|a|ado|in|s in)|entra[iî]ner(?:a|ont)|acarretar[aá]|levar[aá]|ocasionar[aá]|conlleva(?:r[aá])?) .{0,30}\b(?:desqualifica|descalifica|disqualification|elimina[cç])/,
  // What may not be done or brought.
  /\b(?:outside|own) (?:food|drinks?)\b.{0,50}\b(?:not allowed|prohibited|not permitted|forbidden)\b|^\W*(?:please,? )?no outside (?:food|drinks?)\b|\b(?:smoking|vaping|alcohol|drugs?|weapons?)\b.{0,40}\b(?:not allowed|prohibited|not permitted|forbidden|not tolerated)\b|\bno se permiten? .{0,40}\b(?:comer|comida|bebidas?|fumar|alcohol)\b|\b(?:nicht (?:gestattet|erlaubt)|ne sont pas autoris[eé]e?s|n'est pas autoris[eé]e?)\b/,
  /^\W*(?:est[aá]n? )?prohibid[oa]s?\b|\bno se permiten?\b/,
  /\b(?:we|tournament|tourney|event|bracket)\b.{0,30}\b(?:use|uses|using|follow|follows|following|runs? on)\b (?!this|these)[^.!?]{0,50}\b(?:rule ?set|stage ?list)\b(?!.{0,30}\b(?:below|here|found|linked)\b)|\bsubject to (?:being |a |an )?(?:dq|disqualif)|\bconnection\b.{0,60}\b(?:is|are) (?:required|mandatory)\b|\bserez .{0,30}disqualifi[eé]/,
  /\blag\b.{0,100}\b(?:prioridad|priority|favou?red|priorit[eéà]\w*)\b/,
  /(?<!(?:need|want|like|wish|asking|ask) to )\b(?:risk|be|being|get|getting) (?:being )?removed from (?:the )?(?:bracket|tournament|event)\b|\bfailure to\b.{0,80}\b(?:dq\W?e?d?|disqualif\w*)\b/,
  /\bbo ?\d\b.{0,40}\b(?:round robin|if (?:less|fewer|more) than)\b|^\W*\d ?stocks?\W{1,4}\d ?(?:min\w*|:00)\W*$/,
  // The stages by name, and how they are picked.
  /^\W*(?:starters?|neutrals?|counters?(?:[- ]?picks?)?)\s*[:：-]\s*\S+(?:[ ,/]+\S+)+/,
  /\b\d (?:stage )?bans?\b|\bm?dsr\b|^.{0,60}\bfrozen (?:pok[eé]mon )?stadium\b.{0,60}$/,
  /\b(?:winner|loser|ganador|perdedor|gagnant|perdant|gewinner|verlierer|vincitore|perdente)\b.{0,40}\b(?:bans?|bann\w*|banea\w*|strikes?|picks?|chooses?|choisit|elige|escoge|w[aä]hlt|sceglie)\b/,
];
/** Rule words in a line about something else: what to bring, what is won, or
    half of a rule whose other half stands elsewhere. */
const NOT_ONE =
  /\blike for example\b|\brefunded\b|\bwill we ever\b|\bwe most likely will\b|開催|思います|決めました|\bt[eé]cnica prohibida\b|\bno excuses\b|^\W*(?:fun )?side events?\b|\busually starts\b|\bbe prepared\b|\bset[- ]?ups?\b(?! (?:your|an?|the)\b)|\bcrt\b|\bequipment\b|\bpreise?\b|\bwinner gets\b|\bi (?:have decided|feel)\b|\b(?:the )?following (?:players?|people|characters?|stages?)\b|:\W*$|\bsame reason\b|^\W*(?:this is your|doing so|otherwise|then|therefore)\b|\bgraphics?\b|\bstarts?\b.{0,20}\bmins? before\b|\bcount(?:s|ed)? (?:for|towards?)\b/;
/** Settings of a match in one line ("Stock: 3, Time: 7:00, Items: Off"). */
const MATCH_SETTING = /^\W*\d{1,2}[- ]min\w* time ?limit\W*$|^\W*(?:\d )?(?:stocks?|vidas|vies|leben)\b\W*\d?\W*$|^\W*(?:timer?|time ?limit|tiempo)\W+\d|^\W*\d{1,2}(?::00)? ?min\w*\W*$|\bhazards?\b.{0,12}\b(?:on|off)\b|^\W*(?:round robin|double elimination|single elimination|doble eliminaci[oó]n|double [eé]limination)\W*$|^\W*(?:items?|objetos|team attack|fs meter|final smash(?: meter)?|spirits)\W+(?:on|off|no|none)\b|\b(?:best of|bo) ?\d\b|^\W*(?:selecci[oó]n de )?(?:escenarios|stages?)\W*(?:legal\w*)\W*$|^\W*\d ?v(?:s)?\W?\d\W*$|^\W*(?:no )?dsr\W*(?:on|off)?\W*$/;
const SETTING = /\b(?:stocks?|time(?: ?limit)?|items?|spirits?|(?:stage )?hazards?|handicap|fs meter|final smash(?: meter)?|launch rate|underdog(?: boost)?|stage morph|pausing|score display|team attack|damage ratio|custom balance)\W{0,4}(?:off|on|none|\d+)/g;
function setsMatch(line: string): boolean {
  return new Set(plainWords(line).match(SETTING) ?? []).size >= 3 && !/[$€£¥]|\b(?:prize|register|registration|entry)\b/.test(plainWords(line));
}
function saysOne(line: string): boolean {
  if (setsMatch(line)) return true;
  // "3 stock, 7:00" is the length of a match, not a time of day.
  const words = plainWords(line).replace(/(\b\d ?stocks?\W{1,3}\d{1,2}):00\b/g, "$1 min");
  if (NOT_ONE.test(words) && !PENALTY.test(words) && !/\bnot allowed to\b/.test(words)) return false;
  if (words.length > 400 || offTopicPart(line) || SOCIAL_LINE.test(line) || CONTACT.test(words) || ((CLOCK.test(words) || HOUR.test(words)) && !PENALTY.test(words)) || /[?？]\s*$/.test(words)) return false;
  // The legal stages in one line, and nothing else.
  if (namesStages(words) >= 4 && /\bstages?\b|\bescenarios\b/.test(words)) return true;
  return ONE_RULE.some((pattern) => pattern.test(words));
}

/** Kinds of evidence of any sort, the common ones too. */
function kindsIn(text: string): number {
  const words = plainWords(text);
  return RULE_EVIDENCE.filter((pattern) => pattern.test(words)).length;
}

/** What is asked of people, in a line with no rule word in it. */
const SAYS = /\b(?:do not|don'?t|no|not|never|only|always|use[sd]?|using|need|follow|toler\w*|respe[ck]t\w*|allowed|format|formato|region|wear|keep|be (?:kind|nice|respectful)|standard|played|playable|obligat\w*|mask|masque|mascarillas?)\b/;
/** What only a rule says, however short. */
const PLAIN_RULE = /\brestricted to\b|\bmust be accompanied\b|\b(?:have|has) to be from\b|\bdiskvalificer\w*|\bretard\b.{0,60}\b(?:avant d[eé]faite|disqualif)|\bregion[- ]?lock\w*|\b(?:only|not|never|no longer|strictly) (?:be )?(?:allowed|permitted|tolerated|accepted|eligible)\b|\b(?:is|are) the only permitted\b|\btoler(?:ad|é|at|iert)\w*|\binterdit\w*|\bprohibid\w*|\bobligat(?:oire|ori[oa]|orio)s?\b|\bdouble ?-?elim\w*|\bdoble elim\w*|\bdouble [eé]lim\w*|\bsingle ?-?elim\w*|\bround robin\b|\bbest of (?:\d|one|three|five)\b|\bbo ?\d\b|\bdq(?:'?e?d|s)?\b|\bdisqualif\w*|\bmasks? (?:is|are|must|will be)\b|\bbanned\b|\bmust be (?:from|in|located|at least|(?:above|over|under) \d)\b|\blow tier only\b|\bhave to play\b|\bbad hygiene\b/;
/** Days, dates, struck-out words, links cut in two and talk about the event:
    what a line no title vouches for cannot hold, whatever else it says. */
const NOT_PLAIN = /\bkosztuje\b|\bhappy hour\b|\bwinners? will (?:be able to|get to) (?:choose|pick) (?:their|his|her) pool\b|#(?:free|save)\p{L}+|\bcan'?t kill us\b|\bput a damper\b|\b(?:event|tournament) is designed to (?:help )?(?:provide|give|bring)\b|^\W*exception\b|\basking for volunteers\b|\bcoaching sessions? from\b|\bno stream this\b|\bpotluck\b|^\W*holiday spirit\W*$|\bbroke(?:n)?, |\bever none better\b|\blisted below\b.{0,60}\bremoved\b|\bour (?:stage ?)?list is\W*$|\bcan(?:'t|not| not) park\b|^\W*(?:it|this) is a shared space\b|\bcontrollers are available\b|^\W*region locked maps\W*$|\bsometimes we do\b|\bto showcase\b|\bcan enter our\b|\brestaurantes\b.{0,60}\brecomendamos\b|^\W*l'(?:inscription|acc[eè]s) .{0,40}\b(?:au tournoi|aux postes)\b|\bcom muita\b|\bintends to\b|\bway too much\b|\bthe same rules as follows\W*$|\brules? (?:have|has|were|was)(?: been)? moved\b|\breturns? for\b|\bbe featured (?:over )?on\b|\bthere (?:is|are|'s) no rules\b|\bdon'?t be fooled\b|\bwho(?:'?s| is) the best\b|\breturns!|\bbigger and better\b|^\W*we want every(?:one|body) to\b|^\W*if you prefer\b|\bwe (?:are|were)(?: not|n't) (?:allowed|permitted)\b|(?<!\p{L})[uü]bernacht\p{L}*|\bstay(?:ing)? overnight\b|\bhousing\b|\bplace to stay\b|\bsleeping (?:mat|bag)s?\b|^\W*if you (?:show up|arrive|come|are) any later\b|\br[eé]compenses?\b|\bbelohnung\w*\b|\braffles?\b|\bgive ?-?aways?\b|\btombola\b|\bsorteos?\b|\bverlosung\b|\b(?:recommend|suggest)(?:ed)? (?:signing|registering|entering)\b|\b(?:don'?t|do not) (?:have|get) enough (?:players|teams|entrants|people|sign ?-?ups)\b|\blike for example\b|\brefunded\b|\bwill we ever\b|\bt[eé]cnica prohibida\b|\bno excuses\b|^\W*[ar]\s?[:：]\s|\bin the video (?:on|below|above)\b|^\W*introducing\b|\btaken (?:it|things) (?:a|one) step (?:up|further)\b|\bvoici (?:un|le) lien\b|\bhere(?:'s| is) (?:a|the) link\b|\bfree venue\b|^\W*(?:what|who|why)\s*:|\bven(?:id|gan)? a demostrar\b|\bwill be hosting (?:a|an|our)\b|\bkick some\b|~~|\]\(\s*$|\b(?:on|this|every|next|until|very|for) (?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b(?:buona|buon) \p{L}+|\b(?:sabato|domenica)\b|\b(?:lunes|martes|mi[eé]rcoles|jueves|viernes|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b|\b(?:presents|presenta|pr[eé]sente|proudly)\W*$|\bempezamos\b|\b(?:taking|accept(?:ing)?) (?:payments?|cash)\b|\bcash ?app\b|\b(?:short notice|just me|circuit|rendez-?vous|too long|viewing area|spectators and|setup with vods?|with vods)\b|\b(?:january|february|april|june|july|august|september|october|november|december|janvier|f[eé]vrier|avril|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre|gennaio|febbraio|aprile|giugno|luglio|settembre|ottobre|dicembre|enero|febrero|abril|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/iu;
/** Whether a line says a rule with nothing around it to help. */
function standsAlone(line: string): boolean {
  if (PICTURE_LINE.test(line)) return true;
  // "🏆 Turniri • 📊 Ranking • 🔥 Fair play" sells the event.
  if ((line.match(/\p{Extended_Pictographic}/gu) ?? []).length >= 3 && !saysOne(line) && playEvidence(line) === 0) return false;
  if (NOT_PLAIN.test(line)) return false;
  const words = plainWords(line);
  if (/^.{2,40}[:：]\s*(?:on|off|yes|no|none|s[ií]|oui|non|ja|nein|x ?\d(?:\.\d)?|\d(?:\.\d)?x|\d{1,2}|activad[oa]s?|desactivad[oa]s?|activ[eé]e?s?|d[eé]sactiv[eé]e?s?)\W*$/.test(words) || /(?:à temps pour|on time for) (?:vos|votre|your)\b|^\W*(?:rule|regla|r[eè]gle|regel|regola) ?\d/.test(words)) return true;
  return saysOne(line) || setsMatch(line) || saysLate(line) || PLAIN_RULE.test(words) || namesStages(words) >= 1 || playEvidence(line) >= 1 || ruleEvidence(line) >= 1;
}
/** "Personajes permitidos:", over a list of names no list here knows. */
const castLabel = (text: string): boolean => /^\W*(?:personajes|characters?|personnages?|charaktere|personaggi|personagens)\b.{0,30}(?:permitid|seront autoris|allowed|banned|bann?ead|legal|autoris|interdit|erlaubt|verboten|prohibid|consentit|proibid)\p{L}*\W*$/u.test(plainWords(text));
/** The lines no title vouches for that each say a rule, with the labels and
    first halves that belong to them. */
function strict(lines: readonly string[]): string[] {
  const good = lines.map((line) => !plainWords(line) || standsAlone(line));
  // Names under "Starters:", known here or not.
  lines.forEach((line, at) => {
    if (!/^\W*(?:starters?|neutrals?|counter ?-?picks?|cps?|stages?|stage ?list|legal stages)(?: stages?)?\W*$/.test(plainWords(line)) && !castLabel(line)) return;
    if (castLabel(line)) while (at + 1 < lines.length && !plainWords(lines[at + 1])) at += 1;
    for (let next = at + 1; next < lines.length && plainWords(lines[next]) && plainWords(lines[next]).length <= 30 && !NOT_PLAIN.test(lines[next]) && !offTopicPart(lines[next]); next += 1) good[next] = good[at] = true;
  });
  // The link a ruleset's name leads to.
  for (let at = 0; at + 1 < lines.length; at += 1) if (/^\s*<?https?:\/\/\S+\s*$/.test(lines[at + 1]) && /[:：]\W*$/.test(lines[at]) && /\brule ?-?sets?\b|\brules\b/.test(plainWords(lines[at])) && !NOT_PLAIN.test(lines[at])) good[at] = good[at + 1] = true;
  // The rest of a sentence.
  for (let at = 0; at + 1 < lines.length; at += 1) if (good[at] && !good[at + 1] && plainWords(lines[at]).length >= 35 && !/[.!?:;。,]\W*$/.test(lines[at]) && !LIST_ITEM.test(lines[at + 1]) && goesOn(lines[at + 1]) && !NOT_PLAIN.test(lines[at + 1])) good[at + 1] = true;
  // A list some of whose lines are known settings or stages, with nothing else in it.
  for (let at = 0; at < lines.length; at += 1) {
    if (!/^\s*<li>/i.test(lines[at])) continue;
    let end = at;
    while (end + 1 < lines.length && /^\s*<li>/i.test(lines[end + 1])) end += 1;
    const run = lines.slice(at, end + 1);
    if (run.length >= 3 && run.filter((_, place) => good[at + place]).length * 10 >= run.length * 3 && run.every((line) => plainWords(line).length <= 80 && !NOT_PLAIN.test(line) && !offTopicPart(line))) for (let place = at; place <= end; place += 1) good[place] = true;
    at = end;
  }
  const label = (line: string) => !NOT_PLAIN.test(line) && !offTopicPart(line) && plainWords(line).length <= 80 && (/[:：][^\p{L}\d]*$/u.test(line) || /^\s{0,3}#{1,6}\s*\S/.test(line) || STAGE_LABEL.test(plainWords(line)) || /^\W*(?:starters?|counter ?-?picks?|neutrals?)\b/.test(plainWords(line)));
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    if (good[at]) continue;
    const next = lines.findIndex((line, place) => place > at && plainWords(line) !== "");
    if (next < 0 || !good[next]) continue;
    if (label(lines[at]) || (next === at + 1 && !LIST_ITEM.test(lines[next]) && goesOn(lines[next]) && !NOT_PLAIN.test(lines[at]))) good[at] = true;
  }
  // Mostly rules: the rest belongs with them, and a list with holes misleads.
  const said = lines.flatMap((line, at) => (plainWords(line) ? [good[at]] : []));
  if (said.filter(Boolean).length >= said.length * 0.5) return lines.filter((line) => !NOT_PLAIN.test(line));
  return lines.filter((_, at) => good[at]);
}
/** "Only residents of these countries", with the countries said elsewhere. */
function pointsAway(line: string): boolean {
  const before = /^(.*?)\b(?:of|from|in) (?:these|those|the following) (?:areas?|countr(?:y|ies)|regions?|states?|places?)\b/.exec(plainWords(line));
  return before !== null && !/[:：]\W*$/.test(line) && !/,|\b(?:region|locked|only for|open to)\b/.test(before[1]);
}
/** Lines no title vouches for, as shown: a list that lost its first items is
    not numbered from the middle. */
function untitled(lines: readonly string[]): string[] {
  const kept = strict(lines);
  const step = (line: string) => Number(/^\W*(?:step|paso|[eé]tape|schritt|passo)\s*(\d)/i.exec(plainWords(line))?.[1] ?? 0);
  const steps = kept.some((line) => step(line) === 1) ? [...kept] : kept.filter((line) => step(line) < 2);
  const number = (line: string) => Number(/^\s*(\d{1,2})\s?[.)]\s/.exec(line)?.[1] ?? 0);
  // A question with no answer under it, a label with nothing under it.
  for (let at = steps.length - 1; at >= 0; at -= 1) {
    const next = steps.slice(at + 1).find((line) => plainWords(line));
    if (/[?？]\W*$/.test(plainWords(steps[at])) && next !== undefined && /[?？]\W*$/.test(plainWords(next))) steps.splice(at, 1);
  }
  // "Only residents of these countries", with the countries in a picture.
  const opens = steps.findIndex((line) => plainWords(line));
  if (opens >= 0 && !PICTURE_LINE.test(steps[opens]) && pointsAway(steps[opens])) steps.splice(opens, 1);
  const last = () => { for (let at = steps.length - 1; at >= 0; at -= 1) if (plainWords(steps[at])) return at; return -1; };
  for (let at = last(); at >= 0 && (/[?？]\W*$/.test(plainWords(steps[at])) || (STAGE_LABEL.test(plainWords(steps[at])) || /^\W*(?:legal stages|stages l[eé]gales|escenarios legales)\W*$/.test(plainWords(steps[at])))); at = last()) steps.splice(at, 1);
  const numbers = steps.map(number).filter(Boolean);
  if (!numbers.length || numbers.includes(1)) return steps;
  return steps.map((line) => (number(line) ? line.replace(/^(\s*)\d{1,2}\s?[.)]\s+/, "$1- ") : line));
}
/** A list of stages ends with its stages; what follows stays while it says
    how the stages are used. */
function stagesOnly(lines: readonly string[]): string[] {
  let last = -1;
  lines.forEach((line, at) => { if (namesStages(plainWords(line)) >= 1 || PICTURE_LINE.test(line)) last = at; });
  if (last < 0) return [...lines];
  let end = last + 1;
  const timed = (line: string) => HOUR.test(plainWords(line)) && !PENALTY.test(plainWords(line));
  while (end < lines.length && !NOT_PLAIN.test(lines[end]) && !timed(lines[end]) && (standsAlone(lines[end]) || !(HOUR.test(plainWords(lines[end])) || SOCIAL_LINE.test(lines[end]) || CONTACT.test(plainWords(lines[end])) || offTopicPart(lines[end]) || /[$€£]\s?\d|\d\s?[$€£]|^\W*(?:premios?|prizes?|prix|premi|preise)\b|\bi premi\b|\bquote raccolte\b|\bfree ?play\b|\bthis tournament is (?:ran|run)\b|\bvenue (?:opens?|will open|aprir\p{L}*)|\blook(?:ing)? forward to\b|\bgood luck\b/iu.test(plainWords(lines[end]))))) end += 1;
  // Rules of play go on after it: the whole of what is there.
  if (lines.slice(last + 1).filter((line) => plainWords(line) && standsAlone(line) && !timed(line)).length >= 4) {
    const spared = lines.filter((line, at) => at <= last || !(offTopicPart(line) || NOT_PLAIN.test(line) || /\b(?:premi|premios?|prizes?|prix|preise|free ?play)\b/.test(plainWords(line))));
    if (spared.length > end) return spared;
  }
  return lines.slice(0, end);
}
/** Whether lines no title vouches for hold at least one plain rule. */
function clearRule(lines: readonly string[]): boolean {
  if (lines.some((line) => PICTURE_LINE.test(line))) return true;
  const body = lines.filter((line) => !/^\s{0,3}#{1,6}\s*\S/.test(line) || saysOne(line) || playEvidence(line) >= 1 || PLAIN_RULE.test(plainWords(line)));
  return listsStages(body.join("\n")) || saysRules(body.join("\n")) || body.some((line) => saysOne(line) || saysLate(line) || setsMatch(line) || PLAIN_RULE.test(plainWords(line)) || playEvidence(line) >= 2 || (ruleEvidence(line) >= 1 && kindsIn(line) >= 2) || (playEvidence(line) >= 1 && ruleEvidence(line) >= 1));
}
/** A line at the end that leads into something that is not there ("the
    following penalties apply:"). */
/** "If they are under 13, …" with nothing before it to say who. */
const WHO = /^\W*(?:(?:if|when|once|unless) )?(?:they|them|he|she|those|this|it)\b(?! (?:tournament|event|tourney|bracket|is a?\b))/;
function hanging(lines: readonly string[]): string[] {
  const out = lines.filter((line, at) => !(LIST_ITEM.test(line) && /[:：][*_\s]*$/.test(line) && ruleEvidence(line) === 0 && /^\s{0,3}#{1,6}\s*\S/.test(lines.slice(at + 1).find((next) => next.trim()) ?? "")));
  while (out.length) {
    const last = out[out.length - 1];
    // "**Premios**", with the prizes left out.
    if (out.length > 1 && plainWords(last).length <= 25 && !/\d/.test(last) && (/^\W*(?:\*\*|__|#)/.test(last) || /[:：]\W*$/.test(last)) && ruleEvidence(last) === 0 && (OTHER_TITLE.test(plainWords(last)) || OTHER_TOPIC.test(plainWords(last)))) { out.pop(); continue; }
    if (!plainWords(last)) { if (last.trim() && PICTURE_LINE.test(last)) return out; out.pop(); continue; }
    if (out.length > 1 && /^\s{0,3}#{1,6}\s*\S/.test(last) && ruleEvidence(last) === 0 && playEvidence(last) === 0 && !saysOne(last) && plainWords(last).length <= 45) { out.pop(); continue; }
    if (!/(?:\p{L}{2}|\d|[)\]”"])[*_\s]*[:：][*_\s]*$/u.test(last) || /https?:|\]\(/.test(last)) return out;
    const pieces = sentencesOf(last);
    if (playEvidence(pieces[pieces.length - 1]) >= 1 || /\bregion\b/i.test(last)) return out;
    if (pieces.length < 2) { out.pop(); continue; }
    out[out.length - 1] = pieces.slice(0, -1).join("").trim();
    return out;
  }
  return out;
}
/** Without the boxes an organizer drew around nothing. */
function bareTags(text: string): string {
  if (!/<div/i.test(text)) return text;
  let out = text;
  for (let turn = 0; turn < 4; turn += 1) out = out.replace(/<div[^>]*>[^<\p{L}\d]*<\/div>\n?/giu, "");
  return out;
}

type Rebuilt = { section: AboutRuleSection; box: number; first: number; over: string | null };

function rebuild(rows: readonly AboutRulesRow[], found: readonly AboutRuleSection[]): AboutRuleSection[] {
  const out: Rebuilt[] = [];
  const boxes = rows.flatMap((row) => row.columns.flat().flatMap((widget) => (widget.type === "md" ? [{ row, title: widget.title ?? (row.columns.flat().some((other) => other !== widget && other.title) ? null : row.title) ?? null, content: clean(widget.content) }] : [])));
  // A rulebook cut into numbered chapters, each in a box or under a title of
  // its own: all of it is rules once one of them says so.
  const chapterOf = (title: string | null): number | null => { const said = /^\W{0,4}(\d{1,2})\s?[.．、]\s?\p{L}/u.exec(title ?? ""); return said ? Number(said[1]) : null; };
  const chapters = boxes.filter((box) => chapterOf(box.title) !== null);
  const rulebook = new Set(chapters.map((box) => chapterOf(box.title))).size >= 5 && chapters.filter((box) => ruleHeadingKind(box.title as string)).length >= 1;
  // Whether one box stands right under another in the same column.
  const follows = (one: { row: AboutRulesRow; content: string }, other: { content: string }): boolean => {
    const start = (text: string) => plainWords(clean(text)).slice(0, 60);
    return one.row.columns.some((column) => column.some((widget, at) => {
      const next = column[at + 1];
      return widget.type === "md" && next?.type === "md" && start(widget.content) === start(one.content) && start(next.content) === start(other.content);
    }));
  };
  // A box that ends on a title with nothing under it ("# ULTIMATE RULESET")
  // heads the untitled boxes after it, for as long as they open with a smaller
  // title of their own.
  for (let number = 0; number + 1 < boxes.length; number += 1) {
    const { blocks } = blocksOf(boxes[number].content);
    const last = blocks[blocks.length - 1];
    if (!last || last.title === null || last.paragraphs.length || last.level > 6) continue;
    while (number + 1 < boxes.length && boxes[number + 1].title === null) {
      const opening = blocksOf(boxes[number + 1].content).blocks[0];
      const alone = blocks.length === 1 && opening !== undefined && opening.title === null && boxes[number + 1].row === boxes[number].row && (ruleHeadingKind(last.title) !== null || (/\b(?:stages?|starters?|counter ?-?(?:picks?|s))\b/.test(plainWords(last.title)) && namesStages(plainWords(boxes[number + 1].content)) >= 3)) && follows(boxes[number], boxes[number + 1]);
      if (alone) {
        boxes[number].content += `\n\n${boxes[number + 1].content}`;
        boxes.splice(number + 1, 1);
        break;
      }
      if (!opening || opening.title === null || opening.level <= last.level) break;
      boxes[number].content += `\n\n${boxes[number + 1].content}`;
      boxes.splice(number + 1, 1);
    }
  }
  const headed = new Set<number>();
  boxes.forEach((box, number) => {
    const { blocks } = blocksOf(box.content);
    if (box.title !== null || blocks.length !== 1 || blocks[0].title === null || blocks[0].paragraphs.length || blocks[0].level > 6 || !/^\W*(?:\p{L}+ )?(?:rules?|rule ?-?sets?|r[eè]gles?|r[eè]glement|reglas?|reglamento|normas?|regeln|regelwerk|regole|regolamento|regras)\W*$/u.test(plainWords(blocks[0].title))) return;
    for (let next = number + 1; next < boxes.length && boxes[next].row === box.row && boxes[next].title !== null && topicOf(boxes[next].title as string, boxes[next].content) !== "other" && !offTopicPart(boxes[next].title as string); next += 1) headed.add(next);
  });
  const read = boxes.map((box) => blocksOf(box.content));
  const games = new Set(read.flatMap(({ blocks }, index) => [boxes[index].title ?? "", ...blocks.map((block) => block.title ?? "")]).map((title) => gameOf(plainWords(title))?.toLowerCase()).filter(Boolean));
  const placed = new Map<AboutRuleSection, Rebuilt>();
  const matched = new Set<AboutRuleSection>();
  // A passage may run over several boxes of one row: those it was read from,
  // and how far into it the boxes so far have got.
  const spread = new Map(found.map((section) => {
    const own = section.text.split("\n").map(key).filter((value) => value.length > 1);
    const all = boxes.map((box, index) => ({ row: box.row, keys: new Set(read[index].lines.map(key)) }));
    const best = Math.max(0, ...all.map(({ keys }) => own.filter((value) => keys.has(value)).length));
    const wide = Math.max(0, ...rows.map((row) => own.filter((value) => all.some((one) => one.row === row && one.keys.has(value))).length));
    return [section, wide > best && wide * 10 >= own.length * 8] as const;
  }));
  const reached = new Map<AboutRuleSection, number>();
  boxes.forEach((box, number) => {
    const { lines, blocks } = read[number];
    const keys = lines.map(key);
    // The lines the reader found, each section where it stands in this box.
    const anchor = new Map<number, AboutRuleSection>();
    for (const section of found) {
      const own = section.text.split("\n").map(key).filter((value) => value.length > 1);
      if (!own.length) continue;
      const hits = own.map((value) => keys.findIndex((other, index) => !anchor.has(index) && (other === value || (value.length > 3 && other.endsWith(value) && other.startsWith(key(section.heading))))));
      const here = hits.filter((hit) => hit >= 0).length;
      // A passage may run over several boxes of one row.
      if (here * 10 < own.length * 7 && !(here >= 2 && spread.get(section))) continue;
      // Repeated lines ("Battlefield") are taken in order.
      let last = -1;
      const start = spread.get(section) ? (reached.get(section) ?? 0) : 0;
      own.forEach((value, place) => {
        if (place < start) return;
        const at = keys.findIndex((other, index) => index > last && !anchor.has(index) && (other === value || (value.length > 3 && other.endsWith(value) && other.startsWith(key(section.heading)))));
        if (at < 0) return;
        anchor.set(at, section);
        last = at;
        reached.set(section, place + 1);
      });
    }
    for (const section of anchor.values()) matched.add(section);
    let boxTopic = box.title ? topicOf(box.title, box.content) : null;
    if (boxTopic === null && headed.has(number)) boxTopic = "rules";
    if (boxTopic === null && box.title !== null && box.row.title && box.row.title !== box.title && ruleHeadingKind(box.row.title)) boxTopic = topicOf(box.row.title, box.content);
    // Which lines of each paragraph are shown: under a title that says rules
    // the whole paragraph, elsewhere what the reader found and what says rules
    // right beside it.
    const boxed = boxTopic === "rules" || boxTopic === "conduct";
    // Rules that stand by themselves, and in a list the short ones beside them.
    const loose = new Set<number>();
    const whole = new Set<number>();
    const ones = (paragraph: number[]): number[] => {
      const said = paragraph.map((index) => !/^\s*<t[dhr]\b/i.test(lines[index]) && (saysLate(lines[index]) || saysOne(lines[index])));
      if (!said.includes(true)) return [];
      said.forEach((one, at) => {
        if (!one || at === 0 || !goesOn(lines[paragraph[at]]) || LIST_ITEM.test(lines[paragraph[at]]) || /[.!?:;。]\W*$/.test(lines[paragraph[at - 1]]) || plainWords(lines[paragraph[at - 1]]).length < 35) return;
        said[at - 1] = true;
        whole.add(paragraph[at]);
        whole.add(paragraph[at - 1]);
      });
      // "Failure to follow any of these may result in a ban": with the lines it
      // speaks of, or not at all.
      said.forEach((one, at) => {
        const opening = plainWords(sentencesOf(lines[paragraph[at]])[0] ?? "");
        if (!one || !(LEANING.test(opening) || THESE.test(opening))) return;
        const plural = /\b(?:ces|estas|estos|these)\b/.test(plainWords(lines[paragraph[at]]));
        for (let up = at - 1; up >= (plural ? 0 : at - 1) && up >= 0 && !offTopicPart(lines[paragraph[up]]); up -= 1) said[up] = true;
        if (at > 0 && said[at - 1]) whole.add(paragraph[at]);
      });
      for (let at = 0; at < paragraph.length; at += 1) if (whole.has(paragraph[at]) && said[at]) for (let up = at - 1; up >= 0 && said[up]; up -= 1) whole.add(paragraph[up]);
      // Mostly rules, and nothing else named: the whole list.
      const clear = paragraph.every((index) => !offTopicPart(lines[index]) && !NOT_ONE.test(plainWords(lines[index]).replace(/:\W*$/, "")) && !OTHER_TOPIC.test(plainWords(lines[index])) && !HOUR.test(plainWords(lines[index])) && !SOCIAL_LINE.test(lines[index]) && !/[?？]\s*$/.test(lines[index]));
      if (paragraph.length >= 3 && clear && paragraph.filter((index, at) => said[at] || ruleEvidence(lines[index]) >= 1).length * 2 >= paragraph.length) return paragraph;
      for (const index of paragraph) if (!whole.has(index) && (!saysLate(lines[index]) || plainWords(lines[index]).length > 300 || LEANING.test(plainWords(sentencesOf(lines[index])[0] ?? "")))) loose.add(index);
      const label = /^\s*(?:\*\*|__)([^*_]{3,40}:)\s*(?:\*\*|__)/.exec(lines[paragraph[0]])?.[1];
      if (label && speaks(label) && !offTopicPart(lines[paragraph[0]])) said[0] = true;
      const beside = (index: number) => playEvidence(lines[index]) >= 1 && plainWords(lines[index]).length <= 80 && !offTopicPart(lines[index]) && !OTHER_TOPIC.test(plainWords(lines[index])) && !HOUR.test(plainWords(lines[index])) && !SOCIAL_LINE.test(lines[index]) && !/[?？]\s*$/.test(lines[index]);
      return paragraph.filter((index, at) => said[at] || beside(index));
    };
    // Rules in the middle of an invitation: from the first to the last of them.
    const mixed = (paragraph: number[]): number[] => {
      for (const index of paragraph) if (offTopicPart(lines[index])) loose.add(index);
      return paragraph;
    };
    // A part the organizer titled as rules is copied as it stands.
    const asWritten = new Set<number>();
    const chapter = rulebook && chapterOf(box.title) !== null;
    const RULE_NAME = /\b(?:rules?|rule ?set|r[eè]gles?|r[eè]glement|reglas?|reglamento|normas?|regeln|regelwerk|regole|regolamento|regras)\b|(?<!\p{L})(?:kural(?:lar[ıi]?)?|правила|регламент|regulamin|zasady|pravidla|pravila|κανόνες|κανονισμός|κανονισμοί|(?:ال)?قوانين|القواعد|חוקים|חוקי הטורניר|กติกา|กฎ(?:กติกา)?|წესები|regulament(?:ul)?|reguli|peraturan|luật(?: thi đấu)?|thể lệ|reeglid|pravidlá|pravilnik|normes|reglur|taisyklės)(?!\p{L})/u;
    // "Rules and info", "Rules & schedule": not the rules alone.
    const BESIDES = /\bhoraires?\b|\bhorarios?\b|\bzeitplan\b|\binfo\w*\b|\bdetails?\b|\bschedule\b|\bprizes?\b|\bpayouts?\b|\bfees?\b|\bregistration\b|\binscri\w*|\bd[eé]roulement\b|\blocation\b|\bprem\w*\b|\bfaq\b/;
    const named = (title: string, body: string): boolean => {
      if (ROUND_TITLE.test(title.trim())) return true;
      if (/^\W*(?:\p{L}+ ){0,2}guidelines\W*$/u.test(plainWords(title)) && ruleEvidence(body) >= 1 && !body.split("\n").some((line) => opensPrizes(line))) return true;
      if (STAGES_TITLE.test(plainWords(title)) && body.split("\n").filter((line) => LIST_ITEM.test(line)).length >= 2) return true;
      if ((ruleHeadingKind(title) === null && !(isMixedRulesTitle(title) && RULE_NAME.test(plainWords(title)))) || BESIDES.test(plainWords(title))) return false;
      if (plainWords(title).split(" ").length > 6 && !/^\W*(?:the |our |las? |les |los |le |die )?(?:\p{L}+ )?(?:rules?|rule ?set|r[eè]gles?|r[eè]glement|reglas?|reglamento|normas?|regeln|regole|regras)\b/u.test(plainWords(title)) && !clearRule(body.split("\n"))) return false;
      if (!/\b(?:formats?|formato|formaat|eligib\w*)\b|формат/.test(plainWords(title)) || RULE_NAME.test(plainWords(title))) return true;
      // "Format" is the rules only when it speaks of nothing else.
      return playEvidence(body) >= 1 && !body.split("\n").some((line) => plainWords(line) && ((offTopicPart(line) && !(/\bdiscord\b|\bmembers?\b/.test(plainWords(line)) && !/[$€£¥]|\bpr(?:ize|ix)|\bcontact\b|\bquestions?\b/.test(plainWords(line)))) || HOUR.test(plainWords(line))));
    };
    const away = (at: number): boolean => blocks[at].level >= 7 && blocks[at].at !== null && /https?:|\]\(/.test(lines[blocks[at].at as number]) && !clearRule(bodyOf(at).split("\n"));
    const bodyOf = (at: number) => blocks.filter((one, index) => index === at || one.over.includes(at)).flatMap((one) => one.paragraphs.flat().map((line) => lines[line])).join("\n");
    const every = box.content.split("\n").filter((line) => plainWords(line));
    const settings = every.length >= 4 && every.length <= 24 && every.every((line) => plainWords(line).length <= 200 && !offTopicPart(line) && !HOUR.test(plainWords(line)) && !SOCIAL_LINE.test(line) && !OTHER_TOPIC.test(plainWords(line)) && !/[?？]\s*$/.test(line)) && every.filter((line) => plainWords(line).length <= 80 && (playEvidence(line) >= 1 || kindsIn(line) >= 1 || /\b(?:on|off|only)\W*$|\b\d(?:\.\d)?x\b/.test(plainWords(line)))).length >= Math.max(4, every.length * 0.6);
    // Its own title says rules, or that of the row it stands alone in.
    const nameOfBox = headed.has(number) || box.title !== null && (named(box.title, box.content) || (box.row.title !== null && box.row.title !== box.title && box.row.columns.flat().filter((widget) => widget.type === "md").length === 1 && ruleHeadingKind(box.row.title) !== null && named(box.row.title, box.content)));
    // A heading of rules owns the smaller headings under it, up to the last
    // that is not about something else.
    const owner = new Map<number, number>();
    if (!boxed || !nameOfBox) blocks.forEach((one, top) => {
      if (owner.has(top) || one.level > 6 || one.topic !== "rules" || one.title === null || !RULE_NAME.test(plainWords(one.title)) || away(top) || !named(one.title, bodyOf(top))) return;
      const strays = (at: number) => [...blocks[at].over.filter((up) => up > top), at].some((up) => blocks[up].topic === "other" || (blocks[up].title !== null && offTopicPart(blocks[up].title as string)));
      const under = blocks.flatMap((below, at) => (below.over.includes(top) && [...below.over, at].every((up) => blocks[up].level <= 6) ? [at] : []));
      const last = Math.max(top, ...under.filter((at) => !strays(at)));
      for (const at of under) if (at <= last) owner.set(at, top);
    });
    // "The prizes are:" in the middle of the rules, which go on after it.
    if (!boxed || !nameOfBox) blocks.forEach((one, top) => {
      if (owner.has(top) || one.level > 7 || one.topic !== "rules" || one.title === null || !one.paragraphs.length || !RULE_NAME.test(plainWords(one.title)) || away(top) || !named(one.title, bodyOf(top))) return;
      const under = blocks.flatMap((below, at) => (below.over[below.over.length - 1] === top && below.level === 8 ? [at] : []));
      const goes = (at: number) => blocks[at].paragraphs.flat().filter((line) => !offTopicPart(lines[line]) && (saysOne(lines[line]) || ruleEvidence(lines[line]) >= 1)).length;
      const last = Math.max(top, ...under.filter((at) => blocks[at].topic === "other" && goes(at) >= 4));
      if (last > top) for (const at of under) if (at <= last) owner.set(at, top);
    });
    const copied = (block: Block): boolean => {
      if (chapter || settings) return true;
      // A box is a section from end to end, whatever it holds.
      if ((boxTopic === "rules" || boxTopic === "conduct") && nameOfBox) return true;
      const chain = [...block.over.map((index) => blocks[index]), block];
      if (owner.has(blocks.indexOf(block))) return true;
      const at = chain.map((one) => one.topic === "rules" || (one.topic === "conduct" && (one.level <= 6 || (one.title !== null && ((RULE_NAME.test(plainWords(one.title)) && /\b(?:torneo|tournament|tournoi|turnier|torneio|tourney)\b/.test(plainWords(one.title))) || /^\W*(?:c[oó]digo de conducta|code of conduct|code de conduite|verhaltenskodex)\W*$/.test(plainWords(one.title))))))).lastIndexOf(true);
      return at >= 0 && chain[at].title !== null && !away(blocks.indexOf(chain[at])) && named(chain[at].title as string, bodyOf(blocks.indexOf(chain[at]))) && !chain.slice(at + 1).some((one) => one.topic === "other" || (one.title !== null && offTopicPart(one.title)));
    };
    // A box titled as rules is one section, word for word.
    const wholeBox = boxed && !chapter && nameOfBox;
    const filled = new Set<number>(owner.keys());
    // A box about something else with no title of rules inside.
    const elsewhere = box.title !== null && /\b(?:winners?|losers?|finals|series|season|league|ranking|circuit) ?(?:side )?points?\b/.test(plainWords(box.title)) && !blocks.some((one) => one.topic === "rules" && one.title !== null);
    const keep = blocks.map((block) => {
      const under = plainWords(block.paragraphs.flat().map((index) => lines[index]).filter((line) => !offTopicPart(line)).join("\n"));
      const chain = [...block.over.map((index) => blocks[index]), block];
      const near = [...chain].reverse().find((one) => one.topic !== null)?.topic ?? boxTopic;
      // "Rules" under "About this tournament" are the rules.
      const never = chain.some((one, at) => one.title !== null && one.topic === "other" && NEVER.test(plainWords(one.title)) && !(/^\W*(?:about|event|tournament|general|what)\b/.test(plainWords(one.title)) && !/\bprize|\bpast\b|\bprevious\b/.test(plainWords(one.title)) && chain.slice(at + 1).some((under) => under.topic === "rules" && under.title !== null)));
      // A list of stages with a blank line after each.
      const flat = block.paragraphs.flat();
      const stages = block.title !== null && block.paragraphs.length >= 3 && block.paragraphs.every((one) => one.length === 1) && listsStages(flat.map((index) => lines[index]).join("\n"));
      return block.paragraphs.map((paragraph, place): number[] => {
        if (elsewhere) return [];
        if (never && !(box.title !== null && copied(block))) return [];
        if (copied(block)) {
          const label = (at: number) => /^\W*([\p{L}][\p{L} ]{1,24})(?:[:：]|\W*$)/u.exec(plainWords(lines[block.paragraphs[at][0]]))?.[1]?.trim() ?? "";
          const ended = !chapter && !boxed && block.level >= 7 && block.paragraphs.slice(1, place + 1).some((_, at) => { const said = label(at + 1); return /^(?:precios?|costo|cuotas?|inscripci[oó]n|material|tarifs?|prix|kosten|date|time|datum|fecha|hora|entry fees?|venue fee|registration|payouts?|premios?|preise|gebühren|ort|adresse|address|location|lieu|lugar|luogo|venue|schedule|prizes?|prize pool)$/.test(said); });
          // Under a line that only stands as a title, what comes after the last rule
          // is the page going on.
          const alien = (at: number) => { const own = block.paragraphs[at].map((index) => lines[index]).join("\n"); const words = plainWords(own); return !block.paragraphs[at].some((index) => PICTURE_LINE.test(lines[index])) && !PENALTY.test(words) && ruleEvidence(own) === 0 && playEvidence(own) === 0 && !own.split("\n").some((line) => saysOne(line)) && !SAYS.test(words) && (HOUR.test(words) || PITCH.test(words) || opensPrizes(own) || /\b(?:twitch|youtube|streamed|stream|parking|doors open|donat\w+|sponsors?|see you|good luck|have fun|thank(?:s| you)|any questions?|questions regarding|contact|feel free to|prizes?|payouts?|gift card|discord|power ranking|sorpresas|building [a-z]-?\d|\d+ \w+ (?:st|street|ave|avenue|dr|drive|rd|road|blvd)\b)/.test(words)); };
          const stagey = block.title !== null && /\b(?:stages?|starters?|neutrals?|counter[- ]?picks?|escenarios?)\b/.test(plainWords(block.title)) && !RULE_NAME.test(plainWords(block.title));
          const over = !chapter && !boxed && place > 0 && ((block.level >= 7 && block.paragraphs.slice(place).every((_, at) => alien(place + at))) || ((stagey || block.level >= 7) && Array.from({ length: place }, (_, at) => at + 1).some((at) => {
            // A line set as large as the title, a picture named after something else, or a turn to the stream or the hour.
            const first = lines[block.paragraphs[at][0]];
            const size = /^\s{0,3}(#{1,6})\s*\S/.exec(first)?.[1].length ?? 9;
            return (size <= block.level && size < 9 && alien(at)) || (PICTURE_LINE.test(first) && OTHER_TOPIC.test(captionOf(first))) || (stagey && alien(at));
          })));
          if ((!ended && over) || (ended && paragraph.length === 1 && plainWords(lines[paragraph[0]]).split(" ").length <= 3)) return [];
          if (!ended) { for (const index of paragraph) asWritten.add(index); return paragraph; }
        }
        if (stages && near !== "other") return paragraph;
        // A list goes with the line that leads into it ("Discount for a setup:").
        const lead = place > 0 ? lines[block.paragraphs[place - 1][block.paragraphs[place - 1].length - 1]] : "";
        // What a setup is made of.
        if (/[:：]\W*$/.test(plainWords(lead)) && /\bdiscounts?\b|\bdescuento\b|\bset-?ups?\b|\bplease bring\b|\bbring the following\b/.test(plainWords(lead)) && !RULE_NAME.test(plainWords(lead)) && paragraph.every((index) => LIST_ITEM.test(lines[index]))) return [];
        if (/[:：]\W*$/.test(plainWords(lead)) && offTopicPart(lead) && !saysLate(lead) && paragraph.every((index) => LIST_ITEM.test(lines[index]) || /^\s*<br/.test(lines[index]))) return ones(paragraph);
        const text = paragraph.map((index) => lines[index]).join("\n");
        const at = paragraph.filter((index) => anchor.has(index));
        if (block.title !== null && block.topic === "rules" && /^\W*(?:late|lateness|tardiness|dq|disqualification)\b/.test(plainWords(block.title)) && plainWords(text).length <= 400 && !paragraph.some((index) => offTopicPart(lines[index]))) return paragraph;
        // A box the reader above found nothing in: only what says rules by itself,
        // or stands under a title that does with enough to show for it.
        if (!anchor.size) {
          const words = plainWords(text);
          if (saysRules(text) || (listsStages(text) && /\bstages?\b|\bescenarios\b/.test(`${plainWords(block.title ?? "")} ${words}`) && !paragraph.some((index) => /[$€£¥]|\bpr(?:ize|ix)\b/.test(plainWords(lines[index]))))) return mixed(paragraph);
          if (near === "rules" || near === "conduct") return listsStages(text) || (kindsIn(under) >= 2 && ruleEvidence(under) >= 1 && kindsIn(text) >= 1 && !OTHER_TOPIC.test(plainWords(text)) && !SOCIAL_LINE.test(text) && !paragraph.every((index) => offTopicPart(lines[index])) && !(words.length > 200 && ruleEvidence(text) === 0)) ? paragraph : ones(paragraph);
          return ones(paragraph);
        }
        if (!at.length && near !== "rules" && near !== "conduct" && !saysRules(text) && !listsStages(text)) return ones(paragraph);
        if (near === "rules" || near === "conduct") {
          if (at.length || saysRules(text) || listsStages(text)) return paragraph;
          // What the reader passed over is still the organizer's rules, unless
          // it is about something else.
          const words = plainWords(text);
          // A long run of settings with one line about money or an hour in it.
          if (paragraph.length >= 6 && paragraph.filter((index) => !offTopicPart(lines[index]) && (ruleEvidence(lines[index]) >= 1 || playEvidence(lines[index]) >= 1 || kindsIn(lines[index]) >= 1)).length * 2 >= paragraph.length) return paragraph;
          return !paragraph.some((index) => offTopicPart(lines[index]) || /[?？]\s*$/.test(lines[index])) && !OTHER_TOPIC.test(words) && !SOCIAL_LINE.test(text) && !CONTACT.test(words) && ruleEvidence(text) >= 1 ? paragraph : ones(paragraph);
        }
        if (!at.length) return saysRules(text) || listsStages(text) ? mixed(paragraph) : [];
        // The event's facts, one a line ("Lieu: …", "Format: …"): the found ones.
        const facts = paragraph.filter((index) => /^[^:]{2,30}:\s*\S/.test(plainWords(lines[index]))).length;
        if (facts >= 2 && paragraph.some((index) => offTopicPart(lines[index]) || OTHER_TOPIC.test(plainWords(lines[index]).split(":")[0]))) return paragraph.filter((index) => anchor.has(index) || (facts >= 4 && playEvidence(lines[index]) >= 1 && !offTopicPart(lines[index]) && !OTHER_TOPIC.test(plainWords(lines[index])) && !HOUR.test(plainWords(lines[index]))));
        const beside = (index: number) => !offTopicPart(lines[index]) && !OTHER_TOPIC.test(plainWords(lines[index])) && playEvidence(lines[index]) >= 1;
        let from = paragraph.indexOf(at[0]);
        let to = paragraph.indexOf(at[at.length - 1]);
        while (from > 0 && beside(paragraph[from - 1])) from -= 1;
        while (to + 1 < paragraph.length && (beside(paragraph[to + 1]) || (/^\s*<?https?:\/\/\S+\s*$/.test(lines[paragraph[to + 1]]) && /\brule ?-?sets?\b|\brules\b/.test(plainWords(lines[paragraph[to]])) && /[:：]\W*$/.test(lines[paragraph[to]])))) to += 1;
        const shown = paragraph.slice(from, to + 1);
        return near === "other" && !boxed && chain.some((one) => one.topic === "other") && block.paragraphs.flat().filter((index) => anchor.has(index)).length < 3 && ruleEvidence(shown.map((index) => lines[index]).join("\n")) === 0 ? [] : shown;
      });
    });
    blocks.forEach((block, index) => {
      block.paragraphs.forEach((paragraph, place) => {
        const shown = keep[index][place];
        for (const line of [...shown]) {
          const before = paragraph[paragraph.indexOf(line) - 1];
          if (before === undefined || shown.includes(before) || !goesOn(lines[line]) || LIST_ITEM.test(lines[line]) || /[.!?:;。]\W*$/.test(lines[before]) || plainWords(lines[before]).length < 35) continue;
          keep[index][place] = [...keep[index][place], before].sort((a, b) => a - b);
        }
      });
    });
    // A titled section is copied through: a part of it about something else,
    // with more of the section after it, is not cut out of the middle.
    blocks.forEach((block, index) => {
      if (block.title === null || block.level > 6 || !copied(block) || !keep[index].concat(...blocks.map((one, at) => (one.over.includes(index) ? keep[at] : []))).some((shown) => shown.length)) return;
      const under = blocks.flatMap((one, at) => (one.over.includes(index) && one.level >= 7 ? [at] : []));
      const last = Math.max(-1, ...under.filter((at) => keep[at].some((shown) => shown.length)));
      for (const at of under) if (at < last && !keep[at].some((shown) => shown.length)) {
        filled.add(at);
        keep[at] = blocks[at].paragraphs.map((paragraph) => [...paragraph]);
        for (const line of blocks[at].paragraphs.flat()) asWritten.add(line);
      }
    });
    // One paragraph left out between two that are shown, and about nothing
    // else, belongs to the run.
    const flatly = blocks.flatMap((block, index) => block.paragraphs.map((_, place) => ({ index, place })));
    const seen = (at: number) => { const one = flatly[at]; return one !== undefined && keep[one.index][one.place].length > 0; };
    for (let turn = 0; turn < 4; turn += 1) flatly.forEach(({ index, place }, at) => {
      if (seen(at) || blocks[index].topic === "other" || blocks[index].over.some((up) => blocks[up].topic === "other")) return;
      const paragraph = blocks[index].paragraphs[place];
      const own = paragraph.map((line) => lines[line]);
      const plain = own.every((line) => {
        if (!plainWords(line)) return true;
        const words = plainWords(line);
        if (HOUR.test(words) || SOCIAL_LINE.test(line) || PITCH.test(words) || /[?？]\s*$/.test(line)) return false;
        return offTopicPart(line) ? PENALTY.test(words) && ruleEvidence(line) >= 2 : ruleEvidence(line) >= 1 || !OTHER_TOPIC.test(words);
      });
      // Inside a part that is shown nearly whole, or among rules on both sides.
      const part = blocks[index].paragraphs.map((_, one) => keep[index][one].length > 0);
      const within = part.length >= 4 && part.filter(Boolean).length >= part.length - 1 && part.slice(place + 1).some(Boolean) && seen(at - 1) && own.length === 1 && plainWords(own[0]).length >= 40;
      if (!(plain && ruleEvidence(own.join("\n")) >= 1) && !(within && !offTopicPart(own[0]) && !HOUR.test(plainWords(own[0])) && !SOCIAL_LINE.test(own[0]) && !PITCH.test(plainWords(own[0])))) return;
      const before = flatly.slice(0, at).filter((_, up) => seen(up)).length;
      const after = flatly.slice(at + 1).filter((_, down) => seen(at + 1 + down)).length;
      if (before < 2 || after < 1 || ![1, 2, 3].some((far) => seen(at - far)) || ![1, 2, 3, 4, 5, 6, 7, 8].some((far) => seen(at + far))) return;
      keep[index][place] = [...paragraph];
      // With the short line over it that says what it is about.
      const over = flatly[at - 1];
      const label = over && !seen(at - 1) && blocks[over.index].paragraphs[over.place].length === 1 ? lines[blocks[over.index].paragraphs[over.place][0]] : "";
      if (plainWords(label) && plainWords(label).length <= 45 && /\p{L}{3}/u.test(label) && !/[.!?]\W*$/.test(label) && !offTopicPart(label) && !OTHER_TOPIC.test(plainWords(label))) keep[over.index][over.place] = [...blocks[over.index].paragraphs[over.place]];
    });
    // A picture on a line of its own under a rules title, right after rules
    // that are shown ("Stagelist" as a picture), is part of them.
    blocks.forEach((block, index) => {
      const chain = [...block.over.map((at) => blocks[at]), block];
      const near = [...chain].reverse().find((one) => one.topic !== null)?.topic ?? boxTopic;
      if (near !== "rules" && near !== "conduct") return;
      const alone = (at: number) => block.paragraphs[at].every((line) => PICTURE_LINE.test(lines[line]) && !NEVER.test(captionOf(lines[line])) && !OTHER_TOPIC.test(captionOf(lines[line])));
      const shown = keep[index];
      for (let at = 0; at < shown.length; at += 1) {
        if (!shown[at].length && alone(at) && (at > 0 ? shown[at - 1].length : block.title !== null && block.topic !== null)) shown[at] = block.paragraphs[at];
      }
      // A picture first and the rules after it.
      for (let at = shown.length - 2; at >= 0; at -= 1) if (!shown[at].length && alone(at) && shown[at + 1].length) shown[at] = block.paragraphs[at];
    });
    // The starters that go with the counterpicks: a list of the same rank right
    // beside a list of stages that is shown.
    const names = (index: number) => blocks[index].title !== null && blocks[index].topic !== "other" && blocks[index].paragraphs.flat().length >= 3 && blocks[index].paragraphs.flat().every((line) => { const words = plainWords(lines[line]); return words.length <= 40 && !/[.!?:]\s*\S/.test(words); });
    const known = (index: number) => namesStages(plainWords(blocks[index].paragraphs.flat().map((line) => lines[line]).join("\n"))) + (/\b(?:destination finale|champs? de bataille|stade pok[eé]mon|destino final|campo de batalla|schlachtfeld|letzte station)\b/.test(plainWords(blocks[index].paragraphs.flat().map((line) => lines[line]).join("\n"))) ? 1 : 0);
    blocks.forEach((block, index) => {
      if (keep[index].some((shown) => shown.length) || !names(index) || known(index) < 1) return;
      const beside = [index - 1, index + 1].some((at) => blocks[at] && blocks[at].level === block.level && names(at) && known(at) >= 1 && keep[at].some((shown) => shown.length));
      if (beside) keep[index] = block.paragraphs;
    });
    // Nor a list of settings or stages with only some of its lines.
    blocks.forEach((block, index) => {
      if (block.topic === "other") return;
      block.paragraphs.forEach((paragraph, place) => {
        const shown = keep[index][place];
        if (!shown.length || shown.length === paragraph.length) return;
        const more = new Set(shown);
        for (let at = 0; at < paragraph.length; at += 1) {
          if (!/^\s*<li>/i.test(lines[paragraph[at]])) continue;
          let end = at;
          while (end + 1 < paragraph.length && /^\s*<li>/i.test(lines[paragraph[end + 1]])) end += 1;
          const run = paragraph.slice(at, end + 1);
          if (run.length >= 3 && run.filter((line) => shown.includes(line)).length * 10 >= run.length * 3 && run.every((line) => plainWords(lines[line]).length <= 80 && !NOT_PLAIN.test(lines[line]) && !offTopicPart(lines[line]) && !HOUR.test(plainWords(lines[line])))) for (const line of run) { more.add(line); asWritten.add(line); }
          at = end;
        }
        if (more.size > shown.length) keep[index][place] = paragraph.filter((line) => more.has(line));
      });
    });
    // Counterpicks are never shown without the starters over them, however
    // those are spelled, nor without their own first line.
    blocks.forEach((block, index) => {
      if (block.title === null || !/^\W*counter ?-?(?:picks?|stages?)\b/.test(plainWords(block.title)) || !keep[index].some((shown) => shown.length)) return;
      const list = (paragraph: number[]) => paragraph.every((line) => { const words = plainWords(lines[line]); return words.length <= 90 && !/[.!?]\s*$/.test(words) && !HOUR.test(words) && !offTopicPart(lines[line]); });
      if (!keep[index][0]?.length && block.paragraphs[0] && list(block.paragraphs[0])) keep[index][0] = block.paragraphs[0];
      const over = blocks[index - 1];
      if (!over || keep[index - 1].some((shown) => shown.length) || over.topic === "other") return;
      for (let at = over.paragraphs.length - 1; at >= 0 && list(over.paragraphs[at]); at -= 1) keep[index - 1][at] = over.paragraphs[at];
    });
    // Nor the starters without the counterpicks under them.
    blocks.forEach((block, index) => {
      const over = blocks[index - 1];
      if (!over || block.title === null || !/^\W*counter ?-?(?:picks?|stages?)\b/.test(plainWords(block.title)) || keep[index].some((shown) => shown.length) || !keep[index - 1].some((shown) => shown.length) || known(index - 1) < 1) return;
      const first = block.paragraphs[0];
      if (first && first.every((line) => { const words = plainWords(lines[line]); return words.length <= 90 && !HOUR.test(words) && !offTopicPart(lines[line]); })) keep[index][0] = first;
    });
    blocks.forEach((block, index) => {
      const shown = keep[index];
      for (let at = 0; at < shown.length; at += 1) {
        const paragraph = block.paragraphs[at];
        // Lines broken by hand in the middle of a sentence.
        while (shown[at].length && shown[at][0] !== paragraph[0]) {
          const before = paragraph[paragraph.indexOf(shown[at][0]) - 1];
          const wrapped = plainWords(lines[before]).length >= 50 && !/[.!?:;。]\W*$/.test(lines[before]) && !LIST_ITEM.test(lines[shown[at][0]]) && /^\s*[\p{Ll}(]/u.test(lines[shown[at][0]]) || (plainWords(lines[before]).length >= 60 && !/[.!?:;。,]\W*$/.test(lines[before]) && !LIST_ITEM.test(lines[shown[at][0]]) && !LIST_ITEM.test(lines[before]) && paragraph.length >= 4);
          if (!wrapped || offTopicPart(lines[before])) break;
          shown[at] = [before, ...shown[at]];
        }
        const last = shown[at][shown[at].length - 1];
        if (last === undefined || last !== paragraph[paragraph.length - 1] || !/[:：][^\p{L}\d]*$/u.test(lines[last]) || offTopicPart(lines[last])) continue;
        for (let next = at + 1; next < shown.length; next += 1) {
          const list = block.paragraphs[next];
          if (shown[next].length || !list.every((line) => LIST_ITEM.test(lines[line]) && !offTopicPart(lines[line]) && plainWords(lines[line]).length <= 120)) break;
          shown[next] = list;
        }
      }
    });
    blocks.forEach((block, index) => {
      const first = block.paragraphs[0];
      if (block.title === null || block.topic === "other" || !first || keep[index][0].length || !keep[index].some((shown) => shown.length) || !listsStages(first.map((line) => lines[line]).join("\n"))) return;
      keep[index][0] = first;
    });
    const carried = new Set<number>();
    // Under a game's own title, how its sets are played belongs with the
    // stages shown for it ("Best of 3", "7-minute time limit").
    blocks.forEach((block, index) => {
      if (block.title === null || block.topic !== null || boxTopic === "other" || gameTitle(block.title) === null) return;
      const own = blocks.flatMap((one, at) => (at === index || (one.over.includes(index) && one.topic === null) ? [at] : []));
      if (!own.some((at) => keep[at].some((shown) => shown.length))) return;
      for (const at of own) blocks[at].paragraphs.forEach((paragraph, place) => {
        const more = paragraph.filter((line) => !keep[at][place].includes(line) && !offTopicPart(lines[line]) && !NOT_PLAIN.test(lines[line]) && !HOUR.test(plainWords(lines[line])) && (MATCH_SETTING.test(plainWords(lines[line])) || setsMatch(lines[line])));
        if (more.length) keep[at][place] = [...keep[at][place], ...more].sort((a, b) => a - b);
      });
    });
    // A rule right beside what is shown, where no title says what the text is.
    blocks.forEach((block, index) => {
      const chain = [...block.over.map((at) => blocks[at]), block];
      if (chain.some((one) => one.topic !== null) || boxTopic !== null) return;
      const shown = keep[index];
      const joins = (at: number) => {
        const text = block.paragraphs[at].map((line) => lines[line]).join("\n");
        const words = plainWords(text);
        return shown[at].length < block.paragraphs[at].length && playEvidence(text) >= 1 && words.length <= 300 && !block.paragraphs[at].some((line) => offTopicPart(lines[line]) || /[?？]\s*$/.test(lines[line])) && !OTHER_TOPIC.test(words) && !SOCIAL_LINE.test(text) && !CONTACT.test(words) && !CLOCK.test(words);
      };
      for (let at = 1; at < shown.length; at += 1) if (shown[at - 1].length && joins(at)) shown[at] = block.paragraphs[at];
      for (let at = shown.length - 2; at >= 0; at -= 1) if (shown[at + 1].length && joins(at)) shown[at] = block.paragraphs[at];
    });
    // Under a rules title, what stands between two shown paragraphs belongs to
    // them ("Starting damage: 0%").
    blocks.forEach((block, index) => {
      const chain = [...block.over.map((at) => blocks[at]), block];
      const near = [...chain].reverse().find((one) => one.topic !== null)?.topic ?? boxTopic;
      if (near !== "rules" && near !== "conduct") return;
      const shown = keep[index];
      const fits = (at: number) => {
        const text = block.paragraphs[at].map((line) => lines[line]).join("\n");
        const words = plainWords(text);
        return (words.length <= 80 || (words.length <= 200 && ruleEvidence(text) >= 1)) && !block.paragraphs[at].some((line) => offTopicPart(lines[line]) || /[?？]\s*$/.test(lines[line])) && !OTHER_TOPIC.test(words) && !SOCIAL_LINE.test(text) && !CONTACT.test(words) && !CLOCK.test(words) && !HOUR.test(words) && !NOT_ONE.test(words.replace(/:\W*$/, ""));
      };
      const held = shown.map((one) => one.length > 0);
      shown.forEach((one, at) => { if (one.length && one.length < block.paragraphs[at].length && fits(at)) shown[at] = block.paragraphs[at]; });
      for (let at = 0; at < held.length; at += 1) {
        if (held[at] || at === 0 || !held[at - 1]) continue;
        let end = at;
        while (end < held.length && !held[end]) end += 1;
        if (end === held.length || end - at > 6) { at = end; continue; }
        for (let one = at; one < end; one += 1) if (fits(one)) shown[one] = block.paragraphs[one];
        at = end;
      }
    });
    // A part of its own title right after rules, of the same rank or lower
    // ("Sudden Death", "Final rulings"), goes on with them.
    blocks.forEach((block, index) => {
      const before = blocks[index - 1];
      if (boxTopic === "other" || !before || block.title === null || block.topic !== null || block.level < before.level || block.over.some((at) => blocks[at].topic === "other") || offTopicPart(block.title) || gameOf(block.title) !== null) return;
      if (!(before.topic === "rules" || before.topic === "conduct" || carried.has(index - 1)) || !keep[index - 1].some((shown) => shown.length)) return;
      const fits = block.paragraphs.map((paragraph) => {
        const text = paragraph.map((line) => lines[line]).join("\n");
        const words = plainWords(text);
        return ruleEvidence(text) >= 1 && !paragraph.some((line) => offTopicPart(lines[line]) || /[?？]\s*$/.test(lines[line])) && !OTHER_TOPIC.test(words) && !SOCIAL_LINE.test(text) && !CONTACT.test(words) && !CLOCK.test(words) && !HOUR.test(words) && !NOT_ONE.test(words.replace(/:\W*$/, ""));
      });
      if (!fits.length || !fits.every(Boolean)) return;
      carried.add(index);
      block.paragraphs.forEach((paragraph, at) => { keep[index][at] = paragraph; });
    });
    // Rules with numbers are shown as the whole list ("rule 1", "rule 2", …),
    // never as some of them.
    blocks.forEach((block, index) => {
      // Settings one to a line, with a blank line between: all of them, or the
      // ones shown read as the whole.
      const single = (at: number) => block.paragraphs[at].length === 1 && plainWords(lines[block.paragraphs[at][0]]).length <= 60 && !offTopicPart(lines[block.paragraphs[at][0]]) && !OTHER_TOPIC.test(plainWords(lines[block.paragraphs[at][0]])) && (/[:：]\s*(?:on|off|yes|no|none|any\w*|random|\d.{0,12})\W*$/.test(plainWords(lines[block.paragraphs[at][0]])) || kindsIn(lines[block.paragraphs[at][0]]) >= 1);
      for (let from = 0; from < block.paragraphs.length; from += 1) {
        let to = from;
        while (to < block.paragraphs.length && single(to)) to += 1;
        if (to - from >= 4 && keep[index].slice(from, to).some((one) => one.length)) for (let at = from; at < to; at += 1) keep[index][at] = block.paragraphs[at];
        from = Math.max(from, to - 1);
      }
      // Stages one to a line under a label for them ("Stages autorisés :"),
      // in names no list here knows: all of them, or none.
      const flat = block.paragraphs.flatMap((paragraph, at) => paragraph.map((line) => ({ line, at })));
      const stageLabel = (text: string) => plainWords(text).length <= 40 && (/\b(?:stages?|escenarios|terrains|arenen|scenari|st[aä]dt)\b.{0,20}[:：]\W*$/.test(plainWords(text)) || STAGES_TITLE.test(plainWords(text)));
      // "Starters:" right on top of names, one a line.
      if (block.title !== null && /^\W*(?:starters?|neutrals?|counter ?-?picks?|cps?|stages?|stage ?list|legal stages)(?: stages?)?\W*$/.test(plainWords(block.title))) {
        const first = block.paragraphs[0] ?? [];
        const names = first.map((line) => lines[line]);
        if (first.length >= 3 && names.every((name) => plainWords(name).length <= 30 && !offTopicPart(name)) && names.filter((name) => namesStages(plainWords(name)) >= 1).length >= (index > 0 && /^\W*(?:starters?|neutrals?)\b/.test(plainWords(blocks[index - 1].title ?? "")) && keep[index - 1][0]?.length ? 1 : 2) && (keep.some((shown) => shown.some((lined) => lined.length)))) keep[index][0] = first;
      }
      const listOf = (one: { line: number; at: number } | null, place: number) => {
        let end = place + 1;
        while (end < flat.length && (LIST_ITEM.test(lines[flat[end].line]) || /^\s*[-•*]\p{L}/u.test(lines[flat[end].line])) && plainWords(lines[flat[end].line]).length <= 45 && !offTopicPart(lines[flat[end].line])) end += 1;
        const items = flat.slice(place + 1, end);
        if (items.length < 3 || !(one ? castLabel(lines[one.line]) : castLabel(block.title ?? "")) && !items.some((item) => keep[index][item.at].includes(item.line))) return;
        for (const item of one ? [one, ...items] : items) if (!keep[index][item.at].includes(item.line)) keep[index][item.at] = [...keep[index][item.at], item.line].sort((a, b) => a - b);
      };
      if (block.title !== null && !NEVER.test(plainWords(block.title)) && castLabel(block.title)) listOf(null, -1);
      else if (block.title !== null && stageLabel(block.title.replace(/\W*$/, ":"))) listOf(null, -1);
      flat.forEach((one, place) => { if (stageLabel(lines[one.line]) || castLabel(lines[one.line])) listOf(one, place); });
      // The rest of a sentence that goes on in the next line.
      block.paragraphs.forEach((paragraph, at) => {
        for (let place = 0; place + 1 < paragraph.length; place += 1) {
          const [here, next] = [paragraph[place], paragraph[place + 1]];
          if (keep[index][at].includes(here) && !keep[index][at].includes(next) && plainWords(lines[here]).length >= 35 && !/[.!?:;。,]\W*$/.test(lines[here]) && !LIST_ITEM.test(lines[next]) && goesOn(lines[next])) { keep[index][at] = [...keep[index][at], next].sort((a, b) => a - b); asWritten.add(next); }
        }
      });
      const numbered = block.paragraphs.flatMap((paragraph, at) => paragraph.map((line) => ({ line, at, number: Number(/^\W*(?:(?:rule|regla|r[eè]gle|regel|regra|step|[eé]tape|paso|schritt|passo)\s*#?\s*)?(\d{1,2})(?:\s?[.):]-?\s*|\s?[-–]\s+)\p{L}/iu.exec(plainWords(lines[line]))?.[1] ?? 0) })));
      let run: typeof numbered = [];
      const settle = () => {
        const held = run.filter((one) => keep[index][one.at].includes(one.line));
        // Under the organizer's own "Rules" they stand as written.
        if (run.length >= 2 && held.length && !run.every((one) => asWritten.has(one.line))) {
          const about = run.filter((one) => offTopicPart(lines[one.line])).length;
          const all = (held.length * 5 >= run.length * 2 || run.filter((one) => kindsIn(lines[one.line]) + playEvidence(lines[one.line]) + gameEvidence(lines[one.line]) > 0).length * 2 >= run.length) && about * 3 <= run.length;
          for (const at of new Set(run.map((one) => one.at))) {
            const own = new Set(run.filter((one) => one.at === at).map((one) => one.line));
            keep[index][at] = block.paragraphs[at].filter((line) => (own.has(line) ? all : keep[index][at].includes(line)));
            if (all) for (const line of own) asWritten.add(line);
          }
        }
        run = [];
      };
      for (const one of numbered) {
        if (!one.number) continue;
        if (run.length && (one.number <= run[run.length - 1].number || one.number > run[run.length - 1].number + 4)) settle();
        if (run.length || one.number === 1) run.push(one);
      }
      settle();
    });
    // Sections. A box whose own title says rules is one section. Elsewhere a
    // title that names rules opens one, the parts right after it carry it on
    // under their own titles, and a part about something else ends it.
    type Current = { heading: string; kind: AboutRuleSection["kind"]; root: number | null; lines: string[]; first: number; over: string | null; game: string | null; found: Set<AboutRuleSection> };
    let current: Current | null = null;
    const push = () => {
      if (!current) return;
      if (current.root === null && !boxed && current.heading === "Rules") current.lines = edged(current.lines);
      if (current.root === null && !boxed && current.heading === "Rules" && !clearRule(current.lines)) current.lines = [];
      // "We're using Frostbite 2020's ruleset" is a rule, not the title of
      // whatever comes after it.
      if (!boxed && /^\W*(?:we|you|i)(?:['’](?:re|ll|m)| (?:are|will|use|do|have))\b/.test(plainWords(current.heading)) && !/\b(?:following|below|these)\b|[:：]\W*$/.test(plainWords(current.heading))) {
        current.lines = [current.heading, "", ...current.lines.filter((line) => !plainWords(line) || (standsAlone(line) && !SOCIAL_LINE.test(line) && !(HOUR.test(plainWords(line)) && !PENALTY.test(plainWords(line)))))];
        current.heading = "Rules";
        current.root = null;
      }
      if (current.root === null && !boxed && current.heading === "Rules") { current.lines = untitled(current.lines); const said = current.lines.filter((line) => plainWords(line)); if (!clearRule(current.lines) || (said.length === 1 && WHO.test(plainWords(said[0])) && !(/^\W*it (?:features|is|has|will be)\b/.test(plainWords(said[0])) && playEvidence(said[0]) >= 2))) current.lines = []; }
      if (STAGES_TITLE.test(plainWords(current.heading)) || /^\W*(?:starters?|counter ?-?picks?|neutrals?|stage ?list)(?: stages?)?\W*$/.test(plainWords(current.heading))) current.lines = stagesOnly(current.lines);
      current.lines = hanging(current.lines);
      if (wholeBox) current.lines = lines;
      const text = bareTags(current.lines.join("\n")).replace(/\n{3,}/g, "\n\n").trim();
      // "Seasonal format": how the year is laid out, with nothing on how to play.
      const plan = /\b(?:format|formato|formats)\b/.test(plainWords(current.heading)) && !isMixedRulesTitle(current.heading) && playEvidence(text) === 0 && gameEvidence(text) === 0;
      // "(See stage list above)" is not a list.
      const points = plainWords(text).length < 110 && /\bsee .{0,30}\babove\b|\bwhere you (?:will|can)\b.{0,20}\bread the rules\b|^\W*(?:as )?(?:stated|listed|see|found|posted) (?:down )?below\W*$/.test(plainWords(text)) && playEvidence(text) <= 1;
      // Under "Rules", nothing but hours, news and where to follow: not rules.
      const none = text.split("\n").filter((line) => plainWords(line)).every((line) => { const words = plainWords(line); return !PICTURE_LINE.test(line) && !/https?:\/\/\S*(?:rule|docs\.google|pastebin)/i.test(line) && !(standsAlone(line) && !(CLOCK.test(words) && playEvidence(line) === 0 && !PLAIN_RULE.test(words) && !PENALTY.test(words) && !saysOne(line))) && !/\b(?:masks?|must|needs?|not|rule ?set|only|requir\w*|permitted|person cap)\b/.test(words) && (offTopicPart(line) || SOCIAL_LINE.test(line) || HOUR.test(words) || CLOCK.test(words) || OTHER_TOPIC.test(words) || CONTACT.test(words)); });
      if (plainWords(text) && !plan && !points && !none) {
        const one: Rebuilt = { section: { kind: current.kind, heading: current.heading, text, pictures: [] }, box: number, first: current.first, over: current.over };
        out.push(one);
        for (const section of current.found) if (!placed.has(section)) placed.set(section, one);
      }
      current = null;
    };
    const bare = (title: string) => headingLabel(title).replace(/<\/?[a-z][^<>]*$/i, "").replace(/^[■◾◼▪◆♦▼★●◎○▶►✦✧☆【\[\s]+|[】\]:：\s]+$/gu, "");
    // "Nope! But players under 13 …" says little without the question it answers.
    const asked = (line: number): string | null => {
      if (boxed || asWritten.has(line) || !/^\W*(?:nope|no|yes|yep|yeah|s[ií]|oui|non|ja|nein|sim|n[aã]o)\b\W*[!.,]/.test(plainWords(lines[line]))) return null;
      let before = line - 1;
      while (before >= 0 && !plainWords(lines[before])) before -= 1;
      return before >= 0 && /[?？]\W*$/.test(plainWords(lines[before])) ? lines[before].trimEnd() : null;
    };
    // Parts that say near the same ("League Champion", "League Diamant") are
    // told apart by their titles.
    const twins = new Set<number>();
    blocks.forEach((block, index) => {
      if (block.title === null || offTopicPart(block.title) || plainWords(block.title).length > 40) return;
      const said = keep[index].flat().map((line) => plainWords(lines[line])).join(" ").slice(0, 14);
      if (said.length >= 8 && blocks.some((one, at) => at !== index && one.title !== null && one.level === block.level && keep[at].flat().map((line) => plainWords(lines[line])).join(" ").startsWith(said))) twins.add(index);
    });
    const written = new Set<number>();
    blocks.forEach((block, index) => {
      const chain = [...block.over, index].filter((at) => blocks[at].title !== null);
      const texts = block.paragraphs.flatMap((_, at) => {
        const shown = keep[index][at];
        const said = shown.map((line, at) => asked(line) !== null ? `${asked(line)} ${lines[line].trim()}` : asWritten.has(line) || (shown[at + 1] === line + 1 && !LIST_ITEM.test(lines[line + 1]) && goesOn(lines[line + 1]) && !/[.!?:;。]\W*$/.test(lines[line])) ? lines[line] : (loose.has(line) ? trimmed(lines[line]) : onTopic(lines[line])));
        // "Prices:" with the prices taken out.
        for (let place = 0; place + 1 < said.length; place += 1) {
          if (said[place] !== null || !/[:：][^\p{L}\d]*$/u.test(lines[shown[place]])) continue;
          while (place + 1 < said.length && LIST_ITEM.test(lines[shown[place + 1]])) { place += 1; if (!saysOne(lines[shown[place]]) && playEvidence(lines[shown[place]]) === 0) said[place] = null; }
        }
        const text = said.flatMap((line, place) => (line === null || (place + 1 < said.length && said[place + 1] === null && /[:：]\W*$/.test(plainWords(line)) && ruleEvidence(line) === 0) ? [] : [line]));
        return text.length ? [{ paragraph: shown, text }] : [];
      });
      // "## Bring your own controller!" is a rule and a title at once.
      const under = boxed || chain.slice(0, -1).some((at) => blocks[at].topic === "rules" || blocks[at].topic === "conduct");
      const spoken = block.title !== null && !block.paragraphs.length && !offTopicPart(block.title) && (saysOne(block.title) || (under && block.topic === null && ruleEvidence(block.title) >= 1) || (anchor.has(block.at as number) && plainWords(block.title).split(" ").length >= 3 && !/:\W*$/.test(plainWords(block.title))));
      if (!texts.length && !spoken && !owner.has(index)) {
        if (!boxed && block.title !== null && block.topic === "other") push();
        return;
      }
      let root = boxed ? null : owner.get(index) ?? (chain.find((at) => blocks[at].topic === "rules" || blocks[at].topic === "conduct") ?? null);
      // A label in the middle of a list ("Stage Selection:") opens no part.
      if (current && root === index && block.level === 8 && index > 0 && lines[(block.at as number) - 1]?.trim() && current.first < (block.at as number)) root = (current as Current).root;
      const game = chain.map((at) => (CLOCK.test(plainWords(blocks[at].title ?? "")) || HOUR.test(plainWords(blocks[at].title ?? "")) ? null : gameOf(blocks[at].title ?? ""))).filter(Boolean).pop() ?? (box.title ? gameOf(box.title) : null);
      if (!current || (!wholeBox && ((root !== null && current.root !== root) || (root === null && game !== null && current.game !== null && current.game !== game)))) {
        push();
        const from = texts.flatMap(({ paragraph }) => paragraph).map((at) => anchor.get(at)).find((section) => section !== undefined);
        const sole = chain[chain.length - 1];
        const named = root ?? (!boxed && sole !== undefined && gameTitle(blocks[sole].title ?? "") !== null && (gameOf(blocks[sole].title ?? "") !== null || (chain.length === 1 && /\b(?:singles?|doubles?|main event|squad|crew|bracket|\d ?v ?\d|project|melee|ultimate)\b/.test(plainWords(blocks[sole].title ?? "")))) ? sole : null);
        let heading = named !== null ? bare(blocks[named].title ?? "") : boxed && box.title ? headingLabel(box.title) : "Rules";
        // "Singles: 12:00 PM", "Stream here: …": not what the rules are called.
        if (!heading || (!boxed && (offTopicPart(heading) || CLOCK.test(plainWords(heading)) || /https?:/.test(heading) || topicOf(heading, "") === "other"))) heading = "Rules";
        const within = new Set(blocks.map((one) => gameOf(one.title ?? "")).filter(Boolean));
        if (game && games.size >= 2 && !gameOf(heading) && !(wholeBox && within.size >= 2)) heading = `${game}: ${heading}`;
        const topic = root !== null ? blocks[root].topic : boxed ? boxTopic : null;
        current = { heading, game, kind: topic === "conduct" ? "conduct" : topic === "rules" ? "rules" : (from?.kind ?? "rules"), root, lines: [], first: block.at ?? texts[0]?.paragraph[0] ?? 0, over: chain.filter((at) => at < (named ?? 0) && blocks[at].topic === null).map((at) => bare(blocks[at].title ?? "")).pop() ?? null, found: new Set() };
        if (named !== null) written.add(named);
      }
      const now: Current = current;
      const top = now.root;
      // Only a line about being late was taken from here: its title is about
      // the rest.
      const late = texts.length > 0 && !block.paragraphs.flat().some((line) => anchor.has(line)) && texts.every(({ paragraph }) => paragraph.every((line) => saysLate(lines[line]) || saysOne(lines[line])));
      for (const at of chain) {
        if (owner.has(at) && !written.has(at)) { written.add(at); now.lines.push("", lines[blocks[at].at as number]); continue; }
        const whole = block.paragraphs.every((paragraph, number) => paragraph.length === keep[index][number].length);
        const event = at === index && !boxed && speaks(blocks[at].title ?? "");
        const asked = at === index && !boxed && now.heading === "Rules" && /[?？]\W*$/.test(blocks[at].title ?? "") && !offTopicPart(blocks[at].title ?? "") && blocks[at].paragraphs.length > 0;
        if (asked && !written.has(at)) { written.add(at); now.lines.push("", lines[blocks[at].at as number]); continue; }
        if (late && !event && !(at === index && twins.has(at)) && !(whole && at === index && blocks[at].topic === null && (carried.has(at) || twins.has(at) || ruleEvidence(blocks[at].title ?? "") >= 1 || (blocks[at].level === 8 && /[:：]\W*$/.test(plainWords(blocks[at].title ?? "")))) && !/!\W*$/.test(plainWords(blocks[at].title ?? ""))) && blocks[at].topic !== "rules" && blocks[at].topic !== "conduct" && !RULE_EVIDENCE[8].test(plainWords(blocks[at].title ?? "")) && !anchor.has(blocks[at].at as number)) continue;
        if (written.has(at) || (top !== null && at < top)) continue;
        written.add(at);
        if (filled.has(at)) { now.lines.push("", lines[blocks[at].at as number]); continue; }
        // The page's own name and its slogans are not part of the rules.
        const title = blocks[at].title ?? "";
        // "4PM: Melee Singles begins" is the plan of the day.
        if (!boxed && top === null && blocks[at].topic === null && (CLOCK.test(plainWords(title)) || HOUR.test(plainWords(title))) && !saysOne(title) && !PENALTY.test(plainWords(title))) continue;
        const own = anchor.has(blocks[at].at as number) && !NEVER.test(plainWords(title));
        if (blocks[at].topic !== "rules" && blocks[at].topic !== "conduct" && offTopicPart(title)) continue;
        if (blocks[at].topic === "other" && !own) continue;
        if (!own && top === null && !boxed && blocks[at].topic === null && gameOf(title) === null && (at !== index || /!\W*$/.test(plainWords(title)) || offTopicPart(title))) continue;
        now.lines.push("", lines[blocks[at].at as number]);
      }
      texts.forEach(({ paragraph, text }, at) => {
        for (const line of paragraph) {
          const section = anchor.get(line);
          if (section) now.found.add(section);
        }
        now.lines.push(...(at > 0 || block.at === null ? [""] : []), ...text);
      });
    });
    push();
  });
  // "Format" under Singles and "Format" under Doubles are told apart.
  const names = out.map((one) => plainWords(one.section.heading));
  out.forEach((one, index) => {
    if (one.over && !offTopicPart(one.over) && !/\b(?:time|date|schedule|location|venue|when|where)\b/.test(plainWords(one.over)) && names.filter((name) => name === names[index]).length > 1) one.section.heading = `${one.over}: ${one.section.heading}`;
  });
  // Pictures, and passages the page's own lines could not be matched to.
  const result: AboutRuleSection[] = [];
  for (const section of found) {
    const place = placed.get(section);
    if (!place) {
      if (!matched.has(section) && section.text.trim()) result.push(section);
      else if (section.pictures.length) {
        const same = out.find((one) => plainWords(one.section.heading) === plainWords(section.heading));
        if (same) same.section.pictures.push(...section.pictures);
        else result.push({ ...section, text: "" });
      }
      continue;
    }
    place.section.pictures.push(...section.pictures);
  }
  const order = out.sort((a, b) => a.box - b.box || a.first - b.first).map((one) => one.section);
  return [...order, ...result];
}

/** A list the page leads in as its rules ("The rules are strict. These are the
    important points:") where no title says so. */
const LEADS_RULES = /\b(?:rules?|r[eè]glement|r[eè]gles?|reglas?|reglamento|normas?|regeln|regole|regolamento|regras)\b/;
const FOLLOWING_RULES = /\b(?:following|siguientes?|suivantes?|folgenden?|seguintes?|seguenti) (?:rules?|reglas?|normas?|r[eè]gles?|regeln|regras|regole)\b|\b(?:reglas?|normas?|r[eè]gles|regras|regole) (?:siguientes?|suivantes?|seguintes?|seguenti)\b/;
/** "Players who break these rules": the list right above it is those rules. */
const THESE_RULES = /\b(?:these|diese|estas|ces|queste|estas) (?:rules|regeln|reglas|normas|r[eè]gles|regole|regras)\b/;
function ledLists(rows: readonly AboutRulesRow[], found: readonly AboutRuleSection[]): AboutRuleSection[] {
  const held = new Set(found.flatMap((section) => section.text.split("\n").map(key)));
  const out: AboutRuleSection[] = [];
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    const lines = clean(widget.content).split("\n");
    lines.forEach((line, index) => {
      const words = plainWords(line);
      if (THESE_RULES.test(words) && /\b(?:break|breaks|breaking|violat\w*|follow|versto\w*|incumpl\w*|respect\w*|disqual\w*|dq\w*|descalific\w*)\b/.test(words) && !LIST_ITEM.test(line)) {
        const above: string[] = [];
        for (let at = index - 1; at >= 0; at -= 1) {
          if (!lines[at].trim()) continue;
          if (!/^\s*[-•●*]/.test(lines[at])) break;
          above.unshift(lines[at]);
        }
        if (above.length >= 3 && !above.some((item) => held.has(key(item))) && above.filter((item) => offTopicPart(item)).length <= 1) out.push({ kind: "rules", heading: "Rules", text: [...above, "", line].join("\n"), pictures: [] });
        return;
      }
      const inline = /\b(?:suivantes?|siguientes?|folgenden|following)(?: rules?)? ?[:：]\s*(\S.*)$/i.exec(line)?.[1] ?? null;
      if ((!/[:：][\s*_]*$/.test(line) && !inline) || words.length > 200 || !LEADS_RULES.test(words) || /\b(?:check out|make sure to (?:check|see|read))\b/.test(words) || (offTopicPart(line) && !FOLLOWING_RULES.test(words))) return;
      const list: string[] = [];
      for (let at = index + 1; at < lines.length; at += 1) {
        if (!lines[at].trim()) continue;
        if (!LIST_ITEM.test(lines[at]) && !(inline && !/^\s*#/.test(lines[at]) && !offTopicPart(lines[at]) && !PITCH.test(plainWords(lines[at])) && !/^\W*(?:bonne chance|good luck|viel (?:erfolg|gl[uü]ck|spa[sß])|buena suerte|suerte)\b/.test(plainWords(lines[at])))) break;
        list.push(lines[at]);
      }
      if (inline) list.unshift(inline);
      if (list.length < 3 || list.some((item) => held.has(key(item))) || list.filter((item) => vouched(item) && !offTopicPart(item)).length < (inline ? 2 : FOLLOWING_RULES.test(words) ? (list.some((item) => offTopicPart(item)) ? 1 : 0) : Math.max(2, list.length / 2))) return;
      out.push({ kind: "rules", heading: "Rules", text: list.join("\n"), pictures: [] });
    });
  }
  return out;
}

/** "Stagelist." at the very end of a passage: the picture right under it, or
    without that nothing. */
const STAGE_LABEL = /^\W*(?:(?:the|our|legal|la|lista de)\s+)?(?:stage ?list|stages|escenarios|maps?|map pool)\W*$/;
function withStagePicture(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  const lines = section.text.split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const last = lines[lines.length - 1];
  if (lines.length < 2 || PICTURE_LINE.test(last) || !STAGE_LABEL.test(plainWords(last)) || section.pictures.length) return section;
  for (const column of rows.flatMap((row) => row.columns)) {
    const at = column.findIndex((widget) => widget.type === "md" && key(clean(widget.content).trim().split("\n").pop() ?? "") === key(last));
    const next = at >= 0 ? column[at + 1] : undefined;
    if (next?.type === "img") return { ...section, pictures: [{ url: next.url, caption: next.caption ?? null, link: next.link ?? null }] };
  }
  return { ...section, text: lines.slice(0, -1).join("\n").trim() };
}

/** Whether a line starts in the middle of a sentence. */
function goesOn(line: string): boolean {
  return /^[^\p{L}<>]*\p{Ll}/u.test(line.replace(/<[^<>]*>/g, "")) && !/^\s*#/.test(line);
}

/** A page written in tags, or quoted with ">", as the plain page it shows:
    the words are the organizer's, only the layout goes. "### - Battlefield" is
    an item of a list, not a title. */
function unquoted(content: string): string {
  return content.replace(/<\/?(?:blockquote|p)(?:\s[^<>]*)?>[ \t]*/gi, "").replace(/<\/?[a-z][^<>]{0,600}>/gi, (tag) => tag.replace(/\s*\n\s*/g, " ")).replace(/^[ \t]*(?:>[ \t]?)+/gm, "").replace(/^\s{0,3}#{1,6}[ \t]+(?=[-•·*][ \t]+\S)/gm, "").replace(/^\s*<h[1-6]>\s*(?=[-•·][ \t]*\S)(.*?)<\/h[1-6]>/gim, "$1");
}

/** The rules a page says in passing, when it gives them no place of their own:
    whole sentences that each say one, and nothing around them. */
function inPassing(rows: readonly AboutRulesRow[]): AboutRuleSection[] {
  const out: AboutRuleSection[] = [];
  const plain = (said: string, leans = false): boolean => {
    const words = plainWords(said);
    if (words.length < 12 || words.length > 320 || pointsAway(said) || NOT_PLAIN.test(said) || (!leans && LEANING.test(words) && !(/^\W*it (?:features|is|has|will be)\b/.test(words) && playEvidence(said) >= 2)) || PITCH.test(words) || offTopicPart(said) || SOCIAL_LINE.test(said) || CONTACT.test(words) || CLOCK.test(words) || HOUR.test(words) || DATED.test(words) || /[$€£¥]|[?？:：]\W*$|https?:|\]\(/.test(said) || /\b(?:prizes?|premios?|prix|cash|register|registration|inscri\w*|sign(?:ing)?[ -]?ups?|free|welcome|bienvenid\w*|bienvenue|willkommen|join|stream\w*|last (?:time|week|year)|i|we'?ve|excited|fun|events?|side|schedule)\b/.test(words)) return false;
    if (/^\W*(?:this (?:is|will|means)|dies|das|thus|also|anyway|so|sometimes|then|please note that this)\b|\bshow ?match|\b(?:reduce|avoid|prevent|due to)\b.{0,30}\bdq|\bohne dqs?\b|\bguarantee you\b|\bno excuses\b|\bwinner gets\b|^\W*bringing\b|\bas above\b|\bsame reason\b|\bfollowing \p{L}+\W*$|\bcounts? towards?\b|^\W*pr[eé]parez\b|^\W*we will then\b|\bmario kart\b|\bseeding\b|\bbesoin\b|\bor else\b|\bgets? me\b|\bearns?\b|\bsettled\b|\bcool\b|\brefund|\brembours|(?<!^\W*it )\bfeatures\b|\b(?:bottom|top) of (?:the )?page\b|\bneed for dq\b/u.test(words)) return false;
    // A title with nothing said ("Banned spirit abilities", "DQs und Nicht-Erscheinen").
    if (words.length < 45 && !/\d/.test(words) && !setsMatch(said) && !/\b(?:is|are|will|must|be|no|not|only|required|ist|sind|est|sont|es|son|sera|banned|prohibid\w*|interdit\w*|dq|elimination|locked(?: to .*)?)\W*$|\b(?:is|are|will|must|no|not|only|ist|est|sont|es|son|we|double|single)\b/.test(words)) return false;
    return saysOne(said) || setsMatch(said) || saysLate(said) || (PLAIN_RULE.test(words) && (playEvidence(said) >= 1 || /\bmust be (?:above|over|under) \d/.test(words)));
  };
  const told = new Set<string>();
  for (const row of rows) for (const widget of row.columns.flat()) {
    if (widget.type !== "md") continue;
    if (widget.title && (NEVER.test(plainWords(widget.title)) || OTHER_TITLE.test(plainWords(widget.title)))) continue;
    const said = clean(widget.content).split("\n").flatMap((line) => {
      const bare = line.replace(/^\s{0,3}#{1,6}\s*/, "").replace(/^\s*\d{1,2}\s?[.)]\s+/, "").trim();
      if (told.has(plainWords(bare))) return [];
      told.add(plainWords(bare));
      const kept: string[] = [];
      let before = false;
      for (const one of sentencesOf(bare)) { before = plain(one, before); if (before) kept.push(one); }
      return kept.length ? [kept.length === sentencesOf(bare).length ? bare : kept.map((one) => one.trim()).join(" ")] : [];
    });
    // Settings of a match, a line each, with no title over them.
    const settings = clean(widget.content).split("\n").filter((line, at, all) => all.findIndex((other) => plainWords(other) === plainWords(line)) === at).filter((line) => {
      const words = plainWords(line);
      return words && words.length <= 100 && !said.includes(line.trim()) && !NOT_PLAIN.test(line) && !offTopicPart(line) && !PITCH.test(words) && !/[$€£¥?？]|https?:|\b(?:am|pm)\b/.test(words) && (MATCH_SETTING.test(words) || /\b\d+ minutos de tolerancia\b/.test(words) || saysOne(line) || (PLAIN_RULE.test(words) && standsAlone(line)));
    });
    if (settings.filter((line) => MATCH_SETTING.test(plainWords(line))).length >= 4) said.push(...settings.map((line) => line.trim()));
    if (said.length) out.push({ kind: "rules", heading: "Rules", text: said.join("\n"), pictures: [] } as AboutRuleSection);
  }
  return out;
}

/** A title at the end whose own text was left out goes too, and a list of
    stages stays with the line that names it. */
function settled(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  const lines = section.text.split("\n");
  const from = rows.flatMap((row) => row.columns.flat()).flatMap((widget) => (widget.type === "md" ? [clean(widget.content).split("\n").filter((line) => line.trim())] : []));
  const after = (line: string): string[] => {
    for (const source of from) {
      const at = source.findIndex((other) => other.trim() === line.trim());
      if (at >= 0) return source.slice(at + 1);
    }
    return [];
  };
  const shown = new Set(lines.map((line) => line.trim()));
  const out: string[] = [];
  const SECOND = /^\W*(?:second(?:ly)?|then|next|segundo|deuxi[eè]mement|zweitens)\b\W*[,:]/;
  const FIRST = /^\W*(?:first(?:ly)?|primero|premi[eè]rement|erstens)\b\W*[,:]/;
  for (const line of lines) {
    if (FIRST.test(plainWords(line)) && !lines.some((other) => SECOND.test(plainWords(other))) && after(line).slice(0, 4).some((other) => SECOND.test(plainWords(other)))) continue;
    out.push(line);
    if (!/[:：][\s*_]*$/.test(line) || !plainWords(line)) continue;
    const next = after(line);
    if (!next.length || shown.has(next[0].trim())) continue;
    // A label over something that was left out.
    if (!/\b(?:stages?|starters?|counter ?picks?|escenarios|eligible|allowed|legal|banned)\W*[:：]\W*$/.test(plainWords(line))) {
      if (section.heading === "Rules" && plainWords(line).length <= 40 && ruleEvidence(line) === 0) out.pop();
      continue;
    }
    for (const one of next.slice(0, 15)) {
      if (shown.has(one.trim()) || one.trim().length > 30 || /[:：$€£]|^\s*#/.test(one) || offTopicPart(one)) break;
      out.push(one);
    }
  }
  while (out.length > 1) {
    const last = out[out.length - 1];
    if (!last.trim()) { out.pop(); continue; }
    const next = after(last)[0];
    if (/[:：][\s*_]*$/.test(last) && next && !shown.has(next.trim()) && plainWords(last).length <= 50 && ruleEvidence(last) === 0 && !section.pictures.length) { out.pop(); continue; }
    if (/^\s*(?:\*\*[^*]{2,25}\*\*|#{1,6}\s+\S.{1,25})\s*$/.test(last) && next && !shown.has(next.trim()) && !/\d/.test(last) && saysOne(last) === false && !/\b(?:no|not|is|are|legal|on|off|banned|allowed|only|must|all|sin|sans|nur)\b/.test(plainWords(last)) && !/^\s*(?:\*\*[^*]{2,25}\*\*|#{1,6}\s+\S.{1,25})\s*$/.test(out.slice(0, -1).filter((line) => line.trim()).pop() ?? "")) { out.pop(); continue; }
    break;
  }
  return { ...section, text: out.join("\n") };
}

const whole = (s: string): RegExp => new RegExp("(?<!\\p{L})(?:" + s + ")(?!\\p{L})", "iu");

const SET_LENGTH =
  "bo ?\\d\\p{L}*|best[- ]?(?:\\d )?(?:out )?of[- ]?(?:\\d|one|three|five|seven)\\p{L}*|best \\d (?:out )?(?:of )?\\d|\\d out of \\d|ft ?\\d|first[- ]to[- ]?(?:\\d|one|two|three|five)|(?:al |au |ao |a )?(?:mejor(?:es)?|melhor(?:es)?|meilleure?s?|meglio) (?:de|des|di|del|dei|delle)(?: las| les)? ?(?:\\d|tres|cinco|trois|cinq|tre|cinque|três)|md ?\\d";
/** What a rule says, in full, when it is the only line on the page and no title
    vouches for it: how long a set is, who may play, what is banned, what gets
    somebody disqualified. A line that only holds the word of a rule is not one. */
const LONE_RULE: readonly (readonly RegExp[])[] = [
  [whole(SET_LENGTH), whole("sets?|match\\p{L}*|games?|rounds?|series|bracket\\p{L}*|pools?|poules?|final\\p{L}*|semi\\p{L}*|top ?\\d+|all|todo|todas?|todos|toutes?|tous|tout|alles?|tutt[ie]|until|hasta|jusqu\\p{L}*|format\\p{L}*|singles|doubles|dobles|dubs|full|partid\\p{L}*|partit\\p{L}*|combat\\p{L}*|enfrent\\p{L}*|winners?|losers?|ties|spiele\\p{L}*|runden|tournament|tourney|turnier|torneo|everything|warmup|throughout|et|and|stocks?|crew|[1-6] ?v ?[1-6]|rondas?|jeder|gespielt")],
  [whole("\\d ?[- ]?(?:stocks?|stk|vidas|vies|vite|leben)|stocks?\\W{1,3}\\d")],
  [whole("(?:single|double|doble|dupla|simple|doppia|singola|triple)[- ]?(?:[eé]limin\\p{L}*|elim|elims)|eliminatoria|round[- ]?robin\\p{L}*|swiss|suizo|suisse")],
  [whole("ban|bans|banned|banning|ban+ea\\p{L}*|banne[sr]?|bannie?s?|bannir|bannit|gebannt|banid[ao]s?|bannat[oi]|legal(?:es)?|l[eé]g(?:al|aux|ales?)")],
  [whole("(?:not|no|only|are|is|be|nicht|pas|est|sont|ist|son|es|strictly|strictement|est[aá]n?|s[oó]lo|will|no longer|sind) (?:\\p{L}+ )?(?:allowed|permitted|tolerated|accepted|acceptable|eligible|prohibited|forbidden|prohibid[ao]s?|proibid[ao]s?|interdite?s?|verboten|erlaubt|gestattet|autoris[eé]e?s?|permitid[ao]s?|consentit[oi]|vietat[oi]|required|restricted|obligat\\p{L}*|mandatory)|prohibido|est interdit|interdiction|no se (?:permite\\p{L}?|admite\\p{L}?|puede\\p{L}?)|no .{2,50} allowed|must|have to|need to|required|requis|obligatoi?r\\p{L}*|obligator\\p{L}*|deber[aá]n?|debes?|deben|doivent|devez|muss|m[uü]ssen|you (?:can ?not|may not)|do not|don['’]?t|untersagt|zero tolerance|strictly|erlaubt|diskvalificera|interdites?|not be given a refund|low tier only")],
  [whole("region\\p{L}*[- ]?lock\\p{L}*|regi[oó]n[- ]?lock\\p{L}*|(?:players?|residents?|area|region|eu|na|us|uk|usa|canada|america|ireland|europe|students?) only|only (?:available |open )?(?:for|to|players|residents|people)|open to|restricted to|limited to|limitado a|residentes?|residents of|exclusiv\\p{L}*")],
  [whole("dq\\p{L}*|d\\.q|d[ei]s[ck]?[- ]?[qk][uv]alif\\p{L}*|descal\\p{L}*|desclass\\p{L}*|squalif\\p{L}*|game loss|avant d[eé]faite|blacklist\\p{L}*|asked to leave|forfeit\\p{L}*|removed from|eliminad[oa]|sanction\\p{L}*"), whole("late|early|lates?|minut\\p{L}*|mins?|timers?|check\\p{L}*|\\p{L}*check\\p{L}*|pa(?:y|id|go|gado|yment)\\p{L}*|leave|show\\p{L}*|ready|absen\\p{L}*|anwesend|present\\p{L}*|pr[eé]sent\\p{L}*|retard\\p{L}*|tard\\p{L}*|toler\\p{L}*|lag\\p{L}*|connection\\p{L}*|conexi\\p{L}*|verbindung\\p{L}*|if|si|wenn|wer|who|any(?:one|body)?|will|ser[aá]n?|discord|will be|using|usar|using|rejoindre|m[aá]s|unsport\\p{L}*|toxic\\p{L}*|cheat\\p{L}*|instant\\p{L}*|disrespect\\p{L}*|failure|en caso|peut|subject|when|automatic\\p{L}*|you|potrebbe|puede|pausa|n[oa]t|higiene")],
  [whole("(?:ages?|aged) \\d\\d?|1[0-9] ?\\+|\\d\\d (?:or|and) (?:over|older|up|above)|(?:under|over) (?:the age of )?\\d\\d|years? (?:old|of age)|\\d\\d (?:years?|ans|a[ñn]os|jahre\\p{L}*|anni)|\\d\\d ?\\+ (?:only|event|due)|age restriction|minors?|mineurs?|menores|accompanied")],
  [whole("bring your own|byoc|byo|bring (?:a|an|the|their|his|its)? ?\\p{L}* ?(?:controllers?|adapt\\p{L}*)|(?:apporte[rz]?|ramene[rz]|am[eè]ne[rz]|traer|traigan?|traiga|trae|portare|mitbringen|mitzubringen|provide)|controllers?|manettes?|lan|ethernet|wired|wi-?fi|cable|c[aâ]ble|lag ?tests?|ping")],
  [whole("(?:using|use|uses|used|usando|usar\\p{L}*|follow\\p{L}*|under|based on|utili[sz]\\p{L}*|same|standard|per|by|is|are|in|on|find|the) (?:.{0,60} )?(?:rule ?-?sets?|rules?|r[eè]gle\\p{L}*|reglas?|reglamento|regelwerk|regeln|regolamento|regras|stage ?-?list)|(?:rule ?-?set|rules?|stage ?-?list|r[eè]glement|reglamento|regelwerk|stages?)\\s*(?::|here|below|\\]|$)")],
  [whole("starters?|counter ?-?picks?|hazards?|items?|objets?|objetos|wobbling|dsr|mdsr|frozen|lgl|ledge ?grabs?\\p{L}*|stage striking|espíritus|spirits|maps?"), whole("starters?|counter ?-?picks?|no|off|on|sin|aus|banned|legal|limit|is|of|in|pick|bans?|bannit|stadium|\\d")],
  [whole("late|retard|tarde?|sp[aä]t|check[- ]?in|checked in|rechtzeitig"), whole("\\d+ ?(?:min\\p{L}*|')|dq\\p{L}*|must|before|will")],
  [whole("(?:entrant|player|participant|team|attendee) ?(?:cap|limit|maximum)|cap(?:ped)? (?:of|at|is)|max(?:imum)?\\.? (?:of )?\\d+|\\d+ (?:players?|entrants?|teams?|participants?|jugadores|joueurs) (?:cap|limit|max\\p{L}*)")],
  [whole("outside (?:food|drinks?)|alcohol\\p{L}*|smok\\p{L}*|vap(?:e|es|ing)|drugs?|weapons?|masks?|masques?|mascarillas?|tapabocas|cubrebocas|vaccin\\p{L}*|vacun\\p{L}*|pass sanitaire|harass\\p{L}*|discriminat\\p{L}*|respect\\p{L}*|respet\\p{L}*|respekt\\p{L}*|toxic\\p{L}*|t[oó]xic\\p{L}*|hygiene|deodorant|cheat\\p{L}*|smurf\\p{L}*")],
  [/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff]/]];
/** Points at something that is not there, sells the event, or is a row of the
    day's plan ("Top 8 (BO5): 16h"). */
const NOT_LONE = /^\W*violators\b|\btravel arrangements\b|^\W*featuring\b|\band more\W*$|^\W*(?:failure|failing) to comply\b(?! with\b)|\bprueba que eres\b|\bdemuestra que\b|\bprove (?:that )?you\b|\bhope to see\b|\bcome (?:and )?(?:show|prove|join|compete)\b|[:：–-]\W*\d{1,2} ?h(?:\d\d)?\W*$|^\W*(?:prohibited|forbidden|banned) items\b.{0,20}$|\b(?:are|re) not wearing (?:one|it)\b(?<!\bmasks?\b.*)/;
/** "Genesis ruleset.", "Steve allowed in both singles and doubles". */
const NAMED_RULES = /^\W*[\p{L}\d' ]{2,40} (?:rule ?-?set|rules and stage ?list|stage ?list and rules)(?: in effect)?\W*$|\bdsr\b|^\W*[\p{L}. ]{2,25} (?:is )?allowed\b|^\W*(?:loser|winner)(?: of round)? (?:picks?|bans?)\b/u;
const HELD = whole("si terr[aà]|will be held|will take place|takes place|se (?:celebrar[aá]|llevar[aá] a cabo)|aura lieu|se d[eé]roulera|findet .{0,60}statt|vai acontecer|acontecer[aá]");
function loneRule(line: string): boolean {
  if (PICTURE_LINE.test(line) || /https?:|\]\(/.test(line)) return true;
  const words = plainWords(line);
  // "The second monthly will be held in Bari, with brackets of ...".
  if (HELD.test(words) && !whole(SET_LENGTH).test(words)) return false;
  return !NOT_LONE.test(words) && (setsMatch(line) || NAMED_RULES.test(words) || namesStages(words) >= 3 || LONE_RULE.some((all) => all.every((pattern) => pattern.test(words))));
}
/** Whether the organizer wrote a title for the rules anywhere on the page. */
const RULES_ALONE = /^\W*(?:(?:the|our|general|tournament|official|event|basic|house|les|las|die|le|il|as) )*(?:rules?(?: ?-?sets?)?|rules (?:and|&) regulations|reglas(?: generales)?|reglamento|r[eè]gles|r[eè]glement|regeln|regelwerk|regole|regolamento|normas|normativa|regras|regulamento|ルール|大会ルール)\W*$/;
function titlesRules(rows: readonly AboutRulesRow[]): boolean {
  return rows.some((row) => RULES_ALONE.test(plainWords(row.title ?? "")) || row.columns.flat().some((widget) => RULES_ALONE.test(plainWords(widget.title ?? "")) || (widget.type === "md" && clean(widget.content).split("\n").some((line) => !/https?:/.test(line) && RULES_ALONE.test(plainWords(line))))));
}
/** "From now on you may be asked to leave if you are not wearing one": the
    sentence before it says what. */
const LEANS_BACK = /\b(?:wearing|bringing|having|have|got) (?:one|it|them)\W*$|^\W*from now on\b/;
function withBefore(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  if (section.heading !== "Rules") return section;
  const lines = section.text.split("\n");
  const at = lines.findIndex((line) => plainWords(line));
  if (at < 0 || !LEANS_BACK.test(plainWords(lines[at]))) return section;
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    for (const source of clean(widget.content).split("\n")) {
      const start = source.indexOf(lines[at].trim());
      if (start <= 0) continue;
      const before = sentencesOf(source.slice(0, start)).filter((one) => plainWords(one)).pop();
      if (before && standsAlone(before) && !offTopicPart(before)) { lines[at] = before.trim() + " " + lines[at].trim(); return { ...section, text: lines.join("\n") }; }
    }
  }
  return section;
}
/** Under a line that says "Rules", all of it is shown, as written: no line
    between the title and the last rule is left out. */
const SAYS_RULES = whole("rules?|rule ?-?sets?|r[eè]gles?|r[eè]glement|reglas?|reglamento|normas?|normativa|regeln|regelwerk|regole|regolamento|regras|regulamento|ルール");
const HERE_ARE = /(?:^|[.!?]\s*)(?:so )?(?:here are|these are|aqu[ií] est[aá]n|estas son|voici|hier sind|ecco) (?:(?:the|our|las|les|die|le|unsere|nos|nuestras) )?(?:rules|reglas|normas|r[eè]gles|regeln|regole)\W*$/;
function filled(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  const own = section.text.split("\n").filter((line) => key(line).length > 1);
  if (!own.length) return section;
  const levelOf = (line: string) => /^\s{0,3}(#{1,6})\s*\S/.exec(line)?.[1].length ?? 7;
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    const source = clean(widget.content).split("\n");
    const lead = own.length <= 3 ? source.findIndex((line) => HERE_ARE.test(plainWords(line)) && own.some((one) => line.includes(one.trim()))) : -1;
    if (lead >= 0) {
      const list: string[] = [];
      for (const line of source.slice(lead + 1)) {
        if (!plainWords(line)) continue;
        if (levelOf(line) < 7 || offTopicPart(line) || !(LIST_ITEM.test(line) || setsMatch(line) || saysOne(line) || /^[^:：]{2,20}[:：]\s*\S/.test(line))) break;
        list.push(line);
      }
      if (list.length > own.length - 1) return { ...section, text: [own[0], ...list].join("\n") };
    }
    if (!SAYS_RULES.test(plainWords(section.heading)) && !/ルール|\b(?:lag|connection|connectivity|conduct|eligibility|dq policy|settings)\b/.test(plainWords(section.heading))) continue;
    const from = source.findIndex((line) => key(line) === key(section.heading));
    // A box titled "Connection" starts at its first line.
    if (from < 0 && (!widget.title || key(widget.title) !== key(section.heading) || SAYS_RULES.test(plainWords(section.heading)))) continue;
    let last = from;
    let all = true;
    for (const line of own) {
      const at = source.findIndex((other, index) => index > last && key(other) === key(line));
      if (at < 0) { all = false; break; }
      last = at;
    }
    if (!all) continue;
    const level = from < 0 ? 0 : levelOf(source[from]);
    if (source.slice(from + 1, last + 1).some((line) => level < 7 && levelOf(line) <= level && !own.some((one) => key(one) === key(line)) && !/\bmin(?:ut\p{L}*|s)?\b/u.test(plainWords(line)) && (offTopicPart(line) || topicOf(line, "") === "other"))) continue;
    // A line drawn under the first words, with the rules after it.
    if (own.length <= 2 && !section.pictures.length) {
      const next = source.findIndex((line, index) => index > last && line.trim() !== "");
      if (next > 0 && /^\s*[-_=—*]{4,}\s*$/.test(source[next])) {
        let end = next;
        while (end + 1 < source.length && levelOf(source[end + 1]) === 7 && !/^\s*[-_=—*]{4,}\s*$/.test(source[end + 1]) && (!plainWords(source[end + 1]) || !offTopicPart(source[end + 1]))) end += 1;
        const more = source.slice(next + 1, end + 1).filter((line) => plainWords(line));
        if (more.length >= 2 && more.filter((line) => saysOne(line) || playEvidence(line) + ruleEvidence(line) > 0).length * 2 >= more.length) last = end;
      }
    }
    const text = source.slice(from + 1, last + 1);
    if (text.filter((line) => key(line).length > 1).length <= own.length) continue;
    return { ...section, text: text.join("\n").trim() };
  }
  return section;
}
/** Untitled text leaves out no part of a list it needs: the rest of "these
    rules", and the twin of a line ("winners who are late", "losers who are
    late"). One name out of a list of names is no rule. */
function listed(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  let lines = section.text.split("\n");
  const bag = (line: string) => new Set(plainWords(line).split(/[^\p{L}\d]+/u).filter((word) => word.length > 1));
  const twins = (one: string, other: string) => {
    const [a, b] = [bag(one), bag(other)];
    return a.size >= 8 && b.size >= 8 && [...a].filter((word) => b.has(word)).length * 10 >= Math.max(a.size, b.size) * 7;
  };
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    const source = clean(widget.content).split("\n").filter((line) => line.trim());
    const at = (line: string) => source.findIndex((other) => key(other) === key(line) && key(line).length > 1);
    const shown = new Set(lines.map(at).filter((index) => index >= 0));
    if (!shown.size) continue;
    for (const index of [...shown]) {
      if (THESE_RULES.test(plainWords(source[index])) && !LIST_ITEM.test(source[index])) {
        const above: number[] = [];
        for (let up = index - 1; up >= 0 && /^\s*(?:[-•●*]|\d+[.)-])\s*\S/.test(source[up]); up -= 1) above.push(up);
        if (above.length >= 2 && above.some((up) => shown.has(up)) && above.filter((up) => offTopicPart(source[up])).length * 2 < above.length) above.forEach((up) => shown.add(up));
      }
      if (LIST_ITEM.test(source[index])) for (const next of [index - 1, index + 1]) if (source[next] && LIST_ITEM.test(source[next]) && (twins(source[index], source[next]) || /^\W*rule ?set (?:de|of|from|do|du) [\p{L}\d ]{2,30}\W*$/u.test(plainWords(source[next])))) shown.add(next);
    }
    // "Best of 3 until Top 8" under "SSBU Singles" and another under "Items Bracket".
    const item = (index: number) => LIST_ITEM.test(source[index] ?? "");
    const headOf = (index: number) => { let up = index; while (up >= 0 && item(up)) up -= 1; return up; };
    if ([...shown].every(item)) {
      const said = new Set([...shown].map((index) => key(source[index])));
      const under = source.map((line, index) => index).filter((index) => item(index) && said.has(key(source[index])));
      const heads = new Set(under.map(headOf));
      if (heads.size >= 2 && [...heads].every((head) => head >= 0 && plainWords(source[head]).length <= 40 && !/[.!?]\W*$/.test(source[head]) && !setsMatch(source[head]))) {
        lines = [...new Set([...under, ...heads])].sort((a, b) => a - b).map((index) => source[index]);
        continue;
      }
    }
    const only = [...shown];
    if (only.length === 1 && lines.filter((line) => plainWords(line)).length === 1 && LIST_ITEM.test(source[only[0]]) && plainWords(source[only[0]].replace(/\([^)]*\)/g, " ")).trim().split(/\s+/).length <= 3 && !/\d|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(source[only[0]])) {
      const names: string[] = [];
      for (const way of [-1, 1]) for (let next = only[0] + way; source[next] && LIST_ITEM.test(source[next]); next += way) names.push(source[next]);
      if (names.length >= 5 && names.filter((name) => plainWords(name).split(" ").length <= 4 && !setsMatch(name) && playEvidence(name) + ruleEvidence(name) === 0).length * 10 >= names.length * 9) return { ...section, text: "" };
    }
    if (shown.size > lines.filter((line) => at(line) >= 0).length && lines.every((line) => !plainWords(line) || at(line) >= 0)) lines = [...shown].sort((a, b) => a - b).map((index) => source[index]);
  }
  return { ...section, text: lines.join("\n") };
}
/** A sentence about "the winner" or "this technique" needs the one before it. */
const GOES_BACK = /^\W*(?:(?:the|le|el|il|der|o) (?:winner|loser|gagnant|perdant|ganador|perdedor|vincitore|perdente|gewinner|verlierer|vencedor)|das bedeutet|(?:that|this|which) means|cela (?:signifie|veut dire)|es(?:o|to) significa|then|puis|ensuite|luego|despu[eé]s|dann|danach|poi|depois)\b/;
/** "Here are the requirements to enter:" */
const LEADS_LIST = /\b(?:requirements?|criteria|conditions?|requisitos|condiciones|crit[eè]res|voraussetzungen|requisiti)\b/;
/** "Voici les persos autorisés, les autres sont bannis" */
const NAMES_FOLLOW = whole("(?:voici|here are|these are|estos son|das sind|ecco|the following|les suivants|los siguientes).{0,60}(?:autoris[eé]s?|allowed|legal|banned|bann?is|permitid[oa]s|bane?ad[oa]s|prohibid[oa]s|erlaubt|verboten|vietat[ie])");
const headingLevel = (line: string) => /^\s{0,3}(#{1,6})\s*\S/.exec(line)?.[1].length ?? 7;
/** Nothing is shown half: a paragraph keeps the sentences between the ones that
    are shown, a line that announces a list has the list, a heading has what
    stands under it, and a box title that is a rule itself stands above it. */
function completed(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  let lines = section.text.split("\n");
  const has = (line: string) => lines.some((one) => key(one) === key(line));
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    const source = clean(widget.content).split("\n").filter((line) => plainWords(line));
    const at = (line: string) => (key(line).length > 1 ? source.findIndex((other) => key(other) === key(line)) : -1);
    const out: string[] = [];
    let touched = false;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      let from = at(line);
      if (from < 0 && section.heading === "Rules" && key(line).length >= 12) {
        const start = source.findIndex((other) => other.includes(line.trim()));
        if (start >= 0) {
          from = start;
          const pieces = sentencesOf(source[start]);
          const mine = pieces.map((piece) => key(piece).length > 1 && key(line).includes(key(piece)));
          const first = mine.indexOf(true);
          const others = first > 0 && /^\W*(?:all|any|every) (?:the )?others?\b|^\W*(?:tous|toutes) les autres\b|^\W*(?:todos|todas) (?:los|las) dem[aá]s\b|^\W*alle anderen\b/.test(plainWords(pieces[first]));
          const names = first >= 0 && mine.lastIndexOf(true) + 1 < pieces.length && /\b(?:play\w*|us(?:e|ing)|gespielt|spielen|jou\w+|jug\w+)\b.{0,30}\brule ?-?set\b/.test(plainWords(pieces[mine.lastIndexOf(true) + 1]));
          if (others || names) {
            const to = mine.lastIndexOf(true) + (names ? 2 : 1);
            const lead = others && /[?？:：]\W*$/.test(source[start - 1] ?? "") ? sentencesOf(source[start - 1]).at(-1) ?? "" : "";
            out.push([lead, ...pieces.slice(others ? 0 : first, to)].filter(Boolean).join(" ").replace(/\s+/g, " ").trim());
            touched = true;
            continue;
          }
          if (first > 0 && GOES_BACK.test(plainWords(pieces[first])) && !offTopicPart(pieces[first - 1]) && (vouched(pieces[first - 1]) || /\bstages?\b/.test(plainWords(pieces[first - 1])))) {
            out.push(pieces.slice(first - 1, mine.lastIndexOf(true) + 1).join(" ").replace(/\s+/g, " ").trim());
            touched = true;
            continue;
          }
        }
      }
      if (from < 0) { out.push(line); continue; }
      const next = lines.slice(index + 1).find((other) => plainWords(other));
      const level = headingLevel(line);
      if (level < 7 && !setsMatch(line) && !saysOne(line) && plainWords(line).length <= 60) {
        const nextLevel = next === undefined ? 0 : headingLevel(next);
        if (next === undefined || (nextLevel < 7 && nextLevel <= level)) {
          const under: string[] = [];
          for (const other of source.slice(from + 1)) { if (headingLevel(other) < 7) break; under.push(other); }
          const rules = under.filter((other) => !offTopicPart(other));
          if (rules.some((other) => saysOne(other) || playEvidence(other) + ruleEvidence(other) > 0) && under.filter(has).length * 2 < under.length) {
            out.push(line);
            out.push(...rules);
            touched = true;
            continue;
          }
        }
      }
      if (section.heading === "Rules" && /\b(?:the|these|this) (?:above|aforementioned) (?:criteria|requirements|conditions|rules)\b|\b(?:criteria|requirements|conditions) (?:above|listed above)\b/.test(plainWords(line))) {
        const form = (one: string) => /^\s*(#{1,6}\s*)?(?:[-•●*]|\d+[.)])?/.exec(one)?.[0].replace(/\s|\d/g, "") ?? "";
        const above: string[] = [];
        for (let up = from - 1; up >= 0 && form(source[up]) !== "" && form(source[up]) === form(line) && !has(source[up]); up -= 1) above.unshift(source[up]);
        if (above.length && above.length <= 12) { out.push(...above); touched = true; }
      }
      out.push(line);
      if (section.heading === "Rules" && !LIST_ITEM.test(line) && (LEADS_LIST.test(plainWords(sentencesOf(line)[0] ?? "")) || NAMES_FOLLOW.test(plainWords(line))) && source[from + 1] && LIST_ITEM.test(source[from + 1]) && !has(source[from + 1])) {
        const list: string[] = [];
        for (const other of source.slice(from + 1)) { if (!LIST_ITEM.test(other)) break; list.push(other); }
        if (list.length >= 2 && list.length <= (NAMES_FOLLOW.test(plainWords(line)) ? 90 : 15) && !list.some(has)) { out.push(...list); touched = true; }
      }
    }
    if (touched) lines = out;
    // An answer has its question, and a question its answer.
    const asks = (line: string | undefined) => /^\W*q\s?[:.]\s*\S/.test(plainWords(line ?? ""));
    const answers = (line: string | undefined) => /^\W*a\s?[:.]\s*\S/.test(plainWords(line ?? ""));
    if (lines.some((line) => asks(line) || answers(line)) && lines.every((line) => !plainWords(line) || at(line) >= 0)) {
      const taken = new Set(lines.filter((line) => plainWords(line)).map(at));
      for (const index of [...taken]) {
        if (answers(source[index]) && asks(source[index - 1])) taken.add(index - 1);
        if (asks(source[index]) && answers(source[index + 1])) taken.add(index + 1);
      }
      lines = [...taken].sort((a, b) => a - b).map((index) => source[index]);
    }
    const title = widget.title;
    if (section.heading === "Rules" && title && key(title) !== key(section.heading) && lines.some((line) => at(line) >= 0) && !has(title) && plainWords(title).length <= 80 && /\b(?:no se permite|prohibid[oa]s?|not allowed|(?:is|are) banned|interdit[es]*|verboten|no est[aá]n? permitid[oa]s?)\b/.test(plainWords(title))) lines = [title, ...lines];
  }
  return { ...section, text: lines.join("\n") };
}
/** "![Battlefield][Battle]" with "[Battle]: https://..." at the foot of the page. */
function withReferences(content: string): string {
  const urls = new Map([...content.matchAll(/^[ \t]{0,3}\[([^\]\n]+)\]:[ \t]*<?(https?:\/\/[^\s>]+)>?.*$/gm)].map((one) => [one[1].toLowerCase(), one[2]] as const));
  if (!urls.size) return content;
  return content
    .replace(/^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*<?https?:\/\/.*$/gm, "")
    .replace(/(!?\[([^\]\n]*)\])\[([^\]\n]*)\]/g, (all, words: string, label: string, name: string) => (urls.has((name || label).toLowerCase()) ? `${words}(${urls.get((name || label).toLowerCase())})` : all));
}
/** A section the organizer titled as rules is copied as it stands: all of a box
    with that title, all of a heading as far as its last rule. */
function copied(rows: readonly AboutRulesRow[], section: AboutRuleSection): AboutRuleSection {
  const listing = /\b(?:banned|legal|allowed|available|permitted|prohibited|permitid[oa]s|prohibid[oa]s|autoris[eé]e?s|interdits|erlaubte?|verbotene?)\b/.test(plainWords(section.heading));
  if (!(SAYS_RULES.test(plainWords(section.heading)) || listing) || POINTER_TITLE.test(plainWords(section.heading))) return section;
  const own = section.text.split("\n").map(key).filter((line) => line.length > 1);
  if (!own.length) return section;
  for (const row of rows) for (const widget of row.columns.flat()) {
    if (widget.type !== "md") continue;
    const content = clean(widget.content);
    const { lines, blocks } = blocksOf(content);
    const keys = lines.map(key);
    if (own.filter((line) => keys.includes(line)).length * 10 < own.length * 7) continue;
    if (widget.title && key(widget.title) === key(section.heading)) return { ...section, text: content.trim() };
    const first = blocks.findIndex((block) => block.at !== null && key(block.title as string) === key(section.heading));
    if (first < 0 || listing) continue;
    const head = blocks[first];
    const from = head.at as number;
    // Under a mere "Rules:" the last rule is where it ends.
    if (head.level === 8) continue;
    let end = blocks.findIndex((block, at) => at > first && !block.over.includes(first));
    if (end < 0) end = blocks.length;
    let last = -1;
    for (const block of blocks.slice(first, end)) for (const paragraph of block.paragraphs) if (paragraph.some((index) => own.includes(keys[index]))) last = head.level <= 6 ? Math.max(...block.paragraphs.flat()) : Math.max(...paragraph);
    if (last < 0 || own.some((line) => { const at = keys.findIndex((other, index) => index > from && (other === line || (line.length >= 12 && other.includes(line)))); return at < 0 || at > last; })) continue;
    return { ...section, text: lines.slice(from + 1, last + 1).join("\n").trim() };
  }
  return section;
}
/** The word for rules in a title, also as part of a longer one ("Huisregels", "大会ルール"). */
const TITLED_RULES = /rules?\b|rule ?-?sets?|r[eè]gle(?!r)|r[eè]glement|regla|regel|regol[ae]|regras|regul(?:amin|amento)|\bnorm(?:as?|ativa)\b|\bnormes\b|ルール|规则|規則|правил|sä[äa]nnöt|\bregler\b|κανον/iu;
/** A Japanese sentence that mentions rules is not a title. */
const A_SENTENCE = /(?:[にはをがで]|ください|下さい|です|ます)[。！!]?\s*$/u;
/** Whether the organizer titled this passage as rules themselves: it stands in a
    box, or under a heading or a label, whose own words say rules. */
function underRulesTitle(rows: readonly AboutRulesRow[], section: AboutRuleSection): boolean {
  const says = (title: string) => TITLED_RULES.test(plainWords(title).replace(/\bregular\w*/g, " ")) && !POINTER_TITLE.test(plainWords(title)) && !/[?？]\W*$/.test(plainWords(title)) && !A_SENTENCE.test(plainWords(title));
  if (!says(section.heading)) return false;
  // "Melee: Rules" is the game and the title.
  const names = [key(section.heading), key(section.heading.replace(/^[^:：]{2,40}[:：]\s*/, ""))].filter((name) => name.length > 1);
  const own = section.text.split("\n").map(key).filter((line) => line.length > 1);
  if (!own.length) return false;
  // A "ruleset" that is only a price list.
  if (section.text.split("\n").filter((line) => key(line).length > 1).every((line) => /[$€£¥]\s?\d|\d\s?[$€£¥]/.test(line))) return false;
  const inside = (keys: readonly string[]) => own.filter((line) => keys.some((other) => other === line || (line.length >= 6 && other.includes(line)))).length * 10 >= own.length * 9;
  for (const row of rows) {
    const boxes = row.columns.flat().flatMap((widget) => (widget.type === "md" ? [{ title: widget.title, lines: clean(widget.content).split("\n") }] : []));
    const titled = (title: string | null | undefined) => !!title && says(title) && names.includes(key(title));
    if (titled(row.title) && inside(boxes.flatMap((box) => box.lines.map(key)))) return true;
    for (const box of boxes) {
      const keys = box.lines.map(key);
      if (!inside(keys)) continue;
      if (titled(box.title)) return true;
      for (let at = 0; at < keys.length; at += 1) {
        const name = names.find((one) => keys[at] === one || (keys[at].startsWith(one) && /^\W*[^:：]{2,60}[:：]/.test(plainWords(box.lines[at])) && key(plainWords(box.lines[at]).split(/[:：]/)[0]) === one));
        if (!name || !says(keys[at] === name ? box.lines[at] : box.lines[at].split(/[:：]/)[0])) continue;
        // A link to the ruleset on top of a box about something else ("FAQ").
        if (box.title && !says(box.title) && /^\W*(?:<[^>]*>\W*)*\[[^\]]+\]\([^)]*\)\W*$/.test(box.lines[at])) continue;
        // The passage starts right under its title, or on the same line.
        const next = keys.map((line, index) => ({ line, index })).filter(({ line, index }) => index > at && line.length > 1).slice(0, 3);
        const starts = (line: string) => line === own[0] || (own[0].length >= 6 && line.includes(own[0]));
        if ((next.some(({ line }) => starts(line)) || (keys[at] !== name && starts(keys[at]))) && inside(keys.slice(at))) return true;
      }
    }
  }
  return false;
}
/** Marks the sections the organizer titled as rules, and the ones right below
    such a section in the same box: the stage list under the settings is part of
    the same rules, and the settings alone would mislead. */
function withTitled(rows: readonly AboutRulesRow[], sections: readonly AboutRuleSection[]): AboutRuleSection[] {
  // A line shown inside one section is not shown again as its own.
  const texts = sections.map((section) => key(section.text));
  const single = sections.filter((section, index) => !texts.some((text, other) => other !== index && texts[index].length > 22 && text.length > texts[index].length && text.includes(texts[index])));
  const marked = single.map((section) => ({ ...section, titled: underRulesTitle(rows, section) }));
  if (!marked.some((section) => section.titled) || marked.every((section) => section.titled)) return marked;
  const boxes = rows.flatMap((row) => row.columns.flat()).flatMap((widget) => (widget.type === "md" ? [clean(widget.content).split("\n").map(key)] : []));
  const place = (section: AboutRuleSection): { box: number; from: number; to: number } | null => {
    const own = section.text.split("\n").map(key).filter((line) => line.length > 1);
    if (!own.length) return null;
    for (const [box, keys] of boxes.entries()) {
      const from = keys.findIndex((line, index) => line.includes(own[0]) && own.slice(1).every((other) => keys.some((held, at) => at >= index && held.includes(other))));
      if (from >= 0) return { box, from, to: Math.max(from, ...own.map((line) => keys.findIndex((held, at) => at >= from && held.includes(line)))) };
    }
    return null;
  };
  const places = marked.map(place);
  return marked.map((section, index) => {
    const at = places[index];
    if (section.titled || !at) return section;
    return { ...section, titled: marked.some((other, one) => other.titled && places[one]?.box === at.box && places[one].from <= at.from) };
  });
}
/** What was copied whole is not shown a second time in parts. */
function oneCopy(sections: readonly AboutRuleSection[]): AboutRuleSection[] {
  const keys = sections.map((section) => section.text.split("\n").map(key).filter((line) => line.length > 1));
  return sections.filter((section, at) => section.pictures.length > 0 || !keys[at].length || !sections.some((other, index) => index !== at && SAYS_RULES.test(plainWords(other.heading)) && keys[index].length > keys[at].length && keys[index].includes(key(section.heading)) && keys[at].every((line) => keys[index].includes(line))));
}
/** Who has how many points: "- Kaz - 175", five or more in a row. */
function withoutPoints(section: AboutRuleSection): AboutRuleSection {
  const lines = section.text.split("\n");
  const score = (line: string) => /^\s*(?:[-•*]|\d+[.)])\s*[^\d\s:][^:]{0,30}?\s*[-–—]\s*\d+(?:\s*(?:pts?|points?))?\s*$/i.test(line);
  const drop = new Set<number>();
  for (let at = 0; at < lines.length; at += 1) {
    let end = at;
    while (end < lines.length && score(lines[end])) end += 1;
    if (end - at >= 5) {
      for (let index = at; index < end; index += 1) drop.add(index);
      let up = at - 1;
      while (up >= 0 && !plainWords(lines[up])) up -= 1;
      if (up >= 0 && /^\W*(?:points?|standings?|rankings?|leaderboard|puntos|clasificaci[oó]n|classement|rangliste)\W*$/.test(plainWords(lines[up]))) drop.add(up);
    }
    at = Math.max(at, end - 1);
  }
  return drop.size ? { ...section, text: lines.filter((_, at) => !drop.has(at)).join("\n").trim() } : section;
}
/** Sentences that can only be a rule, wherever they stand. Read when nothing
    else on the page was. */
const SURE: readonly RegExp[] = [
  // "Top 8 is Bo5", "Pools B03, top 8 B05", "todas las rondas son al mejor de 5".
  /\b(?:top ?\d+|pools?|poules?|finals?|all|full|every(?:thing)?|entire|sets?|rounds?|todo|todas?|todos|tous|tout|toutes)\b.{0,60}(?:\bb[o0] ?0?[357]\b|\bbest of (?:[357]|three|five|seven)\b|\bmejor de (?:[357]|tres|cinco)\b|\bbest [23]\/[35]\b)|\bbest [23] (?:out )?of [35] (?:games|matches|sets)\b|\bwill be (?:a )?best (?:of [357]|[23]\/[35])\b/,
  // Out of the tournament, and what for.
  /\b(?:late|not present|absent|no[- ]shows?|check[- ]?in|connection|lag\w*|toxic\w*|cheat\w*|smurf\w*|alternate accounts?|minutos?|minutes?|presentes?|connexion|retard|tarde|toxique|injurieux|comportement)\b.{0,140}(?:\bdq|\bdisqualif|\bdescalific|\bdésqualif|\bincur a ban|\bsanctionn)/,
  /\bdisqualifier (?:toute personne|les joueurs|tout joueur)\b|\b(?:right to|we will|will) (?:dq|disqualify|remove) (?:any(?:one|body)?|players?|you)\b|\b(?:derecho a|podr[aá]n?) descalificar\b/,
  /\b(?:entrants?|players?|attendees|participants?|competitors) must be (?:aged? )?(?:at least )?\d\d\b/,
  /^\W*(?:the )?(?:delay|latency)[- ]mods? (?:is|are) (?:not )?(?:allowed|banned|legal|illegal|permitted|prohibited)\b/,
  /\b(?:is|are) (?:na|eu|us|uk|oce) only\b/,
  /\b(?:un)?frozen (?:pokemon )?stadium\b.{0,20}\b(?:fd|final destination|starter|counter ?-?pick)\b/,
  /飲食は禁止|(?:使用|持ち込み|喫煙)は?禁止/,
  /\bdarf (?:er|sie|man|niemand|keine?r?)\b.{0,20}\b(?:keine?|nicht)\b.{0,30}\bstages?\b/,
];
const UNSURE = /^\W*\d{1,2}(?:h|:\d\d)\b|開始|\bsettled\b|\bwelcome\b|\bbienv\w+|\bwillkommen\b|\b(?:last|previous) (?:time|week|year|event)\b|\bif (?:i|we) (?:get|have|reach|hit)\b|\bprizes?\b|\bpremios?\b|\bmight\b|\bstream(?:ed|ing)?\b.{0,30}\btop\b|\bmario kart\b|\bqualif(?:y|ies|ier|ication)\b|\brefund|\bschedule\b|\bwon\b|\bto (?:avoid|prevent)\b/;
function certain(rows: readonly AboutRulesRow[]): AboutRuleSection[] {
  const out: string[] = [];
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md" || OTHER_TITLE.test(plainWords(widget.title ?? ""))) continue;
    for (const line of clean(widget.content).split("\n")) {
      const pieces = sentencesOf(line.replace(/<br\s*\/?>/gi, " "));
      const mine = pieces.map((piece) => {
        const words = plainWords(piece);
        return words.length >= 8 && words.length <= 400 && !UNSURE.test(words) && !/[$€£¥]\s?\d|[?？]\W*$|https?:|\]\(/.test(piece) && !CONTACT.test(words) && (!(HOUR.test(words) || HELD.test(words) || /\b\d{1,2} ?h(?:\d\d)?\b/.test(words)) || SURE[1].test(words)) && SURE.some((pattern) => pattern.test(words));
      });
      if (!mine.includes(true)) continue;
      mine.forEach((yes, at) => { if (yes && at > 0 && GOES_BACK.test(plainWords(pieces[at])) && !offTopicPart(pieces[at - 1])) mine[at - 1] = true; });
      const rest = pieces.filter((piece, at) => !mine[at] && plainWords(piece));
      const text = rest.every((piece) => vouched(piece) && !offTopicPart(piece) && !CONTACT.test(plainWords(piece)) && !/https?:|\]\(|[$€£¥]/.test(piece)) ? line : pieces.filter((_, at) => mine[at]).map((piece) => piece.trim()).join(" ");
      if (!out.some((one) => key(one) === key(text))) out.push(text.trim());
    }
  }
  return out.length ? [{ kind: "rules", heading: "Rules", text: out.join("\n"), pictures: [] } as AboutRuleSection] : [];
}
/** A line that stands under an hour of the day's plan ("◆16:30〜"). */
function underPlan(rows: readonly AboutRulesRow[], line: string): boolean {
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    const source = clean(widget.content).split("\n");
    const at = source.findIndex((other) => key(other) === key(line));
    if (at < 0) continue;
    for (let above = at; above >= 0; above -= 1) {
      if (!/^\s{0,3}#{1,6}\s*\S/.test(source[above])) continue;
      const title = plainWords(source[above]);
      return above !== at && /^[^\p{L}\d]*\d{1,2}[:：h]\d\d[^\p{L}]*$/u.test(title);
    }
  }
  return false;
}
/** A table of who won and who lost. */
const STANDINGS = /\|.*\b(?:wins?|w)\b.*\|.*\b(?:loss(?:es)?|losses|l)\b.*\|.*\b(?:record|pts|points|ties|differential)\b/i;
/** "Prohibited items for this event" with its list, where nothing shows it. */
const PROHIBITED = /^\W*(?:(?:prohibited|forbidden|banned) (?:items|objects)|(?:objetos|art[ií]culos) prohibidos|objets interdits)\b.{0,30}$/;
function prohibitedLists(rows: readonly AboutRulesRow[], sections: readonly AboutRuleSection[]): AboutRuleSection[] {
  const out: AboutRuleSection[] = [];
  for (const widget of rows.flatMap((row) => row.columns.flat())) {
    if (widget.type !== "md") continue;
    const source = clean(widget.content).split("\n");
    source.forEach((line, at) => {
      if (!PROHIBITED.test(plainWords(line)) || LIST_ITEM.test(line)) return;
      const list: string[] = [];
      for (const item of source.slice(at + 1)) { if (!item.trim()) continue; if (!LIST_ITEM.test(item)) break; list.push(item); }
      if (list.length < 2 || [...sections, ...out].some((section) => section.text.includes(list[0].trim()))) return;
      out.push({ kind: "rules", heading: headingLabel(line), text: list.join("\n"), pictures: [] } as AboutRuleSection);
    });
  }
  return out;
}

/** Sells, thanks, invites or tells where to buy: never a rule, whatever word of
    one it holds. */
const NOT_SAID = /\b(?:unforgettable|inolvidable|inoubliable|unvergessliche\w*|indimenticabile)\b|\bconvi[eé]rtete en\b|\bdemuestra tu\b|\bwhether you(?:'re| are) an? .{0,40}\b(?:veteran|beginner|newcomer|casual|seasoned|pro)\b|^\W*(?:i|we) (?:want to try|hope|would love)\b|\bhappy hour\b|\bsells?\b|\bfor sale\b|\bavailable (?:for|to) purchase\b|\bprizes?\b(?!.*\b(?:dq|disqualif|forfeit))|\bbonus\b(?!.*\bbracket\b)|\bsocials\b|\bif you have (?:any |additional )*questions\b|\bguess\b|\bfollowers\b|\bour (?:aim|goal|mission|passion)\b|\bpassion for\b|\bkosztuje\b/;
function saysRule(text: string): boolean {
  const words = plainWords(text);
  return PICTURE_LINE.test(text) || (!NOT_SAID.test(words) && (loneRule(text.replace(/https?:\S+|\]\([^)]*\)/g, " ")) || MATCH_SETTING.test(words) || namesStages(words) >= 1 || saysLate(text)));
}
/** Words of play, of being on time and of behaving. */
const OF_PLAY = whole("please|bitte|merci|late|running|time|tarde|retard|arrive\\p{L}*|pünktlich|picks?|chooses?|chosen|win\\p{L}*|los(?:er|ers|es|e|t|ing)|gagnant|perdant|ganador|perdedor|pau[sz]\\p{L}*|players?|jugador\\p{L}*|joueu\\p{L}*|spieler\\p{L}*|giocator\\p{L}*|participant\\p{L}*|teilnehmer\\p{L}*|characters?|personajes?|personnages?|stages?|escenarios?|terrains?|maps?|match\\p{L}*|sets?|games?|partid\\p{L}*|brackets?|pools?|rules?|r[eè]gl\\p{L}*|reglas?|regeln|ruleset|report\\p{L}*|results?|t\\.?o\\.?s?|organiz\\p{L}*|organis\\p{L}*|sportsmanship|venue|teams?|equipos?|[eé]quipes?|mode|modo|modus|version|coaching|damage|percent\\p{L}*|allow\\p{L}*|ausnahmen?|excepci\\p{L}*|expected|excep\\p{L}*|replay|slippi|ucf");
/** A long paragraph with no word of play or of rules in it. */
function pitch(text: string): boolean {
  const words = plainWords(text);
  return words.length > 250 && ((/\b(?:our (?:aim|goal|mission|passion|company|services)|passion for|services (?:for|to|geared)|education\p{L}* (?:experience|services))\b/u.test(words) && !saysOne(text)) || !saysOne(text) && !saysLate(text) && playEvidence(text) === 0 && ruleEvidence(text) === 0);
}
/** A sentence that is only talk: nothing in it is about how to play. */
function onlyTalk(text: string): boolean {
  const words = plainWords(text);
  if (!words || PICTURE_LINE.test(text)) return false;
  if (NOT_SAID.test(words) || pitch(text)) return true;
  return words.length > 40 && !LIST_ITEM.test(text) && !saysRule(text) && !standsAlone(text) && !OF_PLAY.test(words);
}
/** Talk before the first rule and after the last one goes, where no title
    vouches for it, and so does a line that leads into something not there. */
function tightened(section: AboutRuleSection): AboutRuleSection {
  const out = section.text.split("\n");
  const cut = (at: number, end: "start" | "end") => {
    const parts = sentencesOf(out[at]);
    while (parts.length > 1 && onlyTalk(parts[end === "start" ? 0 : parts.length - 1])) end === "start" ? parts.shift() : parts.pop();
    out[at] = parts.join("").trim() || out[at];
  };
  const LEADS = /\b(?:following|folgende[nr]?|siguientes?|suivant(?:e?s)?)\b.*[:：]\W*$/;
  for (const end of ["end", "start"] as const) {
    while (out.length) {
      const at = end === "start" ? 0 : out.length - 1;
      if (!out[at].trim()) { out.splice(at, 1); continue; }
      if (!pitch(out[at])) cut(at, end);
      if (pitch(out[at]) || sentencesOf(out[at]).every(onlyTalk) || (end === "end" && LEADS.test(plainWords(out[at])))) { out.splice(at, 1); continue; }
      break;
    }
  }
  // The same sentence typed twice is shown once.
  const once = out.filter((line, at) => plainWords(line).length < 30 || out.findIndex((other) => plainWords(other) === plainWords(line)) === at);
  return { ...section, text: once.join("\n") };
}

export function rulesFromAbout(given: readonly AboutRulesRow[] | null | undefined, text?: string | null): AboutRules {
  const description = text ? unquoted(text) : text;
  const layout = given?.map((row) => ({ ...row, columns: row.columns.map((column) => column.map((widget) => (widget.type === "md" && widget.content ? { ...widget, content: withReferences(unquoted(widget.content)).replace(/([^\s>])[ \t]*(?=(?:<(?:div|center)[^>\n]*>[ \t]*)*<h[1-3]\b[^>\n]*>)/gi, "$1\n\n") } : widget))) }));
  const rows: AboutRulesRow[] =
    layout && layout.length ? [...layout] : description && description.trim() ? [{ title: null, columns: [[{ type: "md", content: description }]] }] : [];
  const found = findRules(layout, description);
  const sections = rebuild(rows, [...found.sections, ...ledLists(rows, found.sections)]).map((section) => withBefore(rows, settled(rows, withStagePicture(rows, section)))).map((section) => ({
    ...section,
    // Bold that closes here and opened in a sentence that was left out.
    text: section.text.split("\n").filter((line, at, all) => !/^\s*[-•*]\s*$/.test(line) || (/\S/.test(all[at - 1] ?? "") && !/^\s*[-•*]/.test(all[at - 1]) && !/\S/.test(all[at + 1] ?? ""))).map((line) => line.replace(/^([^*_]*[^*_\s])[*_]{1,3}\s*$/, "$1")).join("\n"),
  }));
  const way = (section: AboutRuleSection) => (!section.pictures.length && section.text.length < 200 && !/https?:|\]\(/.test(section.text) && playEvidence(section.text) === 0 && /\b(?:click|clicking|cliquant|cliquez|clic|klick\w*)\b.{0,30}\b(?:link|lien|enlace)\b/.test(plainWords(section.text))) || (!section.pictures.length && section.text.length < 400 && /\bunter rules findest\b|\bunder rules (?:below )?you (?:will |can )?find\b/.test(plainWords(section.text))) || !section.pictures.length && section.text.length < 160 && section.text.trim().split("\n").filter((line) => line.trim()).length <= 2 && !/\bdouble elim|\bown controller/.test(plainWords(section.text)) && !/https?:|\]\(|<img/.test(section.text) && /\b(?:bas de (?:la |cette )?page|bottom of (?:the |this )?page|down below|see below|m[aá]s abajo|further down)\b/.test(plainWords(section.text)) && playEvidence(section.text) === 0;
  // Nothing but a link that is listed with the links.
  const linkOnly = (section: AboutRuleSection) => {
    if (section.pictures.length || /!\[|<img/.test(section.text)) return false;
    const urls = section.text.match(/https?:\/\/[^\s)\]<>"]+/g) ?? [];
    return urls.length > 0 && !/[\p{L}\p{N}]/u.test(section.text.replace(/\[[^\]]*\]\([^)]*\)/g, "").replace(/https?:\/\/\S+/g, "")) && urls.every((url) => found.links.some((link) => link.url.startsWith(url) || url.startsWith(link.url)));
  };
  // Only a title, with nothing under it.
  const titleOnly = (section: AboutRuleSection) => !section.pictures.length && plainWords(section.text).length <= 30 && !/[\u3040-\u30ff\u4e00-\u9fff]/.test(section.text) && !/!\[|<img|https?:/.test(section.text) && section.text.split("\n").filter((line) => line.trim()).every((line) => /^\s*#{1,6}\s/.test(line) && (!saysOne(line) || /\brule ?set\W*$/.test(plainWords(line))) && playEvidence(line) === 0 && kindsIn(line) === 0 && ruleEvidence(line) === 0);
  // A box titled "Ruleset & Prizing" that holds the prizes alone.
  const prizesOnly = (section: AboutRuleSection) => !section.pictures.length && !/https?:|!\[/.test(section.text) && section.text.split("\n").filter((line) => plainWords(line)).every((line) => (/%|\b\d{2}\/\d{2}\b|[$€£¥]/.test(line) && plainWords(line).length <= 90 && ruleEvidence(line) === 0) || (/[:：]\W*$/.test(line) && ruleEvidence(line) === 0));
  // "Rules have been moved to the sections of each event", with nothing else.
  const moved = (section: AboutRuleSection) => !section.pictures.length && !/https?:|!\[/.test(section.text) && section.text.split("\n").filter((line) => plainWords(line)).every((line) => plainWords(line).length <= 120 && /\brules? (?:have|has|were|was)(?: been)? moved\b/.test(plainWords(line)));
  // One line that has the word of a rule and is about something else.
  const idle = (section: AboutRuleSection) => !section.pictures.length && section.text.split("\n").filter((line) => plainWords(line)).length <= 2 && /\bpotluck\b|\blaid back tournament\b|\bon-?site bar\b.{0,40}\bpurchase\b|\bdon'?t miss out\b|\bholiday spirit\b|\bregion locked maps\W*$|\bcan(?:'t|not| not) park\b|\bway too much\b|^\W*the .{3,40} (?:weekly|monthly) at the\b.{0,60}$|\bwill start whenever everyone\b/.test(plainWords(section.text));
  // A title with a stand-in under it: "TBD", "Stagelist:", "everything is in
  // the rules section below", the organizer's channels, coaching for sale.
  const stub = (section: AboutRuleSection) => {
    if (section.pictures.length || /!\[|<img/.test(section.text)) return false;
    const lines = section.text.split("\n").filter((line) => plainWords(line));
    if (!lines.length) return false;
    if (/^\W*coaching\W*$/i.test(section.heading) && /[$€£]\s?\d/.test(section.text)) return true;
    if (/^\W*pause for\b/i.test(section.heading)) return true;
    if (lines.length === 1) {
      const words = plainWords(lines[0]);
      if (/^\W*(?:tb[adc]|to be (?:announced|determined|confirmed)|coming soon|soon|por definir|pr[oó]ximamente|[àa] venir|folgt)\W*$/.test(words)) return true;
      if (words.length <= 40 && /[:：]\W*$/.test(lines[0]) && !/https?:/.test(lines[0])) return true;
      if (words.length <= 90 && /^\W*(?:toda la info|all (?:the )?info(?:rmation)?|toutes les infos)\b/.test(words) && !/https?:/.test(lines[0])) return true;
    }
    return /https?:/.test(section.text) && lines.every((line) => /^\s*https?:\/\/(?:www\.)?(?:youtube|twitch|twitter|x|instagram|facebook|tiktok)\.\S+\s*$/i.test(line) || (plainWords(line).length <= 60 && ruleEvidence(line) === 0 && playEvidence(line) === 0 && !/https?:/.test(line) && /\b(?:youtube|twitch|twitter|instagram|facebook|tiktok|ranking)\b/.test(plainWords(line))));
  };
  // Whom to write to, and nothing else.
  const misplaced = (section: AboutRuleSection) => /^\W*(?:\[)?stage ?(?:striking|list|picks?|bans?)\b/i.test(section.heading) && !section.pictures.length && !/https?:|<img/.test(section.text) && section.text.split("\n").some((line) => headingLevel(line) < 7) && !section.text.split("\n").some(setsMatch) && namesStages(plainWords(section.text)) === 0 && !/\b(?:stages?|bans?|strik\w*|dsr|rule ?set|gentlem[ae]n\w*)\b/.test(plainWords(section.text));
  // The link to a page that helps to pick stages.
  const helper = (section: AboutRuleSection) => !section.pictures.length && section.text.split("\n").filter((line) => plainWords(line)).length === 1 && /bans\.page/.test(section.text) && sentencesOf(section.text.replace(/<[^>]*>|https?:\S+/g, " ")).filter((one) => plainWords(one)).length === 1 && !setsMatch(section.text);
  const contacts = (section: AboutRuleSection) => !section.pictures.length && /\b(?:whatsapp|telegram)\b/i.test(section.text) && ruleEvidence(section.text) === 0 && playEvidence(section.text) === 0;
  const shown = sections.filter((section) => !misplaced(section) && !helper(section) && !contacts(section) && !STANDINGS.test(section.text) && !way(section) && !stub(section) && !idle(section) && !moved(section) && !prizesOnly(section) && !linkOnly(section) && !titleOnly(section));
  // The same list given twice, for two events, is one list.
  // "What do you get if you win?" is no title for a rule.
  for (const section of shown) if (section.heading === "Rules" && !section.pictures.length) section.text = section.text.replace(/^\s*#{1,6}\s*what (?:do|can|will) (?:you|i|we) (?:get|win)\b[^\n]*\n+/i, "");
  const once = shown.filter((section, at) => !shown.slice(Math.max(0, at - 1), at).some((other) => other.heading === section.heading && other.text === section.text && other.pictures.length === section.pictures.length && section.pictures.length === 0));
  // The day's plan, an hour to each line, whatever it is called.
  const plan = (section: AboutRuleSection) => {
    const lines = section.text.split("\n").filter((line) => plainWords(line));
    return !section.pictures.length && (/^\W*(?:scheduling|schedule)\W*$/i.test(section.heading) || (section.heading === "Rules" && lines.length >= 3 && lines.filter((line) => /^\W*\d{1,2}(?:時|:\d\d|h\d\d)/.test(plainWords(line))).length * 2 > lines.length));
  };
  const titled = titlesRules(rows);
  const lone = (section: AboutRuleSection) => {
    if (section.heading !== "Rules" || section.pictures.length) return false;
    const lines = section.text.split("\n").filter((line) => plainWords(line));
    return lines.length === 1 && ((!titled && !loneRule(lines[0])) || underPlan(rows, lines[0]));
  };
  const last = once.length || sections.some(linkOnly) ? once : inPassing(rows).map((section) => withBefore(rows, section)).filter((section) => !idle(section));
  // "Format", with talk about the company after the last line of it.
  const loose = (section: AboutRuleSection) => (section.heading === "Rules" ? !titled : /^\W*(?:tournament |event |turnier)?format(?:\W*$|o?:\s*\S)/i.test(section.heading));
  const kept = last.filter((section) => !plan(section)).map((section) => {
    if (section.pictures.length || !loose(section)) return section;
    const cut = tightened(section);
    // "Format: singles, double elimination", with talk under it.
    return !plainWords(cut.text) && /:\s*\S/.test(section.heading) && saysOne(section.heading) ? { ...section, heading: section.heading.split(":")[0].trim(), text: section.heading.slice(section.heading.indexOf(":") + 1).trim() } : cut;
  }).map((section) => (section.heading === "Rules" && !titled && !section.pictures.length ? listed(rows, section) : section)).map((section) => completed(rows, section)).filter((section) => section.pictures.length > 0 || plainWords(section.text) !== "").map((section) => filled(rows, section)).map((section) => ({ ...section, text: section.text.replace(/\n\s*(?:#+\s*)?\W{0,3}(?:where|when|who|location|venue|prizing|prizes|credits|schedule|contact|streams?)\W{0,4}\s*$/i, "") })).filter((section) => (section.pictures.length > 0 || plainWords(section.text) !== "") && !lone(section));
  const lists = prohibitedLists(rows, kept);
  // "Using the GOML 2022 Ruleset" over a word of thanks.
  const named = kept.map((section) => (!section.pictures.length && /^\W*(?:we (?:are|will be) )?using\b.{0,40}\brule ?-?set\W*$/.test(plainWords(section.heading)) && !/https?:/.test(section.text) && ruleEvidence(section.text) + playEvidence(section.text) === 0 ? { ...section, heading: "Rules", text: section.heading } : section));
  const above = (section: AboutRuleSection): AboutRuleSection => {
    if (section.pictures.length || !/(?<!\p{L})(?:ci-dessus|above|oben|m[aá]s arriba|qui sopra)(?!\p{L})/u.test(plainWords(section.text)) || !/\b(?:stages?|terrains?|escenarios|ruleset|image|picture|imagen|bild)\b/.test(plainWords(section.text))) return section;
    const own = section.text.split("\n").map(key).filter((line) => line.length > 1);
    for (const row of rows) for (const column of row.columns) for (let at = 1; at < column.length; at += 1) {
      const [before, widget] = [column[at - 1], column[at]];
      if (widget.type !== "md" || before.type !== "img") continue;
      const content = key(clean(widget.content));
      if (own.length && own.every((line) => content.includes(line)) && !kept.some((other) => other.pictures.some((picture) => picture.url === before.url))) return { ...section, pictures: [{ url: before.url, caption: before.caption ?? null, link: before.link ?? null }] };
    }
    return section;
  };
  const whole = oneCopy(named.map((section) => above(copied(rows, section))).map((section) => (SAYS_RULES.test(plainWords(section.heading)) ? section : withoutPoints(section))));
  const all = kept.length + lists.length || sections.some(linkOnly) ? [...whole, ...lists] : certain(rows).map((section) => completed(rows, section));
  return { sections: withTitled(rows, all), links: found.links };
}
