"use client";

/**
 * Site navigation, redesigned (ff- classes, styles/theme.css §6). Mirrored by
 * hand from the fault.foundation website repo's own MainNav.tsx — keep the
 * two in sync when either changes.
 *
 * Five top-level items, plus the header auth control: a Tournaments link to
 * the public list, an About dropdown for the marketing site's own pages
 * (About / News / Policies — all offsite from here), a Partners dropdown for
 * outbound partner destinations (currently just College Esports News), then
 * the Join Discord and Commons pills, then
 * the avatar — which only exists in the DOM's visible state when a session is
 * present. Tournaments is the header's crawlable link into the tournament
 * pages, which were otherwise reachable only through the sitemap; when the
 * website's copy gains it, there it must be the absolute
 * https://commons.fault.foundation/tournaments/. There is no signed-out header control at all; a logged-out
 * visitor signs in from the landing hero, the portal rail's "Sign in" on the
 * public tournament pages, or wherever this app's own auth pages send them.
 *
 * - Desktop: inline links right of the brand, two dropdowns, then the pills.
 * - Compact (768 to 1099px): hamburger opens a full-screen overlay; Escape and
 *   the close button dismiss it; scroll is locked via html.ff-no-scroll.
 * - Phone (767.98px and below): no hamburger. The bar is the logo, the name
 *   of the page, which is the menu button (a yellow chevron marks it), and a
 *   person icon: a sign-in link, or the account dropdown once signed in. The
 *   menu is ONE bubble under the bar holding the portal's tabs
 *   (lib/nav-shared.ts, the list the rail is built from; the rail itself is
 *   not shown on a phone), the Admin group for staff, the marketing site's
 *   links and the Join Discord and Donate buttons. That part is COMMONS-ONLY:
 *   the website has no portal tabs to offer, so its copy keeps its hamburger
 *   until its own phone header is designed.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { PORTAL_NAV, pageNameFor, pathIsUnder } from "@/lib/nav-shared";
import { withNext } from "@/lib/next-path";
import {
  PHONE_QUERY,
  readPhoneMenuAdmin,
  subscribePhoneMenuAdmin,
} from "@/lib/phone-menu";

import { HeaderAuthButton } from "./auth/HeaderAuthButton";
import { openDonate } from "./DonateButton";

type DropdownId = "about" | "partners";

/** Pages inside the About dropdown. All three live on the marketing site —
    Commons is its own page, so pathname matching never applies to any of
    them. */
const ABOUT_PAGES: ReadonlyArray<{ href: string; label: string }> = [
  { href: "https://fault.foundation/about/", label: "About" },
  { href: "https://fault.foundation/news/", label: "News" },
  { href: "https://fault.foundation/policies/", label: "Policies" },
];

/** Outbound partner destinations inside the Partners dropdown. */
const PARTNER_PAGES: ReadonlyArray<{ href: string; label: string }> = [
  { href: "https://collegeesportsnews.org/news/", label: "College Esports News" },
];

const DISCORD_URL = "https://discord.com/invite/76D4TAdymH";

function Chevron() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1.5 4L6 8L10.5 4" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * One header dropdown: a button that toggles a submenu of links. `openId` is
 * lifted to NavLinks so opening one dropdown closes the other, rather than
 * having two independently-tracked menus that can both be open at once.
 */
function NavDropdown({
  id,
  label,
  items,
  openId,
  setOpenId,
  pathname,
}: {
  id: DropdownId;
  label: string;
  items: ReadonlyArray<{ href: string; label: string }>;
  openId: DropdownId | null;
  setOpenId: (id: DropdownId | null) => void;
  pathname: string;
}) {
  const groupRef = useRef<HTMLLIElement>(null);
  const open = openId === id;

  // Close this dropdown on click outside / Escape.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!groupRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpenId]);

  return (
    <li ref={groupRef} className={`ff-nav__group${open ? " is-open" : ""}`}>
      {/* Both dropdowns' destinations are entirely offsite, so the trigger
          itself is never the current page. */}
      <button
        type="button"
        className="ff-nav__link"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpenId(open ? null : id)}
      >
        {label}
        <Chevron />
      </button>
      <ul className="ff-nav__submenu">
        {items.map((item) => (
          <li key={item.href}>
            <a
              href={item.href}
              aria-current={pathname === item.href ? "page" : undefined}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** Shared menu items (header + footer). */
function NavLinks() {
  const pathname = usePathname();
  const [openId, setOpenId] = useState<DropdownId | null>(null);

  const onTournaments = pathname === "/tournaments" || pathname.startsWith("/tournaments/");

  return (
    <>
      <li>
        <a
          className="ff-nav__link"
          href="/tournaments/"
          aria-current={onTournaments ? "page" : undefined}
        >
          Tournaments
        </a>
      </li>
      <NavDropdown
        id="about"
        label="About"
        items={ABOUT_PAGES}
        openId={openId}
        setOpenId={setOpenId}
        pathname={pathname}
      />
      <NavDropdown
        id="partners"
        label="Partners"
        items={PARTNER_PAGES}
        openId={openId}
        setOpenId={setOpenId}
        pathname={pathname}
      />
      <li className="ff-nav__cta">
        <a className="ff-btn" href={DISCORD_URL}>
          Join Discord
        </a>
      </li>
      <li className="ff-nav__cta">
        <a
          className="ff-btn ff-btn--brand"
          href="/"
          aria-current={pathname === "/" ? "page" : undefined}
        >
          Commons
        </a>
      </li>
      <li className="ff-nav__cta ff-auth-when-in">
        <HeaderAuthButton />
      </li>
    </>
  );
}

/** Stroke icons for the phone menu's rows, by tab key. */
const MENU_ICONS: Record<string, ReactNode> = {
  schedule: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 2.8v4M16 2.8v4" />
    </>
  ),
  tournaments: (
    <path d="M7.5 4h9v6a4.5 4.5 0 0 1-9 0zM7.5 5.5H4v1.8A3.4 3.4 0 0 0 7.6 10.6M16.5 5.5H20v1.8a3.4 3.4 0 0 1-3.6 3.3M12 14.5V18M8.5 20.5h7" />
  ),
  weekly: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="3" />
      <path d="M8 8.5h8M8 12.5h8M8 16.5h4.5" />
    </>
  ),
  account: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9" />
    </>
  ),
  admin: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
};

function MenuIcon({ name }: { name: string }) {
  return (
    <svg
      className="ff-pmenu__icon"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {MENU_ICONS[name]}
    </svg>
  );
}

/** A chevron that points down, or up when `up`. */
function Caret({ up = false, size = 18 }: { up?: boolean; size?: number }) {
  return (
    <svg
      className="ff-pmenu__caret"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={up ? "M5 15l7-7 7 7" : "M5 9l7 7 7-7"} />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20.5c1-4 4-5.8 7.5-5.8s6.5 1.8 7.5 5.8" />
    </svg>
  );
}

/**
 * The phone menu: one bubble under the header bar. Mounted only while open, so
 * it adds nothing to a page's HTML and the wide layouts never carry it.
 *
 * Portal links are client navigations (`Link`), which keep the portal shell
 * mounted; none prefetch, because the menu repeats on every page and a
 * prefetch is a Worker render.
 */
function PhoneMenu({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  // The Admin group, when the portal shell on this page published one.
  const admin = useSyncExternalStore(
    subscribePhoneMenuAdmin,
    readPhoneMenuAdmin,
    () => null,
  );
  const [adminOpen, setAdminOpen] = useState(() => pathIsUnder(pathname, "/admin/"));
  const tabs = PORTAL_NAV.filter((item) => item.href);
  const groups = PORTAL_NAV.filter((item) => item.children?.length);
  const current = (href: string) => (pathIsUnder(pathname, href) ? "page" : undefined);

  return (
    <>
      <div className="ff-pmenu__scrim" aria-hidden="true" onClick={onClose} />
      <div className="ff-pmenu" id="ff-pmenu">
        {tabs.map((item) => (
          <Link
            key={item.key}
            className="ff-pmenu__row"
            href={item.href!}
            prefetch={false}
            aria-current={current(item.href!)}
            onClick={onClose}
          >
            <MenuIcon name={item.key} />
            {item.label}
          </Link>
        ))}
        {admin ? (
          <>
            <button
              type="button"
              className="ff-pmenu__row"
              aria-expanded={adminOpen}
              onClick={() => {
                // Locked: the two-factor step-up comes before the sub-tabs, as
                // it does on the rail. The dialog is the rail's own.
                if (admin.locked) {
                  onClose();
                  admin.unlock();
                  return;
                }
                setAdminOpen((v) => !v);
              }}
            >
              <MenuIcon name="admin" />
              <span className="ff-pmenu__grow">{admin.item.label}</span>
              <Caret up={adminOpen} />
            </button>
            {adminOpen
              ? admin.item.children?.map((child) => (
                  <Link
                    key={child.key}
                    className="ff-pmenu__row ff-pmenu__row--child"
                    href={child.href}
                    prefetch={false}
                    aria-current={current(child.href)}
                    onClick={onClose}
                  >
                    {child.label}
                  </Link>
                ))
              : null}
          </>
        ) : null}

        {groups.map((group) => (
          <section key={group.key} className="ff-pmenu__section">
            <h2 className="ff-pmenu__label">{group.label}</h2>
            <div className="ff-pmenu__grid">
              {group.children!.map((child) => (
                <Link
                  key={child.key}
                  className="ff-pmenu__link"
                  href={child.href}
                  prefetch={false}
                  aria-current={current(child.href)}
                  onClick={onClose}
                >
                  {child.label}
                </Link>
              ))}
            </div>
          </section>
        ))}

        <section className="ff-pmenu__section">
          <h2 className="ff-pmenu__label">The Fault Foundation</h2>
          <div className="ff-pmenu__grid ff-pmenu__grid--site">
            {[...ABOUT_PAGES, ...PARTNER_PAGES].map((page) => (
              <a key={page.href} className="ff-pmenu__link" href={page.href}>
                {page.label}
              </a>
            ))}
          </div>
        </section>

        <div className="ff-pmenu__actions">
          <a className="ff-pmenu__pill ff-pmenu__pill--fill" href={DISCORD_URL}>
            Join Discord
          </a>
          <button
            type="button"
            className="ff-pmenu__pill"
            onClick={() => {
              onClose();
              openDonate();
            }}
          >
            Donate
          </button>
        </div>
      </div>
    </>
  );
}

/** Header navigation: inline links, the hamburger overlay on a tablet, and the
    phone bar with its menu. */
export function HeaderNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // The phone menu. Separate from the tablet overlay's `open`: the two are
  // different controls at different widths, and only one is ever on screen.
  const [menuOpen, setMenuOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("ff-no-scroll", open || menuOpen);
    if (open) closeButtonRef.current?.focus();
    return () => document.documentElement.classList.remove("ff-no-scroll");
  }, [open, menuOpen]);

  // A client navigation leaves this header mounted: the menu closes behind it.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // Escape closes the phone menu, and so does the window growing past phone
  // width, where the menu is no longer drawn but would still hold the scroll.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    const query = window.matchMedia(PHONE_QUERY);
    const onWidth = () => {
      if (!query.matches) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    query.addEventListener("change", onWidth);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      query.removeEventListener("change", onWidth);
    };
  }, [menuOpen]);

  const close = () => {
    setOpen(false);
    openButtonRef.current?.focus();
  };
  // Signing in from an auth page should not come back to that auth page.
  const onAuthPage = pathIsUnder(pathname, "/login/") || pathIsUnder(pathname, "/signup/");

  return (
    <nav
      className="ff-nav"
      aria-label="Navigation"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) close();
      }}
    >
      {/* Phone only (the stylesheet hides it from 768px up). */}
      <div className="ff-pbar">
        <button
          ref={menuButtonRef}
          type="button"
          className="ff-pbar__page"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? "ff-pmenu" : undefined}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span className="ff-pbar__name">{pageNameFor(pathname)}</span>
          <Caret up={menuOpen} size={19} />
        </button>
        <a
          className="ff-pbar__person ff-auth-when-out"
          href={onAuthPage ? "/login/" : withNext("/login/", pathname)}
          aria-label="Sign in"
        >
          <PersonIcon />
        </a>
        <span className="ff-pbar__account ff-auth-when-in">
          <HeaderAuthButton />
        </span>
      </div>
      {menuOpen ? (
        <PhoneMenu pathname={pathname} onClose={() => setMenuOpen(false)} />
      ) : null}
      <button
        ref={openButtonRef}
        type="button"
        className="ff-nav__open"
        aria-haspopup="dialog"
        aria-label="Open menu"
        onClick={() => setOpen(true)}
      >
        <svg
          width="24"
          height="24"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M5 5v1.5h14V5H5z" />
          <path d="M5 12.8h14v-1.5H5v1.5z" />
          <path d="M5 19h14v-1.5H5V19z" />
        </svg>
      </button>
      <div
        className={`ff-nav__container${open ? " is-open" : ""}`}
        role={open ? "dialog" : undefined}
        aria-modal={open || undefined}
        aria-label={open ? "Menu" : undefined}
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="ff-nav__close"
          aria-label="Close menu"
          onClick={close}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
          >
            <path d="m13.06 12 6.47-6.47-1.06-1.06L12 10.94 5.53 4.47 4.47 5.53 10.94 12l-6.47 6.47 1.06 1.06L12 13.06l6.47 6.47 1.06-1.06L13.06 12Z" />
          </svg>
        </button>
        <ul className="ff-nav__list">
          <NavLinks />
        </ul>
      </div>
    </nav>
  );
}
