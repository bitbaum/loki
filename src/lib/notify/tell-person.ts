import type { TelegramKeyboard } from "@/lib/actions/telegram-send";
import { PUSH_TAG_PREFIX } from "@/config/brand-storage";
import { redactedErrorText } from "@/lib/secret-redact";

/** One thing a person should know, wherever they are: a title, a sentence, a link. */
export type PersonNotice = {
  title: string;
  body: string;
  url: string;
  buttons: TelegramKeyboard;
};

/**
 * A result told once by push and by Telegram. `about` names the thing and
 * keeps it to one message there (a push with the same tag replaces the last).
 * Never throws: what it reports has already happened.
 */
export async function tellPerson(
  userId: string,
  source: string,
  about: string,
  notice: PersonNotice,
  opts: { key?: string } = {},
): Promise<void> {
  try {
    // Loaded here: callers sit under modules the senders reach themselves.
    const [{ notifyPerson }, { pushToUser }] = await Promise.all([
      import("@/lib/notify/person"),
      import("@/lib/push-fanout"),
    ]);
    await Promise.allSettled([
      pushToUser(userId, {
        title: notice.title,
        body: notice.body,
        url: notice.url,
        tag: `${PUSH_TAG_PREFIX}${about}`,
      }),
      notifyPerson(userId, {
        source,
        category: "results",
        text: `${notice.title}\n${notice.body}`,
        buttons: notice.buttons,
        key: opts.key ?? about,
      }),
    ]);
  } catch (e) {
    console.error(`[${source}] telling the person failed:`, redactedErrorText(e));
  }
}
