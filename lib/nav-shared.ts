/**
 * The portal's navigation, as data. Pure, so the server shell
 * (components/dashboard/DashboardShell.tsx, the rail) and the site header
 * (components/MainNav.tsx, the phone menu) read the same list: on a phone the
 * rail is not shown and the header's menu is the only navigation, so a tab
 * added here appears in both.
 */

export type NavChild = { key: string; label: string; href: string };
export type NavItem = {
  key: string;
  label: string;
  /** Absent = no page yet (rendered dimmed) unless `children` is set. */
  href?: string;
  children?: NavChild[];
  /** "brand" outlines the tab in the accent yellow, like the header's Commons
      pill. An identity mark for one destination, not a state. */
  tone?: "brand";
};

/** Items without an href have no page yet: rendered dimmed and inert. The
    Admin group is not here: it depends on the viewer's staff roles, so the
    shell adds it (and hands it to the phone menu through lib/phone-menu.ts). */
export const PORTAL_NAV: NavItem[] = [
  { key: "schedule", label: "Schedule", href: "/schedule/" },
  { key: "tournaments", label: "Tournaments", href: "/tournaments/" },
  // What started each week, per game. Public like the tournament pages, and
  // beside them because it is a view onto the same list.
  { key: "weekly", label: "Weekly Roundup", href: "/weekly/" },
  // Route stays /account/ (many callbackURLs and OAuth redirects point at it);
  // only the label reads "Settings".
  { key: "account", label: "Settings", href: "/account/" },
  // Surfaces that are still being shaped live behind one group rather than
  // sitting among the finished tabs. The routes are unchanged — only where the
  // rail offers them moved. It is the second group after Admin, and the SAME
  // dropdown mechanism: a group is no longer an admin-only shape.
  {
    key: "experimental",
    label: "Experimental",
    children: [
      // Home, Teams and Overfault moved here on 2026-12-21 (Oscar): the top
      // level is for the primary public tabs. /home/ is still the landing
      // page after sign-in and AdminGate's redirect target; the group opens
      // itself when one of its pages is the current one.
      { key: "home", label: "Home", href: "/home/" },
      { key: "teams", label: "Teams", href: "/teams/" },
      // League registration (school verification, Discord + Blizzard, a team).
      // No longer outlined in yellow.
      { key: "overfault", label: "Overfault", href: "/overfault/" },
      // Grouped competition — the series/league rail that used to sit above
      // the /tournaments/ list, plus Discord-sourced tournaments.
      { key: "series", label: "Series", href: "/series/" },
      // The Player/Match split is browser-style tabs INSIDE the page (under
      // the profile header), not further rail children. Overwatch is the only
      // game today.
      { key: "statistics", label: "Statistics", href: "/statistics/" },
      // FACEIT opponent scouting — search any FACEIT OW player and read their
      // win rate by map (over the `faceit_*` search cache the ow-data Worker
      // fills). See the FACEIT scouting section of CLAUDE.md.
      { key: "scouting", label: "Scouting", href: "/scouting/" },
      // Organizer-built sign-up links: the Overfault checklist generalized
      // into requirement buckets anyone can pick for their own event.
      { key: "forms", label: "Sign-Up Forms", href: "/forms/" },
    ],
  },
];

/** Whether `pathname` is `href`'s page or a page beneath it. */
export function pathIsUnder(pathname: string, href: string): boolean {
  const base = href.replace(/\/$/, "");
  const path = pathname.replace(/\/$/, "");
  return path === base || path.startsWith(`${base}/`);
}

/** Pages outside the portal's tabs that the header still has to name. */
const OTHER_PAGES: ReadonlyArray<{ href: string; label: string }> = [
  { href: "/admin/", label: "Admin" },
  // The share-link form of a tournament page.
  { href: "/t/", label: "Tournaments" },
  { href: "/login/", label: "Sign In" },
  { href: "/signup/", label: "Sign Up" },
];

/**
 * The name the phone header shows for a page, which is also its menu button:
 * the tab the page belongs to. "Menu" where the page belongs to none (an
 * invite link, a 404), so the button always says something true.
 */
export function pageNameFor(pathname: string): string {
  if (pathname === "/" || pathname === "") return "Commons";
  for (const item of PORTAL_NAV) {
    if (item.href && pathIsUnder(pathname, item.href)) return item.label;
    const child = item.children?.find((c) => pathIsUnder(pathname, c.href));
    if (child) return child.label;
  }
  return OTHER_PAGES.find((page) => pathIsUnder(pathname, page.href))?.label ?? "Menu";
}
