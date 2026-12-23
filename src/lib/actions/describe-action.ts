/** How a proposed action reads, in its message and on the page the message opens. */
import type { ActionRow } from "@/db/queries/actions";
import { resolveEventTimes } from "@/lib/actions/calendar-event";
import { ACTION_TYPE } from "@/lib/constants/statuses";

/** Human label per type, for the card's first line. */
export const ACTION_LABEL: Record<string, string> = {
  [ACTION_TYPE.CREATE_EVENT]: "Calendar event",
  [ACTION_TYPE.CREATE_COMMITMENT]: "Commitment",
  [ACTION_TYPE.SEND_MESSAGE]: "Message",
  [ACTION_TYPE.SEND_EMAIL]: "Email",
  [ACTION_TYPE.DISPATCH_PROMPT]: "Dispatch",
  [ACTION_TYPE.FOLLOW_UP]: "Follow-up",
  [ACTION_TYPE.AUTOPILOT_PLAN]: "Tonight's autopilot plan",
};

/**
 * "Fri 19 Sep, 14:00–15:00" / "Fri 19 Sep (all day)" in the operator's own
 * timezone.
 *
 * The timezone is not cosmetic here. The payload holds instants, and the whole
 * point of the message is to let someone confirm a time at a glance — rendered
 * in UTC, a 14:00 Zurich appointment reads as 12:00 and looks wrong, so the
 * operator opens the app to check, which is the trip this exists to save.
 */
export function describeEventWhen(payload: ActionRow["payload"], timeZone: string): string | null {
  const times = resolveEventTimes(payload);
  if (!times) return null;

  if (times.allDay) {
    const day = new Date(`${times.from}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
    return `${day} (all day)`;
  }

  const from = new Date(times.from);
  const to = new Date(times.to);
  const day = from.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  });
  const hm = (d: Date) =>
    d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
  return `${day}, ${hm(from)}–${hm(to)}`;
}
