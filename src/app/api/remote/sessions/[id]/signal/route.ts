/**
 * GET  /api/remote/sessions/[id]/signal?role=viewer|host  — SSE of signals
 * POST /api/remote/sessions/[id]/signal  { role, signal }
 *
 * Loki only forwards SDP and ICE. The picture never lands here.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { authorizeDesktopHost, authorizeViewerForSession, personActor } from "@/lib/remote-auth";
import {
  parseRemoteSignal,
  remoteSessionExpired,
  signalAllowedForRole,
} from "@/lib/remote-session";
import {
  beatRemoteSession,
  bindHostToken,
  getRemoteSession,
  markHostReady,
  pushSignal,
  remoteChannel,
  stopRemoteSession,
  takePending,
} from "@/lib/remote-session-bus";
import { sseBus } from "@/lib/sse-bus";
import { SSE_KEEPALIVE_MS } from "@/lib/constants/time";
import type { RemoteSignal } from "@/lib/remote-session";

export const dynamic = "force-dynamic";

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

async function roleOf(
  sessionId: string,
  asked: string | null,
  req: NextRequest,
): Promise<{ role: "host" | "viewer"; tokenId?: string } | Response> {
  const session = getRemoteSession(sessionId);
  if (!session) return jsonError("That session is gone.", 404);
  if (session.stopped || remoteSessionExpired(session)) {
    stopRemoteSession(sessionId);
    return jsonError("This session has ended.", 410);
  }
  if (asked === "host") {
    if (session.hostKind === "browser") {
      const actor = await personActor();
      if (!actor.userId || !actor.person || actor.userId !== session.ownerUserId)
        return jsonError("Only you can host this share.", actor.userId ? 403 : 401);
      return { role: "host" };
    }
    const host = await authorizeDesktopHost(session, req);
    if (!host.ok) return jsonError(host.error, host.status);
    if (!bindHostToken(session.id, host.tokenId))
      return jsonError("Only this computer can host.", 403);
    return { role: "host", tokenId: host.tokenId };
  }
  const viewer = await authorizeViewerForSession(session);
  if (!viewer.ok) return jsonError(viewer.error, viewer.status);
  return { role: "viewer" };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const asked = new URL(req.url).searchParams.get("role");
  const who = await roleOf(id, asked, req);
  if (who instanceof Response) return who;
  if (!beatRemoteSession(id, who.role)) return jsonError("This session has ended.", 410);
  let dispose: (() => void) | undefined;
  const stream = new ReadableStream(
    {
      start(controller) {
        const enc = new TextEncoder();
        const chan = remoteChannel(id, who.role);
        let ended = false;
        const end = () => {
          if (ended) return;
          ended = true;
          clearInterval(keepalive);
          req.signal.removeEventListener("abort", end);
          sseBus.off(chan, onSignal);
          try {
            controller.close();
          } catch {
            // Reader already cancelled.
          }
        };
        dispose = end;
        const send = (text: string) => {
          if (ended) return;
          try {
            // Disconnect stalled readers instead of accumulating a session's
            // entire signal history in the response stream.
            if ((controller.desiredSize ?? 0) <= 0) return end();
            controller.enqueue(enc.encode(text));
          } catch {
            end();
          }
        };
        const onSignal = (signal: RemoteSignal) => {
          send(event("signal", signal));
          if (signal.type === "hangup") end();
        };
        const keepalive = setInterval(() => send(": keepalive\n\n"), SSE_KEEPALIVE_MS);
        if (req.signal.aborted) return end();
        req.signal.addEventListener("abort", end, { once: true });
        sseBus.on(chan, onSignal);
        send(event("ready", {}));
        for (const signal of takePending(id, who.role)) onSignal(signal);
      },
      cancel() {
        dispose?.();
      },
    },
    { highWaterMark: 96 },
  );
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
  const who = await roleOf(id, raw?.role ?? "viewer", req);
  if (who instanceof Response) return who;
  const parsed = parseRemoteSignal(raw?.signal);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  if (!signalAllowedForRole(who.role, parsed.signal.type))
    return jsonError("That signal cannot come from this side.", 403);
  if (!beatRemoteSession(id, who.role)) return jsonError("This session has ended.", 410);
  if (parsed.signal.type === "need-consent")
    // The outcome, in the fixed words: enough to tell a refusal from a
    // missing program without asking for the other computer's log.
    console.info(
      "[remote]",
      id,
      who.role,
      parsed.signal.type,
      parsed.signal.reason,
      parsed.signal.detail ?? "",
    );
  else if (parsed.signal.type !== "ice") console.info("[remote]", id, who.role, parsed.signal.type);
  if (parsed.signal.type === "host-ready") markHostReady(id);
  if (parsed.signal.type === "hangup") {
    stopRemoteSession(id);
  }
  const to = who.role === "host" ? "viewer" : "host";
  pushSignal(id, to, parsed.signal);
  return jsonOk({});
}
