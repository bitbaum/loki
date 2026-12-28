import { freeAvailable } from "@/lib/ai";
import { orangecatOidc, signinBroker } from "@/lib/auth/methods";
import { authStatus } from "@/lib/auth/server";
import { ABOUT } from "@/lib/chat";
import { buildCommit, healthResponse, summariseHealth } from "@bitbaum/sitekit/health";
import { probeDatabase } from "@/lib/health";
import { mailConfigured } from "@/lib/mail";

/**
 * GET /api/health — the one thing to curl after a deploy, and what the Live
 * check workflow and the auto-merge reconciler read. 200 only when the
 * database is reachable AND the app can read its own tables; 503 otherwise,
 * with the same body saying which part is missing.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return healthResponse(
    summariseHealth({
      commit: buildCommit(),
      db: await probeDatabase(),
      accounts: authStatus().ready,
      mail: mailConfigured(),
      ai: freeAvailable(process.env),
      sharedSignIn: signinBroker(process.env) !== null,
      orangecatSignIn: orangecatOidc(process.env) !== null,
      chatKnowsProduct: ABOUT !== "",
    }),
  );
}
