import { and, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { agentTokens, machinePairings } from "@/db/schema";
import { getOwnerOrgId } from "@/db/queries/orgs";
import { generateToken } from "@/db/queries/agent-tokens";
import { rememberPairedMachine } from "@/db/queries/machines";
import { requireNotDemo } from "@/lib/demo-guard";
import { DAY_MS } from "@/lib/constants/time";
import { randomUUID } from "node:crypto";
import {
  PAIRING_MS,
  newMachineKey,
  newPairingCode,
  newPairingSecret,
  pairingHash,
} from "@/lib/machines/pairing";
import {
  DESKTOP_GRANT_MS,
  DESKTOP_GRANT_RE,
  WINDOW_CODE_RE,
  newDesktopGrant,
  newWindowCode,
} from "@/lib/machines/desktop-connect";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Old ones go as new ones come: nobody needs them after a day. */
const clearOld = () =>
  db.delete(machinePairings).where(lt(machinePairings.expiresAt, new Date(Date.now() - DAY_MS)));

/** Somebody said yes, nobody has collected it, and it is not over. */
const ready = () =>
  and(
    isNotNull(machinePairings.userId),
    isNull(machinePairings.claimedAt),
    gt(machinePairings.expiresAt, new Date()),
  );

/** The machine's own token, named after it. */
async function tokenFor(
  tx: Tx,
  userId: string,
  label: string,
): Promise<{ token: string; tokenId: string }> {
  const token = generateToken();
  const orgId = (await getOwnerOrgId(userId)) ?? null;
  const [row] = await tx.insert(agentTokens).values({ token, label, userId, orgId }).returning({
    id: agentTokens.id,
  });
  return { token, tokenId: row!.id };
}

/** Server-issued id and key, once, after the person said yes. */
async function issueMachine(
  userId: string,
  name: string,
  tokenId: string,
  replaceMachineId?: string | null,
): Promise<{ machineId: string; machineKey: string } | null> {
  const machineKey = newMachineKey();
  if (replaceMachineId) {
    const { getOwnMachine } = await import("@/db/queries/machines");
    const row = await getOwnMachine(userId, replaceMachineId);
    if (!row) return null;
    await rememberPairedMachine({
      userId,
      machineId: row.machineId,
      hostKeyHash: pairingHash(machineKey),
      hostTokenId: tokenId,
      name: row.name ?? name,
    });
    const { stopRemoteSessionsForMachine } = await import("@/lib/remote-session-bus");
    stopRemoteSessionsForMachine(userId, row.machineId);
    return { machineId: row.machineId, machineKey };
  }
  const machineId = randomUUID();
  await rememberPairedMachine({
    userId,
    machineId,
    hostKeyHash: pairingHash(machineKey),
    hostTokenId: tokenId,
    name,
  });
  const { listMachines, forgetMachine } = await import("@/db/queries/machines");
  const { staleMachineIds } = await import("@/lib/machines/retire-duplicate");
  for (const stale of staleMachineIds(await listMachines(userId), name, machineId)) {
    await forgetMachine(userId, stale);
  }
  return { machineId, machineKey };
}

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
  wantsHostKey = false,
): Promise<{ code: string; secret: string; expiresAt: Date }> {
  await clearOld();
  const code = newPairingCode();
  const secret = newPairingSecret();
  const expiresAt = new Date(Date.now() + PAIRING_MS);
  await db.insert(machinePairings).values({
    codeHash: pairingHash(code),
    secretHash: pairingHash(secret),
    machineName,
    wantsHostKey,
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
export async function approvePairing(
  code: string,
  userId: string,
  replaceMachineId?: string | null,
): Promise<boolean> {
  await requireNotDemo(userId, "credentials");
  if (replaceMachineId) {
    const { getOwnMachine } = await import("@/db/queries/machines");
    if (!(await getOwnMachine(userId, replaceMachineId))) return false;
  }
  const rows = await db
    .update(machinePairings)
    .set({ userId, approvedAt: new Date(), replaceMachineId: replaceMachineId ?? null })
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
): Promise<
  | { state: "waiting" | "over" }
  | { state: "added"; token: string; machineId?: string; machineKey?: string }
> {
  const hash = pairingHash(secret);
  return db
    .transaction(async (tx) => {
      const [taken] = await tx
        .update(machinePairings)
        .set({ claimedAt: new Date() })
        .where(and(eq(machinePairings.secretHash, hash), ready()))
        .returning({
          userId: machinePairings.userId,
          name: machinePairings.machineName,
          wantsHostKey: machinePairings.wantsHostKey,
          replaceMachineId: machinePairings.replaceMachineId,
        });
      if (taken?.userId) {
        const issued = await tokenFor(tx, taken.userId, taken.name);
        return {
          state: "added" as const,
          token: issued.token,
          tokenId: issued.tokenId,
          userId: taken.userId,
          name: taken.name,
          wantsHostKey: taken.wantsHostKey,
          replaceMachineId: taken.replaceMachineId,
        };
      }
      const [open] = await tx
        .select({ id: machinePairings.id })
        .from(machinePairings)
        .where(and(eq(machinePairings.secretHash, hash), waiting()))
        .limit(1);
      return { state: open ? ("waiting" as const) : ("over" as const) };
    })
    .then(async (claimed) => {
      if (claimed.state !== "added") return claimed;
      if (!claimed.wantsHostKey) return { state: "added" as const, token: claimed.token };
      const machine = await issueMachine(
        claimed.userId,
        claimed.name,
        claimed.tokenId,
        claimed.replaceMachineId,
      );
      if (!machine) return { state: "over" as const };
      return { state: "added" as const, token: claimed.token, ...machine };
    });
}

/**
 * A signed-in person's "Yes, it's mine" for the Loki Desktop in front of them
 * (lib/machines/desktop-connect). Null when that ask was answered already.
 */
export async function grantDesktop(
  challenge: string,
  machineName: string,
  userId: string,
  replaceMachineId?: string | null,
): Promise<string | null> {
  await requireNotDemo(userId, "credentials");
  if (replaceMachineId) {
    const { getOwnMachine } = await import("@/db/queries/machines");
    if (!(await getOwnMachine(userId, replaceMachineId))) return null;
  }
  await clearOld();
  const grant = newDesktopGrant();
  const now = Date.now();
  const rows = await db
    .insert(machinePairings)
    .values({
      codeHash: pairingHash(grant),
      secretHash: challenge,
      machineName,
      userId,
      wantsHostKey: true,
      replaceMachineId: replaceMachineId ?? null,
      approvedAt: new Date(now),
      expiresAt: new Date(now + DESKTOP_GRANT_MS),
    })
    .onConflictDoNothing()
    .returning({ id: machinePairings.id });
  return rows.length === 1 ? grant : null;
}

/** Loki Desktop collects, once: its token, and the code for its window. */
export async function claimDesktop(
  grant: string,
  verifier: string,
): Promise<{ token: string; window: string; machineId: string; machineKey: string } | null> {
  if (!DESKTOP_GRANT_RE.test(grant)) return null;
  return db
    .transaction(async (tx) => {
      const [taken] = await tx
        .update(machinePairings)
        .set({ claimedAt: new Date() })
        .where(
          and(
            eq(machinePairings.codeHash, pairingHash(grant)),
            eq(machinePairings.secretHash, pairingHash(verifier)),
            ready(),
          ),
        )
        .returning({
          userId: machinePairings.userId,
          name: machinePairings.machineName,
          replaceMachineId: machinePairings.replaceMachineId,
        });
      if (!taken?.userId) return null;
      const issued = await tokenFor(tx, taken.userId, taken.name);
      // The window's code is one more thing collected once, by the same rules.
      const window = newWindowCode();
      await tx.insert(machinePairings).values({
        codeHash: pairingHash(window),
        secretHash: pairingHash(newPairingSecret()),
        machineName: taken.name,
        userId: taken.userId,
        approvedAt: new Date(),
        expiresAt: new Date(Date.now() + DESKTOP_GRANT_MS),
      });
      return {
        token: issued.token,
        tokenId: issued.tokenId,
        window,
        userId: taken.userId,
        name: taken.name,
        replaceMachineId: taken.replaceMachineId,
      };
    })
    .then(async (claimed) => {
      if (!claimed) return null;
      const machine = await issueMachine(
        claimed.userId,
        claimed.name,
        claimed.tokenId,
        claimed.replaceMachineId,
      );
      if (!machine) return null;
      return { token: claimed.token, window: claimed.window, ...machine };
    });
}

/** Whose window this code signs in; it works once. */
export async function takeWindowCode(code: string): Promise<string | null> {
  if (!WINDOW_CODE_RE.test(code)) return null;
  const [taken] = await db
    .update(machinePairings)
    .set({ claimedAt: new Date() })
    .where(and(eq(machinePairings.codeHash, pairingHash(code)), ready()))
    .returning({ userId: machinePairings.userId });
  return taken?.userId ?? null;
}
