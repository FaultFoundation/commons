/**
 * The one thing the phone menu cannot work out for itself: the Admin group.
 *
 * The phone menu lives in the site header (components/MainNav.tsx), which the
 * root layout renders for every page and which knows nothing about the
 * viewer. Whether there is an Admin group, which sub-tabs it holds and
 * whether it is behind the two-factor prompt are resolved by the portal shell
 * on the server (DashboardShell) and handed to the rail (DashboardNav). The
 * rail publishes them here, with a way to open its own two-factor dialog, and
 * the menu reads them. Outside the portal nothing is published and the menu
 * shows no Admin row, exactly as those pages show no rail.
 *
 * Browser-only module state. Like the rail's `adminLocked`, it decides what is
 * offered, never what is allowed: AdminGate and `requireAdminUnlock` are the
 * boundary.
 */

import type { NavItem } from "@/lib/nav-shared";

export type PhoneMenuAdmin = {
  item: NavItem;
  /** Staff without a current two-factor unlock: prompt before expanding. */
  locked: boolean;
  /** Opens the rail's two-factor dialog. */
  unlock: () => void;
};

let admin: PhoneMenuAdmin | null = null;
const listeners = new Set<() => void>();

export function publishPhoneMenuAdmin(next: PhoneMenuAdmin | null): void {
  admin = next;
  for (const listener of listeners) listener();
}

export function subscribePhoneMenuAdmin(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readPhoneMenuAdmin(): PhoneMenuAdmin | null {
  return admin;
}

/** The phone breakpoint, the same one styles/theme.css uses. */
export const PHONE_QUERY = "(max-width: 767.98px)";
