/**
 * GET /api/control/peek-stream?tab=<tab>
 *
 * Live terminal view (bidirectional when interactive). A viewer opens this SSE;
 * the first viewer for a (user, tab) makes the runner start a PTY byte stream
 * (peek_start); keystrokes return via tab-inject-raw → bridge rawkey fast lane.
 *
 * POST {tab, cols, rows, channel?} — the size of the screen it is watched on.
 * It is part of watching, not of typing, so it is asked here: the view fits
 * itself without ever writing to the session's input.
 */
import { NextRequest } from "next/server";
import { getSessionUserId } from "@/lib/session";
import {
  sseBus,
  peekChannel,
  addPeekViewer,
  lastScreen,
  removePeekViewer,
  takesFrame,
  type PeekFrame,
} from "@/lib/sse-bus";
import { enqueuePeekCommand } from "@/db/queries/pending-commands";
import type { RunnerChannel } from "@/db/schema/pending-commands";
import { getExecutionAccess } from "@/lib/execution-access";
import { SSE_KEEPALIVE_MS } from "@/lib/constants/time";
import { NextResponse } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { executor } from "@/lib/agent-execution";
import { workspaceIdFor } from "@/lib/agent-execution/ownership";
import { publishFastLaneEvent } from "@/lib/bridge-publish";
import { isRuntimeAvailable } from "@/lib/runtime";
import { clampPtyGeometry } from "@/lib/terminal-viewport";
import { isShellTab } from "@/lib/shell-session";
import { requireShellAccess, refusalResponse } from "@/lib/shell-access";
import { lastShellActivity } from "@/lib/shell-activity";
import { shouldLockStream } from "@/lib/shell-unlock-token";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";

export const dynamic = "force-dynamic";

const Channel = z.enum(BUILDER_CHANNELS);

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId)
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });

  const searchParams = new URL(req.url).searchParams;
  const tab = searchParams.get("tab")?.trim();
  if (!tab)
    return new Response(JSON.stringify({ error: "tab required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  const channelParam = Channel.safeParse(searchParams.get("channel"));
  const runnerChannel: RunnerChannel | undefined = channelParam.success
    ? channelParam.data
    : undefined;
  const rawMachine = searchParams.get("machine")?.trim();
  const machineId =
    rawMachine && rawMachine.length <= 120 && /^[A-Za-z0-9._:-]+$/.test(rawMachine)
      ? rawMachine
      : undefined;
  // A plain shell's screen is the operator's, unlocked, and nobody else's —
  // checked on the session, not on a bearer token an agent could hold.
  const shell = isShellTab(tab);
  // The unlock this stream is opened with, kept so the stream can end when it
  // is past its limit (a cookie cannot be re-read on an open response).
  let unlockToken: string | undefined;
  if (shell) {
    if (!runnerChannel) return refusalResponse("no-channel", 400);
    const caller = await requireShellAccess(req, { needUnlock: true, channel: runnerChannel, tab });
    if (caller instanceof NextResponse) return caller;
    unlockToken = caller.token;
  }
  const openedAt = Date.now();
  if (runnerChannel === "cloud" && !shell) {
    const access = await getExecutionAccess(userId);
    if (!access.cloudBuilderAllowed) {
      return new Response(JSON.stringify({ error: "Loki Cloud is private for this account." }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  const channel = peekChannel(userId, tab, runnerChannel, machineId);

  let dispose: (() => void) | undefined;
  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (text: string) => {
        try {
          controller.enqueue(enc.encode(text));
        } catch {
          dispose?.();
        }
      };

      // Every viewer requests a snapshot. The bus is intentionally ephemeral:
      // a second browser cannot replay the frame sent to the first one. The
      // runner de-duplicates the underlying subscription but replays its PTY
      // buffer for each peek_start, so a quiet terminal still paints at once.
      addPeekViewer(userId, tab, runnerChannel, machineId);
      send(sseEvent("ready", { tab }));
      // The last screen this server saw, at once and marked `cached`: the
      // view shows it as "updating" until the runner's own replay lands.
      const remembered = lastScreen(userId, tab, runnerChannel, Date.now(), machineId);
      if (remembered) send(sseEvent("frame", { ...remembered, append: false, cached: true }));

      // This window is live once it has taken a frame from the machine. From
      // then on a screen re-sent for another window that opened is not its
      // business: taking it reset this window's screen and scrollback.
      const viewer = { live: false };
      const onFrame = (payload: PeekFrame) => {
        if (payload.heartbeat) {
          send(sseEvent("heartbeat", { seq: payload.seq }));
          return;
        }
        // Start on a full replay. A delta could arrive before the runner
        // answers this viewer's request, and has no screen to apply to yet.
        if (!viewer.live && payload.append) return;
        if (!takesFrame(payload, viewer)) return;
        viewer.live = true;
        send(sseEvent("frame", payload));
      };
      sseBus.on(channel, onFrame);

      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(keepalive);
        req.signal.removeEventListener("abort", end);
        sseBus.off(channel, onFrame);
        if (removePeekViewer(userId, tab, runnerChannel, machineId)) {
          void enqueuePeekCommand(userId, "peek_stop", {
            tab,
            ...(runnerChannel ? { channel: runnerChannel } : {}),
            ...(machineId ? { machineId } : {}),
          }).catch(() => {});
        }
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      const keepalive = setInterval(() => {
        // A shell nobody has typed into for SHELL_IDLE_MS stops showing itself,
        // and so does one whose unlock is past SHELL_UNLOCK_MAX_MS: the stream
        // ends and the screen asks for the PIN again.
        if (
          shell &&
          shouldLockStream({
            unlockToken,
            lastActivity: lastShellActivity(userId),
            openedAt,
            now: Date.now(),
          })
        ) {
          send(sseEvent("locked", { tab }));
          end();
          return;
        }
        send(": keepalive\n\n");
      }, SSE_KEEPALIVE_MS);

      dispose = end;
      // Cleanup on disconnect — last viewer stops the runner's loop.
      if (req.signal.aborted) {
        end();
        return;
      }
      req.signal.addEventListener("abort", end, { once: true });
      void enqueuePeekCommand(userId, "peek_start", {
        tab,
        ...(runnerChannel ? { channel: runnerChannel } : {}),
        ...(machineId ? { machineId } : {}),
      }).catch(() => {});
    },
    cancel() {
      dispose?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}

const ViewSize = z.object({
  tab: z.string().trim().min(1).max(120),
  cols: z.number().int().min(1).max(1000),
  rows: z.number().int().min(1).max(1000),
  channel: Channel.optional(),
  machineId: z.string().trim().min(1).max(120).optional(),
});

export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, ViewSize);
  if (body instanceof NextResponse) return body;
  const { tab, channel, machineId } = body;
  let userId: string | null;
  if (isShellTab(tab)) {
    if (!channel) return refusalResponse("no-channel", 400);
    const caller = await requireShellAccess(req, { needUnlock: true, quiet: true, channel, tab });
    if (caller instanceof NextResponse) return caller;
    userId = caller.userId;
  } else {
    // A viewer is a person's browser, as in GET: a token reads a session
    // without having a screen to fit it to.
    userId = await getSessionUserId();
    if (!userId) return jsonError("Unauthorized", 401);
  }
  // Floored here, not in the browser: a collapsed pane must not reflow a
  // running agent to one row, whoever sends it.
  const { cols, rows, clamped } = clampPtyGeometry(body);
  const workspace = workspaceIdFor(userId, tab);
  const live = isRuntimeAvailable() && !machineId ? executor.get(workspace) : null;
  if (live && live.status !== "exited") {
    executor.resize(workspace, cols, rows);
    return jsonOk({ mode: "pty", ...(clamped ? { clamped } : {}) });
  }
  if (channel === "cloud" && !isShellTab(tab)) {
    const access = await getExecutionAccess(userId);
    if (!access.cloudBuilderAllowed) {
      return jsonError("Loki Cloud is private for this account.", 403);
    }
  }
  await publishFastLaneEvent({
    kind: "resize",
    u: userId,
    tab,
    c: cols,
    r: rows,
    ...(channel ? { ch: channel } : {}),
    ...(machineId ? { m: machineId } : {}),
  });
  return jsonOk({ mode: "bridge", ...(clamped ? { clamped } : {}) });
}
