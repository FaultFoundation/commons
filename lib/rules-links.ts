// Rules links and rules pictures an organizer put on the tournament's own
// page instead of in the platform's rules fields.
//
// Most start.gg organizers leave the rules fields empty and point to the
// rules from the Details page: a link to a Google Doc or a ruleset site, a
// picture of the stage list. FACEIT's keyed API has no rules text at all, but
// its description can link the rulebook. Both texts are already stored
// (`about_layout`, `description`), so this reads them when the page is drawn:
// no request, no database change.
//
// THE BAR (owner, 2026-12-27): what the Rules tab shows must be rules, as
// near to always as plain matching gets. So this takes only the two things
// that say what they are in their own words:
//   - a link whose own text names rules, or one with no words of its own (a
//     bare address, "here") alone on a line that does, or alone right under a
//     heading, a "Rules:" line or a box title that does; never one that names a
//     waiver, a form, a schedule or a sign-up, or goes to a chat, video, social, payment
//     or bracket site. A link with other words of its own is judged by those:
//     in "[Rules](a) | [Schedule](b)" only the first is rules;
//   - a picture whose own caption (or, alone in its box, the box's title)
//     names rules, a ruleset or a stage or map list.
// Rules written out as text on the page are NOT read here: telling a rules
// passage from the text around it was measured at about 9 pages in 100 with
// something that is not rules, which is under the bar.
//
// Pure and import-free (like lib/outbound-links.ts): the page and
// scripts/rules-links.test.mjs both run it. The caller checks every address
// against the outbound link rules before it is drawn.

export type AboutRulesWidget =
  | { type: "md"; content: string; title?: string | null }
  | { type: "img"; url: string; caption: string | null; link?: string | null; title?: string | null }
  | { type: "vid"; url: string; title?: string | null };

export type AboutRulesRow = { title: string | null; titleFrom?: "row" | "box" | null; columns: AboutRulesWidget[][] };

export type AboutRulePicture = {
  url: string;
  /** The organizer's caption or box title that names it. */
  label: string;
  /** Where the picture clicks through to, if anywhere. */
  link: string | null;
};

export type AboutRuleLink = {
  url: string;
  label: string;
  /** `gdoc` and `pdf` can later be read into our own format; `drive` and
      `page` stay links. */
  kind: "gdoc" | "pdf" | "drive" | "page";
};

export type AboutRuleLinks = { pictures: AboutRulePicture[]; links: AboutRuleLink[] };

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

// Words that say a link is the rules. English first, then the languages the
// stored pages use most. "Format" is not here: beside a link it says little.
const RULES_LINK_WORDS: RegExp[] = [
  /\brule(?:s|set|sets|book|books)\b/,
  /\breglas\b/,
  /\breglamento\b/,
  /\br[eè]gles\b/,
  /\br[eè]glement\b/,
  /\bregeln\b/,
  /\bregelwerk\b/,
  /\bregler\b/,
  /\bregole\b/,
  /\bregolamento\b/,
  /\bregras\b/,
  /\bregulamento\b/,
  /\bregulamin\b/,
  /\bnormativa\b/,
  /\bpravidla\b/,
  /правила/,
  /\bszabályzat\b/,
  /ルール/,
  /\bstage ?list\b/,
  /\bcode of conduct\b/,
];

// A picture's caption may also name the stage or map list, which organizers
// post as a picture more often than as text.
const RULES_PICTURE_WORDS: RegExp[] = [
  ...RULES_LINK_WORDS,
  /\bstage ?lists?\b/,
  /\b(?:legal|starter|counter[- ]?pick|banned) stages?\b/,
  /\bstage (?:striking|bans?|selection)\b/,
  /\bmap (?:pool|list|bans?|veto)\b/,
  /ステージリスト|スターターステージ|カウンター(?:ピック)?ステージ/,
];

// Where a link, a caption or its line says one of these, it is not a
// ruleset: the forms, maps and schedules that sit beside rules on the same
// pages.
const NOT_RULES: RegExp[] = [
  /\bwaiver/,
  /\bconsent\b/,
  /\brelease form\b/,
  /\bw-?9\b/,
  /\btax\b/,
  /\bforms?\b/,
  /\bformulario\b/,
  /\bsign[- ]?ups?\b/,
  /\bregist/,
  /\bvods?\b/,
  /\btickets?\b/,
  /\bhotel\b/,
  /\bdonat/,
  /\bpower rankings?\b/,
  /\bresults\b/,
  /\bschedules?\b/,
];

const NOT_RULES_HOST =
  /(?:^|\.)(?:forms\.gle|discord\.gg|discord\.com|discordapp\.com|twitch\.tv|youtube\.com|youtu\.be|twitter\.com|x\.com|facebook\.com|instagram\.com|tiktok\.com|paypal\.com|paypal\.me|venmo\.com|cash\.app|maps\.app\.goo\.gl|goo\.gl|braacket\.com|challonge\.com|start\.gg|smash\.gg|dsc\.gg|linktr\.ee|patreon\.com|ko-fi\.com|bsky\.app|vimeo\.com|eventbrite\.com|maps\.google\.com)$/;

const GENERIC_LINK_TEXT = /^(?:here|link|click here|see here|this|this link|following link|the following link|aqui|aquí|ver aqui|ver aquí|ici|voir ici|hier|hier klicken|read more|more)$/;

// ---------------------------------------------------------------------------
// Lines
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
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** What tells one linked document from another: its address without the
    fragment and without a query, unless the query holds the document's id
    ("drive.google.com/open?id=…"). */
export function documentAddress(url: string): string {
  return url.replace(/#.*$/, "").replace(/\?(?!(?:.*&)?id=).*$/, "").replace(/\/+$/, "");
}

/** A label as the page shows it: markup off, case kept, no colon. A picture
    in it (a link drawn as an image) leaves its caption. */
function shownLabel(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/&nbsp;|&amp;/g, (entity) => (entity === "&amp;" ? "&" : " "))
    .replace(/[*_`~#]+/g, " ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200B}-\u{200D}\u{FEFF}]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:•■●◆▶►]+|[\s\-–—:•■●◆→(]+$/g, "")
    .replace(/^\(([^()]*)$/, "$1")
    .replace(/^([^()]*)\)$/, "$1")
    .trim();
}

const names = (patterns: readonly RegExp[], words: string): boolean => patterns.some((pattern) => pattern.test(words));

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

/** The links on a line: markdown links, HTML links and bare addresses.
    Pictures are not links. */
function linksIn(line: string): FoundLink[] {
  const found: FoundLink[] = [];
  let rest = line.replace(/!\[([^\]]*)\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)/g, " ").replace(/<img\b[^>]*>/gi, " ");
  const take = (pattern: RegExp, url: number, text: number | null) => {
    rest = rest.replace(pattern, (...groups: string[]) => {
      found.push({ url: groups[url].replace(/&amp;/g, "&").replace(/[.,;:!?)\]>'"]+$/, ""), text: text == null ? "" : groups[text] });
      return " ";
    });
  };
  take(/\[([^\]]*)\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)/g, 2, 1);
  take(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>(.*?)<\/a>/gi, 1, 2);
  // A bare address inside bold or italic text ends before the closing stars.
  rest = rest.replace(/(https?:\/\/[^\s<>"')\]*]*?)(\*{1,3})(?=\s|$|[.,;:!?)])/g, "$1 ");
  take(/(https?:\/\/[^\s<>"')\]]+)/g, 1, null);
  return found;
}

function linkLabel(link: FoundLink, line: string): string {
  const own = shownLabel(link.text);
  if (!isUnnamed(link)) return own.slice(0, 80);
  const around = shownLabel(line.replace(/^\s*(?:[-*•]\s+)?\d+[.)]\s+/, "").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, " ").replace(/[\[\]]/g, " "));
  if (around && around.length <= 80 && names(RULES_LINK_WORDS, around.toLowerCase())) return around;
  return "Rules";
}

/** Whether a link has no words of its own: a bare address, or "here". */
function isUnnamed(link: FoundLink): boolean {
  const own = shownLabel(link.text);
  return !own || /^https?:/i.test(own) || GENERIC_LINK_TEXT.test(own.toLowerCase().replace(/[^\p{L} ]/gu, "").trim());
}

/** Whether a line is nothing but one link: an address, or "[here](…)". */
function isOnlyLink(line: string): boolean {
  const words = plainWords(line).replace(/[^\p{L} ]/gu, "").trim();
  return !words || GENERIC_LINK_TEXT.test(words);
}

/** Whether a line is a heading: marked as one, or bold from end to end. */
function isHeading(line: string): boolean {
  return /^\s*(?:#{1,6}\s*[^#\s]|<h[1-6]\b)/i.test(line) || /^\s*(\*\*|__)(?:(?!\1).)+\1\s*$/.test(line);
}

/** Whether a link is to the rules: by its own words, or by its line's when it
    has none and is the only link there. */
function isRulesLink(link: FoundLink, line: string, alone: boolean): boolean {
  const host = hostOf(link.url);
  if (!host || NOT_RULES_HOST.test(host)) return false;
  if (/^https?:\/\/(?:www\.)?google\.[a-z.]+\/maps\b/i.test(link.url)) return false;
  if (host === "docs.google.com" && /^https?:\/\/[^/]+\/forms\//i.test(link.url)) return false;
  const text = plainWords(link.text);
  const around = plainWords(line);
  if (names(NOT_RULES, text)) return false;
  if (names(RULES_LINK_WORDS, text)) return true;
  // With words of its own that do not say rules, the line's do not speak for
  // it: the shop or the venue linked beside the rules.
  if (!alone || !isUnnamed(link) || names(NOT_RULES, around)) return false;
  return names(RULES_LINK_WORDS, around) && around.length <= 200;
}

/** Whether a caption or box title names a rules picture. */
function isRulesCaption(caption: string | null | undefined): boolean {
  if (!caption) return false;
  const words = plainWords(caption);
  return words.length <= 80 && names(RULES_PICTURE_WORDS, words) && !names(NOT_RULES, words);
}

/** Text as the page shows it: line ends evened out (LeagueOS writes several
    lines as one, broken by tags), and what an organizer commented out (hidden
    on their page) taken away. */
function clean(content: string): string {
  return content.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, "\n");
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/**
 * The links that name rules and the pictures captioned as rules on a
 * tournament's own page. `description` is read only when there is no layout
 * (FACEIT).
 */
export function ruleLinksFromAbout(layout: readonly AboutRulesRow[] | null | undefined, description?: string | null): AboutRuleLinks {
  const rows: AboutRulesRow[] =
    layout && layout.length
      ? [...layout]
      : description && description.trim()
        ? [{ title: null, columns: [[{ type: "md", content: description }]] }]
        : [];
  const links = new Map<string, AboutRuleLink>();
  const pictures = new Map<string, AboutRulePicture>();

  const addLink = (link: FoundLink, line: string, alone = true, title = line) => {
    if (!isRulesLink(link, line, alone)) return;
    const address = documentAddress(link.url);
    if (!links.has(address)) links.set(address, { url: link.url, label: linkLabel(link, title), kind: linkKind(link.url) });
  };
  const addPicture = (url: string, caption: string, link: string | null) => {
    if (!pictures.has(url)) pictures.set(url, { url, label: shownLabel(caption), link });
  };

  for (const row of rows) {
    const widgets = row.columns.flat();
    for (const widget of widgets) {
      if (widget.type === "md") {
        const lines = clean(widget.content).split("\n");
        lines.forEach((line, index) => {
          // A captioned picture on a line of its own, linked or not.
          const picture = /^\s*(?:<a\b[^>]*>\s*)?\[?!\[([^\]]+)\]\(\s*(https?:\/\/[^)\s]+)[^)]*\)(?:\]\([^)]*\))?\s*(?:<\/a>)?\s*$/.exec(line);
          if (picture && isRulesCaption(picture[1])) addPicture(picture[2], picture[1], null);
          const found = linksIn(line);
          // The rules named on one line and only the link on the next: "Read
          // the rules:", a heading, or the title of the box.
          let title = line;
          if (found.length === 1 && isUnnamed(found[0]) && isOnlyLink(line)) {
            const before = lines.slice(0, index).reverse().find((earlier) => earlier.trim());
            const above = before ?? widget.title ?? (widgets.length === 1 ? row.title : null) ?? "";
            const words = plainWords(above);
            if (words.length <= 90 && (before === undefined || /:$/.test(words) || isHeading(before))) title = above;
          }
          for (const link of found) addLink(link, title === line ? line : `${title} ${line}`, found.length === 1, title);
        });
      } else if (widget.type === "img") {
        // Its own caption, its own box title, or the row's title when the
        // picture is the only thing in the row.
        const caption = [widget.caption, widget.title, widgets.length === 1 ? row.title : null].find((value) => isRulesCaption(value));
        if (caption) addPicture(widget.url, caption, widget.link ?? null);
        if (widget.link) addLink({ url: widget.link, text: widget.caption ?? "" }, widget.caption ?? "");
      }
    }
  }
  return { pictures: [...pictures.values()], links: [...links.values()] };
}
