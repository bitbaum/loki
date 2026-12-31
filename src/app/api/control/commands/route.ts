import { type NextRequest, NextResponse } from "next/server";
import { claimNextPendingCommand } from "@/db/queries/pending-commands";
import { pollAskerOf } from "@/lib/command-poll";
import { getApiUserId } from "@/lib/session";
import { RUNNER_LONG_POLL_MS } from "@/lib/constants/runner";
import type { RunnerChannel } from "@/db/schema/pending-commands";
import { z } from "@/lib/api/route-helpers";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { builderHoldsNewWork } from "@/lib/builder-presence";
import { isLegacyMachineId, machineIdOf } from "@/lib/machines/identity";
import { machineHostKeyMatches, machineNeedsHostKey } from "@/db/queries/machines";
import { roleOf } from "@/lib/machines/server-role";
import { claimableTypes, heldTypes, UPDATE_HOLD_MAX_MS } from "@/lib/runner-update-hold";

/**
 * Is this account's cloud builder behind the deploy, with its update still
 * due (builderHoldsNewWork)? Read from its own heartbeat, remembered for a
 * short while: the runner polls every two seconds and the answer changes
 * once per deploy.
 */
const BEHIND_TTL_MS = 30_000;
const behindCache = new Map<string, { behind: boolean; at: number }>();
async function cloudBuilderBehind(userId: string): Promise<boolean> {
  const hit = behindCache.get(userId);
  if (hit && Date.now() - hit.at < BEHIND_TTL_MS) return hit.behind;
  const snapshot = await getRuntimeSnapshot(userId, "cloud").catch(() => null);
  const behind = builderHoldsNewWork(snapshot?.runnerVersion);
  behindCache.set(userId, { behind, at: Date.now() });
  return behind;
}

const Channel = z.enum(BUILDER_CHANNELS);

// Runner polls this to claim the next pending command.
// Auth: Bearer (env token or ck_* agent token) OR browser session.
// ?wait=N (seconds, max RUNNER_LONG_POLL_SECONDS): long-poll — holds until a
// command arrives or wait expires. Cap lives in @/lib/constants/runner so the
// desktop poller's request shape and this server-side ceiling can't drift.
export async function GET(request: NextRequest) {
  // Resolve the user once. getApiUserId does the cookie session FIRST — via
  // resolveSessionUserId, which recovers an orphaned JWT (valid token, no user
  // row after a reseed) by verified email instead of polling under a dangling id
  // — THEN falls back to the runner's Bearer token. Per-user either way: a token
  // must never claim another account's commands, even on a shared host.
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userIds = [userId];

  const requested = request.nextUrl.searchParams
    .get("types")
    ?.split(",")
    .map((type) => type.trim())
    .filter(Boolean);
  const channelParam = Channel.safeParse(request.nextUrl.searchParams.get("channel"));
  // Legacy-desktop compat: a poller that declares NO channel is an older
  // packaged Loki Desktop (<= 0.8.9, built before channel declaration) —
  // always a user-owned LOCAL machine. Treat it as "local" so channel-pinned
  // dispatches (projectPreferredChannel) still reach it. The shared cloud
  // builder is provisioned by install-box-runner.sh, which has always set
  // LOKI_RUNNER_PRESENCE_CHANNEL=cloud — it never polls paramless.
  const runnerChannel: RunnerChannel = channelParam.success ? channelParam.data : "local";
  // A cloud builder behind the deploy starts no new work until it restarts
  // (lib/runner-update-hold): the work-starters stay queued for the new code.
  const holding = runnerChannel === "cloud" && (await cloudBuilderBehind(userId));
  const types = claimableTypes(requested, holding);
  // Which computer is asking (R915). One that sends no id is an older Loki
  // Desktop: it takes only commands that name no computer.
  const sentMachine = request.nextUrl.searchParams.get("machine");
  const machine = sentMachine ? machineIdOf(sentMachine, runnerChannel) : undefined;
  const runnerMachine = machine && !isLegacyMachineId(machine) ? machine : undefined;
  if (runnerMachine && (await machineNeedsHostKey(userId, runnerMachine))) {
    const key = request.headers.get("x-loki-machine-key")?.trim() ?? "";
    if (!key || !(await machineHostKeyMatches(userId, runnerMachine, key)))
      return NextResponse.json(
        { error: "Only this computer can take its commands." },
        { status: 403 },
      );
  }
  // A server the person added takes only what names it (lib/machines/server-role).
  const addressedOnly = roleOf(request.nextUrl.searchParams.get("role")) !== null;
  // …but only for so long: a task that has waited out the hold is handed
  // over on the code the builder has, so an update that cannot land (a
  // session that never goes idle) delays work by minutes, not for ever.
  const overdue = holding
    ? { types: heldTypes(requested), waitedMs: UPDATE_HOLD_MAX_MS }
    : undefined;

  // Which process asks and what it is handling: a claim whose reply never
  // reached it is handed over again now, not when its lease runs out.
  const asker = pollAskerOf(request.nextUrl.searchParams);

  // Long-poll: hold the request until a command arrives or the wait expires.
  const waitMs = Math.min(
    parseInt(request.nextUrl.searchParams.get("wait") ?? "0", 10) * 1000,
    RUNNER_LONG_POLL_MS,
  );
  if (waitMs > 0) {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline && !request.signal.aborted) {
      const command = await claimNextPendingCommand(
        userIds,
        types,
        runnerChannel,
        overdue,
        runnerMachine,
        addressedOnly,
        asker,
      );
      if (command) return NextResponse.json({ command });
      await new Promise<void>((res) => setTimeout(res, 100));
    }
    return NextResponse.json({ command: null });
  }

  const command = await claimNextPendingCommand(
    userIds,
    types,
    runnerChannel,
    overdue,
    runnerMachine,
    addressedOnly,
    asker,
  );
  return NextResponse.json({ command: command ?? null });
}
