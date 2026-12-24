import { APP_URL } from "@/config/brand";
import { PUSH_TAG_PREFIX } from "@/config/brand-storage";
import type { TelegramKeyboard } from "@/lib/actions/telegram-send";
import { redactedErrorText } from "@/lib/secret-redact";

/**
 * How a requested site ended, told to the person who asked. A site with its
 * own code takes minutes on the hosted runner, so whoever asked has left the
 * page; until 2026-12-24 every ending, good or bad, was written on the
 * command row and nowhere else.
 */
export type NewSiteEnding = "built" | "stopped" | "refused" | "not-taken";

/** Where a website is made on Loki without a runner. */
export const WEBSITE_START_URL = `${APP_URL}/sites/new`;

/** Said at the door to an account the hosted runner does not work for. */
export const NEW_SITE_NOT_SERVED = `Loki cannot build a site with its own code for this account, so nothing was started. Start a website instead: ${WEBSITE_START_URL}`;

/** On the command row, and in the message, when no runner ever took it. */
export const NEW_SITE_NOT_TAKEN = "No builder took this in time, so nothing was built.";

export function newSiteNotice(
  ending: NewSiteEnding,
  site: { title: string; host?: string },
): { title: string; body: string; url: string; buttons: TelegramKeyboard } {
  if (ending === "built" && site.host) {
    const url = `https://${site.host}`;
    return {
      title: `${site.title} is built`,
      body: `It is at ${site.host}.`,
      url,
      buttons: [[{ text: "Open the site", url }]],
    };
  }
  const why =
    ending === "not-taken"
      ? NEW_SITE_NOT_TAKEN
      : ending === "refused"
        ? "The builder could not accept this request, so nothing was built."
        : "The build stopped before the end, so the site is not ready.";
  return {
    title: `${site.title} was not built`,
    body: `${why} You can start a website in Loki instead, or ask again.`,
    url: WEBSITE_START_URL,
    buttons: [[{ text: "Start a website", url: WEBSITE_START_URL }]],
  };
}

/** Push and Telegram, once per request. Never throws: the build is over. */
export async function tellNewSiteEnding(
  userId: string,
  commandId: string,
  ending: NewSiteEnding,
  site: { title: string; host?: string },
): Promise<void> {
  try {
    // Loaded here: the queue module reaches this one, and the senders reach
    // the queue.
    const [{ notifyPerson }, { pushToUser }] = await Promise.all([
      import("@/lib/notify/person"),
      import("@/lib/push-fanout"),
    ]);
    const n = newSiteNotice(ending, site);
    await Promise.allSettled([
      pushToUser(userId, {
        title: n.title,
        body: n.body,
        url: n.url,
        tag: `${PUSH_TAG_PREFIX}new-site:${commandId}`,
      }),
      notifyPerson(userId, {
        source: "sites",
        category: "results",
        text: `${n.title}\n${n.body}`,
        buttons: n.buttons,
        key: `new-site:${commandId}`,
      }),
    ]);
  } catch (e) {
    console.error("[new-site] telling the person failed:", redactedErrorText(e));
  }
}
