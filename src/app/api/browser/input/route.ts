/**
 * POST /api/browser/input {key?, action} — a person in one of their bots'
 * browsers: tap, type, a key, scroll, back, open, choose, take over, hand back.
 *
 * Any step takes the wheel; while the person drives, the bot is refused
 * (lib/bot-browser-live). A signed-in person only, never a token. What is
 * typed is not logged or kept.
 */
import { NextRequest, NextResponse } from "next/server";
import { z, readJsonBody } from "@/lib/api/route-helpers";
import { getApiActor } from "@/lib/session";
import { checkRateLimit } from "@/lib/rate-limit";
import { getExecutionAccess } from "@/lib/execution-access";
import { ensureMemoryWatch, personBrowserStep } from "@/lib/bot-browser-live";
import { PersonBrowserAction } from "@/lib/bot-browser-live-rules";

const Body = z.object({
  key: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .optional(),
  action: PersonBrowserAction,
});

export async function POST(req: NextRequest) {
  const actor = await getApiActor();
  if (!actor || actor.via !== "session") {
    return NextResponse.json({ error: "Sign in as a person to use a browser." }, { status: 401 });
  }
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  // A browser is a few hundred MB on the box: the accounts that build in the
  // cloud may open one, as they may run an agent there.
  if (!(await getExecutionAccess(actor.userId).catch(() => null))?.cloudBuilderAllowed) {
    return NextResponse.json(
      { error: "The browser runs on the cloud builder, which is private for this account." },
      { status: 403 },
    );
  }
  if (!checkRateLimit(`browser-input:${actor.userId}`, 600, 60_000)) {
    return NextResponse.json({ error: "Slow down." }, { status: 429 });
  }
  const result = await personBrowserStep(actor.userId, body.key ?? null, body.action);
  ensureMemoryWatch();
  return result.ok
    ? NextResponse.json({ ok: true, key: result.key })
    : NextResponse.json({ ok: false, error: result.error }, { status: 409 });
}
