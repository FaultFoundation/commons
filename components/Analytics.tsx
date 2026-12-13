"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import {
  ANALYTICS_HOSTNAME,
  ANALYTICS_ORIGIN,
  GA_LINKER_DOMAINS,
  GA_MEASUREMENT_ID,
  GA_SCRIPT_SRC,
  analyticsPageTitle,
  analyticsPath,
  isTrackedPath,
} from "@/lib/analytics-shared";

type Gtag = (...args: unknown[]) => void;
type GtagWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag };

// Module state, not refs: the root layout mounts this once per document, and
// the tag can only be loaded once per document whatever React does.
let booted = false;
/** The last page view sent, so a re-render (or a StrictMode double effect) of
    the same path isn't counted twice. Cleared on an untracked page, so coming
    back to the same public page counts as a new view. */
let lastLocation: string | null = null;
/** The visitor's external origin, offered once — on the first page view. */
let entryReferrer: string | null | undefined;

function gtag(...args: unknown[]): void {
  (window as GtagWindow).gtag?.(...args);
}

/** Google's tag ignores Do Not Track on its own, so it is honoured here. */
function doNotTrack(): boolean {
  const nav = navigator as Navigator & { msDoNotTrack?: string };
  const win = window as Window & { doNotTrack?: string };
  const value = nav.doNotTrack ?? win.doNotTrack ?? nav.msDoNotTrack;
  return value === "1" || value === "yes";
}

/**
 * `/login/?next=/join/<token>/` has a public path but carries a private link in
 * its query. GA's own events report URLs we can't pin — a form event's
 * `form_destination` is the form's resolved action, i.e. this full URL — so a
 * page whose `next` points anywhere untracked is not measured at all.
 */
function carriesPrivateNext(): boolean {
  const next = new URLSearchParams(window.location.search).get("next");
  return next !== null && !isTrackedPath(next);
}

/** GA's own kill switch, read before each hit it sends or cookie it sets. */
function setDisabled(disabled: boolean): void {
  (window as unknown as Record<string, unknown>)[`ga-disable-${GA_MEASUREMENT_ID}`] =
    disabled;
}

/**
 * Only another site's ORIGIN ever goes out as a referrer. A same-site referrer
 * is the full URL — after a full navigation from `/join/<token>/` to
 * `/login/?next=…`, `document.referrer` is the invite link itself.
 */
function externalReferrerOrigin(): string | null {
  try {
    const ref = new URL(document.referrer);
    if (ref.protocol !== "https:" && ref.protocol !== "http:") return null;
    return ref.origin === window.location.origin ? null : `${ref.origin}/`;
  } catch {
    return null;
  }
}

function boot(): void {
  booted = true;
  const w = window as GtagWindow;
  w.dataLayer = w.dataLayer || [];
  if (!w.gtag) {
    w.gtag = function () {
      // gtag.js reads the Arguments object itself, not an array copy of it.
      // eslint-disable-next-line prefer-rest-params
      (w.dataLayer as unknown[]).push(arguments);
    };
  }
  gtag("js", new Date());
  gtag("set", "linker", { domains: GA_LINKER_DOMAINS });
  // No automatic page views: every one is sent below, for allowlisted paths.
  // GA's Enhanced measurement can still send its own events — history-change
  // page views, form and outbound-click events, all carrying full URLs — unless
  // it is switched off entirely in GA admin (see CLAUDE.md).
  gtag("config", GA_MEASUREMENT_ID, { send_page_view: false });
  // Commands queue in dataLayer, so they run in order once this arrives.
  const script = document.createElement("script");
  script.async = true;
  script.src = `${GA_SCRIPT_SRC}?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
  document.head.appendChild(script);
}

/**
 * Google Analytics for the public pages only (lib/analytics-shared.ts).
 *
 * - The tag loads only on the production host, only without Do Not Track, and
 *   only once the visitor reaches a tracked page — a member who stays on member
 *   pages never contacts Google.
 * - Every page view is sent here, on the first tracked page and on each
 *   client-side navigation to another: the bare path (no query, no fragment), a
 *   per-kind title, and a referrer that is at most another site's origin.
 * - The same fields are pinned with `set`, so the events GA sends by itself
 *   (engagement time) carry the last public page, never the URL in the bar.
 * - On any untracked page — or a public one whose `?next=` names an untracked
 *   one — GA is switched off until the next tracked page.
 *
 * Reads only `usePathname()`: `useSearchParams` would need a Suspense boundary
 * in the root layout, and calling `headers()` there would make every route —
 * including the static landing page — dynamic.
 */
export function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (!GA_MEASUREMENT_ID) return;
    if (window.location.hostname !== ANALYTICS_HOSTNAME) return;
    if (doNotTrack()) return;

    const path = carriesPrivateNext() ? null : analyticsPath(pathname);
    if (!path) {
      // A member page, an invite, a consent link, a form, or a public page whose
      // `?next=` is one of those: nothing is sent.
      if (booted) setDisabled(true);
      lastLocation = null;
      return;
    }

    const location = `${ANALYTICS_ORIGIN}${path}`;
    if (location === lastLocation) return;

    setDisabled(false);
    if (entryReferrer === undefined) entryReferrer = externalReferrerOrigin();
    // The previous public page when the visitor came straight from one; on the
    // first view, the site they arrived from; otherwise our own root, which GA
    // reads as an internal hop rather than a referral.
    const referrer =
      lastLocation ?? (booted ? null : entryReferrer) ?? `${ANALYTICS_ORIGIN}/`;
    if (!booted) boot();

    const fields = {
      page_location: location,
      page_title: analyticsPageTitle(path),
      page_referrer: referrer,
    };
    gtag("set", fields);
    gtag("event", "page_view", fields);
    lastLocation = location;
  }, [pathname]);

  return null;
}
