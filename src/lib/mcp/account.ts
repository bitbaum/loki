/**
 * The Loki account behind an OrangeCat token, made on first use.
 *
 * Someone who connects an agent signs in with OrangeCat and approves Loki's
 * scopes on its consent screen. That is the same act as "Sign in with
 * OrangeCat" on the website, so it ends the same way: with an account. Sending
 * them to the website for a second sign-in lost them at the first step.
 *
 * The rules are the website's, through the same store: resolved by the actor
 * id and never by email, and no account while sign-ups are closed
 * (lib/auth/signup-gate.ts). The caller has already verified the token.
 */
import { resolveOrangecatUser } from "@bitbaum/accountkit/orangecat";
import { orangecatUserStore } from "@/lib/auth/orangecat-store";
import { bootstrapAfterSignIn } from "@/lib/auth/bootstrap";
import { isSignupsPausedError, signupsOpen } from "@/lib/auth/signup-gate";
import { isValidUuid } from "@/lib/utils";

export async function lokiUserForActor(actorId: string): Promise<string | null> {
  const existing = await orangecatUserStore.findBySub(actorId);
  if (existing) return existing.id;
  // Without a storable actor id the next request could not find the account again.
  if (!isValidUuid(actorId) || !signupsOpen()) return null;
  try {
    // The access token says who, not what they are called or where they get
    // mail. A client's first requests arrive together: AccountKit's rule
    // returns the row the other one made.
    const { id } = await resolveOrangecatUser(orangecatUserStore, { sub: actorId });
    await bootstrapAfterSignIn({ id });
    return id;
  } catch (error) {
    if (isSignupsPausedError(error)) return null;
    throw error;
  }
}
