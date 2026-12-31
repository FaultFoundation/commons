// ---------------------------------------------------------------------------
// Default banner art: what a tournament, league or organizer shows when it has
// no banner of its own. Pure and client-safe; the component that draws it is
// components/brand/DefaultArt.tsx.
//
// To add, drop or recolor a look, edit the two lists below and nothing else.
// A change to either list's LENGTH moves many pages to a different look; a
// changed color or shape does not.
// ---------------------------------------------------------------------------

/** The art's own coordinates. The banner crops it around the center, so a
    shape has to read in the middle 260 units (a phone tile) as well as across
    all 900 (a desktop banner). */
export const ART_VIEWBOX = "0 0 900 150";

/** One bump of the bubbles pattern: a shallow arc 150 units wide. */
const BUMP = "a101 101 0 0 1 150 0";

/** Each pattern is one flat shape on a flat ground. `path: null` is the plain
    gradient from the ground to the shape color. */
export const ART_PATTERNS = [
  { name: "gradient", path: null },
  {
    name: "waves",
    path: "M0 105c120-40 210 25 340-5s200-70 330-35 150 45 230 20V114C850 128 840 128 720 102C600 76 520 98 380 122C240 146 140 98 0 128z",
  },
  { name: "arc", path: "M0 505a450 450 0 0 1 900 0z" },
  { name: "bubbles", path: `M-75 150V98${BUMP.repeat(7)}V150z` },
] as const satisfies readonly { name: string; path: string | null }[];

/** Every ground is as bright as the blue's ground and every shape as bright
    as the blue's shape (WCAG luminance 0.067 and 0.153; owner, 2026-12-30:
    "the same darkness/brightness colors as our existing blue"), so white text
    reads the same on all of them. Navy is not here because at that brightness
    it is the blue. Green, red and yellow belong to tags and buttons. */
export const ART_COLORS = [
  { name: "blue", ground: "#0a4a86", shape: "#0074a6" },
  { name: "teal", ground: "#01515f", shape: "#047983" },
  { name: "violet", ground: "#3c428a", shape: "#6066b3" },
  { name: "plum", ground: "#6c336f", shape: "#945798" },
] as const satisfies readonly { name: string; ground: string; shape: string }[];

export type DefaultLook = {
  pattern: (typeof ART_PATTERNS)[number];
  color: (typeof ART_COLORS)[number];
};

/** FNV-1a with a final mix, so ids that differ by one character spread. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The one look an id always has. It is worked out from the id alone: nothing
 * is stored, the server and the browser agree, and a tile and the page it
 * opens match as long as both pass the same id.
 */
export function defaultLook(id: string): DefaultLook {
  const n = hash(id) % (ART_PATTERNS.length * ART_COLORS.length);
  return {
    pattern: ART_PATTERNS[n % ART_PATTERNS.length],
    color: ART_COLORS[Math.floor(n / ART_PATTERNS.length)],
  };
}
