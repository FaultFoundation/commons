import type { CSSProperties, ReactNode } from "react";

/**
 * The site's two-row rule for names and headings (owner, 2026-12-22):
 * "anything more than 2 rows of text is usually too much information".
 *
 * A title is shown on at most two lines. A long one is set smaller so it
 * fits, down to a size that is still readable; one that still does not fit
 * ends in an ellipsis, with the whole text in its `title`.
 *
 * The size comes from the text's LENGTH, worked out where the title is
 * rendered (the server), not measured in the browser: the title is the right
 * size in the first HTML and never jumps as the page loads. The element's own
 * font size is the starting point (`--ff-fit` scales it in theme.css).
 *
 * This is for names, headings and labels. Reading text (a description, rules)
 * is not shortened. A row of tiles keeps ONE size and only the ellipsis
 * (`.ff-tcard__title` and its like are clamped in theme.css), so a grid stays
 * even.
 */
export function fitScale(text: string): number {
  const length = [...text.trim()].length;
  if (length <= 36) return 1;
  if (length <= 56) return 0.86;
  if (length <= 84) return 0.74;
  return 0.64;
}

export function TwoRows({
  as: Tag = "span",
  className,
  children,
  text,
}: {
  as?: "h1" | "h2" | "h3" | "span" | "p";
  className?: string;
  /** The text, for its length and the full-title tooltip. */
  text: string;
  children?: ReactNode;
}) {
  return (
    <Tag
      className={className ? `${className} ff-two-rows` : "ff-two-rows"}
      style={{ "--ff-fit": fitScale(text) } as CSSProperties}
      title={text}
    >
      {children ?? text}
    </Tag>
  );
}
