import { SignupsPausedError, signupsOpen } from "@/lib/auth/signup-gate";
import { eq, and, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { invitations, users, orgMemberships, orgs, type Invitation } from "@/db/schema";
import { randomBytes } from "crypto";
import { INVITATION_EXPIRY_DAYS } from "@/lib/constants";
import { createPersonalOrg, getOwnerOrgId } from "@/db/queries/orgs";

export async function createInvitation(createdBy: string, email?: string): Promise<Invitation> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  const [row] = await db
    .insert(invitations)
    .values({ token, email: email?.toLowerCase().trim() || null, createdBy, expiresAt })
    .returning();
  return row;
}

export async function getInvitation(token: string): Promise<Invitation | null> {
  const [row] = await db
    .select()
    .from(invitations)
    .where(and(eq(invitations.token, token), gt(invitations.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

export async function listInvitations(createdBy: string): Promise<Invitation[]> {
  return db
    .select()
    .from(invitations)
    .where(eq(invitations.createdBy, createdBy))
    .orderBy(invitations.createdAt);
}

/**
 * May this invitation make an account now? Pure, so the rule is testable.
 *
 * Open sign-ups: any unused invitation, as before. CLOSED sign-ups (DLE-24,
 * "invite-only, not closed"; agreed 2026-12-07 so a named person such as
 * Agata can join before sign-ups open): only an invitation made for a named
 * address, and only accepted as that address. An open link stays closed —
 * anyone holding it could make an account — and so does an address typed
 * differently. Every refusal while closed is the same generic one
 * (signup-gate), so the answer never says whether a token exists.
 */
export function inviteAdmits(
  invite: { email: string | null; usedAt: Date | null } | null,
  typedEmail: string | undefined,
  open: boolean,
): { ok: true } | { ok: false; reason: "paused" | "missing" | "used" | "address" } {
  if (!invite) return { ok: false, reason: open ? "missing" : "paused" };
  if (!open && !invite.email) return { ok: false, reason: "paused" };
  if (invite.usedAt) return { ok: false, reason: open ? "used" : "paused" };
  const typed = typedEmail?.toLowerCase().trim();
  if (invite.email && typed && typed !== invite.email.toLowerCase().trim()) {
    return { ok: false, reason: open ? "address" : "paused" };
  }
  return { ok: true };
}

export async function acceptInvitation(
  token: string,
  name: string,
  passwordHash: string,
  email?: string,
): Promise<{ userId: string } | { error: string }> {
  const invite = await getInvitation(token);
  const verdict = inviteAdmits(invite, email, signupsOpen());
  // Closed sign-ups: the one generic refusal (lib/auth/signup-gate.ts).
  if (!verdict.ok && verdict.reason === "paused") throw new SignupsPausedError();
  if (!verdict.ok || !invite) {
    const why = !verdict.ok ? verdict.reason : "missing";
    if (why === "used") return { error: "Invitation already used." };
    if (why === "address") return { error: "This invitation was made for a different address." };
    return { error: "Invitation not found or expired." };
  }

  const { userId } = await db.transaction(async (tx) => {
    // Claim the invitation FIRST, and only if still unused: two accepts at the
    // same moment cannot both make an account from one invitation.
    const claimed = await tx
      .update(invitations)
      .set({ usedAt: new Date() })
      .where(and(eq(invitations.token, token), isNull(invitations.usedAt)))
      .returning({ id: invitations.id });
    if (claimed.length === 0) throw new Error("Invitation already used.");

    const [user] = await tx
      .insert(users)
      .values({
        name,
        email: invite.email ?? email ?? null,
        passwordHash,
      })
      .returning({ id: users.id });

    await tx.update(invitations).set({ usedBy: user.id }).where(eq(invitations.token, token));

    // Add new member to inviter's org (if the inviter owns one).
    const [inviterOrg] = await tx
      .select({ id: orgs.id })
      .from(orgs)
      .where(eq(orgs.ownerId, invite.createdBy))
      .limit(1);

    if (inviterOrg) {
      await tx
        .insert(orgMemberships)
        .values({
          orgId: inviterOrg.id,
          userId: user.id,
          role: "member",
        })
        .onConflictDoNothing();
    }

    return { userId: user.id };
  });

  // Bootstrap the invitee's OWN personal owned org — the same bootstrap that
  // auth.ts events.signIn performs for normal OAuth/credential users. That hook
  // only fires when the user has zero org memberships, but an invitee already
  // belongs to the inviter's org by the time sign-in runs, so its guard skips
  // them and getOwnerOrgId() stays null forever. A null owner-org later breaks
  // agent-token / event-stream-token creation, and if the inviter owns no org
  // the invitee would be fully orphaned. Idempotent: only create if absent, and
  // outside the accept transaction so a bootstrap failure can't void a valid
  // invite acceptance (sign-in's events.signIn is a second safety net only when
  // the membership count is zero, which it won't be here).
  const ownedOrg = await getOwnerOrgId(userId);
  if (!ownedOrg) {
    await createPersonalOrg(userId, name);
  }

  return { userId };
}
