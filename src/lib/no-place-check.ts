import {
  hasPlaceForCode,
  noPlaceForCodeRefusal,
  type NoPlaceRefusal,
} from "@/lib/no-place-for-code";
import { tabAlive } from "@/lib/run-status";
import { runnerTabsFor } from "@/lib/runner-tabs";

/**
 * Whether a dispatch to this project has nowhere to go: no folder, nothing to
 * clone, and no session of its own open now. A live session is a place: its
 * agent already works somewhere, even when Loki was never told where. A fresh
 * session is not helped by it, since it starts in a new copy of the code.
 */
export async function refuseWithoutPlace(
  userId: string,
  project: {
    name: string;
    dirPath?: string | null;
    gitUrl?: string | null;
    entityProjectId?: string | null;
  },
  opts: { fresh?: boolean } = {},
): Promise<NoPlaceRefusal | null> {
  if (hasPlaceForCode(project)) return null;
  if (!opts.fresh) {
    const { runner, fresh } = await runnerTabsFor(userId, project.name, null, Date.now());
    if (tabAlive(project.name, runner, fresh) === true) return null;
  }
  return noPlaceForCodeRefusal(project.name, project.entityProjectId ?? null);
}
