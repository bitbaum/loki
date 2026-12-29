/**
 * GET /api/terminal/status?channel=cloud|local&other=local|cloud
 *
 * One answer for the Terminal page: open tabs, context, the session index
 * and builder presence. The page used to poll those on four timers.
 */
import { NextResponse } from "next/server";
import { getApiActor, getSessionUserId } from "@/lib/session";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { z } from "@/lib/api/route-helpers";
import { isRuntimeAvailable } from "@/lib/runtime";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { getExecutionAccess } from "@/lib/execution-access";
import { visibleOpenTabs } from "@/lib/shell-session";
import { loadTerminalContext } from "@/lib/terminal/context-load";
import { loadSessionIndex } from "@/lib/session-index-load";
import { pageSessionIndex } from "@/lib/session-index";
import { getBuilderPresence, getRunnerConnected } from "@/db/queries/runner-presence";
import { listMachines } from "@/db/queries/machines";
import { getUserById } from "@/db/queries/users";
import { cloudBuilderScope } from "@/lib/cloud-builder-scope";
import { readFleetDevices } from "@/lib/machines/fleet-snapshot";
import type { BuilderChannel } from "@/lib/event-stream-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Channel = z.enum(BUILDER_CHANNELS);

async function tabsFor(
  userId: string,
  channel: BuilderChannel,
  via: "session" | "token",
  machineId?: string,
): Promise<{ tabs: string[]; unavailable?: { code: string; message: string } }> {
  if (channel === "cloud" && !isRuntimeAvailable()) {
    const access = await getExecutionAccess(userId);
    if (!access.cloudBuilderAllowed) {
      return {
        tabs: [],
        unavailable: {
          code: "cloud-builder-private",
          message:
            "The cloud computer is for invited accounts during the beta. Your own computer works too, with the free Loki Desktop app.",
        },
      };
    }
  }
  let tabs: string[] = [];
  if (machineId && channel === "local") {
    const rows = await listMachines(userId).catch(() => []);
    const row = rows.find((m) => m.machineId === machineId);
    tabs = row?.info?.openTabs ?? [];
  } else if (isRuntimeAvailable()) {
    const { listOwnedTabs } = await import("@/lib/agent-execution/owned");
    tabs = channel === "cloud" ? [] : listOwnedTabs(userId);
  } else {
    const snap = await getRuntimeSnapshot(userId, channel).catch(() => null);
    tabs = snap?.openTabs ?? [];
  }
  return { tabs: visibleOpenTabs(tabs, via) };
}

export async function GET(req: Request) {
  const actor = await getApiActor();
  const userId = actor?.userId ?? (await getSessionUserId());
  if (!userId || !actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const channelParsed = Channel.safeParse(url.searchParams.get("channel"));
  const channel: BuilderChannel = channelParsed.success ? channelParsed.data : "cloud";
  const otherParsed = Channel.safeParse(url.searchParams.get("other"));
  const other = otherParsed.success && otherParsed.data !== channel ? otherParsed.data : null;
  const rawMachine = url.searchParams.get("machine")?.trim();
  const machineId =
    rawMachine && rawMachine.length <= 120 && /^[A-Za-z0-9._:-]+$/.test(rawMachine)
      ? rawMachine
      : undefined;

  const [
    primaryTabs,
    otherTabs,
    context,
    otherContext,
    index,
    presence,
    runnerConnected,
    access,
    user,
    devices,
  ] = await Promise.all([
    tabsFor(userId, channel, actor.via, machineId),
    other ? tabsFor(userId, other, actor.via) : Promise.resolve(null),
    loadTerminalContext(userId, channel),
    other ? loadTerminalContext(userId, other) : Promise.resolve(null),
    loadSessionIndex(userId).catch(() => []),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    getRunnerConnected(userId).catch(() => false),
    getExecutionAccess(userId).catch(() => null),
    getUserById(userId).catch(() => null),
    readFleetDevices(userId).catch(() => []),
  ]);

  const page = pageSessionIndex(index, null, 200);
  return NextResponse.json(
    {
      channel,
      ...(machineId ? { machineId } : {}),
      tabs: primaryTabs.tabs,
      unavailable: primaryTabs.unavailable ?? null,
      context,
      other: other
        ? {
            channel: other,
            tabs: otherTabs?.tabs ?? [],
            unavailable: otherTabs?.unavailable ?? null,
            context: otherContext,
          }
        : null,
      sessions: page.sessions,
      devices,
      presence: {
        runtimeAvailable: isRuntimeAvailable(),
        runnerConnected: presence.any ?? runnerConnected,
        builderPresence: presence,
        cloudBuilderAllowed: access?.cloudBuilderAllowed ?? null,
        cloudScope: user ? cloudBuilderScope(user) : null,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
