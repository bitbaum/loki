/**
 * GET  /api/remote/sessions/[id]/signal?role=viewer|host  — SSE of signals
 * POST /api/remote/sessions/[id]/signal  { role, signal }
 *
 * Loki only forwards SDP and ICE. The picture never lands here.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { authorizeViewerForSession, hostUserId } from "@/lib/remote-auth";
import { parseRemoteSignal } from "@/lib/remote-session";
import {
  getRemoteSession,
  markHostReady,
  pushSignal,
  remoteChannel,
  takePending,
} from "@/lib/remote-session-bus";
import { sseBus } from "@/lib/sse-bus";
import { SSE_KEEPALIVE_MS } from "@/lib/constants/time";
import type { RemoteSignal } from "@/lib/remote-session";

export const dynamic = "force-dynamic";

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

async function roleOf(
  req: NextRequest,
  sessionId: string,
  asked: string | null,
): Promise<{ role: "host" | "viewer" } | Response> {
  const session = getRemoteSession(sessionId);
  if (!session) return jsonError("That session is gone.", 404);
  if (asked === "host") {
    const host = await hostUserId();
    if (host !== session.ownerUserId)
      return jsonError("Only this computer can host.", host ? 403 : 401);
    return { role: "host" };
  }
  const viewer = await authorizeViewerForSession(session);
  if (!viewer.ok) return jsonError(viewer.error, viewer.status);
  return { role: "viewer" };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const asked = new URL(req.url).searchParams.get("role");
  const who = await roleOf(req, id, asked);
  if (who instanceof Response) return who;
  const stream = new ReadableStream({
    start(controller) {
      const enc = new TextEncoder();
      const send = (text: string) => {
        try {
          controller.enqueue(enc.encode(text));
        } catch {
          /* gone */
        }
      };
      send(event("ready", {}));
      for (const signal of takePending(id, who.role)) send(event("signal", signal));
      const onSignal = (signal: RemoteSignal) => send(event("signal", signal));
      const chan = remoteChannel(id, who.role);
      sseBus.on(chan, onSignal);
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(keepalive);
        sseBus.off(chan, onSignal);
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

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const raw = (await req.json().catch(() => null)) as { role?: string; signal?: unknown } | null;
  const who = await roleOf(req, id, raw?.role ?? "viewer");
  if (who instanceof Response) return who;
  const parsed = parseRemoteSignal(raw?.signal);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  if (parsed.signal.type === "host-ready") markHostReady(id);
  const to = who.role === "host" ? "viewer" : "host";
  pushSignal(id, to, parsed.signal);
  return jsonOk({});
}
