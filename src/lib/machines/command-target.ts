/**
 * Which computer an action on Compute is for (R109, R915). An account can
 * have several computers and servers, and all of them ask for work on the
 * "local" lane: "Check AI tools now" pressed on one must never be answered by
 * another. The command names the computer, and only that one may take it.
 */
import { z } from "zod";
import { MACHINE_ID_RE } from "./identity";

export const ComputerId = z.string().regex(MACHINE_ID_RE).optional();

export const NOT_YOUR_COMPUTER = "That computer is not on this account.";

export type CommandTarget = { channel: "cloud" | "local"; machineId?: string };

/** Null: the named computer is not this account's, and nothing is sent. */
export async function commandTarget(
  userId: string,
  channel: "cloud" | "local",
  computer: string | undefined,
  own: (userId: string, machineId: string) => Promise<unknown> = async (user, id) =>
    (await import("@/db/queries/machines")).getOwnMachine(user, id),
): Promise<CommandTarget | null> {
  if (!computer) return { channel };
  if (channel !== "local") return null;
  return (await own(userId, computer)) ? { channel, machineId: computer } : null;
}
