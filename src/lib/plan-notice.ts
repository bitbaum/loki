/**
 * What Settings › Team and plan says about a pass near its end, and about the
 * AI time in it (R15). Pure: the clock is passed in.
 */
import type { Plan } from "@/db/schema/users";
import { approxFrontierAnswers } from "@/lib/plan";

const DAY_MS = 86_400_000;
/** From this many days before the end, the page says so and offers the next. */
export const PASS_ENDING_DAYS = 3;
/** How long an ended pass is still spoken of. */
const PASS_ENDED_DAYS = 30;

export type PassNotice = { kind: "ending" | "ended"; plan: Plan; on: string };

export function passNotice(
  input: {
    plan: Plan;
    planExpiresAt: string | null;
    passes: ReadonlyArray<{ plan: Plan; expiresAt: string }>;
  },
  now: number,
): PassNotice | null {
  if (input.plan !== "free") {
    if (!input.planExpiresAt) return null;
    const left = Date.parse(input.planExpiresAt) - now;
    if (left > PASS_ENDING_DAYS * DAY_MS) return null;
    return { kind: left > 0 ? "ending" : "ended", plan: input.plan, on: input.planExpiresAt };
  }
  // Back on Free: the last pass that ran out, for a while.
  const last = [...input.passes].sort(
    (a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt),
  )[0];
  if (!last) return null;
  const since = now - Date.parse(last.expiresAt);
  if (since < 0 || since > PASS_ENDED_DAYS * DAY_MS) return null;
  return { kind: "ended", plan: last.plan, on: last.expiresAt };
}

/** "62% left, about 300 answers." for the time on frontier models in a pass. */
export function aiTimeLeft(engine: { limitUsd: number; remainingUsd: number }): {
  percent: number;
  line: string;
} {
  const left = Math.max(0, engine.remainingUsd);
  const percent =
    engine.limitUsd > 0 ? Math.min(100, Math.round((left / engine.limitUsd) * 100)) : 0;
  const answers = approxFrontierAnswers(left);
  if (left === 0) return { percent: 0, line: "Used up." };
  return {
    percent,
    line: `${percent}% left, ${answers > 0 ? `about ${answers.toLocaleString("en-GB")}` : "fewer than 100"} answers.`,
  };
}
