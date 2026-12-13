"use client";

import { usePathname } from "next/navigation";

import { withNext } from "@/lib/next-path";

/**
 * A sign-in link that brings the visitor back to the page they are on.
 *
 * Client-side on purpose: it lives in the persistent dashboard shell and the
 * series chrome, neither of which re-renders on client navigation, so a `next`
 * computed on the server would keep pointing at the first page opened.
 * `usePathname()` is the encoded path (`/tournaments/startgg%3A1%3Ag2/`), which
 * `withNext` encodes once more and /login/ decodes once — the round trip lands
 * on the same URL. A plain `<a>`, not `Link`: the login page is a full
 * navigation, like the sign-in links on /join/ and /f/.
 *
 * Outline, not blue: it navigates rather than committing a change (see the
 * button standard in docs/dashboard-guide.md).
 */
export function SignInLink({
  label = "Sign in",
  small = false,
}: {
  label?: string;
  /** `ff-btn--sm`, for links that stand in for a small action button. */
  small?: boolean;
}) {
  const pathname = usePathname();
  return (
    <a
      className={small ? "ff-btn ff-btn--outline ff-btn--sm" : "ff-btn ff-btn--outline"}
      href={withNext("/login/", pathname || null)}
    >
      {label}
    </a>
  );
}
