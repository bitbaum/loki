/**
 * Which mails a person can stop, and which always come (R15). Every mail kind
 * is in exactly one of the two: a kind added to config/comms without a
 * decision here does not compile.
 *
 * What always comes is mail somebody needs whatever they chose: a sign-in or
 * security mail, a receipt, or the answer to something they just asked for.
 */
import type { MailKind } from "@/config/comms";

export const MAIL_LISTS = {
  digest: { label: "activity digests" },
  decisions: { label: "mails about reports waiting for your yes" },
  sessions: { label: "mails about a session that needs you" },
  passes: { label: "reminders about your plan" },
} as const;

export type MailList = keyof typeof MAIL_LISTS;

/** What a person turned off. A missing key is on. */
export type MailOff = Partial<Record<MailList, true>>;

export function isMailList(value: string): value is MailList {
  return Object.hasOwn(MAIL_LISTS, value);
}

export const MAIL_KIND_LIST: Record<MailKind, MailList | "always"> = {
  verify: "always",
  welcome: "always",
  reset: "always",
  email_change: "always",
  digest: "digest",
  decision: "decisions",
  session_waiting: "sessions",
  pass_open: "passes",
  pass_receipt: "always",
  pass_ending: "passes",
  pass_ended: "passes",
  feedback_shipped: "always",
  feedback_received: "always",
  operator: "always",
  project_invite: "always",
  studio_link: "always",
  studio_update: "always",
  build_request: "always",
  waitlist_confirm: "always",
  signup_invite: "always",
};
