import type { ReactNode } from "react";
import { cookies } from "next/headers";

import { SignInLink } from "@/components/auth/SignInLink";
import { SignOutButton } from "@/components/auth/SignOutButton";
import {
  DashboardNav,
  type NavChild,
  type NavItem,
} from "@/components/dashboard/DashboardNav";
import { DashboardRail } from "@/components/dashboard/DashboardRail";
import { DashboardFrame } from "@/components/dashboard/DashboardFrame";
import { DensityCookie } from "@/components/dashboard/accounts/DensityCookie";
import { isAdminUnlocked } from "@/lib/admin-unlock";
import { DENSITY_COOKIE, asDensity, type Density } from "@/lib/density";
import { getProfileCached } from "@/lib/registration";
import { getSessionCached } from "@/lib/session";
import { getStaffRoles } from "@/lib/staff";
import {
  canAny,
  type StaffCapability,
  type StaffRole,
} from "@/lib/staff-shared";

/** Top-level rail keys. Statistics is not among them — it is a sub-tab of the
    Experimental group, so its page passes `active="experimental"` with an
    `activeChild`. Home is top-level: it is where sign-in lands, so it leads the
    rail rather than sitting inside a group the member has to open. */
export type DashboardNavKey =
  | "home"
  | "schedule"
  | "tournaments"
  | "weekly"
  | "teams"
  | "overfault"
  | "account"
  | "experimental"
  | "admin";

/** Items without an href have no page yet: rendered dimmed and inert. */
const NAV_ITEMS: NavItem[] = [
  // First, and top-level: /home/ is the post-sign-in landing page and the
  // AdminGate's redirect target, so the rail's own entry for it has to be
  // reachable in one click rather than behind the Experimental dropdown.
  { key: "home", label: "Home", href: "/home/" },
  { key: "schedule", label: "Schedule", href: "/schedule/" },
  { key: "tournaments", label: "Tournaments", href: "/tournaments/" },
  // What started each week, per game. Public like the tournament pages, and
  // beside them because it is a view onto the same list.
  { key: "weekly", label: "Weekly Roundup", href: "/weekly/" },
  { key: "teams", label: "Teams", href: "/teams/" },
  // League registration (school verification, Discord + Blizzard, a team).
  // Signing up no longer routes anyone through it, so the rail is where it is
  // found — outlined in the brand yellow like the header's Commons pill.
  { key: "overfault", label: "Overfault", href: "/overfault/", tone: "brand" },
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

/**
 * The Admin group's sub-tabs and the capability each one needs. A staff member
 * only sees the children their roles unlock: a moderator gets Support + Teams
 * (read-only), an owner/admin also gets Staff, a tournament admin only
 * Tournaments. The page-level gate is still the real boundary — this just keeps
 * the rail from offering tabs that would immediately redirect.
 */
const ADMIN_CHILDREN: (NavChild & { capability: StaffCapability })[] = [
  { key: "tickets", label: "Support", href: "/admin/tickets/", capability: "manageTickets" },
  {
    key: "verification",
    label: "Verification",
    href: "/admin/verification/",
    capability: "verifyMembers",
  },
  { key: "teams", label: "Teams", href: "/admin/teams/", capability: "viewTeams" },
  {
    key: "tournaments",
    label: "Tournaments",
    href: "/admin/tournaments/",
    capability: "manageTournaments",
  },
  { key: "staff", label: "Staff", href: "/admin/staff/", capability: "manageStaff" },
];

/** The Admin group for a viewer's roles, or null when they can see nothing. */
function adminItem(roles: StaffRole[]): NavItem | null {
  const children = ADMIN_CHILDREN.filter((child) =>
    canAny(roles, child.capability),
  ).map(({ key, label, href }) => ({ key, label, href }));
  return children.length ? { key: "admin", label: "Admin", children } : null;
}

/**
 * The member's bubble-density preference, cookie first.
 *
 * profiles.density is the source of truth, but reading D1 on every render of
 * every tab to place one attribute isn't worth it — the cookie caches it, and
 * setDensity rewrites both together. Only a cold cookie pays for the query;
 * the session is already resolved by the caller and reused here.
 */
async function resolveDensity(userId: string | null): Promise<Density> {
  const cached = (await cookies()).get(DENSITY_COOKIE)?.value;
  if (cached) return asDensity(cached);
  if (!userId) return asDensity(null);
  return asDensity((await getProfileCached(userId))?.density);
}

/**
 * Shared shell for the member portal: sidebar rail (nav + sign out, or sign in
 * on the public portal pages) beside the page content, inside the regular
 * site header/footer.
 * Member routes share this through app/(dashboard)/layout.tsx. The frame and
 * nav follow the pathname without reloading the shell on each tab click.
 * Standalone onboarding/invite pages can still provide explicit nav props.
 */
export async function DashboardShell({
  active,
  activeChild,
  surface,
  children,
}: {
  /** Omit for portal pages reached from cards rather than the nav. */
  active?: DashboardNavKey;
  /** The sub-tab key within a group (e.g. "tickets" under "admin"). */
  activeChild?: string;
  /** "technical" tightens radius/shadow/padding for the admin surface. */
  surface?: "technical";
  children: ReactNode;
}) {
  const session = await getSessionCached();
  const userId = session?.user.id ?? null;

  // Lands on .ff-dash, which is where the density tokens are defined.
  const [density, staffRoles] = await Promise.all([
    resolveDensity(userId),
    userId ? getStaffRoles(userId) : Promise.resolve<StaffRole[]>([]),
  ]);

  const admin = adminItem(staffRoles);
  const items = admin ? [...NAV_ITEMS, admin] : NAV_ITEMS;

  // Cookie read, no D1: cheap enough to do on every portal render, which is
  // what lets the rail prompt for two-factor before it expands the Admin
  // group. The dialog fetches the heavier 2FA details only once it opens.
  const adminLocked = admin != null && userId != null
    ? !(await isAdminUnlocked(userId))
    : false;

  return (
    <main id="wp--skip-link--target" className="ff-main ff-main--fill">
      {/* Signed out there is no saved preference to cache — writing the
          default here would mask the member's profiles.density after they
          sign in, since resolveDensity trusts the cookie first. */}
      {userId ? <DensityCookie value={density} /> : null}
      <DashboardFrame density={density} surface={surface}>
        <DashboardRail>
          <DashboardNav
            items={items}
            active={active}
            activeChild={activeChild}
            adminLocked={adminLocked}
          />
          <div className="ff-dash__foot">
            {userId ? <SignOutButton /> : <SignInLink />}
          </div>
        </DashboardRail>
        <div className="ff-dash__content">{children}</div>
      </DashboardFrame>
    </main>
  );
}
