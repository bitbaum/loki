/**
 * Send a mail a person can stop: not when they stopped it, and always with
 * the way to stop it. A mail that always comes uses sendEmail directly.
 */
import type { MailList } from "@/config/mail-lists";
import { getNotificationPreferences } from "@/db/queries/notification-preferences";
import { appUrl, sendEmail } from "@/lib/email";
import { unsubscribeFor } from "@/lib/mail/unsubscribe";

type Mail = { subject: string; html: string; text: string };

/** True when it was handed over; false when the person stopped this kind. */
export async function sendListMail(input: {
  userId: string;
  to: string;
  list: MailList;
  build: (unsubscribeUrl: string | null) => Mail;
  idempotencyKey?: string;
}): Promise<boolean> {
  const prefs = await getNotificationPreferences(input.userId);
  if (prefs?.mailOff?.[input.list]) return false;
  const stop = unsubscribeFor(input.userId, input.list, appUrl());
  const mail = input.build(stop?.page ?? null);
  await sendEmail(input.to, mail.subject, mail.html, mail.text, {
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(stop ? { headers: stop.headers } : {}),
  });
  return true;
}
