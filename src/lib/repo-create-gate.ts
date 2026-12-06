/**
 * Who may make Loki create a GitHub repository, and how often.
 *
 * A new repository made with the server's org token lands in the fleet's
 * organisation, at Loki's cost and under its name. Until accounts are truly
 * multi-tenant, only the operator of this instance (users.is_default) may
 * have Loki do that:
 *
 * - POST /api/projects/create-with-github is the operator's own tool: a
 *   person's cookie session only (a ck_ token, or a session opened with one,
 *   is refused), the operator only, and rate-limited.
 * - The kickoff's provision step (lib/kickoff/steps.ts) still serves every
 *   account, but a NEW repository is made with the org token only for the
 *   operator; anyone else makes it with their own GitHub account, or is asked
 *   to connect one. It is rate-limited the same way.
 *
 * The limit is per account, DB-backed (db/queries/action-rate-limits.ts).
 */
export const REPO_CREATE_LIMIT = 10;
export const REPO_CREATE_WINDOW_MS = 60 * 60 * 1000;

export const repoCreateKey = (userId: string) => `repo-create:${userId}`;

/** The one plain sentence a non-operator sees, on the page and from the API. */
export const OPERATOR_ONLY_MESSAGE =
  "Starting a project from scratch is only open to this Loki's operator for now.";

export const REPO_CREATE_LIMITED_MESSAGE =
  "That's a lot of new repositories in one hour. Please wait a little and try again.";
