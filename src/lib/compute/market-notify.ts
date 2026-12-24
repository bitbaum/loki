/**
 * Who is told what on the marketplace: an Inbox line where the person has to
 * decide, a line in the bell where something only happened, and a push to
 * their phone. Telling somebody never undoes what was saved.
 */
import {
  dismissAlertsById,
  getActiveAlertsOfTypes,
  insertAlert,
  refreshOrInsertActiveAlert,
} from "@/db/queries/alerts";
import { PUSH_TAG_PREFIX } from "@/config/brand-storage";
import type { AskRow } from "@/db/queries/compute-asks";
import type { NewAlert } from "@/db/schema/alerts";
import { configuredOperatorUserId } from "@/lib/auth/operator";
import { chf, lengthWords, type AskAct } from "@/lib/compute/market";
import { pushToUser } from "@/lib/push-fanout";

const MINE = "/compute/more?tab=offer";
const SENT = "/compute/more?tab=browse";
const OFFICE = "/admin/marketplace";

async function tell(alert: NewAlert & { actionUrl: string }, tag: string): Promise<void> {
  try {
    await insertAlert(alert);
    await pushToUser(alert.userId, {
      title: alert.title,
      body: alert.description ?? "",
      url: alert.actionUrl,
      tag: `${PUSH_TAG_PREFIX}market-${tag}`,
    });
  } catch (error) {
    console.error("[marketplace] could not tell a person", (error as Error).message);
  }
}

/** The Inbox line about a request goes once the request is settled. */
async function settle(userId: string, type: string, askId: string): Promise<void> {
  try {
    const open = await getActiveAlertsOfTypes(userId, [type]);
    await dismissAlertsById(
      userId,
      open.filter((a) => a.metadata?.askId === askId).map((a) => a.id),
    );
  } catch {
    // The line folds away by itself after two weeks.
  }
}

export async function tellAsked(ask: AskRow, guest: string): Promise<void> {
  const cost = ask.totalRappen > 0 ? `, ${chf(ask.totalRappen)}` : ", free";
  await tell(
    {
      userId: ask.ownerUserId,
      type: "marketplace_ask",
      severity: "info",
      title: `${guest} asks to use “${ask.title}”`,
      description: `For ${lengthWords(ask.hours)}${cost}.`,
      metadata: { askId: ask.id },
      actionUrl: MINE,
    },
    ask.id,
  );
}

/** After a move: the other side hears of it, and what it settled leaves the Inbox. */
export async function tellMoved(ask: AskRow, act: AskAct, byUserId: string): Promise<void> {
  await Promise.all([
    settle(ask.ownerUserId, "marketplace_ask", ask.id),
    ...(ask.state === "accepted" ? [] : [settle(ask.guestUserId, "marketplace_pay", ask.id)]),
  ]);
  const toGuest = byUserId === ask.ownerUserId;
  const common = {
    userId: toGuest ? ask.guestUserId : ask.ownerUserId,
    severity: "info",
    metadata: { askId: ask.id },
    actionUrl: toGuest ? SENT : MINE,
  };
  if (act === "accept" && ask.state === "accepted") {
    await tell(
      {
        ...common,
        type: "marketplace_pay",
        title: `Yes to “${ask.title}”. Now pay ${chf(ask.totalRappen)}`,
        description: "You pay the owner on OrangeCat. Your access starts when they have it.",
      },
      ask.id,
    );
    return;
  }
  const news: Record<AskAct, [string, string]> = {
    accept: [`You can use “${ask.title}” now`, `For ${lengthWords(ask.hours)}.`],
    paid: [`You can use “${ask.title}” now`, `Paid. For ${lengthWords(ask.hours)}.`],
    decline: [`No to “${ask.title}”`, ask.answer ?? "The owner gave no reason."],
    withdraw: [`A request for “${ask.title}” was withdrawn`, "Nothing is left to do."],
    end: [
      `Access to “${ask.title}” was ended`,
      toGuest ? "Its owner ended it." : "The person using it ended it.",
    ],
  };
  const [title, description] = news[act];
  await tell({ ...common, type: "marketplace_news", title, description }, ask.id);
}

/** The site owner paused somebody's listing. */
export async function tellListingPaused(ownerId: string, title: string, why: string) {
  await tell(
    {
      userId: ownerId,
      type: "marketplace_news",
      severity: "info",
      title: `Loki paused your listing “${title}”`,
      description: why,
      actionUrl: MINE,
    },
    "paused",
  );
}

export async function tellReport(title: string, reason: string): Promise<void> {
  const siteOwner = configuredOperatorUserId();
  if (!siteOwner) return;
  await tell(
    {
      userId: siteOwner,
      type: "marketplace_report",
      severity: "warning",
      title: `Someone reported “${title}”`,
      description: reason,
      actionUrl: OFFICE,
    },
    "report",
  );
}

/** Somebody wants room on Loki Cloud: one line, however many ask. */
export async function tellCloudWanted(offer: string): Promise<void> {
  const siteOwner = configuredOperatorUserId();
  if (!siteOwner) return;
  await refreshOrInsertActiveAlert(
    {
      userId: siteOwner,
      type: "compute_wanted",
      severity: "info",
      title: "Someone wants this",
      description: `${offer}. Nothing was charged.`,
      actionUrl: OFFICE,
    },
    { renew: () => true },
  ).catch(() => undefined);
}

export async function tellCloudAnswer(
  userId: string,
  offer: string,
  accepted: boolean,
  answer: string,
): Promise<void> {
  await tell(
    {
      userId,
      type: "marketplace_news",
      severity: "info",
      title: `${accepted ? "Yes" : "No"} to “${offer}”`,
      description: answer,
      actionUrl: "/compute/more?tab=cloud",
    },
    "cloud",
  );
}
