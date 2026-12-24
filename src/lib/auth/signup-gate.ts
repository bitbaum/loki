/**
 * Does this deployment take NEW accounts?
 *
 * The owner's own choice (Business › People, lib/owner-settings) wins. Where
 * none was made, only the exact string "true" in LOKI_SIGNUPS_OPEN opens it:
 * unset, empty, "1", "TRUE", "yes" and anything else keep it shut.
 *
 * Fail closed: a choice that cannot be read, or was not read yet on a running
 * server, is "paused". Nothing a request carries (a query, a body, a header)
 * is ever consulted.
 *
 * Closed means: no path creates a person who did not exist before, except
 * with an invitation the operator sent to that person's address
 * (./signup-invites.ts: token + address, single-use, 72 hours). Everyone
 * who already has an account signs in exactly as before. Two writers are not
 * sign-ups and stay open: /setup's first account on an empty instance
 * (createInitialUser) and the demo tenant's nightly reseed (lib/demo-seed.ts).
 *
 * Every refusal reads the same, whoever asks and whatever address they typed,
 * so the answer never tells anyone whether an address already has an account.
 *
 * The paths that consult it (each has a test in scripts/test/signup-gate*.ts):
 * the AccountKit runtime (./shared/signup-gate-plugin.ts, plus the backstop in
 * ./shared/accounts.ts and ./shared/sign-in-hook.ts), Auth.js's adapter and
 * signIn callback (src/auth.ts, ./authjs-signup-gate.ts), OrangeCat's first
 * sign-in (./orangecat-store.ts), X (db/queries/oauth-x.ts), the register
 * route, and both invitation accepts.
 */
import { ownerSettings } from "@/lib/owner-settings/live";

/** Read where it is used, so a change holds from the next request on. */
export function signupsOpen(env: Record<string, string | undefined> = process.env): boolean {
  const owner = ownerSettings();
  if (!owner) return process.env.NODE_ENV !== "production" && env.LOKI_SIGNUPS_OPEN === "true";
  if (owner.signups === null) return env.LOKI_SIGNUPS_OPEN === "true";
  return owner.signups === true;
}

/** Where a person who cannot sign up yet can leave their address instead. */
export const WAITLIST_PATH = "/waitlist";

/** Stable code a screen can branch on without parsing the wording. */
export const SIGNUPS_PAUSED_CODE = "SIGNUPS_PAUSED";

/** The one sentence every refusal shows. Says nothing about any address. */
export const SIGNUPS_PAUSED_MESSAGE =
  "New accounts are paused for now. Join the waitlist and we'll invite you.";

export class SignupsPausedError extends Error {
  readonly code = SIGNUPS_PAUSED_CODE;
  constructor() {
    super(SIGNUPS_PAUSED_MESSAGE);
    this.name = "SignupsPausedError";
  }
}

export function isSignupsPausedError(error: unknown): error is SignupsPausedError {
  return (
    error instanceof SignupsPausedError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === SIGNUPS_PAUSED_CODE)
  );
}

/** Throws SignupsPausedError unless sign-ups are open. */
export function assertSignupsOpen(env: NodeJS.ProcessEnv = process.env): void {
  if (!signupsOpen(env)) throw new SignupsPausedError();
}

/** The JSON answer an API route gives while sign-ups are paused. */
export function signupsPausedResponse(): Response {
  return Response.json(
    { error: SIGNUPS_PAUSED_MESSAGE, code: SIGNUPS_PAUSED_CODE, waitlist: WAITLIST_PATH },
    { status: 403 },
  );
}
