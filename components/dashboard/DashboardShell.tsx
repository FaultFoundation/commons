import type { ReactNode } from "react";
import { cookies } from "next/headers";

import { SignOutButton } from "@/components/auth/SignOutButton";
import { LoadingBubble } from "@/components/PageLoading";
import { DashboardNav } from "@/components/dashboard/DashboardNav";
import { DashboardRail } from "@/components/dashboard/DashboardRail";
import { DashboardFrame } from "@/components/dashboard/DashboardFrame";
import { DensityCookie } from "@/components/dashboard/accounts/DensityCookie";
import { isAdminUnlocked } from "@/lib/admin-unlock";
import { DENSITY_COOKIE, asDensity, type Density } from "@/lib/density";
import { PORTAL_NAV, type NavChild, type NavItem } from "@/lib/nav-shared";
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
    `activeChild`. The tabs themselves are `PORTAL_NAV` (lib/nav-shared.ts),
    shared with the phone menu in the site header. */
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
 * Shared shell for the member portal: sidebar rail (nav, and sign out for
 * a member) beside the page content, inside the regular
 * site header/footer. On a phone the rail is not shown: the site header's menu
 * (components/MainNav.tsx) is the navigation there, from the same tab list.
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
  const items = admin ? [...PORTAL_NAV, admin] : PORTAL_NAV;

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
          {/* Nothing here signed out: a visitor isn't asked to sign in. */}
          {userId ? (
            <div className="ff-dash__foot">
              <SignOutButton />
            </div>
          ) : null}
        </DashboardRail>
        <div className="ff-dash__content">
          <LoadingBubble />
          {children}
        </div>
      </DashboardFrame>
    </main>
  );
}
