import type { CSSProperties } from "react";

import { Markdown } from "@/components/dashboard/tournaments/Markdown";
import type { AboutRow, AboutWidget } from "@/lib/external-tournaments";
import { outboundRel } from "@/lib/outbound-links";

// Renders start.gg's About-tab layout faithfully: each row is a CSS grid of its
// own column count (1–3), each column a stack of the organizer's widgets —
// markdown (via our HTML-aware Markdown renderer), images, and video embeds. On
// narrow screens every row collapses to a single column. This is what lets the
// branded view mimic the source instead of flattening everything into one column.

/** Pull a YouTube id from the common URL shapes; null for non-YouTube. */
function youtubeId(url: string): string | null {
  const match =
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,})/.exec(
      url,
    );
  return match ? match[1] : null;
}

function Widget({ widget }: { widget: AboutWidget }) {
  if (widget.type === "md") {
    return (
      <div className="ff-about-md">
        <Markdown source={widget.content} />
      </div>
    );
  }
  if (widget.type === "img") {
    // Neither address is a blocked one: both were checked when the layout was
    // read (parseAboutLayout). The picture clicks through to the link the
    // organizer gave it, else to itself at full size.
    const href = widget.link ?? widget.url;
    return (
      <a
        className="ff-about-img"
        href={href}
        target="_blank"
        rel={outboundRel(href)}
      >
        <img src={widget.url} alt={widget.caption ?? ""} loading="lazy" />
        {widget.caption ? (
          <span className="ff-about-img__cap">{widget.caption}</span>
        ) : null}
      </a>
    );
  }
  const yt = youtubeId(widget.url);
  if (yt) {
    return (
      <div className="ff-about-video">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${yt}`}
          title="Video"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          loading="lazy"
        />
      </div>
    );
  }
  // Non-YouTube (Twitch, Drive…): a link rather than a cross-origin embed.
  return (
    <a
      className="ff-btn ff-btn--outline ff-btn--sm"
      href={widget.url}
      target="_blank"
      rel={outboundRel(widget.url)}
    >
      Watch video ↗
    </a>
  );
}

export function AboutLayout({ rows }: { rows: AboutRow[] }) {
  // The box whose title each row shows as its heading, if it is a box's.
  const headed = new Map<number, AboutWidget>();
  rows.forEach((row, rowIndex) => {
    if (row.titleFrom !== "box" || !row.title) return;
    const first = row.columns.flat().find((widget) => widget.title === row.title);
    if (first) headed.set(rowIndex, first);
  });
  return (
    <div className="ff-about-layout">
      {rows.map((row, rowIndex) => (
        <section key={rowIndex} className="ff-about-section">
          {row.title ? (
            <h3 className="ff-about-section__title">{row.title}</h3>
          ) : null}
          <div
            className="ff-about-row"
            style={{ "--ff-about-cols": row.columns.length } as CSSProperties}
          >
            {row.columns.map((cell, colIndex) => (
              <div key={colIndex} className="ff-about-col">
                {cell.map((widget, widgetIndex) => {
                  // A box's own title (rows scraped since each box kept
                  // its title). The first box's is already the row's
                  // heading when the row took its title from it.
                  const own = widget.title && widget !== headed.get(rowIndex) ? widget.title : null;
                  return (
                    <div key={widgetIndex} className="ff-about-box">
                      {own ? <h4 className="ff-about-section__title ff-about-box__title">{own}</h4> : null}
                      <Widget widget={widget} />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
