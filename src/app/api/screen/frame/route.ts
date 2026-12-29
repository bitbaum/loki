/**
 * POST /api/screen/frame
 *
 * Loki Desktop posts one capture of the computer's screen (or why it is not
 * sending one) while someone watches (lib/computer-screen). Fanned out to the
 * account's viewers through the in-process bus. Auth: the runner's token.
 * Frames show whatever is on the screen: never logged.
 */
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { authorizeDesktopMachine } from "@/lib/remote-auth";
import { emitScreenFrame } from "@/lib/computer-screen-bus";
import { SCREEN_FRAME_MAX_CHARS } from "@/lib/computer-screen";

const px = z.number().int().positive().max(20_000);
const MachineId = z.string().trim().min(1).max(120).optional();
const Body = z.union([
  z.object({
    state: z.literal("live"),
    seq: z.number().int().nonnegative(),
    image: z.string().min(1).max(SCREEN_FRAME_MAX_CHARS),
    width: px,
    height: px,
    screenWidth: px,
    screenHeight: px,
    control: z.boolean(),
    machineId: MachineId,
  }),
  z.object({
    state: z.literal("off"),
    reason: z.enum(["not-shared", "cannot-capture", "no-display"]),
    detail: z.string().max(300).optional(),
    machineId: MachineId,
  }),
]);

export async function POST(req: NextRequest) {
  const host = await authorizeDesktopMachine(req);
  if (!host.ok) return NextResponse.json({ error: host.error }, { status: host.status });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { machineId, ...frame } = body;
  if (machineId && machineId !== host.machineId)
    return NextResponse.json({ error: "Only this computer can host." }, { status: 403 });
  emitScreenFrame(host.userId, { ...frame, at: Date.now() }, host.machineId);
  return NextResponse.json({ ok: true });
}
