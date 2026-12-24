import { NextRequest, NextResponse } from "next/server";
import { getPersonSessionUserId } from "@/lib/session";
import { isOperatorId } from "@/lib/auth/operator";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { loadOwnerSettings } from "@/lib/owner-settings/load";
import { saveSignupsSwitch } from "@/db/queries/owner-settings";

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

/** The owner in their own session; an agent's token never opens this. */
async function owner(): Promise<string | null> {
  const userId = await getPersonSessionUserId();
  return userId && isOperatorId(userId) ? userId : null;
}

export async function GET() {
  if (!(await owner())) return notFound();
  return NextResponse.json({ signupsOpen: signupsOpen() });
}

const Body = z.object({
  signupsOpen: z.boolean(),
  /** What the person saw when they pressed; a page left open cannot undo a later change. */
  was: z.boolean(),
});

/** Open or pause sign-ups. It holds from the next request on and is written down. */
export async function POST(req: NextRequest) {
  const userId = await owner();
  if (!userId) return notFound();
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const now = signupsOpen();
  if (now !== body.was)
    return NextResponse.json(
      { error: "This was changed meanwhile. Here is how it stands now.", signupsOpen: now },
      { status: 409 },
    );
  if (now !== body.signupsOpen) {
    await saveSignupsSwitch(userId, body.signupsOpen, now);
    await loadOwnerSettings();
  }
  return NextResponse.json({ signupsOpen: signupsOpen() });
}
