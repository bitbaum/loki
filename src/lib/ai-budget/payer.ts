/**
 * Who pays for one model answer.
 *
 * The chat asked the day's share before it answered and booked what it cost;
 * a dozen smaller helpers (form help, follow-up chips, a drawn plan) reached
 * the same free models through lib/groq and did neither, so one account could
 * empty the day for everyone without its own share moving. lib/groq now asks
 * every caller for a payer, and this is the one place that settles it.
 */
import type { BudgetVerdict } from "@/lib/ai-budget/gate";

export type AiPayer =
  | {
      userId: string;
      /** This work was already let in (a chat turn, a build with its own cap):
       *  book what it cost, but do not ask the share again halfway through. */
      admitted?: boolean;
    }
  /** The caller asks the share and books the answer itself. */
  | "caller-books"
  /** Loki's own housekeeping, for no account. Never for something a person asked. */
  | "loki";

/** The share said no. `message` is the gate's sentence without its links. */
export class AiShareSpentError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"));
    this.name = "AiShareSpentError";
  }
}

/** What to tell the person when their share is spent; null for any other failure. */
export function aiShareSpent(error: unknown): string | null {
  return error instanceof AiShareSpentError ? error.message : null;
}

/** The gate, loaded only when an account pays (it reaches the database).
 *  An object, so a test can stand in for the ledger. */
export const payerBooks = {
  async check(userId: string): Promise<BudgetVerdict> {
    return (await import("@/lib/ai-budget/gate")).checkAiBudget(userId);
  },
  async record(userId: string, tokens: number): Promise<void> {
    // Counted as no turn of its own: "answers left" counts chat answers.
    await (await import("@/lib/ai-budget/gate")).recordAiSpend(userId, tokens, new Date(), 0);
  },
};

/** Throws AiShareSpentError when this account has no free answer left now. */
export async function admitPayer(payer: AiPayer): Promise<void> {
  if (typeof payer === "string" || payer.admitted) return;
  const verdict = await payerBooks.check(payer.userId);
  if (!verdict.allowed) throw new AiShareSpentError(verdict.message, verdict.retryAfterSeconds);
}

/** Characters per token, on the low side so an unreported call is not booked short. */
const CHARS_PER_TOKEN = 3;

/**
 * Book one answer. A vendor that reports no count (every streamed answer) is
 * booked by its size: what went in, and the most that could have come out.
 */
export async function chargePayer(
  payer: AiPayer,
  answer: { tokens: number; inputChars: number; maxTokens: number },
): Promise<void> {
  if (typeof payer === "string") return;
  const tokens =
    answer.tokens > 0
      ? answer.tokens
      : Math.ceil(answer.inputChars / CHARS_PER_TOKEN) + answer.maxTokens;
  await payerBooks.record(payer.userId, tokens).catch(() => undefined);
}
