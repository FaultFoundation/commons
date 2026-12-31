// Browser-only: how often ONE visitor's browser starts the same after-paint
// refresh (owner, 2026-12-31: "every time I open a tournament and go back, it
// tries to refresh again", so 30 minutes per visitor, not every open), and how
// a page is redrawn when a refresh did find something.
//
// The scraper's own lease still bounds what all visitors together can cost
// (CLAUDE.md, "On-demand top-up refresh"). This is about not interrupting the
// person looking.

const MINUTE_MS = 60 * 1000;

/** A visitor starts the same refresh at most once in this long. */
export const VISITOR_REFRESH_MS = 30 * MINUTE_MS;
/** The same for a tournament being played now, where scores change by the
    minute and half an hour would show an old bracket. */
export const LIVE_VISITOR_REFRESH_MS = 5 * MINUTE_MS;

// One row for all of them, not one per tournament: entries stop mattering
// after VISITOR_REFRESH_MS, so each write drops the old ones and it stays small.
const STORE_KEY = "ff-refreshed";

/** Stands in when storage is blocked: the limit then lasts as long as the tab. */
let memory: Record<string, number> = {};

function read(): Record<string, number> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORE_KEY) ?? "{}");
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return memory;
    return { ...memory, ...(stored as Record<string, number>) };
  } catch {
    return memory;
  }
}

/** Whether this browser may start the refresh `key` again. A time in the
    future (the device's clock was set back) does not count as recent. */
export function refreshDue(key: string, everyMs: number, now = Date.now()): boolean {
  const last = read()[key];
  return !(typeof last === "number" && last <= now && now - last < everyMs);
}

/** Record that `key` was answered. Not called for a request that failed, so
    the next open tries again. */
export function markRefreshed(key: string, now = Date.now()): void {
  const kept = Object.entries(read()).filter(
    ([, at]) => typeof at === "number" && at <= now && now - at < VISITOR_REFRESH_MS,
  );
  memory = { ...Object.fromEntries(kept), [key]: now };
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(memory));
  } catch {
    // Blocked or full: `memory` holds it for this tab.
  }
}

type Router = { replace: (href: string, options?: { scroll?: boolean }) => void };

/**
 * Draws the page on screen again from the server, and only that page. Made
 * when a refresh starts; `stop` when its component goes.
 *
 * NOT `router.refresh()`: that also throws away every other page the browser
 * holds, so going back from a tournament loaded the whole list again, behind
 * its loading screen, and lost the visitor's place in it. Replacing the page
 * with itself fetches it fresh and leaves the list as it was left.
 *
 * A replace is a navigation, though, and a newer navigation cancels one still
 * loading. So once the visitor has clicked a link out of this page, `redraw`
 * does nothing: it would undo their click.
 */
export function pageRedraw(router: Router): { redraw: () => void; stop: () => void } {
  let leaving = false;
  const onClick = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || (link.target && link.target !== "_self")) return;
    const { origin, pathname, search } = window.location;
    if (link.origin === origin && `${link.pathname}${link.search}` !== `${pathname}${search}`) leaving = true;
  };
  document.addEventListener("click", onClick, true);
  return {
    redraw() {
      if (leaving) return;
      const { pathname, search, hash } = window.location;
      router.replace(`${pathname}${search}${hash}`, { scroll: false });
    },
    stop() {
      leaving = true;
      document.removeEventListener("click", onClick, true);
    },
  };
}
