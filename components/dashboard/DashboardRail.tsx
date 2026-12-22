import type { ReactNode } from "react";

/**
 * The portal's nav rail.
 *
 * - 1024px and up: the vertical sidebar.
 * - 768 to 1023px: a pill bar above the content (the stylesheet does this; the
 *   pills wrap so every tab is visible).
 * - 767.98px and below: not shown. The site header's menu
 *   (components/MainNav.tsx) is the navigation on a phone, built from the same
 *   tab list (lib/nav-shared.ts). The rail stays mounted there, out of sight,
 *   because DashboardNav inside it owns the admin two-factor dialog.
 *
 * Until December 2026 a phone got this rail as a slide-out drawer behind its
 * own "Menu" button, under the header's hamburger: two menus on one screen.
 */
export function DashboardRail({ children }: { children: ReactNode }) {
  return (
    <aside className="ff-card ff-dash__nav" aria-label="Dashboard">
      {children}
    </aside>
  );
}
