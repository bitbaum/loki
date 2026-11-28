/**
 * POST /api/browser/step {bot?, action, screenshot?} — an agent's step in a
 * browser of its own: Loki's agents (Terminal sessions, anything holding the
 * account's `ck_` token) drive the same browser Cat Bot does (lib/bot-browser),
 * with the same bounds: only web pages, never the private network, never a
 * password, a sign-in code or a card. The owner watches it live (Terminal →
 * Browser) and can take over; while they do, every step answers `stopped`.
 *
 *   curl -s -X POST "$LOKI/api/browser/step" -H "Authorization: Bearer $TOKEN" \
 *     -H 'Content-Type: application/json' -d '{"action":{"do":"open","url":"https://example.com"}}'
 *
 * Actions: open {url}, look, click {n|label}, type {text, n?, submit?},
 * press {key}, scroll {by}, back, close. The answer names the page's elements
 * by number; a picture is at `view.screenshotUrl`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z, readJsonBody } from "@/lib/api/route-helpers";
import { APP_URL } from "@/config/brand";
import { getApiUserId } from "@/lib/session";
import { checkRateLimit } from "@/lib/rate-limit";
import { getExecutionAccess } from "@/lib/execution-access";
import { botBrowserStep, type BotBrowserView } from "@/lib/bot-browser";
import { BotBrowserAction } from "@/lib/bot-browser-rules";
import { AGENTS_BOT_ID } from "@/lib/bot-browser-live-rules";
import { ensureMemoryWatch } from "@/lib/bot-browser-live";
import { saveShot, shotUrl } from "@/lib/bot-shots";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const Body = z.object({
  /** Which of your bots' browsers; your agents share one when omitted. */
  bot: z.string().trim().min(1).max(64).optional(),
  action: BotBrowserAction,
  screenshot: z.boolean().optional(),
});

async function withPictureUrl(view: BotBrowserView | undefined) {
  if (!view) return undefined;
  const { screenshot, ...rest } = view;
  const token = screenshot ? await saveShot(screenshot) : null;
  return { ...rest, ...(token ? { screenshotUrl: shotUrl(APP_URL, token) } : {}) };
}

export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  // A browser is a few hundred MB on the box: the accounts that build in the
  // cloud may open one, as they may run an agent there.
  if (!(await getExecutionAccess(userId).catch(() => null))?.cloudBuilderAllowed) {
    return NextResponse.json(
      { error: "The browser runs on the cloud builder, which is private for this account." },
      { status: 403 },
    );
  }
  if (!checkRateLimit(`browser-step:${userId}`, 120, 60_000)) {
    return NextResponse.json({ error: "Slow down." }, { status: 429 });
  }
  const result = await botBrowserStep(userId, body.bot ?? AGENTS_BOT_ID, body.action, {
    screenshot: body.screenshot !== false,
  });
  ensureMemoryWatch();
  const view = await withPictureUrl("view" in result ? result.view : undefined);
  return NextResponse.json(
    result.ok
      ? { ok: true, done: true, closed: result.closed === true, ...(view ? { view } : {}) }
      : {
          ok: true,
          done: false,
          reason: result.reason,
          detail: result.detail,
          ...(view ? { view } : {}),
        },
    { headers: { "Cache-Control": "no-store" } },
  );
}
