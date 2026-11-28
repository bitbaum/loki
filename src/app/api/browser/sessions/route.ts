/**
 * GET /api/browser/sessions — this account's open browsers (lib/bot-browser):
 * whose, where, who drives, how long since used. A person or the account's
 * own token; nothing of another account.
 */
import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { botBrowsersOf } from "@/lib/bot-browser";
import { botLabel } from "@/lib/bot-browser-live-rules";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = Date.now();
  return NextResponse.json(
    {
      sessions: botBrowsersOf(userId).map((s) => ({
        key: s.key,
        bot: botLabel(s.botId),
        url: s.page.url(),
        control: s.control,
        asking: s.asking,
        idleMs: now - s.lastUsedAt,
        mb: s.mb,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
