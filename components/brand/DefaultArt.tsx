import { ART_VIEWBOX, defaultLook } from "@/lib/default-art";

/**
 * The default banner for anything with no banner of its own (lib/default-art.ts
 * has the patterns, the colors and how an id picks one). Inline SVG, so it
 * costs no request and scales to any width. It fills its positioned parent and
 * sits under whatever the banner puts on top.
 */
export function DefaultArt({ id }: { id: string }) {
  const { pattern, color } = defaultLook(id);
  return (
    <svg
      className="ff-default-art"
      viewBox={ART_VIEWBOX}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      data-look={`${pattern.name}-${color.name}`}
      style={{
        background: pattern.path
          ? color.ground
          : `linear-gradient(90deg, ${color.ground}, ${color.shape})`,
      }}
    >
      {pattern.path ? <path d={pattern.path} fill={color.shape} /> : null}
    </svg>
  );
}
