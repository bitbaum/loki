import { readUsageDay } from "@bitbaum/ai-kit";
import { jsonOk, jsonError } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { getUserById } from "@/db/queries/users";
import { FLEET_PERIODS, FLEET_VENDORS, fleetUsageView } from "@/lib/ai/fleet-usage";
import type { UsageEvent } from "@bitbaum/ai-kit";
import { fleetUsageDir } from "@/lib/ai/usage-dir";
import { openRouterBalance } from "@/lib/ai/vendor-balance";

export const dynamic = "force-dynamic";

/**
 * Every app on this server and every AI vendor, today or over 7 or 30 days
 * (`?days=`) — the operator's view.
 *
 * Reads the one usage log every app writes (ai-kit `usage-log`, AI_USAGE_DIR)
 * and which vendor keys this server holds, by NAME only. Anyone but the
 * operator learns nothing: which apps share a server is not theirs to know.
 */
/** The period's events, oldest day first; null when no day could be read. */
function readDays(dir: string, days: number, now: number): UsageEvent[] | null {
  const out: UsageEvent[] = [];
  let readable = false;
  for (let back = days - 1; back >= 0; back--) {
    const day = new Date(now - back * 86_400_000).toISOString().slice(0, 10);
    const events = readUsageDay(dir, day);
    if (events) {
      readable = true;
      out.push(...events);
    }
  }
  return readable ? out : null;
}

export async function GET(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const user = await getUserById(userId);
  if (!user?.isDefault) return jsonError("Only the operator sees the whole server.", 403);

  const asked = Number(new URL(req.url).searchParams.get("days") ?? 1);
  const days = (FLEET_PERIODS as readonly number[]).includes(asked) ? asked : 1;
  const now = Date.now();
  const dir = fleetUsageDir();
  const events = dir ? readDays(dir, days, now) : null;
  const keysSet = new Set(
    FLEET_VENDORS.map((v) => v.keyEnv).filter((name) => Boolean(process.env[name]?.trim())),
  );

  const view = fleetUsageView({ events, keysSet, now, days });
  const openrouter = await openRouterBalance(process.env.OPENROUTER_API_KEY, now);
  const vendors = view.vendors.map((v) =>
    v.id === "openrouter" && openrouter?.length
      ? {
          ...v,
          balance: openrouter,
          // The generic "a free vendor publishes nothing" would contradict the
          // figures right above it.
          consequence:
            v.state === "answering"
              ? "Answering. OpenRouter's own figures for this server's key are above."
              : v.consequence,
        }
      : v,
  );
  return jsonOk({
    ...view,
    vendors,
    days,
    logConfigured: Boolean(dir),
  });
}
