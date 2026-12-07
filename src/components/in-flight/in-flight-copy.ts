/**
 * Every word In flight shows about a lane or a reason, in one place — plain
 * language first, the forge's term only where the reader will meet it on
 * GitHub anyway. The page never says "PR" without having said what it is.
 */
import type { Lane, Reason } from "@/lib/in-flight/model";

export const LANE_COPY: Record<Lane, { name: string; what: string; who: string }> = {
  local: {
    name: "Only on a computer",
    what: "Written, but no server has a copy. Lost if that machine or folder goes.",
    who: "An agent must push it",
  },
  waiting: {
    name: "Waiting to be checked",
    what: "Proposed as a pull request. The automatic check has not finished yet.",
    who: "The robot's turn",
  },
  failed: {
    name: "Check failed",
    what: "The automatic check tried it and something broke, or it clashes with newer work.",
    who: "An agent must fix it",
  },
  you: {
    name: "Needs you",
    what: "Parked for a person: a draft, a hold, or a review only you can give.",
    who: "Your call",
  },
  ready: {
    name: "Ready to merge",
    what: "Checked and green. Merging puts it into main, the version that goes live.",
    who: "Merge it",
  },
  merged: {
    name: "Merged, not live",
    what: "In main, but the site still runs older code.",
    who: "Deploy pending",
  },
};

export const REASON_COPY: Record<Reason, string> = {
  unpushed: "Never pushed",
  not_checked: "Not checked yet",
  checking: "Being checked",
  retrying: "Check will retry",
  check_failed: "Check failed",
  conflict: "Clashes with main",
  draft: "Draft",
  hold: "On hold",
  review_required: "Needs your review",
  changes_requested: "Changes requested",
  green: "Green",
  no_checks: "No checks configured",
  behind_live: "Not deployed",
};

/** The journey, for the "where is it" strip in the detail sheet. */
export const STEPS = ["Written", "Pushed", "Checked", "Merged", "Live"] as const;
export const LANE_STEP: Record<Lane, number> = {
  local: 0,
  waiting: 1,
  failed: 1,
  you: 1,
  ready: 2,
  merged: 3,
};

export const GLOSSARY: { term: string; meaning: string }[] = [
  {
    term: "Push",
    meaning: "Upload commits from a computer to the server, so they are safe and visible.",
  },
  { term: "Pull request", meaning: "A proposed change, waiting to be accepted into main." },
  { term: "Check", meaning: "A robot builds the app and runs its tests on the proposed change." },
  { term: "Merge", meaning: "Accept the change into main — the version that gets deployed." },
  { term: "Deploy", meaning: "Put main onto the server, so the website actually shows it." },
];
