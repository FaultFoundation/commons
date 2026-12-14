"use client";

// The Google Analytics sender: the one module that loads the Google tag and
// the only one that talks to it. components/Analytics.tsx reports page views
// through `pageView`; everything else reports through `trackEvent`. What may
// be sent, and in what shape, is decided in lib/analytics-shared.ts — this
// file is the browser half (the tag, the address bar, storage), and
// scripts/analytics.test.mjs drives it against a fake window.
//
// - The tag loads only on the production host, only without Do Not Track, and
//   only once the visitor reaches a tracked page — a member who stays on member
//   pages never contacts Google.
// - Every page view is sent here, on the first tracked page and on each
//   client-side navigation to another: the bare path (no fragment, and of the
//   query only the validated campaign tags, on the page view that lands a
//   tagged link), a per-kind title, and a referrer that is at most another
//   site's origin. Every other event names its page the same way.
// - Google gets what this module sends and nothing else. The tag's off switch
//   (`window['ga-disable-<ID>']`) is read when an event is handed to the tag,
//   so it is shut from before the tag loads and opened only around our own
//   calls (`emit`): whatever GA would send by itself — Enhanced measurement's
//   history-change page views, form, scroll and outbound-click events, each
//   with the real URL in the address bar — is dropped by the tag. The one
//   exception is the engagement time GA reports as a page is hidden, let
//   through on a measured page; the page fields are pinned with `set` so that
//   event names the last public page, never the URL in the bar.
// - On any untracked page — or a public one whose `?next=` names an untracked
//   one — nothing is sent, and an event raised there is dropped here, before
//   the tag. The marketing site's data stream is switched off everywhere.
// - Every failure is silence. If the tag never loads, never reports back, or
//   stops reading the switch the way it does today, events stop arriving; none
//   of those opens the switch.

import {
  ANALYTICS_HOSTNAME,
  ANALYTICS_ORIGIN,
  GA_BLOCKED_DESTINATION_IDS,
  GA_LINKER_DOMAINS,
  GA_MEASUREMENT_ID,
  GA_SCRIPT_SRC,
  analyticsPageTitle,
  analyticsPath,
  arrivalWeek,
  campaignFromSearch,
  eventParams,
  isTrackedPath,
  pageLocation,
  parseStoredEntry,
  readLanding,
  stripCampaignParams,
  type AnalyticsEvent,
  type Campaign,
  type Entry,
  type EventParams,
} from "@/lib/analytics-shared";

type Gtag = (...args: unknown[]) => void;
type GtagWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag };
type Params = Record<string, string | number>;

/** Where a visit's entry is remembered between page loads (localStorage, so a
    tournament opened in a new tab keeps the source the visit arrived with). */
const ENTRY_KEY = "ff-ga-entry";

/** Events raised before their page's view has gone out wait here. A handful
    at most: anything more is a bug, not a queue. */
const MAX_PENDING = 20;

/** What is reported before the tag is ready waits here (`held`): the landing's
    page view and whatever its first second raises. */
const MAX_HELD = 50;

/** The event queued behind the tag's configuration, never sent (the switch is
    shut): its `event_callback` is how the tag says it has caught up. */
const READY_EVENT = "ff_tag_ready";

/** If the tag loads but never reports back on `READY_EVENT`, carry on this
    long after its script arrived — by then its queue is long drained. */
const READY_FALLBACK_MS = 3000;

// Module state, not refs: the root layout mounts <Analytics /> once per
// document, and the tag can only be loaded once per document whatever React
// does.
let booted = false;
/** The path of the last page view sent, so a re-render (or a StrictMode
    double effect) of the same path isn't counted twice. Cleared on an
    untracked page, so coming back to the same public page counts as a new
    view. */
let lastPath: string | null = null;
/** The page every event is about: what the last page view reported. */
let page: Params = {};
/** Where this visit came from (lib/analytics-shared.ts, `readLanding`),
    decided on the first tracked page view and sent with every event. */
let entry: Entry | null = null;
/** The path the document was loaded on: a page view of it is a landing, a
    later one is a navigation inside the site. */
let landing: string | null | undefined;
let pending: { path: string; name: AnalyticsEvent; params: EventParams }[] = [];
/** Whether the tag has loaded and worked through the commands queued for it.
    From then on `emit` hands it one event at a time; until then events wait
    in `held`. The switch is shut in both states. */
let ready = false;
let held: { name: string; params: Params }[] = [];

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

/** Whether this browser, on this host, is measured at all. */
function active(): boolean {
  return (
    Boolean(GA_MEASUREMENT_ID) &&
    window.location.hostname === ANALYTICS_HOSTNAME &&
    !doNotTrack()
  );
}

/**
 * `/login/?next=/join/<token>/` has a public path but carries a private link in
 * its query, so a page whose `next` points anywhere untracked is not measured
 * at all: the URL in the bar is one nothing here should be anywhere near.
 */
function carriesPrivateNext(): boolean {
  const next = new URLSearchParams(window.location.search).get("next");
  return next !== null && !isTrackedPath(next);
}

/** The tracked path of the page in the address bar, or null. */
function currentPath(pathname: string | null): string | null {
  return carriesPrivateNext() ? null : analyticsPath(pathname);
}

/**
 * GA's own off switch, one flag per destination. The tag reads it at the
 * moment an event is handed over — not when the hit leaves — which is what
 * lets `emit` open it for exactly one call. The marketing site's stream
 * stays off whatever the page (`GA_BLOCKED_DESTINATION_IDS`).
 */
function setDisabled(disabled: boolean): void {
  const flags = window as unknown as Record<string, unknown>;
  flags[`ga-disable-${GA_MEASUREMENT_ID}`] = disabled;
  for (const id of GA_BLOCKED_DESTINATION_IDS) flags[`ga-disable-${id}`] = true;
}

/**
 * Hands one event to the tag, opening the switch for this call alone. That
 * only works once the tag is live and idle, when it deals with an event as it
 * is pushed. Before that an event would sit in the queue the tag drains a
 * little after it loads, with the switch as it stands THEN — so it waits here
 * instead, and `becomeReady` sends it.
 */
function emit(name: string, params: Params): void {
  if (!ready) {
    if (held.length < MAX_HELD) held.push({ name, params });
    return;
  }
  setDisabled(false);
  try {
    gtag("event", name, params);
  } finally {
    setDisabled(true);
  }
  shutLast();
}

/**
 * Keeps `shut` the last listener for a page being hidden or left, behind
 * whatever the tag has registered so far (it may not listen until its first
 * hit). That is what closes the switch `openForEngagement` opens, within the
 * same event: listeners run in the order they were added, and one added
 * during an event doesn't run for it — so this is done after each hand-over,
 * never from inside the event.
 */
function shutLast(): void {
  for (const type of ["visibilitychange", "pagehide"]) {
    window.removeEventListener(type, shut);
    window.addEventListener(type, shut);
  }
}

/** The tag has caught up: send what was waiting, in order. */
function becomeReady(): void {
  if (ready) return;
  ready = true;
  const waiting = held;
  held = [];
  for (const event of waiting) emit(event.name, event.params);
}

function shut(): void {
  setDisabled(true);
}

function once(fn: () => void): () => void {
  let called = false;
  return () => {
    if (called) return;
    called = true;
    fn();
  };
}

/** Runs `fn` in a task of its own, soon. Both ways, because a hidden tab holds
    a timer back for a second or more and does not hold a message. */
function soon(fn: () => void): void {
  window.setTimeout(fn, 0);
  if (typeof MessageChannel === "function") {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => fn();
    channel.port2.postMessage(null);
  }
}

/**
 * The one thing GA sends by itself that is kept: the time spent on the page,
 * reported as it is hidden or left. Registered before the tag loads and in
 * the capture phase, so it runs ahead of the tag's own listener and opens the
 * switch for it — only when the page in the address bar is the measured one
 * the last page view reported.
 *
 * The switch is shut again within the same event, by `shut`, kept at the back
 * of the line (`shutLast`). Not on a timer alone: a hidden tab holds timers
 * back for a second or more, long enough for a navigation already under way
 * to land on a member page with the switch still open. `soon` is the backstop
 * should the tag ever start listening later than `shutLast` allows for.
 */
function openForEngagement(event: Event): void {
  if (!ready || lastPath === null) return;
  if (event.type === "visibilitychange" && document.visibilityState !== "hidden") return;
  if (currentPath(window.location.pathname) !== lastPath) return;
  setDisabled(false);
  soon(shut);
}

function readStoredEntry() {
  try {
    return parseStoredEntry(window.localStorage.getItem(ENTRY_KEY));
  } catch {
    return null; // storage blocked: the entry lasts for this document only
  }
}

function storeEntry(value: Entry): void {
  try {
    window.localStorage.setItem(ENTRY_KEY, JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    /* storage blocked */
  }
}

/** Whether the document was reached by following a link or typing the URL —
    not by a reload or the back button, which would count one click twice. */
function arrivedByNavigation(): boolean {
  try {
    const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    return !nav || nav.type === "navigate" || nav.type === "prerender";
  } catch {
    return true;
  }
}

/**
 * Takes the campaign tags out of the address bar once they have been read, so
 * a visitor who copies the URL doesn't hand our Discord tag on to wherever
 * they paste it. `history.replaceState`, which Next syncs its router with (the
 * tournament list's filter URL does the same) — but a tick later: this runs
 * in the first effect pass, and Next installs that sync in an effect of its
 * own, further up the tree, that hasn't run yet. That tick is also what keeps
 * the order right: whoever reads the tags does so in the same call that
 * schedules this, so they are always read before they are removed.
 */
function stripCampaignFromAddressBar(): void {
  window.setTimeout(() => {
    const search = stripCampaignParams(window.location.search);
    if (search === null) return;
    try {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${search}${window.location.hash}`,
      );
    } catch {
      /* a sandboxed document: the tags just stay in the bar */
    }
  }, 0);
}

function boot(): void {
  booted = true;
  // Shut before the tag exists, and never open while it loads or drains.
  setDisabled(true);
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
  // Asks for no automatic page view. The stream has been seen to send one
  // regardless, as the tag loads; it is the shut switch that drops it. Every
  // page view that leaves is sent by `emit`, for allowlisted paths.
  gtag("config", GA_MEASUREMENT_ID, { send_page_view: false });
  // The tag works through these commands shortly AFTER its script's `load`
  // event, and calls an event's `event_callback` once it has dealt with it,
  // sent or (as here) dropped. That call is the first moment the tag is known
  // to be live. Our own events go out a task later, not from inside it: a
  // command pushed while the tag is still mid-queue would be dealt with after
  // `emit` had shut the switch again.
  const caughtUp = once(() => window.setTimeout(becomeReady, 0));
  gtag("event", READY_EVENT, { event_callback: caughtUp });
  window.addEventListener("visibilitychange", openForEngagement, true);
  window.addEventListener("pagehide", openForEngagement, true);
  const script = document.createElement("script");
  script.async = true;
  script.src = `${GA_SCRIPT_SRC}?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
  script.onload = () => window.setTimeout(caughtUp, READY_FALLBACK_MS);
  document.head.appendChild(script);
}

/** Our reading of where the visit came from, on every event. Named so they
    can't be mistaken for Google's own campaign fields. */
function entryParams(): EventParams {
  return entry ? { entry_channel: entry.channel, entry_source: entry.source } : {};
}

/** Every event names its page itself, so one sent late (held while the tag
    loaded) still reports the page it happened on. */
function send(name: AnalyticsEvent, params: EventParams): void {
  emit(name, { ...page, ...eventParams({ ...params, ...entryParams() }) });
}

/**
 * Reports the page at `pathname` (from `usePathname()`), or goes quiet when it
 * isn't a measured one. Called on mount and on every client-side navigation; a
 * repeat of the same path is ignored.
 */
export function pageView(pathname: string | null): void {
  if (typeof window === "undefined") return;
  if (landing === undefined) {
    landing = pathname;
    // For every visitor, measured or not: someone with Do Not Track on, or on
    // a page that isn't measured, would otherwise keep the tags in the bar
    // and pass them on with the URL, and that click would then be counted
    // for a place the link was never posted.
    stripCampaignFromAddressBar();
  }
  if (!active()) return;

  const path = currentPath(pathname);
  if (!path) {
    // A member page, an invite, a consent link, a form, or a public page whose
    // `?next=` is one of those: nothing is sent, and nothing still waiting is.
    if (booted) setDisabled(true); // it already is; this page must not depend on that
    lastPath = null;
    pending = [];
    held = [];
    return;
  }
  if (path === lastPath) return;

  // The first measured page of this document: the only one that can have been
  // reached by a tagged link, and where the visit's entry is decided.
  const first = !booted;
  let campaign: Campaign | null = null;
  let entryReferrer: string | null = null;
  let followed = false;
  if (first) {
    campaign = campaignFromSearch(window.location.search);
    const load = readLanding({
      campaign,
      referrer: document.referrer,
      pageOrigin: window.location.origin,
      stored: readStoredEntry(),
      now: Date.now(),
    });
    entry = load.entry;
    entryReferrer = load.referrer;
    followed = load.followed;
    stripCampaignFromAddressBar();
  }
  // Each page view keeps the entry fresh, like the session it stands for.
  if (entry) storeEntry(entry);

  // The previous public page when the visitor came straight from one; on the
  // first view, the site they arrived from; otherwise our own root, which GA
  // reads as an internal hop rather than a referral.
  const referrer =
    (lastPath ? pageLocation(lastPath) : null) ?? entryReferrer ?? `${ANALYTICS_ORIGIN}/`;
  if (first) boot();

  page = {
    page_location: pageLocation(path),
    page_title: analyticsPageTitle(path),
    page_referrer: referrer,
  };
  // Pinned for the one event the tag sends by itself (engagement time).
  gtag("set", page);
  // The campaign tags ride on the page view that lands them, and only there:
  // that is where Google reads a session's source.
  emit("page_view", {
    ...page,
    page_location: pageLocation(path, campaign),
    ...eventParams(entryParams()),
  });
  lastPath = path;

  // A landing on the roundup is a click on a link to it — the number asked of
  // every post. Not a reload, not a visit that walked here from another page
  // of the site, and not the way back from signing in (`followed`).
  if (first && pathname === landing && path === "/weekly/" && followed && arrivedByNavigation()) {
    send("roundup_arrival", { week_id: arrivalWeek(window.location.hash, campaign) });
  }

  // Events raised before this page's view went out (a mount effect of the page
  // runs ahead of this one) follow it; any left from another page are dropped.
  const waiting = pending;
  pending = [];
  for (const event of waiting) {
    if (event.path === path) send(event.name, event.params);
  }
}

/**
 * Sends an event about the page in the address bar. A no-op wherever that
 * page isn't measured (another host, Do Not Track, a member page), so callers
 * never check. Safe to call from a mount effect: an event raised before its
 * page's view has been sent waits for it, so the page view is always first.
 *
 * Parameters are sent as given (cut to GA's length): pass ids, names and
 * labels, never a URL of this site, an address or anything typed by the
 * visitor.
 */
export function trackEvent(name: AnalyticsEvent, params: EventParams = {}): void {
  if (typeof window === "undefined" || !active()) return;
  const path = currentPath(window.location.pathname);
  if (!path) return;
  if (booted && path === lastPath) send(name, params);
  else if (pending.length < MAX_PENDING) pending.push({ path, name, params });
}

/**
 * Click handlers for a link that reports when it is followed: a plain click
 * (which covers ctrl/cmd-click) and a middle click, the two ways a link opens
 * that the page can see. Spread onto the `<a>` or `<Link>`.
 */
export function onLinkClick(track: () => void): {
  onClick: () => void;
  onAuxClick: (event: { button: number }) => void;
} {
  return {
    onClick: track,
    onAuxClick: (event) => {
      if (event.button === 1) track();
    },
  };
}
