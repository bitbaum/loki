/**
 * POST /api/control/session-stall { tab, channel, act: "nudge" | "cancel" }
 *
 * Nudge a session that went quiet, or cancel the call it is stuck in, from
 * the alert itself (R39). The alert can be minutes old, so the session is
 * read again first: one that works again gets nothing, and the answer says so.
 */
import { NextResponse, type NextRequest } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { settleStall } from "@/lib/alerts/session-notices";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { getExecutionAccess } from "@/lib/execution-access";
import { getApiUserId } from "@/lib/session";
import { loadSessionIndex } from "@/lib/session-index-load";
import { typeCommand } from "@/lib/session-keystrokes";
import { sendSessionKeys } from "@/lib/session-keys";
import { CANCEL_KEY, NUDGE_WORDS, STALL_ACTS, STALL_OVER, STALL_SENT } from "@/lib/session-stall";

const Body = z.object({
  tab: z.string().trim().min(1).max(120),
  channel: z.enum(BUILDER_CHANNELS),
  act: z.enum(STALL_ACTS),
});

export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (body.channel === "cloud" && !(await getExecutionAccess(userId)).cloudBuilderAllowed) {
    return NextResponse.json(
      { error: "Cloud runner is private for this account." },
      { status: 403 },
    );
  }
  const session = (await loadSessionIndex(userId)).find(
    (s) => s.tab?.toLowerCase() === body.tab.toLowerCase() && s.machine === body.channel,
  );
  if (!session?.tab) {
    return NextResponse.json({ error: "This session has ended." }, { status: 404 });
  }
  const settle = () => settleStall(userId, { tab: body.tab, channel: body.channel });
  if (!session.activity?.stalled) {
    await settle();
    return NextResponse.json({ ok: true, sent: false, message: STALL_OVER });
  }
  const send = async (keys: string) => {
    await sendSessionKeys(userId, { tab: session.tab!, channel: body.channel }, keys);
  };
  if (body.act === "cancel") await send(CANCEL_KEY);
  else await typeCommand(send, NUDGE_WORDS);
  await settle();
  return NextResponse.json({ ok: true, sent: true, message: STALL_SENT[body.act] });
}
