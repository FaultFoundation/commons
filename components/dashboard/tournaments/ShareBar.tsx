"use client";

import { useState } from "react";

import { outboundRel } from "@/lib/outbound-links";

/** simple-icons brand glyphs (24×24), currentColor. */
const GLYPH: Record<string, string> = {
  discord:
    "M20.317 4.3698a19.7913 19.7913 0 0 0-4.8851-1.5152.0741.0741 0 0 0-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 0 0-.0785-.037 19.7363 19.7363 0 0 0-4.8852 1.515.0699.0699 0 0 0-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 0 0 .0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 0 0 .0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 0 0-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 0 1-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 0 1 .0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 0 1 .0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 0 1-.0066.1276 12.2986 12.2986 0 0 1-1.873.8914.0766.0766 0 0 0-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 0 0 .0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 0 0 .0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 0 0-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189z",
  x: "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z",
  twitch:
    "M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z",
  youtube:
    "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
  tiktok:
    "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z",
  bluesky:
    "M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364.136-.02.275-.039.415-.056-.138.022-.276.04-.415.056-3.912.58-7.387 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078a8.741 8.741 0 0 1-.415-.056c.14.017.279.036.415.056 2.67.297 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8z",
  linkedin:
    "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.225 0z",
  facebook:
    "M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z",
};

/**
 * The copy + native-share actions every share control runs. Copies the message
 * AND the link, so pasting it (e.g. into Discord) drops in the text and unfurls
 * the preview from the link; the OS share sheet gets the same three parts and
 * falls back to that copy where there is no sheet.
 */
function useShare({ url, title, message }: ShareProps) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${message} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  }

  async function nativeShare() {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title, text: message, url });
      } catch {
        /* dismissed */
      }
    } else {
      void copy();
    }
  }

  return { copied, copy, nativeShare };
}

type ShareProps = { url: string; title: string; message: string };

/** The tray-and-arrow share glyph. */
function ShareGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
      <path d="M12 15V3" />
      <path d="M8 7l4-4 4 4" />
    </svg>
  );
}

function Copied() {
  return (
    <span className="ff-share__copied" role="status">
      Link copied
    </span>
  );
}

/**
 * Just the bar's Share action, for a surface with several things to share and
 * no room for a platform row per item (the Weekly Roundup's week cards): the
 * same flat icon, OS share sheet, and copy-with-"Link copied" fallback.
 * `label` names WHAT is shared, since a page may hold several of these.
 */
export function ShareButton({
  label = "Share",
  onShare,
  ...props
}: ShareProps & {
  label?: string;
  /** Called when the button is used, before the sheet opens — how a host
      counts shares (the Weekly Roundup reports them to Analytics). */
  onShare?: () => void;
}) {
  const { copied, nativeShare } = useShare(props);
  return (
    <span className="ff-share">
      <button
        className="ff-share__icon"
        type="button"
        onClick={() => {
          onShare?.();
          void nativeShare();
        }}
        title="Share"
        aria-label={label}
      >
        <ShareGlyph />
      </button>
      {copied ? <Copied /> : null}
    </span>
  );
}

const PLATFORMS: { key: string; name: string; hosts: string[] }[] = [
  { key: "discord", name: "Discord", hosts: ["discord.gg", "discord.com", "discordapp.com"] },
  { key: "instagram", name: "Instagram", hosts: ["instagram.com"] },
  { key: "x", name: "X", hosts: ["x.com", "twitter.com"] },
  // Added 2026-12-23 from what is stored: Twitch and YouTube are each on
  // more than 1,300 tournaments, TikTok on about 500.
  { key: "twitch", name: "Twitch", hosts: ["twitch.tv"] },
  { key: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  { key: "tiktok", name: "TikTok", hosts: ["tiktok.com"] },
  { key: "bluesky", name: "Bluesky", hosts: ["bsky.app"] },
  { key: "linkedin", name: "LinkedIn", hosts: ["linkedin.com"] },
  { key: "facebook", name: "Facebook", hosts: ["facebook.com", "fb.com"] },
];

/** The first stored link on each platform, in the bar's fixed order. A link
    on no listed platform has no icon here (it is in the page's Links). */
export function socialLinks(links: readonly SocialLink[]): { key: string; name: string; url: string }[] {
  return PLATFORMS.flatMap((platform) => {
    const found = links.find((link) => {
      try {
        const host = new URL(link.url).hostname.toLowerCase().replace(/^www\./, "");
        return platform.hosts.some((h) => host === h || host.endsWith(`.${h}`));
      } catch {
        return false;
      }
    });
    return found ? [{ key: platform.key, name: platform.name, url: found.url }] : [];
  });
}

export type SocialLink = { url: string };

/**
 * The share bar: the Share action, then the tournament's or league's OWN
 * social accounts (owner, 2026-12-22).
 *
 * The icons used to share OUR page to each platform. Now each one opens the
 * organizer's account on that platform, and shows only when a link to it is
 * stored: `socials` are the page's stored links, already through
 * `outboundLink` (lib/outbound-links.ts), and an icon is never filled with a
 * guessed address or one of our own accounts. With no stored social link the
 * bar is the Share button alone, which is also all it is on a page with no
 * tournament or league behind it. The tray icon still opens the OS share
 * sheet, or copies the message and link.
 *
 * Each control says what it is: `data-share` on the Share button,
 * `data-ga-link="social"` on an account link, which TournamentLinkTracker
 * reports as an outbound click (by domain, never the address).
 */
export function ShareBar({
  url,
  title,
  message,
  socials = [],
  platform = null,
}: ShareProps & {
  socials?: readonly SocialLink[];
  /** The page this one is about on its own platform (an organizer's account
      on start.gg), as a last small icon in the row: the way out to the
      original where a "View on …" button would be too much. Already through
      `outboundLink`. */
  platform?: { label: string; url: string } | null;
}) {
  const { copied, nativeShare } = useShare({ url, title, message });
  const accounts = socialLinks(socials);

  return (
    <div className="ff-share" role="group" aria-label="Share and follow">
      <button
        className="ff-share__icon"
        type="button"
        onClick={nativeShare}
        title="Share"
        aria-label="Share"
        data-share="share_button"
      >
        <ShareGlyph />
      </button>

      {accounts.length > 0 || platform ? <span className="ff-share__divider" aria-hidden="true" /> : null}

      {accounts.map((account) => (
        <a
          key={account.key}
          className="ff-share__icon"
          href={account.url}
          target="_blank"
          rel={outboundRel(account.url)}
          title={`${account.name}`}
          aria-label={`${title} on ${account.name}`}
          data-ga-link="social"
        >
          {account.key === "instagram" ? (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="2.5" y="2.5" width="19" height="19" rx="5" />
              <circle cx="12" cy="12" r="4.5" />
              <circle cx="17.6" cy="6.4" r="1.2" fill="currentColor" stroke="none" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
              <path d={GLYPH[account.key]} />
            </svg>
          )}
        </a>
      ))}

      {platform ? (
        <a
          className="ff-share__icon"
          href={platform.url}
          target="_blank"
          rel={outboundRel(platform.url)}
          title={`View on ${platform.label}`}
          aria-label={`${title} on ${platform.label}`}
          data-ga-link="organizer"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M2.5 12h19M12 2.5c2.6 2.7 3.9 5.9 3.9 9.5s-1.3 6.8-3.9 9.500000M12 2.5C9.4 5.200000 8.1 8.4 8.1 12s1.300000 6.8 3.9 9.5" />
          </svg>
        </a>
      ) : null}
      {copied ? <Copied /> : null}
    </div>
  );
}
