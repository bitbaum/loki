import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { normalizeTabName } from "@/lib/agent-config";
import { isHostedBuilderPref } from "@/lib/constants/statuses";
import { hostedRunnerServes } from "@/lib/hosted-runner/serves";
import { getFolderSiteFacts } from "@/db/queries/folder-sites";
import { isPreviewDir } from "@/lib/previews/root";
import {
  closedSiteRefusal,
  hasPlaceForCode,
  noPlaceForCodeRefusal,
  type NoPlaceRefusal,
} from "@/lib/no-place-for-code";
import { tabAlive } from "@/lib/run-status";
import { runnerTabsFor } from "@/lib/runner-tabs";

/**
 * How long a builder that went quiet still counts as having the sessions it
 * last listed: a restart or a closed lid is not the end of a session, and an
 * unclaimed command is kept for about as long (pending-commands).
 */
const QUIET_BUILDER_MS = 20 * 60_000;

/** Does any of these builders, by its last list, have a session with this name? */
export function sessionLastSeen(
  name: string,
  builders: readonly { openTabs: string[] | null; observedAt: Date | null }[],
  now: number,
): boolean {
  const want = normalizeTabName(name);
  return builders.some(
    (b) =>
      b.observedAt !== null &&
      now - b.observedAt.getTime() < QUIET_BUILDER_MS &&
      (b.openTabs ?? []).some((tab) => normalizeTabName(tab) === want),
  );
}

async function hasSession(userId: string, name: string): Promise<boolean> {
  const now = Date.now();
  const { runner, fresh } = await runnerTabsFor(userId, name, null, now);
  if (tabAlive(name, runner, fresh) === true) return true;
  // A read that failed is not "no session": the dispatch goes on, as before.
  const builders = await getRuntimeSnapshots(userId).catch(() => null);
  return builders === null || sessionLastSeen(name, builders, now);
}

/**
 * Whether a dispatch to this project has nowhere to go: no folder, nothing to
 * clone, and no session of its own open now. A live session is a place: its
 * agent already works somewhere, even when Loki was never told where. A fresh
 * session is not helped by it, since it starts in a new copy of the code.
 * A site its owner closed has a folder, and is refused all the same.
 */
export async function refuseWithoutPlace(
  userId: string,
  project: {
    name: string;
    dirPath?: string | null;
    gitUrl?: string | null;
    builderPref?: string | null;
    entityProjectId?: string | null;
  },
  opts: { fresh?: boolean } = {},
): Promise<NoPlaceRefusal | null> {
  if (project.entityProjectId && isPreviewDir(project.dirPath)) {
    const { closedAt } = await getFolderSiteFacts(project.entityProjectId);
    if (closedAt) return closedSiteRefusal(project.name, project.entityProjectId);
  }
  if (hasPlaceForCode(project)) return null;
  // The hosted builder clones from any host, not only GitHub.
  if (
    project.gitUrl &&
    isHostedBuilderPref(project.builderPref) &&
    (await hostedRunnerServes(userId))
  )
    return null;
  if (!opts.fresh && (await hasSession(userId, project.name))) return null;
  return noPlaceForCodeRefusal(project.name, project.entityProjectId ?? null, project.gitUrl);
}
