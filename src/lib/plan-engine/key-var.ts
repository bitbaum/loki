import { paymentsOpen } from "@/lib/oc-pay";

/** The key that makes each plan its own capped key at OpenRouter. */
export const MANAGEMENT_KEY_VAR = "OPENROUTER_MANAGEMENT_KEY";

/** Plans are on sale, with no way to make the capped keys their AI time runs on. */
export const aiTimeCannotBeGiven = (env: NodeJS.ProcessEnv = process.env): boolean =>
  paymentsOpen(env) && !env[MANAGEMENT_KEY_VAR]?.trim();
