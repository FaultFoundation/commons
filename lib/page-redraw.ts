// Browser-only: how a page draws itself again when its own after-paint refresh
// found something, without disturbing the pages the visitor goes back to
// (owner, 2026-12-31: "every time I open a tournament and go back, it tries to
// refresh again").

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
