// ---------------------------------------------------------------------------
// Which stored pictures count as a tournament's real banner. A logo, an avatar
// or an organizer's picture standing in for one does not (owner, 2026-12-31):
// those tournaments show the default art (lib/default-art.ts). Pure and
// client-safe. TournamentBannerImage applies both rules wherever a banner is
// drawn.
// ---------------------------------------------------------------------------

/** FACEIT names what a picture is in its address: a championship's `cover` is
    a banner; its `avatar`, a user's avatar and anything of the organizer's are
    not. */
const STAND_IN = /^\/(?:avatars|championships\/avatar|organizer_avatar|organizer_cover)\//;

/** Hosts whose addresses do not say what a picture is, so its shape decides.
    LeagueOS league art and our own uploads are always kept. */
const JUDGED_BY_SHAPE = /(?:^|\.)(?:start\.gg|smashgg-images\.s3\.amazonaws\.com|faceit-cdn\.net)$/;

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** True when the address alone says the picture is not a tournament banner. */
export function isStandInBanner(url: string): boolean {
  const parsed = parse(url);
  return !!parsed && parsed.hostname.endsWith("faceit-cdn.net") && STAND_IN.test(parsed.pathname);
}

/** True when a loaded picture is square, which on start.gg and FACEIT means
    the tournament's logo was stored because it has no banner. */
export function isLogoShaped(url: string, width: number, height: number): boolean {
  if (!width || !height || !JUDGED_BY_SHAPE.test(parse(url)?.hostname ?? "")) return false;
  const ratio = width / height;
  return ratio > 0.95 && ratio < 1.05;
}

/** The first of these tournaments' banners that is not a known stand-in, for
    a league's tile and page. */
export function firstBanner(tournaments: readonly { bannerUrl: string | null }[]): string | null {
  return tournaments.find((t) => t.bannerUrl && !isStandInBanner(t.bannerUrl))?.bannerUrl ?? null;
}
