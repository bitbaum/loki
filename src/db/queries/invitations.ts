/**
 * Sign-up invitations: made by the operator for one address, mailed, used
 * once (lib/auth/signup-invites.ts holds the rule; this file the writes).
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { invitations, users } from "@/db/schema";
import { emailMatchesSql } from "@/lib/email-normalize";
import { createPersonalOrg, getOwnerOrgId } from "@/db/queries/orgs";
import { SignupsPausedError } from "@/lib/auth/signup-gate";
import {
  SIGNUP_INVITE_TTL_MS,
  consumeInvite,
  findInviteByToken,
  hashInviteToken,
  inviteState,
  markInviteUsedBy,
  newInviteToken,
  normalizeInviteEmail,
  type InviteState,
} from "@/lib/auth/signup-invites";

/** What a list shows of an invitation: never the token, never its hash. */
export type InvitationView = {
  id: string;
  email: string | null;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
};

const viewColumns = {
  id: invitations.id,
  email: invitations.email,
  createdAt: invitations.createdAt,
  expiresAt: invitations.expiresAt,
  usedAt: invitations.usedAt,
  revokedAt: invitations.revokedAt,
};

/**
 * A new invitation for one address. Returns the raw token ONCE, for the mail
 * the caller sends; only its hash is stored. The caller is the operator
 * (checked by the route, lib/auth/operator.ts).
 */
export async function createInvitation(
  createdBy: string,
  email: string,
  now = new Date(),
): Promise<{ invitation: InvitationView; rawToken: string }> {
  const address = normalizeInviteEmail(email);
  if (!address) throw new Error("An invitation needs an email address.");
  const rawToken = newInviteToken();
  const [row] = await db
    .insert(invitations)
    .values({
      tokenHash: hashInviteToken(rawToken),
      email: address,
      createdBy,
      expiresAt: new Date(now.getTime() + SIGNUP_INVITE_TTL_MS),
    })
    .returning(viewColumns);
  return { invitation: row, rawToken };
}

/** The operator's list, newest first. */
export async function listInvitations(createdBy: string): Promise<InvitationView[]> {
  return db
    .select(viewColumns)
    .from(invitations)
    .where(eq(invitations.createdBy, createdBy))
    .orderBy(desc(invitations.createdAt));
}

/** Withdraw an unused invitation. False when there was nothing to revoke. */
export async function revokeInvitation(id: string, createdBy: string): Promise<boolean> {
  const rows = await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.id, id),
        eq(invitations.createdBy, createdBy),
        isNull(invitations.usedAt),
        isNull(invitations.revokedAt),
      ),
    )
    .returning({ id: invitations.id });
  return rows.length > 0;
}

/** What the invite page may know from the token alone. */
export async function lookupInvitation(
  rawToken: string,
): Promise<{ state: InviteState; email: string | null; expiresAt: Date | null }> {
  const row = await findInviteByToken(rawToken);
  const state = inviteState(row);
  return {
    state,
    email: state === "valid" ? (row?.email ?? null) : null,
    expiresAt: state === "valid" ? (row?.expiresAt ?? null) : null,
  };
}

/**
 * Accept: make the account the invitation was for. The invitation is taken
 * and the person inserted in ONE transaction, so a lost race or a failed
 * insert leaves the invitation as it was. The address is the invitation's;
 * nothing the request carries can change it. While sign-ups are open the
 * same token still works (and is still taken).
 */
export async function acceptInvitation(
  rawToken: string,
  name: string,
  passwordHash: string,
): Promise<{ userId: string } | { error: string }> {
  const row = await findInviteByToken(rawToken);
  const state = inviteState(row);
  if (state === "used") return { error: "This invitation has already been used." };
  if (state !== "valid" || !row?.email)
    return { error: "This invitation is invalid or has expired." };
  const email = row.email;

  let userId: string;
  try {
    userId = await db.transaction(async (tx) => {
      // Always the invitation, never only the open flag: this route is the
      // invitation's, and a used link must stay used.
      const taken = await consumeInvite({ rawToken, email }, tx);
      if (!taken) throw new SignupsPausedError();
      const existing = await tx
        .select({ id: users.id })
        .from(users)
        .where(emailMatchesSql(users.email, email))
        .limit(1);
      if (existing.length > 0) throw new SignupsPausedError();
      const [user] = await tx
        .insert(users)
        .values({ name, email, passwordHash, emailVerified: new Date() })
        .returning({ id: users.id });
      await markInviteUsedBy(taken.id, user.id, tx);
      return user.id;
    });
  } catch (error) {
    if (error instanceof SignupsPausedError)
      return { error: "This invitation is invalid or has expired." };
    throw error;
  }

  // The invitee's own personal org, as a normal first sign-in makes it
  // (auth.ts events.signIn). Outside the transaction so a bootstrap failure
  // cannot void a valid acceptance.
  if (!(await getOwnerOrgId(userId))) await createPersonalOrg(userId, name);
  return { userId };
}
