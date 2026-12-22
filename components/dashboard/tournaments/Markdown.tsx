import { Fragment, type ReactNode } from "react";

import {
  looksLikeAddress,
  outboundImage,
  outboundLink,
  outboundRel,
  REMOVED_LINK_TEXT,
} from "@/lib/outbound-links";

// A tiny, dependency-free markdown renderer for provider-authored blurbs
// (start.gg widget markdown, FACEIT descriptions) and member-written ones
// (a sign-up form's description). It builds React nodes directly — no
// dangerouslySetInnerHTML — so untrusted text can never inject markup.
//
// Nothing in the text can link to or load from a blocked site
// (lib/outbound-links.ts): a link to one becomes its label as plain text (or
// "[link removed]" when the label is itself the address), a bare address
// becomes "[link removed]", and a picture hosted on one is not rendered at
// all. Anyone can write a description, and a lookalike domain behind an
// "Official FACEIT verification" label is exactly what one did. A link to any
// other site off the listed ones is still a link: the warning it carries is
// OutboundLinkGuard's, which reads the address when it is clicked.
// Deliberately a SUBSET: headings, bold, italic, inline code, links, images,
// bare URLs, unordered/ordered lists, blockquotes, thematic breaks, paragraphs
// with soft line breaks.
//
// start.gg's "MarkdownWidget" content is markdown MIXED with raw HTML — organizers
// wrap text in <div style>, link with styled <a>, and embed <img>. A markdown
// subset renders those tags as literal text, so we first fold the common HTML
// into markdown (links, images, breaks, emphasis) and strip the rest (the styling
// wrappers), keeping the structure while dropping the untrusted inline CSS.

/** Where a link in the text may go: an email address, or a web address that
    is not blocked. Anything else is not a link. That includes a relative
    address: one written on start.gg never meant a page of ours, and "//host"
    reads as relative while leaving the site. */
function safeHref(url: string): string | null {
  if (/^mailto:/i.test(url)) return url;
  return outboundLink(url);
}

/** Decode the handful of HTML entities that show up in provider blurbs. */
function decodeEntities(text: string): string {
  return text
    .replace(/ /g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'");
}

/** Fold the common inline HTML organizers embed in start.gg markdown into
    markdown equivalents, then drop every remaining tag (the <div>/<span> styling
    wrappers) while keeping their text. Order matters: images and links are
    converted before the blanket tag strip. */
function htmlToMarkdown(source: string): string {
  let text = source;
  // <img src alt> → ![alt](src) (attributes in any order).
  text = text.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!src) return "";
    const alt = /alt\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "";
    return `![${alt}](${src})`;
  });
  // <a href>INNER</a> → an image link collapses to just the image; otherwise a
  // normal [text](href). Inner tags in the label are dropped by the later strip.
  text = text.replace(
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_full, href: string, inner: string) => {
      const trimmed = inner.trim();
      if (/^!\[[^\]]*\]\([^)\s]+\)$/.test(trimmed)) return trimmed;
      return `[${trimmed}](${href})`;
    },
  );
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<hr\s*\/?>/gi, "\n\n---\n\n");
  text = text.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**");
  text = text.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*");
  // Everything else (div/span/p wrappers, unclosed tags) — strip the tag, keep
  // the text. A blank line after block wrappers keeps paragraphs from merging.
  text = text.replace(/<\/(div|p|section|h[1-6])\s*>/gi, "\n\n");
  text = text.replace(/<[^>]+>/g, "");
  return decodeEntities(text);
}

// Tried left-to-right at each position: ![img](url), **bold**, `code`,
// [text](url), *italic* / _italic_, then a bare http(s) URL.
const INLINE =
  /(!\[([^\]]*?)\]\(([^)\s]+?)\))|(\*\*([\s\S]+?)\*\*)|(`([^`]+?)`)|(\[([^\]]+?)\]\(([^)\s]+?)\))|((?:\*|_)([^*_\n]+?)(?:\*|_))|(https?:\/\/[^\s<)]+)/;

/** `inLink`: the text is a link's label, where a bare URL or a nested link
    stays text. An anchor inside an anchor is invalid HTML, and React's
    hydration fails on it (start.gg About text often links a URL to itself). */
function inline(text: string, inLink = false): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest.length) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    if (m[1]) {
      // Image: ![alt](url). One hosted on a blocked site is left out whole,
      // alt text included: the alt of a lure is part of the lure.
      const src = outboundImage(m[3]);
      if (src) {
        out.push(
          <img key={key++} className="ff-md__img" src={src} alt={m[2] ?? ""} loading="lazy" />,
        );
      }
    } else if (m[4]) {
      out.push(<strong key={key++}>{inline(m[5], inLink)}</strong>);
    } else if (m[6]) {
      out.push(
        <code key={key++} className="ff-md__code">
          {m[7]}
        </code>,
      );
    } else if (m[8]) {
      const href = safeHref(m[10]);
      out.push(
        !href ? (
          // Not a link we make. The label stays as text unless it is itself
          // an address, which would point at the same place in words.
          looksLikeAddress(m[9]) ? (
            REMOVED_LINK_TEXT
          ) : (
            <Fragment key={key++}>{inline(m[9], true)}</Fragment>
          )
        ) : inLink ? (
          <Fragment key={key++}>{inline(m[9], true)}</Fragment>
        ) : (
          <a key={key++} href={href} target="_blank" rel={outboundRel(href)}>
            {inline(m[9], true)}
          </a>
        ),
      );
    } else if (m[11]) {
      out.push(<em key={key++}>{inline(m[12], inLink)}</em>);
    } else if (m[13]) {
      // A bare address. A link (plain text inside another link's label)
      // unless it is blocked: then it is taken out, wherever it sits.
      const href = safeHref(m[13]);
      out.push(
        !href ? (
          REMOVED_LINK_TEXT
        ) : inLink ? (
          m[13]
        ) : (
          <a key={key++} href={href} target="_blank" rel={outboundRel(href)}>
            {m[13]}
          </a>
        ),
      );
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

/** Whether inline content has anything to show: a picture that was left out
    (a blocked site's, above) renders nothing, and the line, paragraph or quote
    that held only that picture should not stay behind as an empty box. */
function hasContent(nodes: ReactNode[]): boolean {
  return nodes.some((node) => (typeof node === "string" ? node.trim() !== "" : node != null));
}

/** Paragraph with single newlines preserved as soft line breaks. Lines that
    render nothing are dropped; a paragraph of only such lines is too. */
function paragraph(block: string, key: number): ReactNode {
  const lines = block
    .split("\n")
    .map((line) => inline(line))
    .filter(hasContent);
  if (!lines.length) return null;
  return (
    <p key={key}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {line}
          {i < lines.length - 1 ? <br /> : null}
        </Fragment>
      ))}
    </p>
  );
}

function renderBlock(block: string, key: number): ReactNode {
  const trimmed = block.trim();
  if (!trimmed) return null;

  // Thematic break (--- / *** / ___), possibly padded.
  if (/^(?:-{3,}|_{3,}|\*{3,})$/.test(trimmed)) return <hr key={key} />;

  const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
  if (heading && !trimmed.includes("\n")) {
    const level = heading[1].length;
    const Tag = (level <= 2 ? "h4" : level === 3 ? "h5" : "h6") as "h4";
    return <Tag key={key}>{inline(heading[2])}</Tag>;
  }

  const lines = trimmed.split("\n");
  if (lines.every((l) => /^\s*[-*+]\s+/.test(l))) {
    return (
      <ul key={key}>
        {lines.map((l, i) => (
          <li key={i}>{inline(l.replace(/^\s*[-*+]\s+/, ""))}</li>
        ))}
      </ul>
    );
  }
  if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) {
    return (
      <ol key={key}>
        {lines.map((l, i) => (
          <li key={i}>{inline(l.replace(/^\s*\d+\.\s+/, ""))}</li>
        ))}
      </ol>
    );
  }
  if (lines.every((l) => /^\s*>\s?/.test(l))) {
    const quoted = inline(lines.map((l) => l.replace(/^\s*>\s?/, "")).join("\n"));
    return hasContent(quoted) ? <blockquote key={key}>{quoted}</blockquote> : null;
  }

  return paragraph(trimmed, key);
}

export function Markdown({ source }: { source: string }) {
  const blocks = htmlToMarkdown(source)
    .replace(/\r\n?/g, "\n")
    // Force each ATX heading onto its own block by padding it with blank lines.
    // Provider markdown (start.gg's About widgets especially) routinely writes
    // "# Title\nbody text" with no blank line, which would otherwise render as
    // one paragraph with a literal "# Title" line.
    .replace(/^[ \t]*(#{1,6}[ \t]+.*)$/gm, "\n$1\n")
    .split(/\n{2,}/);
  return <>{blocks.map((block, i) => renderBlock(block, i))}</>;
}
