import { NextRequest, NextResponse } from "next/server";
import { listViewingDevices, sendToDevice } from "@/db/queries/desk";
import { listSubscriptionsForUser } from "@/db/queries/push-subscriptions";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { DeskShowing, openWindows, showingHref } from "@/lib/desk/rules";
import { configureWebPush, sendOne } from "@/lib/push";
import { getApiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const Send = z.object({
  to: z.string().uuid(),
  /** One window of it, when it has several open. */
  window: z.string().uuid().optional(),
  from: z.string().uuid().optional(),
  showing: DeskShowing,
});

/**
 * POST /api/v1/desk/send: open a session on another of the person's devices.
 * An open one shows it at its next word (`reached: "open"`); one that is not
 * open gets a notification to tap, when it allows them (`"notified"`); else
 * the session opens when that device next opens Loki (`"later"`).
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Send);
  if (body instanceof NextResponse) return body;
  const now = new Date();
  const from = (await listViewingDevices(userId)).find((d) => d.deviceId === body.from);
  const title = body.showing.title ?? "A session";
  const href = showingHref(body.showing);
  const row = await sendToDevice(userId, body.to, {
    href,
    title,
    from: from ? (from.name ?? from.label) : "another device",
    at: now.toISOString(),
    ...(body.window ? { window: body.window } : {}),
  });
  if (!row) return jsonError("That device is not on this account any more.", 404);
  if (openWindows(row.windows, now.getTime()).some((w) => w.visible))
    return jsonOk({ reached: "open" });
  const push = row.pushEndpoint
    ? (await listSubscriptionsForUser(userId)).find((s) => s.endpoint === row.pushEndpoint)
    : undefined;
  if (push && configureWebPush().ok) {
    const sent = await sendOne(push, {
      title,
      body: "Tap to go on with it here.",
      url: href,
      tag: "loki-desk",
    });
    if (sent.ok) return jsonOk({ reached: "notified" });
  }
  return jsonOk({ reached: "later" });
}
