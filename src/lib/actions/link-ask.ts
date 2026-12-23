/**
 * What the page behind an approval link asks. It repeats what the message
 * that carried the link already said (notify-decision.ts describeAction) and
 * adds only when it was asked, so holding the link discloses nothing new.
 */
import type { LinkAsk } from "@/components/auth/LinkDecision";
import type { ActionRow } from "@/db/queries/actions";
import { ACTION_LABEL, describeEventWhen } from "@/lib/actions/describe-action";
import { ACTION_TYPE } from "@/lib/constants/statuses";

/** The most of a message's own words the card shows; the message had as many. */
const TEXT_MAX = 600;

export function actionAsk(
  action: Pick<ActionRow, "type" | "title" | "payload" | "createdAt">,
  timeZone: string,
): LinkAsk {
  const p = action.payload ?? {};
  const said = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const event = action.type === ACTION_TYPE.CREATE_EVENT;
  const text = said(p.body);
  const facts: [string, string | null][] = [
    ["When", event ? describeEventWhen(action.payload, timeZone) : null],
    ["Where", event ? said(p.eventLocation) : null],
    ["To", said(p.to)],
    ["Due", said(p.dueDate)],
    [
      "Asked",
      new Date(action.createdAt).toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone,
      }),
    ],
  ];
  return {
    title: action.title,
    body: `${ACTION_LABEL[action.type] ?? "Action"}. It waits for your yes.`,
    facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    text: text ? (text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}…` : text) : undefined,
    approve: "Approve",
    decline: "Decline",
    note: "This link works for one decision. No sign-in needed.",
  };
}
