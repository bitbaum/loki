/**
 * What every sign-in does after the person is known, on either runtime: heal
 * a returning person's onboarding flag and give a person with no workspace
 * their personal org. Failures are logged, never block the sign-in.
 */
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getOrgMembershipCount, createPersonalOrg } from "@/db/queries/orgs";
import { cancelAccountDeletion } from "@/db/queries/account-deletion";
import { insertNotice } from "@/db/queries/notices";
import { ACCOUNT_BACK } from "@/lib/account/deletion";
import { getUserById } from "@/db/queries/users";
import { healReturningUserOnboarding } from "@/lib/onboarding-heal";

/**
 * Signing in is how a person takes back the deletion of their account (PRD
 * 6.12). Asking for it ended every session, so only a new sign-in gets here.
 */
async function keepTheirAccount(userId: string): Promise<void> {
  try {
    if (!(await cancelAccountDeletion(userId))) return;
    await insertNotice({
      userId,
      type: "account",
      severity: "info",
      title: ACCOUNT_BACK.title,
      description: ACCOUNT_BACK.body,
    });
  } catch (e) {
    console.error(`[auth] could not take back a deletion: ${(e as Error).name}`);
  }
}

export async function bootstrapAfterSignIn(user: {
  id: string;
  name?: string | null;
  email?: string | null;
}): Promise<void> {
  await keepTheirAccount(user.id);
  try {
    const existing = await getUserById(user.id);
    if (existing) await healReturningUserOnboarding(existing);
    if ((await getOrgMembershipCount(user.id)) === 0) {
      const displayName = user.name ?? user.email?.split("@")[0] ?? "user";
      await createPersonalOrg(user.id, displayName);
    }
  } catch (e) {
    db.execute(
      sql`
      INSERT INTO debug_logs (source, level, message, meta)
      VALUES ('auth', 'event:signIn-org-bootstrap', ${(e as Error)?.message ?? String(e)},
              ${JSON.stringify({ userId: user.id, name: (e as Error)?.name })}::jsonb)
    `,
    ).catch(() => {});
  }
}
