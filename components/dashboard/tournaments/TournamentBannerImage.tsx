"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { DefaultArt } from "@/components/brand/DefaultArt";
import { isLogoShaped, isStandInBanner } from "@/lib/banner-art";

/** Repair artwork URLs saved before the LeagueOS storage namespace fix. */
export function normalizeTournamentArtwork(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "images.leagueos.gg" && parsed.pathname.startsWith("/leagues/")) {
      parsed.pathname = parsed.pathname.replace(/^\/leagues\//, "/league/");
      return parsed.href;
    }
  } catch { /* Leave other providers' URLs unchanged. */ }
  return url;
}

// useLayoutEffect warns when it renders on the server, where it never runs.
const useBrowserLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

/** A banner's picture: its own, or the default art for `lookId` when it has
    none, when its picture fails to load, or when the picture is a logo or an
    organizer's picture standing in for a banner (lib/banner-art.ts).
    `ownBanner` skips that last check: an organizer's page shows the banner
    from the organizer's own profile. A tile and the page it opens pass the
    same id, so they show the same default. */
export function TournamentBannerImage({ url, lookId, eager = false, ownBanner = false, className = "ff-tcard__banner-img" }: {
  url: string | null;
  lookId?: string;
  eager?: boolean;
  ownBanner?: boolean;
  className?: string;
}) {
  const src = url ? normalizeTournamentArtwork(url) : null;
  const [rejectedSrc, setRejectedSrc] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const checkShape = () => {
    const img = image.current;
    if (src && img && !ownBanner && isLogoShaped(src, img.naturalWidth, img.naturalHeight)) setRejectedSrc(src);
  };
  // A picture already in the browser's cache, or loaded before this page came
  // alive, is checked before the visitor sees it; onLoad covers the rest.
  useBrowserLayoutEffect(checkShape, [src]);
  if (!src || rejectedSrc === src || (!ownBanner && isStandInBanner(src))) return lookId ? <DefaultArt id={lookId} /> : null;
  return <img ref={image} className={className} src={src} alt="" width={1280} height={720}
    loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined}
    decoding="async" onLoad={checkShape} onError={() => setRejectedSrc(src)} />;
}
