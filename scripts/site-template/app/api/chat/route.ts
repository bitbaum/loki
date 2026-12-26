import { sseResponse } from "@bitbaum/ai-kit/sse";
import { servedBy } from "@/lib/ai";
import { getSession } from "@/lib/auth/session";
import { Conversation, reply, type ChatEvent } from "@/lib/chat";
import { addressKey, foreign, refuse } from "@/lib/http";
import { limits, tooMany } from "@/lib/limits";
import { loadOwnModel } from "@/lib/own-model";

/**
 * POST /api/chat: `{ messages }` in, a stream of `ChatEvent` out. No account
 * needed; with one, the person's own model answers if they saved a key. The
 * words are neither logged nor stored: the chat lives on the person's device.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const stop = foreign(request);
  if (stop) return stop;
  const userId = (await getSession().catch(() => null))?.user.id;
  const limited = limits.chat.check(`chat:${userId ?? addressKey(request)}`);
  if (!limited.allowed) return tooMany(limited);

  const parsed = Conversation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse("bad_request", 400);

  const own = userId ? await loadOwnModel(userId).catch(() => null) : null;
  const served = servedBy(process.env, own);
  if (!served) return refuse("not_configured", 503);

  return sseResponse<ChatEvent>(
    async (emit, signal) => {
      for await (const event of reply(parsed.data.messages, served, signal)) emit(event);
    },
    { signal: request.signal, onError: () => ({ type: "error", error: "busy" }) },
  );
}
