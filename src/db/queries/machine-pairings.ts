import { and, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { agentTokens, machinePairings } from "@/db/schema";
import { getOwnerOrgId } from "@/db/queries/orgs";
import { generateToken } from "@/db/queries/agent-tokens";
import { requireNotDemo } from "@/lib/demo-guard";
import { DAY_MS } from "@/lib/constants/time";
import { PAIRING_MS, newPairingCode, newPairingSecret, pairingHash } from "@/lib/machines/pairing";

/** Still to be answered: nobody said yes, nothing was handed out, not over. */
const waiting = () =>
  and(
    isNull(machinePairings.approvedAt),
    isNull(machinePairings.claimedAt),
    gt(machinePairings.expiresAt, new Date()),
  );

/** A machine asks to be added. The code and the secret exist only in this answer. */
export async function startPairing(
  machineName: string,
): Promise<{ code: string; secret: string; expiresAt: Date }> {
  // Old ones go as new ones come: nobody needs them after a day.
  await db
    .delete(machinePairings)
    .where(lt(machinePairings.expiresAt, new Date(Date.now() - DAY_MS)));
  const code = newPairingCode();
  const secret = newPairingSecret();
  const expiresAt = new Date(Date.now() + PAIRING_MS);
  await db.insert(machinePairings).values({
    codeHash: pairingHash(code),
    secretHash: pairingHash(secret),
    machineName,
    expiresAt,
  });
  return { code, secret, expiresAt };
}

/** The machine behind a code, for the person deciding. */
export async function findPairing(code: string) {
  const [row] = await db
    .select({ machineName: machinePairings.machineName, createdAt: machinePairings.createdAt })
    .from(machinePairings)
    .where(and(eq(machinePairings.codeHash, pairingHash(code)), waiting()))
    .limit(1);
  return row ?? null;
}

/** That person's yes. False when it is over, or somebody else was first. */
export async function approvePairing(code: string, userId: string): Promise<boolean> {
  await requireNotDemo(userId, "credentials");
  const rows = await db
    .update(machinePairings)
    .set({ userId, approvedAt: new Date() })
    .where(and(eq(machinePairings.codeHash, pairingHash(code)), waiting()))
    .returning({ id: machinePairings.id });
  return rows.length === 1;
}

/**
 * The machine collects its token, once. Marked and made in one transaction: a
 * second ask finds it taken, and a failure leaves it to be asked for again.
 */
export async function claimPairing(
  secret: string,
): Promise<{ state: "waiting" | "over" } | { state: "added"; token: string }> {
  const hash = pairingHash(secret);
  return db.transaction(async (tx) => {
    const [taken] = await tx
      .update(machinePairings)
      .set({ claimedAt: new Date() })
      .where(
        and(
          eq(machinePairings.secretHash, hash),
          isNotNull(machinePairings.userId),
          isNull(machinePairings.claimedAt),
          gt(machinePairings.expiresAt, new Date()),
        ),
      )
      .returning({ userId: machinePairings.userId, name: machinePairings.machineName });
    if (taken?.userId) {
      const token = generateToken();
      await tx.insert(agentTokens).values({
        token,
        label: taken.name,
        userId: taken.userId,
        orgId: (await getOwnerOrgId(taken.userId)) ?? null,
      });
      return { state: "added", token };
    }
    const [open] = await tx
      .select({ id: machinePairings.id })
      .from(machinePairings)
      .where(and(eq(machinePairings.secretHash, hash), waiting()))
      .limit(1);
    return { state: open ? "waiting" : "over" };
  });
}
