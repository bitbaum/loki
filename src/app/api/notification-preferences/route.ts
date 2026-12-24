// GET  — read the current user's notification preferences (defaults to "none"
//        when no row exists).
// PATCH — opt into / out of periodic digest emails, and stop or restart the
//         other mails a person can choose.

import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import {
  getNotificationPreferences,
  setMailLists,
  upsertNotificationPreferences,
} from "@/db/queries/notification-preferences";
import { DIGEST_CADENCES } from "@/db/schema/notification-preferences";

const PatchBody = z.object({
  emailDigestCadence: z.enum(DIGEST_CADENCES).optional(),
  /** Kinds of mail to turn on or off (config/mail-lists.ts); the rest stay. */
  mail: z
    .object({ decisions: z.boolean(), sessions: z.boolean(), passes: z.boolean() })
    .partial()
    .strict()
    .optional(),
});

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const row = await getNotificationPreferences(userId);
  return NextResponse.json({
    emailDigestCadence: row?.emailDigestCadence ?? "none",
    lastDigestSentAt: row?.lastDigestSentAt?.toISOString() ?? null,
    mailOff: row?.mailOff ?? {},
  });
}

export async function PATCH(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = await readJsonBody(req, PatchBody);
  if (parsed instanceof NextResponse) return parsed;
  const { emailDigestCadence, mail } = parsed;
  if (emailDigestCadence) await upsertNotificationPreferences(userId, { emailDigestCadence });
  if (mail) await setMailLists(userId, mail);
  return NextResponse.json({ ok: true, ...(emailDigestCadence ? { emailDigestCadence } : {}) });
}
