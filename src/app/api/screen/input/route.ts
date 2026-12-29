/**
 * POST /api/screen/input  body: ScreenInput
 *
 * A tap, a key or typed text for the computer's screen (lib/computer-screen).
 * Queued for Loki Desktop, which presses it only when the person at the
 * computer allowed taking over. Session auth only.
 */
import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { parseScreenInput } from "@/lib/computer-screen";
import { lastScreenFrame } from "@/lib/computer-screen-bus";

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseScreenInput(raw);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const rawMachine = typeof raw?.machineId === "string" ? raw.machineId.trim() : "";
  const machineId =
    rawMachine && rawMachine.length <= 120 && /^[A-Za-z0-9._:-]+$/.test(rawMachine)
      ? rawMachine
      : undefined;
  const frame = lastScreenFrame(userId, machineId);
  if (!frame || frame.state !== "live")
    return NextResponse.json({ error: "That machine's screen is not live." }, { status: 409 });
  if (!frame.control)
    return NextResponse.json(
      {
        error: "Taking over is off on that machine. Turn on “Let Loki take over” in its tray menu.",
      },
      { status: 403 },
    );
  await enqueuePendingCommand({
    userId,
    type: "screen_input",
    payload: { channel: "local", ...(machineId ? { machineId } : {}), input: parsed.input },
  });
  return NextResponse.json({ ok: true });
}
