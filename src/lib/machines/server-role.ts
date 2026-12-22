/**
 * A server a person added to their account (R109): a runner without a screen,
 * installed with the one command in Settings (packages/agent).
 *
 * It is one of their own machines, so it reports as "local", with two
 * differences that keep it from standing in for the computer they sit at:
 *
 * - it takes only work that names it. A server that hosts a Git service has
 *   no AI tools and no projects, and would otherwise claim the laptop's jobs;
 * - its heartbeat never replaces the computer's list of open sessions.
 */
export const SERVER_ROLE = "server";

/** Asked by the runner about itself. */
export const isServerRunner = (env: Record<string, string | undefined> = process.env): boolean =>
  env.LOKI_RUNNER_AS === SERVER_ROLE;

/** What a runner sent as its role, or null. */
export const roleOf = (sent: unknown): typeof SERVER_ROLE | null =>
  sent === SERVER_ROLE ? SERVER_ROLE : null;
