import { NextRequest, NextResponse } from "next/server";
import { clientIp } from "@bitbaum/limitkit";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { hitWaitlistRateLimit, joinWaitlist } from "@/db/queries/waitlist";
import { appUrl, sendEmailFire, waitlistConfirmTemplate } from "@/lib/email";
import {
  WAITLIST_JOINED_MESSAGE,
  WAITLIST_RATE_LIMIT,
  WaitlistJoinBody,
  isHoneypotFilled,
  rateKeyHash,
  rateKeySecret,
  rateWindowStart,
  waitlistLinks,
} from "@/lib/waitlist";

/**
 * POST /api/waitlist: put an address on the waitlist (lib/waitlist.ts).
 * Public (src/proxy.ts). Never creates an account.
 *
 * Every accepted submit gets the same answer, whether the address was new,
 * already confirmed, or mailed moments ago, and the mail goes out after the
 * answer: nothing here tells a stranger who is on the list. A filled honeypot
 * gets that answer too and is dropped. The rate limit is DB-backed and keys
 * on a windowed HMAC of the network address, stored apart from every entry.
 *
 * The DB-backed limit is hand-written rather than @bitbaum/limitkit's: that
 * package's Store seam is synchronous, so it cannot sit on Postgres. Its
 * clientIp (the trusted proxy hop, not a forgeable first entry) is used.
 */
export async function POST(req: NextRequest) {
  const body = await readJsonBody(req, WaitlistJoinBody);
  if (body instanceof NextResponse) return body;

  const now = new Date();
  const window = rateWindowStart(now);
  const key = rateKeyHash(clientIp(req.headers), window, rateKeySecret());
  if (!(await hitWaitlistRateLimit(key, window, WAITLIST_RATE_LIMIT))) {
    return jsonError("Too many tries from here. Please wait an hour and try again.", 429);
  }

  if (isHoneypotFilled(body)) return jsonOk({ message: WAITLIST_JOINED_MESSAGE });

  const { token } = await joinWaitlist(body, now);
  if (token) {
    const links = waitlistLinks(appUrl(), token);
    const mail = waitlistConfirmTemplate({
      confirmUrl: links.confirm,
      leaveUrl: links.leave,
      name: body.name,
    });
    sendEmailFire(body.email, mail.subject, mail.html, mail.text);
  }
  return jsonOk({ message: WAITLIST_JOINED_MESSAGE });
}
