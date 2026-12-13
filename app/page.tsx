import type { Metadata } from "next";

import { DonateButton } from "@/components/DonateButton";
import { JsonLd } from "@/components/JsonLd";
import {
  ChallongeMark,
  DiscordSourceMark,
  FaceitMark,
  LeagueOSMark,
  StartggMark,
} from "@/components/brand/ProviderMark";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";
import {
  FEATURED_GAMES,
  HOME_DESCRIPTION,
  HOME_TITLE,
  previewMetadata,
  tournamentListPath,
} from "@/lib/seo-shared";

export const metadata: Metadata = {
  // Absolute: the root layout's " - The Fault Foundation" template would
  // otherwise be appended. Brand first, then what the site is for.
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  ...previewMetadata({ title: HOME_TITLE, description: HOME_DESCRIPTION, url: "/" }),
};

/**
 * The Esports Commons landing page — the front door for members. Static by
 * design (no session read, so it stays cacheable and off the Worker CPU
 * budget); the hero swaps signed-in vs signed-out CTAs with the same pre-paint
 * `data-auth` attribute the header uses (.ff-auth-when-in / .ff-auth-when-out),
 * never a per-request render. All styling is §15 of styles/theme.css.
 *
 * The signed-out pair is load-bearing, not decoration: the header deliberately
 * carries NO signed-out control (see HeaderAuthButton), so this hero is the
 * only sign-in affordance on the front door. Removing it leaves a logged-out
 * visitor with no way in — which is exactly what happened when it was dropped
 * in 255aaa0. If the hero CTAs are ever restyled, keep both branches.
 *
 * Every section is a BUBBLE (.ff-home-bubble), matching the portal's card
 * vocabulary — see docs/dashboard-guide.md. The landing page can't use the
 * dashboard's <Bubble> component directly: that one is sized by the `.ff-dash`
 * density tokens, which don't exist out here, so .ff-home-bubble is the same
 * shape rebuilt on the marketing type scale.
 */

// Real product screenshots, in place of the hand-drawn feed panel this hero
// used to render in markup. A mock is cheap to keep in sync but it is also a
// drawing of the product rather than the product; these are captures of the
// live Esports Commons, so the front door shows what a member actually gets.
//
// Plain <img> is the site convention (next.config.ts turns image optimization
// off), and every shot is cropped by its frame (.ff-home-shot) rather than
// pre-cropped as a file, so re-capturing one is a drop-in replacement with no
// markup change. Files live in public/screenshots/.
const SHOT_HERO = {
  src: "/screenshots/tournaments-list.jpg",
  alt: "The Esports Commons tournaments tab: a featured tournament banner above a grid of tournament cards drawn from start.gg and FACEIT, each showing its art, date, entrant count and registration status.",
};

// Beside "Why we built this", where the argument for the project is made — the
// bracket page is the proof of it, so it sits next to the prose rather than in
// a gallery of its own.
const SHOT_WHY = {
  src: "/screenshots/tournament-detail.jpg",
  alt: "A tournament page on the Esports Commons showing the advancing teams with their school logos, an About section, and a details panel listing game, dates, entrants, stream and organizer.",
};

// The platforms we read, each with its own brand glyph. Marks are the same
// inline SVGs the tournament cards and OAuth buttons use
// (components/brand/ProviderMark), so they can't render broken and need no
// network fetch.
const SOURCES: { key: string; name: string; Mark: () => React.ReactNode }[] = [
  { key: "challonge", name: "Challonge", Mark: ChallongeMark },
  { key: "faceit", name: "FACEIT", Mark: FaceitMark },
  { key: "startgg", name: "start.gg", Mark: StartggMark },
  { key: "leagueos", name: "LeagueOS", Mark: LeagueOSMark },
  { key: "discord", name: "Discord", Mark: DiscordSourceMark },
];

// The "Our goal" box: three divided columns, each an eyebrow + icon-left header
// + body, with an optional CTA pinned to the bottom.
const GOALS: {
  eyebrow: string;
  title: string;
  body: string;
  icon: "heart" | "code" | "layers";
  accent?: boolean;
  cta?: "donate" | "github";
}[] = [
  {
    eyebrow: "How it stays free",
    title: "Not-for-profit",
    body: "No premium tier, no ads, and we don't sell your data. As a nonprofit, donations support future development, other projects, and scholarships for students.",
    icon: "heart",
    accent: true,
    cta: "donate",
  },
  {
    eyebrow: "Community contributions",
    title: "Open-sourced",
    body: "Open-sourced for maximum transparency and to support community contributions. Want a new feature or need to report a bug? Submit a PR or issue on our GitHub.",
    icon: "code",
    cta: "github",
  },
  {
    eyebrow: "Our goal",
    title: "Unified under one",
    body: "One schedule is the goal. We want every upcoming match across every platform viewable from one source, with all matches, statistics, and rosters together.",
    icon: "layers",
  },
];

function GoalIcon({ icon }: { icon: "heart" | "code" | "layers" }) {
  if (icon === "heart") {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 21.593c-5.63-5.539-11-10.297-11-14.402 0-3.791 3.068-5.191 5.281-5.191 1.312 0 4.151.501 5.719 4.457 1.59-3.968 4.464-4.447 5.726-4.447 2.54 0 5.274 1.621 5.274 5.181 0 4.069-5.136 8.625-11 14.402z" />
      </svg>
    );
  }
  if (icon === "code") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 18l-6-6 6-6M15 6l6 6-6 6" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3z" />
      <path d="M3 12l9 4.5 9-4.5" />
      <path d="M3 16.5l9 4.5 9-4.5" />
    </svg>
  );
}

export default function CommonsPage() {
  return (
    <main id="wp--skip-link--target" className="ff-main ff-main--home">
      {/* Who publishes this site and what it's called — the Organization and
          WebSite records search engines use for the site name and knowledge
          panel. Static data, so the page stays static. */}
      <JsonLd data={[organizationJsonLd(), websiteJsonLd()]} />

      {/* ---------- Hero ---------- */}
      <section className="ff-container ff-section ff-section--hero">
        <div className="ff-card ff-home-bubble ff-home-hero">
          <div className="ff-home-hero__copy">
            <h1 className="ff-home-hero__title">
              One place for
              <br />
              <span className="ff-home-accent">every bracket</span>
            </h1>
            <p className="ff-home-hero__lede">
              The Esports Commons reads Challonge, FACEIT, start.gg, LeagueOS, and
              Discord into one feed, so your matches, your record, and your
              team&rsquo;s schedule live together with no tabs, no spreadsheets,
              and no missed check-ins.
            </p>

            <div className="ff-home-hero__cta ff-auth-when-out">
              <a className="ff-btn ff-btn--accent" href="/login/">
                Log in to the Esports Commons
              </a>
              <a className="ff-btn ff-btn--outline" href="/signup/">
                Create an account
              </a>
            </div>
            <div className="ff-home-hero__cta ff-auth-when-in">
              <a className="ff-btn ff-btn--accent" href="/home/">
                Open the Esports Commons
              </a>
            </div>

            <p className="ff-home-hero__note">Free for everyone</p>
          </div>

          <div className="ff-home-shot ff-home-shot--hero">
            <img className="ff-home-shot__img" src={SHOT_HERO.src} alt={SHOT_HERO.alt} />
          </div>
        </div>
      </section>

      {/* ---------- Sources strip ---------- */}
      <section className="ff-container ff-section">
        <div className="ff-card ff-home-bubble ff-home-sources">
          <span className="ff-home-sources__label">Reads results from</span>
          {SOURCES.map(({ key, name, Mark }) => (
            <span key={key} className="ff-home-sources__mark">
              <span
                className={`ff-home-sources__logo ff-home-sources__logo--${key}`}
                aria-hidden="true"
              >
                <Mark />
              </span>
              {name}
            </span>
          ))}
          <span className="ff-home-sources__mark ff-home-sources__mark--soon">
            More coming
          </span>
        </div>
      </section>

      {/* ---------- Find a tournament ----------
          Plain links into the public list and its per-game views: the
          homepage is where crawlers start, and without these the tournament
          pages were reachable only through the sitemap. The games are a fixed
          list (FEATURED_GAMES) because this page reads no data. */}
      <section className="ff-container ff-section">
        <div className="ff-card ff-home-bubble ff-home-browse">
          <div className="ff-home-browse__head">
            <h2 className="ff-home-browse__title">Find a tournament</h2>
            <p className="ff-home-browse__body">
              Upcoming brackets, standings and results from every platform,
              open to everyone, no account needed.
            </p>
          </div>
          <ul className="ff-home-browse__games">
            {FEATURED_GAMES.map((game) => (
              <li key={game}>
                <a className="ff-home-browse__game" href={tournamentListPath({ game })}>
                  {game}
                </a>
              </li>
            ))}
          </ul>
          <a className="ff-btn ff-btn--outline ff-home-browse__all" href="/tournaments/">
            Browse all tournaments →
          </a>
        </div>
      </section>

      {/* ---------- Three divided columns inside one bubble ---------- */}
      <section className="ff-container ff-section">
        <div className="ff-card ff-home-bubble ff-home-bubble--flush">
          <div className="ff-home-goals">
            {GOALS.map((goal) => (
              <article key={goal.title} className="ff-home-goal">
                <div className="ff-home-goal__head">
                  <span
                    className={`ff-home-goal__icon${goal.accent ? " ff-home-goal__icon--accent" : ""}`}
                  >
                    <GoalIcon icon={goal.icon} />
                  </span>
                  <div className="ff-home-goal__headings">
                    <span className="ff-home-goal__eyebrow">{goal.eyebrow}</span>
                    <h3 className="ff-home-goal__title">{goal.title}</h3>
                  </div>
                </div>
                <p className="ff-home-goal__body">{goal.body}</p>
                {goal.cta === "donate" && (
                  <div className="ff-home-goal__cta">
                    <DonateButton />
                  </div>
                )}
                {goal.cta === "github" && (
                  <div className="ff-home-goal__cta">
                    <a
                      className="ff-btn ff-btn--outline"
                      href="https://github.com/FaultFoundation/commons"
                      target="_blank"
                      rel="noreferrer"
                    >
                      View on GitHub →
                    </a>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Why we built this (screenshot left, argument right) ---------- */}
      <section className="ff-container ff-section">
        <div className="ff-card ff-home-bubble ff-home-why">
          <div className="ff-home-shot ff-home-shot--why">
            <img className="ff-home-shot__img" src={SHOT_WHY.src} alt={SHOT_WHY.alt} loading="lazy" />
          </div>
          <div className="ff-home-why__body">
            <h2 className="ff-home-why__head">Why we built this</h2>
            <p>
              Every season we watched programs miss deadlines, forget matches,
              and rebuild databases with students rapidly filtering out. Every
              site hosts better and better, but tournaments are getting split
              between more and more accounts.
            </p>
            <p>
              We introduced the Esports Commons to unify all tournaments into
              one view. As we expand, we hope this project will make esports
              more manageable for the largest schools to the newest teams.
            </p>
            <p className="ff-home-why__sig">
              The Fault Foundation
              <span>Gamers Supporting Students</span>
            </p>
          </div>
        </div>
      </section>

      {/* ---------- Program directors ---------- */}
      <section className="ff-container ff-section">
        <div className="ff-card ff-home-bubble ff-home-program">
          <div>
            <h2 className="ff-home-program__title">Run a program? Talk to us.</h2>
            <p className="ff-home-program__body">
              We&rsquo;re onboarding school programs onto the Esports Commons and
              shaping the hosting tools around what they actually need.
            </p>
          </div>
          <a className="ff-btn ff-btn--outline" href="https://discord.com/invite/76D4TAdymH">
            Get in touch
          </a>
        </div>
      </section>
    </main>
  );
}
