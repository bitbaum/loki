/**
 * GET /api/screen/live
 *
 * The computer's screen, live (lib/computer-screen). The first viewer makes
 * Loki Desktop start capturing (`screen_start`), the last one stops it.
 * Session auth only: the owner watching their own computer.
 */
import { NextRequest } from "next/server";
import { getPersonSessionUserId } from "@/lib/session";
import { sseBus } from "@/lib/sse-bus";
import {
  addScreenViewer,
  lastScreenFrame,
  removeScreenViewer,
  screenChannel,
} from "@/lib/computer-screen-bus";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { getOwnMachine } from "@/db/queries/machines";
import { SSE_KEEPALIVE_MS } from "@/lib/constants/time";
import type { ScreenFrame } from "@/lib/computer-screen";

export const dynamic = "force-dynamic";

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export async function GET(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId)
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  const rawMachine = new URL(req.url).searchParams.get("machine")?.trim();
  const machineId =
    rawMachine && rawMachine.length <= 120 && /^[A-Za-z0-9._:-]+$/.test(rawMachine)
      ? rawMachine
      : undefined;
  if (!machineId)
    return new Response(JSON.stringify({ error: "Name the paired computer." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  const row = await getOwnMachine(userId, machineId);
  if (!row?.hostKeyHash)
    return new Response(JSON.stringify({ error: "That computer is not paired." }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  const queue = (type: "screen_start" | "screen_stop") =>
    enqueuePendingCommand({
      userId,
      type,
      payload: {
        channel: "local",
        machineId,
        ...(type === "screen_start" ? { allowViewAway: row.allowViewAway } : {}),
      },
    }).catch(() => {});

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (text: string) => {
        try {
          controller.enqueue(enc.encode(text));
        } catch {
          /* viewer gone */
        }
      };
      // Every viewer asks: the runner starts once and sends a frame at once.
      addScreenViewer(userId, machineId);
      await queue("screen_start");
      send(event("ready", {}));
      const last = lastScreenFrame(userId, machineId);
      if (last) send(event("frame", last));
      const onFrame = (f: ScreenFrame) => send(event("frame", f));
      const chan = screenChannel(userId, machineId);
      sseBus.on(chan, onFrame);
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(keepalive);
        sseBus.off(chan, onFrame);
        if (removeScreenViewer(userId, machineId)) void queue("screen_stop");
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      const keepalive = setInterval(() => send(": keepalive\n\n"), SSE_KEEPALIVE_MS);
      req.signal.addEventListener("abort", end);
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
