/**
 * What the runner says it is running, as last pushed: the one read behind
 * "is an agent still there for this tab" (run-track-load for a run's status,
 * tab-inject and peek-tab for a session that has ended).
 */
import { isRuntimeAvailable } from "@/lib/runtime";
import { isHeartbeatFresh } from "@/lib/builder-presence";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { tabAlive, type RunnerTabs } from "@/lib/run-status";

/**
 * What the runner that has this run says it is running. The run's builder's
 * own row when known, otherwise every fresh row together (the oldest report
 * decides how recent the answer is). In-process (a dev box), the PTYs here.
 */
export async function runnerTabsFor(
  userId: string,
  tab: string,
  channel: string | null,
  now: number,
): Promise<{ runner: RunnerTabs | null; fresh: boolean }> {
  if (isRuntimeAvailable()) {
    // Loaded here only: the PTY module is native, and every reader of this
    // loader (the session list, the API routes, their tests) would load it.
    const { listOwnedTabs } = await import("@/lib/agent-execution/owned");
    return {
      runner: { openTabs: listOwnedTabs(userId, [tab]), observedAt: new Date(now) },
      fresh: true,
    };
  }
  const rows = await getRuntimeSnapshots(userId).catch(() => []);
  const fresh = rows.filter(
    (r) => isHeartbeatFresh(r.observedAt, now) && (!channel || r.channel === channel),
  );
  if (!fresh.length) return { runner: null, fresh: false };
  const oldest = fresh.reduce(
    (min, r) => (r.observedAt! < min ? r.observedAt! : min),
    fresh[0].observedAt!,
  );
  return {
    runner: { openTabs: fresh.flatMap((r) => r.openTabs ?? []), observedAt: oldest },
    fresh: true,
  };
}

/** True only when a recent runner report lists no such tab: unknown is not ended. */
export async function tabHasEnded(userId: string, tab: string): Promise<boolean> {
  const { runner, fresh } = await runnerTabsFor(userId, tab, null, Date.now());
  return tabAlive(tab, runner, fresh) === false;
}
