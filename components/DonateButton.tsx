"use client";

/**
 * Donate control for the homepage "Not-for-profit" column.
 *
 * Reuses the site's existing GiveButter *floating* widget (id `pEZdY1`, mounted
 * once in app/layout.tsx and loaded by widgets.givebutter.com) instead of
 * embedding a second widget: pEZdY1 is a floating type, so an inline
 * `<givebutter-widget>` would render another fixed pill rather than an inline
 * button. Clicking here opens that same overlay imperatively (`openDonate`).
 * If a later build of the widget changes its insides and nothing can be
 * clicked, the button no-ops. Swap in a dedicated GiveButter "popup" widget
 * id here if one is created.
 */
/**
 * Opens the site's GiveButter overlay. Shared with the phone menu's Donate
 * button (components/MainNav.tsx): on a phone the floating pill is hidden,
 * because it would sit on the tournament list's search bar, and the menu's
 * button is the way in.
 *
 * The floating widget is two custom elements deep: `<givebutter-widget>`
 * holds a `<givebutter-button>`, whose own shadow root holds the real button
 * (`slot="invoker"`). Clicking that one is what opens the overlay, and it
 * works while the host is hidden (checked December 2026). The host itself
 * exposes no `open()` and ignores a click, so those are kept only as a
 * fallback in case a later build of the widget adds one.
 */
export function openDonate() {
  const gb = document.querySelector("givebutter-widget") as
    | (HTMLElement & { open?: () => void })
    | null;
  if (!gb) return;
  const invoker = gb.shadowRoot
    ?.querySelector("givebutter-button")
    ?.shadowRoot?.querySelector<HTMLElement>('[slot="invoker"]');
  if (invoker) invoker.click();
  else if (typeof gb.open === "function") gb.open();
  else gb.click();
}

export function DonateButton() {
  return (
    <button
      type="button"
      className="ff-btn ff-btn--accent"
      onClick={openDonate}
    >
      Donate
    </button>
  );
}
