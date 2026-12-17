/**
 * Who may make Loki create a GitHub repository, and how often.
 *
 * A new repository made with the server's org token lands in the fleet's
 * organisation, at Loki's cost and under its name. Until accounts are truly
 * multi-tenant, only the operator of this instance (lib/auth/operator.ts) may
 * have Loki do that:
 *
 * - POST /api/projects/create-with-github is the operator's own tool: a
 *   person's cookie session only (a ck_ token, or a session opened with one,
 *   is refused), the operator only, and rate-limited.
 * - The kickoff's provision step (lib/kickoff/steps.ts) makes a NEW
 *   repository for the operator only, with any token: a non-operator is
 *   refused outright, even with their own GitHub account connected. Acting on
 *   a repository already linked (re-seeding, a copy's switch-off) is
 *   unchanged. It is rate-limited the same way.
 *
 * The limit is per account, DB-backed (db/queries/action-rate-limits.ts).
 */
export const REPO_CREATE_LIMIT = 10;
export const REPO_CREATE_WINDOW_MS = 60 * 60 * 1000;

export const repoCreateKey = (userId: string) => `repo-create:${userId}`;

/** The one plain sentence a non-operator sees, on the page and from the API. */
export const OPERATOR_ONLY_MESSAGE =
  "Starting a project from scratch is only open to this Loki's operator for now.";

/** The kickoff's refusal: the same rule, with the way forward. */
export const REPO_CREATE_OPERATOR_ONLY_MESSAGE =
  "Loki can only make new repositories for this Loki's operator for now. Link a repository you already have to this project instead.";

/** Said before the kickoff, to someone it would refuse: what pressing does instead. */
export const NO_NEW_REPO_YET =
  "Loki cannot start new code for this account yet. Pressing fills in the profile and plans the milestones; to have it built, link a repository you already have.";

export const REPO_CREATE_LIMITED_MESSAGE =
  "That's a lot of new repositories in one hour. Please wait a little and try again.";
