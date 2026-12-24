/** "A session needs you" by mail: only when no device got it, once a day at most. */
import { mailSubject } from "@/config/comms";
import {
  claimSessionMail,
  getNotificationPreferences,
} from "@/db/queries/notification-preferences";
import { getUserById } from "@/db/queries/users";
import { appUrl, decisionMailTemplate } from "@/lib/email";
import { sendListMail } from "@/lib/mail/list-mail";

export async function mailSessionWaiting(
  userId: string,
  notice: { title: string; line: string },
  path: string,
): Promise<boolean> {
  const [user, prefs] = await Promise.all([
    getUserById(userId),
    getNotificationPreferences(userId),
  ]);
  // Stopped: today's one mail is not used up.
  if (!user?.email || prefs?.mailOff?.sessions) return false;
  if (!(await claimSessionMail(userId))) return false;
  return sendListMail({
    userId,
    to: user.email,
    list: "sessions",
    build: (unsubscribeUrl) =>
      decisionMailTemplate({
        subject: mailSubject("session_waiting", notice.title),
        lines: [
          notice.line,
          "Loki sends at most one of these a day. Turn on notifications in Settings to hear at once.",
        ],
        buttons: [{ label: "Open the session", url: `${appUrl()}${path}` }],
        unsubscribeUrl,
      }),
  });
}
