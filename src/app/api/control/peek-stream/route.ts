/**
 * GET /api/control/peek-stream?tab=<tab>
 *
 * Live terminal view (bidirectional when interactive). A viewer opens this SSE;
 * the first viewer for a (user, tab) makes the runner start a PTY byte stream
 * (peek_start); keystrokes return via tab-inject-raw → bridge rawkey fast lane.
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
import { z } from "@/lib/api/route-helpers";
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

  const tab = new URL(req.url).searchParams.get("tab")?.trim();
  if (!tab)
    return new Response(JSON.stringify({ error: "tab required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  const channelParam = Channel.safeParse(new URL(req.url).searchParams.get("channel"));
  const runnerChannel: RunnerChannel | undefined = channelParam.success
    ? channelParam.data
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
      return new Response(JSON.stringify({ error: "Cloud runner is private for this account." }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  const channel = peekChannel(userId, tab, runnerChannel);

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (text: string) => {
        try {
          controller.enqueue(enc.encode(text));
        } catch {
          /* client gone */
        }
      };

      // Every viewer requests a snapshot. The bus is intentionally ephemeral:
      // a second browser cannot replay the frame sent to the first one. The
      // runner de-duplicates the underlying subscription but replays its PTY
      // buffer for each peek_start, so a quiet terminal still paints at once.
      addPeekViewer(userId, tab, runnerChannel);
      send(sseEvent("ready", { tab }));
      // The last screen this server saw, at once and marked `cached`: the
      // view shows it as "updating" until the runner's own replay lands.
      const remembered = lastScreen(userId, tab, runnerChannel);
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
        sseBus.off(channel, onFrame);
        if (removePeekViewer(userId, tab, runnerChannel)) {
          void enqueuePeekCommand(userId, "peek_stop", {
            tab,
            ...(runnerChannel ? { channel: runnerChannel } : {}),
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

      // Cleanup on disconnect — last viewer stops the runner's loop.
      if (req.signal.aborted) {
        end();
        return;
      }
      req.signal.addEventListener("abort", end, { once: true });
      void enqueuePeekCommand(userId, "peek_start", {
        tab,
        ...(runnerChannel ? { channel: runnerChannel } : {}),
      }).catch(() => {});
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
