// The stage a tournament is at, as every public page names it:
//
//   Announced > Sign Up > Sign Up Closed > Live > Concluded   (or Cancelled)
//
// `status` (lib/tournaments-shared.ts, `deriveStatus` for scraped rows) says
// whether a tournament has started or ended. Everything before the start used
// to be one status, "registration", labelled "Registration Open" whether or
// not anyone could still sign up. This module splits that time by what the
// platform says about sign-ups. Pure and import-free: server pages, client
// components and tests all read it, so the tag, the page title, the Event
// markup and the sitemap cannot disagree.

export type TournamentStage =
  | "draft"
  | "announced"
  | "signup"
  | "signup_closed"
  | "live"
  | "concluded"
  | "cancelled";

export const TOURNAMENT_STAGE_LABELS: Record<TournamentStage, string> = {
  draft: "Draft",
  announced: "Announced",
  signup: "Sign Up",
  signup_closed: "Sign Up Closed",
  live: "Live",
  concluded: "Concluded",
  cancelled: "Cancelled",
};

/**
 * The platform's own answer to "can people sign up?", as of the last read:
 *
 * - `open`: yes. start.gg says so for the tournament and for at least one
 *   event of this game (or, where that was not read, someone is entered),
 *   FACEIT's championship status takes entries, or our own staff opened the
 *   tournament.
 * - `closed`: no, and someone is entered, so sign-ups have been open.
 * - `unopened`: no, and nobody is entered.
 *
 * start.gg gives no opening time, so whether anyone is entered is the only
 * thing that tells "closed early" from "not open yet".
 */
export type SignUpAnswer = "open" | "closed" | "unopened";

/** What the stage is read from. Times are epoch ms; absent means unknown. */
export type StageFacts = {
  status: string;
  registrationOpensAt?: number | null;
  registrationClosesAt?: number | null;
  /** Null or absent when the platform gives no answer. */
  signUps?: SignUpAnswer | null;
};

/**
 * Where sign-ups stand for a tournament that has not started, which on start.gg
 * can be past its start time (`deriveStatus`).
 *
 * - An opening time still ahead: announced.
 * - A closing time that has passed: closed, even where the platform's last
 *   answer was "open" (that answer is as old as the last read; the time is
 *   not).
 * - Then the platform's answer (`SignUpAnswer`), which beats a closing time
 *   still ahead: organizers close early, and list dates before they open.
 * - No answer, and a closing time ahead: open.
 * - Nothing known: announced, which claims nothing about sign-ups. An unknown
 *   is never shown as open.
 */
function signUpStage(t: StageFacts, now: number): "announced" | "signup" | "signup_closed" {
  if (t.registrationOpensAt != null && t.registrationOpensAt > now) return "announced";
  if (t.registrationClosesAt != null && t.registrationClosesAt <= now) return "signup_closed";
  if (t.signUps === "closed") return "signup_closed";
  if (t.signUps === "unopened") return "announced";
  return t.signUps === "open" || t.registrationClosesAt != null ? "signup" : "announced";
}

export function tournamentStage(t: StageFacts, now: number): TournamentStage {
  switch (t.status) {
    case "completed":
      return "concluded";
    case "cancelled":
      return "cancelled";
    case "active":
      return "live";
    case "draft":
      return "draft";
    // Our own tournaments: entries are in and the bracket is being drawn up.
    case "seeding":
      return "signup_closed";
    default:
      return signUpStage(t, now);
  }
}

/**
 * Whether someone can sign up right now. Before the start that is the Sign Up
 * stage; once live it takes a closing time still ahead (late registration)
 * that the platform does not contradict.
 */
export function signUpsOpen(t: StageFacts, now: number): boolean {
  const stage = tournamentStage(t, now);
  if (stage === "signup") return true;
  return (
    stage === "live" &&
    t.registrationClosesAt != null &&
    t.registrationClosesAt > now &&
    (t.signUps ?? "open") === "open"
  );
}

/** The two stages drawn as the green "go" tag. */
export function isGoStage(stage: TournamentStage): boolean {
  return stage === "signup" || stage === "live";
}
