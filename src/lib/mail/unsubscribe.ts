/**
 * The link in a mail that stops that kind of mail (R15): signed, needs no
 * sign-in, does not expire, and names a person's id and one list only.
 */
import { createHmac } from "node:crypto";
import { listUnsubscribeHeaders, signUnsubscribe, verifyUnsubscribe } from "@bitbaum/mail-kit";
import { isMailList, type MailList } from "@/config/mail-lists";

/** Its own key, so a token made for another purpose never passes here. */
function key(): string | null {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  return secret ? createHmac("sha256", secret).update("mail-unsubscribe").digest("hex") : null;
}

export type Unsubscribe = { page: string; headers: Record<string, string> };

/** The page for the mail's foot, and the headers for the mail program's own button. */
export function unsubscribeFor(userId: string, list: MailList, base: string): Unsubscribe | null {
  const secret = key();
  if (!secret) return null;
  const token = signUnsubscribe(secret, { user: userId, list });
  const oneClick = `${base}/api/unsubscribe?token=${token}`;
  return {
    page: `${base}/unsubscribe?token=${token}`,
    // The button needs https; on a computer's own copy there is only the link.
    headers: oneClick.startsWith("https://") ? listUnsubscribeHeaders(oneClick) : {},
  };
}

export function readUnsubscribe(
  token: string | null | undefined,
): { userId: string; list: MailList } | null {
  const secret = key();
  if (!token || !secret) return null;
  const subject = verifyUnsubscribe(secret, token);
  return subject && isMailList(subject.list) ? { userId: subject.user, list: subject.list } : null;
}
