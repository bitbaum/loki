/**
 * The home terminal (lib/home-terminal): Claude Code that belongs to no
 * project, one per machine.
 *
 * POST /api/terminal/home {channel}  — ask that machine's builder to open it
 *   (or say it is open already). Answers the tab and a commandId.
 * GET  /api/terminal/home?command=<id> — what the builder answered: `open`
 *   with the multiplexer it runs in and the command that attaches to the same
 *   screen from another computer; `pending`; or `failed` with the reason.
 *
 * A browser session only: this is a person's own screen, and no token opens
 * or reads it. On the cloud builder it is the founder's alone — a tenant's
 * unit runs sealed builds and has no terminal of its own. On a person's
 * computer it is whoever's Loki Desktop that is.
 */
import { NextRequest, NextResponse } from "next/server";
import { z, readJsonBody } from "@/lib/api/route-helpers";
import { getSessionUserId } from "@/lib/session";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { isValidUuid } from "@/lib/utils";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import { listMachines } from "@/db/queries/machines";
import { enqueueLaunchAgentCommand, getCommandById } from "@/db/queries/pending-commands";
import { HOME_TAB, HOME_TOOLS, isHomeTab, parseHomeTerminalInfo } from "@/lib/home-terminal";
import { MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import { RUNNER_OFFLINE_THRESHOLD_MS } from "@/lib/constants/runner";

export const runtime = "nodejs";

const Body = z.object({
  channel: z.enum(BUILDER_CHANNELS),
  machineId: z.string().trim().min(1).max(120).optional(),
  zellijSession: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
    .optional(),
  tool: z.enum(HOME_TOOLS as [string, ...string[]]).optional(),
});

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { channel, machineId, zellijSession } = body;
  const homeTool = body.tool as "claude" | "codex" | "gemini" | "shell" | undefined;
  if (channel === "cloud" && !(await isFleetInfrastructureAllowed(userId))) {
    return NextResponse.json(
      {
        error: "The cloud terminal is the owner's. Yours opens on your own computer.",
        code: "home-terminal-owner",
      },
      { status: 403 },
    );
  }
  // When targeting a specific machine (another laptop or always-on Hetzner server),
  // verify ownership and freshness directly against `machines`.
  let ready = false;
  if (machineId && channel === "local") {
    const rows = await listMachines(userId).catch(() => []);
    const row = rows.find((m) => m.machineId === machineId);
    if (!row) {
      return NextResponse.json(
        { error: "That computer or server was not found on your account.", code: "not-found" },
        { status: 404 },
      );
    }
    ready = Date.now() - row.lastSeenAt.getTime() <= MACHINE_ONLINE_MS;
  } else {
    // Presence is the SSE flag AND a fresh heartbeat. Either can lag a runner
    // that is already up, so wait briefly and accept a fresh heartbeat alone
    // before telling the person the builder is offline.
    for (let i = 0; i < 6; i++) {
      const presence = await getBuilderPresence(userId).catch(() => null);
      if (presence?.[channel]) {
        ready = true;
        break;
      }
      const snap = await getRuntimeSnapshot(userId, channel).catch(() => null);
      const seen = snap?.observedAt?.getTime();
      if (seen && Date.now() - seen < RUNNER_OFFLINE_THRESHOLD_MS) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  if (!ready) {
    return NextResponse.json(
      {
        error:
          channel === "cloud"
            ? "The cloud builder is not connected right now."
            : machineId
              ? "That computer or server appears offline right now."
              : "Your computer is not connected. Open Loki Desktop on it.",
        code: "offline",
      },
      { status: 409 },
    );
  }
  const commandId = await enqueueLaunchAgentCommand(userId, {
    tab: HOME_TAB,
    channel,
    ...(machineId ? { machineId } : {}),
    dir: "~",
    agent: homeTool === "shell" || !homeTool ? "claude" : homeTool,
    home: true,
    ...(zellijSession ? { zellijSession } : {}),
    ...(homeTool ? { homeTool } : {}),
  });
  return NextResponse.json({
    ok: true,
    tab: HOME_TAB,
    channel,
    ...(machineId ? { machineId } : {}),
    commandId,
  });
}

export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("command") ?? "";
  if (!isValidUuid(id)) return NextResponse.json({ error: "Invalid command" }, { status: 400 });
  const command = await getCommandById(id);
  const payload = (command?.payload ?? null) as { tab?: unknown; home?: unknown } | null;
  if (
    !command ||
    command.userId !== userId ||
    command.type !== "launch_agent" ||
    payload?.home !== true ||
    !isHomeTab(typeof payload.tab === "string" ? payload.tab : null)
  ) {
    return NextResponse.json({ error: "Command not found" }, { status: 404 });
  }
  if (!command.executedAt) return NextResponse.json({ state: "pending", tab: HOME_TAB });
  const result = (command.result ?? null) as {
    ok?: unknown;
    error?: unknown;
    text?: unknown;
  } | null;
  if (result?.ok !== true) {
    return NextResponse.json({
      state: "failed",
      tab: HOME_TAB,
      error:
        typeof result?.error === "string" && result.error
          ? result.error.slice(0, 300)
          : "The builder could not open the terminal.",
    });
  }
  // A builder that predates the home terminal opens plain Claude Code under
  // this tab and answers no details: open, and nothing to attach to.
  const info = parseHomeTerminalInfo(result.text) ?? { tab: HOME_TAB, mux: "none", attach: null };
  return NextResponse.json({ state: "open", ...info });
}
