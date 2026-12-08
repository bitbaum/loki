/**
 * GET /api/browser/live?key= — watch one of your bots' browsers, live (SSE).
 *
 * The screen of lib/bot-browser: `frame` events carry a BrowserLiveFrame
 * (lib/bot-browser-live-rules). Without a key it follows the account's most
 * recently used browser, and when none is open it waits for one — so an agent
 * that opens a page while you watch appears here as it loads.
 *
 * A signed-in person only, and only their own account's browsers: a page can
 * show anything someone typed into it, so never a token, nor a session opened
 * with one.
 */
import { NextRequest, NextResponse } from "next/server";
import { getApiActor } from "@/lib/session";
import { ensureMemoryWatch, watchBotBrowser } from "@/lib/bot-browser-live";
import { botBrowsersOf } from "@/lib/bot-browser";
import { SSE_KEEPALIVE_MS } from "@/lib/constants/time";
import { getExecutionAccess } from "@/lib/execution-access";
import { serverChromium } from "@/lib/feedback/page-picture";
import { browserUnavailableFrame, type BrowserLiveFrame } from "@/lib/bot-browser-live-rules";

export const dynamic = "force-dynamic";

/** How often a stream with nothing to show looks for a browser to show. */
const FOLLOW_MS = 1_500;

export async function GET(req: NextRequest) {
  const actor = await getApiActor();
  if (!actor || actor.via !== "session") {
    return NextResponse.json({ error: "Sign in as a person to watch a browser." }, { status: 401 });
  }
  const userId = actor.userId;
  const asked = req.nextUrl.searchParams.get("key")?.trim() || null;
  // Why a browser cannot open here, said before anyone types an address: the
  // same checks /api/browser/input makes (access, then a browser to start).
  const allowed = Boolean(
    (await getExecutionAccess(userId).catch(() => null))?.cloudBuilderAllowed,
  );
  const installed = allowed ? (await serverChromium().catch(() => ({ ok: false }))).ok : true;
  const unavailable = browserUnavailableFrame({ allowed, installed });

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      let ended = false;
      const send = (event: string, data: unknown) => {
        if (ended) return;
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          /* client gone */
        }
      };
      let watching: { key: string | null; stop: () => void } = { key: null, stop: () => {} };
      let lastClosed = "";
      const onFrame = (raw: BrowserLiveFrame) => {
        // Nothing open, and nothing can be: say why instead of "type an address".
        const f =
          raw.state === "closed" && raw.reason === "none" && unavailable ? unavailable : raw;
        if (f.state === "closed") {
          // A browser that ended frees the stream to follow the next one.
          watching.stop();
          watching = { key: null, stop: () => {} };
          const sig = JSON.stringify(f);
          if (sig === lastClosed) return;
          lastClosed = sig;
        } else lastClosed = "";
        send("frame", f);
      };
      watching = await watchBotBrowser(userId, asked, onFrame);
      ensureMemoryWatch();
      send("ready", { key: watching.key });
      const follow = setInterval(() => {
        if (watching.key || asked) return;
        if (botBrowsersOf(userId).length === 0) return;
        void watchBotBrowser(userId, null, onFrame).then((w) => {
          if (ended) w.stop();
          else watching = w;
        });
      }, FOLLOW_MS);
      const keepalive = setInterval(() => {
        try {
          controller.enqueue(enc.encode(": keepalive\n\n"));
        } catch {
          /* client gone */
        }
      }, SSE_KEEPALIVE_MS);
      req.signal.addEventListener("abort", () => {
        ended = true;
        clearInterval(follow);
        clearInterval(keepalive);
        watching.stop();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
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
