import type { Plan } from "@/db/schema/users";
import { ORANGECAT_PUBLIC_ORIGIN } from "@/config/orangecat";

/**
 * Where a paid plan is paid for: OrangeCat's own page for that plan's pass, or
 * null while payments are not open.
 *
 * The address is fixed (`/loki-pass/<plan>`) and OrangeCat finds, or makes, the
 * pass behind it. It used to be three variables on the box naming three product
 * pages, and they were set before the products existed: every paid plan's
 * button went to a page that answered 404 (2026-10-17). A fixed address cannot
 * go stale.
 *
 * LOKI_PAYMENTS_OPEN=1 is the owner's switch. The words around it say only that
 * checkout is not open yet, never why.
 */
export function paymentsOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LOKI_PAYMENTS_OPEN?.trim() === "1";
}

const PASS_PLANS: readonly Plan[] = ["personal", "pro", "team"];

export function orangeCatPayUrl(plan: Plan, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!paymentsOpen(env) || !PASS_PLANS.includes(plan)) return null;
  return `${ORANGECAT_PUBLIC_ORIGIN}/loki-pass/${plan}`;
}
