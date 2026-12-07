/**
 * One-click project dispatch kinds — SSOT for the union that was previously
 * declared in ProjectActionButtons (client hook), the dispatch route's zod
 * schema, and its composePrompt signature. Plain constants module so both
 * client components and API routes can import it.
 */
export const PROJECT_DISPATCH_KINDS = [
  "fix_signal",
  "next_step",
  "diagnose_timeouts",
  "kickoff",
  // In flight (lib/in-flight): unblock a change that is stuck between written and live.
  "fix_main",
  "fix_pr",
  "rebase_pr",
  "push_branch",
] as const;
export type ProjectDispatchKind = (typeof PROJECT_DISPATCH_KINDS)[number];

/** The In flight kinds and what each needs to name. */
export const IN_FLIGHT_DISPATCH_KINDS = ["fix_main", "fix_pr", "rebase_pr", "push_branch"] as const;
export type InFlightDispatchKind = (typeof IN_FLIGHT_DISPATCH_KINDS)[number];

/** A git branch name as git itself allows it, minus anything a prompt could abuse. */
export const SAFE_BRANCH = /^(?!.*\.\.)(?!\/)[A-Za-z0-9._\/-]{1,200}$/;
