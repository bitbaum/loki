/**
 * One alert to the operator when a paid pass is on but the AI time it includes
 * could not be given. The daily sweep keeps trying (lib/billing/grant-pass);
 * what it cannot do is add money to the prepaid balance.
 */
import { insertActiveAlertOnce } from "@/db/queries/alerts";
import { configuredOperatorUserId } from "@/lib/auth/operator";

export const PLAN_CREDIT_OWED_ALERT_TYPE = "plan_credit_owed";

export async function notePlanCreditOwed(): Promise<void> {
  const operator = configuredOperatorUserId();
  if (!operator) return;
  await insertActiveAlertOnce({
    userId: operator,
    type: PLAN_CREDIT_OWED_ALERT_TYPE,
    severity: "urgent",
    title: "Someone paid for a plan and is still owed AI time",
    description:
      "The plan is on, but its AI time could not be given: the prepaid balance is too low, or the AI company did not answer. Loki tries again every day.",
    actionUrl: "/admin",
    metadata: {},
  });
}
