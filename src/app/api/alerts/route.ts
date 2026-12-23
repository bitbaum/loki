import { getApiUserId } from "@/lib/session";
import { getActiveAlerts } from "@/db/queries/alerts";
import { jsonOk, jsonError } from "@/lib/api/route-helpers";
import { isAlertCurrent } from "@/lib/alerts/relevance";
import { isTestFixtureText } from "@/lib/test-fixture";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);

  const now = Date.now();
  // `earlier`: past its relevance (lib/alerts/relevance) — listed under
  // "Earlier" in the bell, and not counted.
  // Test data is never listed for a person, here or in the inbox (R45).
  const alerts = (await getActiveAlerts(userId))
    .filter((a) => !isTestFixtureText(a.title) && !isTestFixtureText(a.description))
    .map((a) => ({ ...a, earlier: !isAlertCurrent(a, now) }));
  return jsonOk({ alerts });
}
