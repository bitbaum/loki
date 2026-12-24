/**
 * How many account mails one address may be sent, whoever asks. The doors that
 * send them count per network address; that does not stop many networks asking
 * for one person's inbox. Counted in the database, so a restart forgets
 * nothing, and by a hash: the counter does not keep who has an account.
 */
import { createHash } from "node:crypto";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { HOUR_MS } from "@/lib/constants/time";

export type AccountMail = "verify" | "reset";
export const ACCOUNT_MAILS_PER_HOUR = 4;

type Hit = (key: string, limit: number, windowMs: number) => Promise<boolean>;

/** May this address be sent one more? A counter that cannot be read says yes. */
export async function mayMail(
  kind: AccountMail,
  email: string,
  hit: Hit = hitActionRateLimit,
): Promise<boolean> {
  const address = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  return hit(`mail-${kind}:${address}`, ACCOUNT_MAILS_PER_HOUR, HOUR_MS).catch(() => true);
}
