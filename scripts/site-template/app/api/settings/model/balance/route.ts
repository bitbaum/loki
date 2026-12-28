import { readBalance } from "@bitbaum/ai-kit/market";
import { requireUser } from "@/lib/auth/require";
import { limits, tooMany } from "@/lib/limits";
import { loadOwnModel } from "@/lib/own-model";

/**
 * GET /api/settings/model/balance — what the company says is left on the
 * person's own key. The key goes to that company and stays out of the answer;
 * null: no key is saved.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { user, response } = await requireUser(request);
  if (response) return response;

  const limited = limits.modelProbe.check(`model-balance:${user.id}`);
  if (!limited.allowed) return tooMany(limited);

  const own = await loadOwnModel(user.id);
  return Response.json({ balance: own ? await readBalance(own.vendor, own.apiKey) : null });
}
