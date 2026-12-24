import { NextRequest, NextResponse } from "next/server";
import { seeWindow, sessionDraft } from "@/db/queries/desk";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { DeskKind, DeskScreen, DeskShowing } from "@/lib/desk/rules";
import { channelOf, deskView } from "@/lib/desk/view";
import { getApiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const Seen = z.object({
  device: z.object({
    id: z.string().uuid(),
    kind: DeskKind,
    label: z.string().trim().min(1).max(60),
    /** This browser's own push address; left out when it did not look. */
    push: z.string().url().max(1000).nullable().optional(),
  }),
  window: z.object({
    id: z.string().uuid(),
    showing: DeskShowing.nullable(),
    visible: z.boolean(),
    screen: DeskScreen.nullable(),
    /** It is being closed: it leaves the desk at once. */
    closed: z.boolean().optional(),
  }),
});

/**
 * GET /api/v1/desk?device=<id>: the account's devices, what each shows, and the
 * names it gave its sessions. `{ ok, devices, names }` (lib/desk/view).
 */
export async function GET(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const me = z.string().uuid().safeParse(req.nextUrl.searchParams.get("device"));
  return jsonOk(await deskView(userId, me.success ? me.data : null));
}

/**
 * POST /api/v1/desk: a window of a device says what it shows. Answers the same
 * as GET, with `go` (a session another device sent here, handed over once) and
 * `draft` (the words kept for the session it shows).
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Seen);
  if (body instanceof NextResponse) return body;
  const { device, window } = body;
  const now = new Date();
  const go = await seeWindow({
    userId,
    deviceId: device.id,
    kind: device.kind,
    label: device.label,
    pushEndpoint: device.push,
    windowId: window.id,
    window: window.closed
      ? null
      : {
          showing: window.showing,
          visible: window.visible,
          screen: window.screen,
          seenAt: now.toISOString(),
        },
    now,
  });
  if (window.closed) return jsonOk();
  const { showing } = window;
  const [view, draft] = await Promise.all([
    deskView(userId, device.id),
    showing ? sessionDraft(userId, channelOf(showing.source), showing.tab) : null,
  ]);
  return jsonOk({ ...view, go, draft });
}
