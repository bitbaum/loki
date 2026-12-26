/**
 * Who runs this product (fleet AGENTS.md, "The back office"): the role on the
 * account. The rules are accountkit's. The first admin is the owner this
 * deployment names (OWNER_EMAILS, a confirmed address), and only while there
 * is no admin. Everybody after that is invited from the People screen.
 */
import { createManagers, isNamedOwner, type Run } from "@bitbaum/accountkit/auth/managers";
import { getSession, type Session } from "@/lib/auth/session";
import { getDb, isDatabaseConfigured } from "@/lib/db/client";

type User = NonNullable<Session>["user"];

/** accountkit's statements, on the app's one pool. */
export const run: Run = async (text, params) =>
  (await getDb().$client.query(text, [...params])).rows;

export const access = createManagers<User>({
  run,
  isBootstrapAdmin: (user) => isNamedOwner(user),
});

/** The signed-in account, or null; null too when accounts cannot be read. */
export async function signedIn(): Promise<User | null> {
  if (!isDatabaseConfigured()) return null;
  return (await getSession().catch(() => null))?.user ?? null;
}

/** The signed-in person as a manager, or null. Read again in every action. */
export async function caller() {
  return access.managerOf(await signedIn());
}
