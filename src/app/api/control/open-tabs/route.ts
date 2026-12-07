/**
 * GET /api/control/open-tabs — agent tabs currently open on a builder.
 *
 * Cloud control plane: runner-pushed openTabs from box-runner (owned PTY tabs).
 * Local runtime host (`RUNTIME_AVAILABLE=true`): the owned PTYs it holds (`listOwnedTabs`).
 * Terminal Cloud and This computer both list these and stream via peek-stream.
 * Names only; a shell's tab is listed for a person's session (its screen stays
 * behind the shell unlock: peek-stream, peek-tab) and left out for a token
 * caller (`visibleOpenTabs`).
 */
import { NextResponse } from "next/server";
import { z } from "@/lib/api/route-helpers";
import { getApiActor } from "@/lib/session";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { isRuntimeAvailable } from "@/lib/runtime";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { getExecutionAccess } from "@/lib/execution-access";
import { visibleOpenTabs } from "@/lib/shell-session";

export const runtime = "nodejs";

const Channel = z.enum(BUILDER_CHANNELS);

export async function GET(req: Request) {
  // Session or `ck_` token: an agent that started a session can see it is up.
  const actor = await getApiActor();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = actor.userId;
  const channelParam = Channel.safeParse(new URL(req.url).searchParams.get("channel"));
  const requestedChannel = channelParam.success ? channelParam.data : null;

  if (requestedChannel === "cloud" && !isRuntimeAvailable()) {
    const access = await getExecutionAccess(userId);
    if (!access.cloudBuilderAllowed) {
      return NextResponse.json({
        tabs: [],
        unavailable: {
          code: "cloud-builder-private",
          // Read by a person on the Terminal page, so it says who the cloud
          // is for and what works instead. It read "Cloud runner is private
          // for this account. Use This computer after connecting Fleet
          // Runner.": two internal names and a capitalised menu label.
          message:
            "The cloud computer is for invited accounts during the beta. Your own computer works too, with the free Loki Desktop app.",
        },
      });
    }
  }

  let tabs: string[] = [];
  if (isRuntimeAvailable()) {
    const { listOwnedTabs } = await import("@/lib/agent-execution/owned");
    tabs = requestedChannel === "cloud" ? [] : listOwnedTabs(userId);
  } else {
    const snap = await getRuntimeSnapshot(userId, requestedChannel ?? undefined).catch(() => null);
    if (!snap) {
      tabs = [];
    } else if (!requestedChannel) {
      tabs = snap?.openTabs ?? [];
    } else {
      tabs = snap.openTabs;
    }
  }
  return NextResponse.json({ tabs: visibleOpenTabs(tabs, actor.via) });
}
