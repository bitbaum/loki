import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getUserByEmail } from "@/db/queries/users";
import { createEmailVerificationToken } from "@/db/queries/emailVerification";
import { sendEmailFire, verifyEmailTemplate, appUrl } from "@/lib/email";
import { mayMail } from "@/lib/auth/mail-allowance";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { RATE_LIMIT_WINDOW_SHORT_MS } from "@/lib/constants/time";

const Body = z.object({
  email: z.string().trim().email().toLowerCase(),
});

const LIMIT = 5;
const WINDOW = RATE_LIMIT_WINDOW_SHORT_MS;

export async function POST(req: NextRequest) {
  if (!checkRateLimit(`resend-verify:${getClientIp(req)}`, LIMIT, WINDOW)) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }

  const dataOrResp = await readJsonBody(req, Body);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { email } = dataOrResp;

  // Always return 200 — don't reveal whether the account exists
  const user = await getUserByEmail(email);
  if (!user || user.emailVerified) return NextResponse.json({ ok: true });
  if (!(await mayMail("verify", email))) return NextResponse.json({ ok: true });

  try {
    const token = await createEmailVerificationToken(user.id);
    const verifyUrl = `${appUrl()}/verify-email/${token}`;
    const { subject, html, text } = verifyEmailTemplate(
      verifyUrl,
      user.name ?? email.split("@")[0],
    );
    sendEmailFire(email, subject, html, text);
  } catch (err) {
    console.error("[resend-verification] error:", err);
  }

  return NextResponse.json({ ok: true });
}
