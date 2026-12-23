/**
 * A session's permission level changed while it ran (R57 point 5): from which
 * to which, and when, read off two reports of its own log. That covers a
 * change made from Loki and one typed into the session alike. Pure.
 */
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import type { LaunchPermission } from "@/lib/permission-level";

export type LevelChange = { tab: string; from: LaunchPermission; to: LaunchPermission };

/** A session that is new, or whose level was not known, changed nothing. */
export function levelChanges(
  before: readonly PaneRecord[] | null | undefined,
  now: readonly PaneRecord[] | null | undefined,
): LevelChange[] {
  return (now ?? []).flatMap((p) => {
    const old = before?.find(
      (b) => b.tab === p.tab && b.agentCli === p.agentCli && b.sessionId === p.sessionId,
    );
    return old?.permission && p.permission && old.permission !== p.permission
      ? [{ tab: p.tab, from: old.permission, to: p.permission }]
      : [];
  });
}
