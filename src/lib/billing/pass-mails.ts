/**
 * The four mails about a pass (R15): the plan you reserved can be paid for,
 * a receipt, it ends in three days, it has ended. The receipt always comes;
 * the other three can be stopped. Nothing here charges, grants or renews.
 */
import { PRICING_PLANS } from "@/config/plans";
import { mailSubject } from "@/config/comms";
import type { Plan } from "@/db/schema/users";
import { claimPassEndingMail } from "@/db/queries/notification-preferences";
import { listPassesEndingBefore } from "@/db/queries/billing-grants";
import { claimOpenedReservation, listUntoldReservations } from "@/db/queries/plan-reservations";
import { appUrl, decisionMailTemplate, sendEmail } from "@/lib/email";
import { sendListMail } from "@/lib/mail/list-mail";
import { orangeCatPayUrl } from "@/lib/oc-pay";
import { PASS_ENDING_DAYS } from "@/lib/plan-notice";

const DAY_MS = 86_400_000;
const nameOf = (plan: Plan) => PRICING_PLANS.find((p) => p.key === plan)?.name ?? "paid";
const dayOf = (at: Date) =>
  at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Zurich",
  });
const billing = () => `${appUrl()}/settings?tab=billing`;

export function passReceipt(input: {
  plan: Plan;
  expiresAt: Date;
  periodDays: number;
  amountBtc: string | null;
  reference: string;
}) {
  return decisionMailTemplate({
    subject: mailSubject("pass_receipt", nameOf(input.plan)),
    lines: [
      `Thank you. Your ${nameOf(input.plan)} pass is on until ${dayOf(input.expiresAt)}.`,
      `Paid: ${input.amountBtc ? `${input.amountBtc} BTC` : "on OrangeCat"}, for ${input.periodDays} days. Payment reference: ${input.reference}.`,
      "It does not renew by itself.",
    ],
    buttons: [{ label: "See your plan", url: billing() }],
  });
}

export async function mailPassReceipt(
  to: string | null | undefined,
  input: Parameters<typeof passReceipt>[0],
): Promise<void> {
  if (!to) return;
  const mail = passReceipt(input);
  await sendEmail(to, mail.subject, mail.html, mail.text, {
    idempotencyKey: `pass-receipt-${input.reference}`,
  });
}

/** Passes that end within three days, each told once. */
export async function mailPassesEnding(now = new Date()): Promise<number> {
  let sent = 0;
  const soon = new Date(now.getTime() + PASS_ENDING_DAYS * DAY_MS);
  for (const pass of await listPassesEndingBefore(now, soon)) {
    if (!pass.email || !(await claimPassEndingMail(pass.userId, pass.expiresAt))) continue;
    const ok = await sendListMail({
      userId: pass.userId,
      to: pass.email,
      list: "passes",
      build: (unsubscribeUrl) =>
        decisionMailTemplate({
          subject: mailSubject("pass_ending", nameOf(pass.plan)),
          lines: [
            `Your ${nameOf(pass.plan)} pass ends on ${dayOf(pass.expiresAt)}. It does not renew by itself.`,
            "After that you are on Free. Your projects stay.",
          ],
          buttons: [{ label: "See your plan", url: billing() }],
          unsubscribeUrl,
        }),
    }).catch(() => false);
    if (ok) sent++;
  }
  return sent;
}

export async function mailPassEnded(pass: {
  userId: string;
  email: string | null;
  plan: Plan;
}): Promise<boolean> {
  if (!pass.email) return false;
  return sendListMail({
    userId: pass.userId,
    to: pass.email,
    list: "passes",
    build: (unsubscribeUrl) =>
      decisionMailTemplate({
        subject: mailSubject("pass_ended", nameOf(pass.plan)),
        lines: [
          `Your ${nameOf(pass.plan)} pass has ended and you are on Free. Nothing is charged, and your projects stay.`,
        ],
        buttons: [{ label: "See your plan", url: billing() }],
        unsubscribeUrl,
      }),
  });
}

/**
 * People who reserved a plan that can now be paid for. It sends nothing until
 * the owner opens payments and that plan has an address to pay at.
 */
export async function mailReservationsOpened(): Promise<number> {
  let sent = 0;
  for (const r of await listUntoldReservations()) {
    if (!orangeCatPayUrl(r.plan) || !r.email) continue;
    if (!(await claimOpenedReservation(r.id))) continue;
    const ok = await sendListMail({
      userId: r.userId,
      to: r.email,
      list: "passes",
      build: (unsubscribeUrl) =>
        decisionMailTemplate({
          subject: mailSubject("pass_open", nameOf(r.plan)),
          lines: [
            `You reserved ${nameOf(r.plan)}. You can pay for it now. Nothing is charged until you do.`,
          ],
          buttons: [{ label: `See ${nameOf(r.plan)}`, url: `${appUrl()}/pricing/${r.plan}` }],
          unsubscribeUrl,
        }),
    }).catch(() => false);
    if (ok) sent++;
  }
  return sent;
}
