import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getUserByEmail, createUser } from "@/db/queries/users";
import { createEmailVerificationToken } from "@/db/queries/emailVerification";
import { hashPassword } from "@/lib/password";
import { sendEmailFire, verifyEmailTemplate, welcomeEmailTemplate, appUrl } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { passwordSchema } from "@/lib/password-schema";
import { isSignupsPausedError, signupsOpen, signupsPausedResponse } from "@/lib/auth/signup-gate";
import {
  inviteTokenFromCookieHeader,
  inviteWouldAdmit,
  looksLikeInviteToken,
} from "@/lib/auth/signup-invites";
import { normalizeEmail } from "@/lib/email-normalize";

/** The body's invite token, read from a clone so the body stays readable. */
async function peekInvite(req: NextRequest): Promise<string | null> {
  const body: unknown = await req
    .clone()
    .json()
    .catch(() => null);
  const invite = (body as { invite?: unknown } | null)?.invite;
  return typeof invite === "string" && looksLikeInviteToken(invite) ? invite.trim() : null;
}

const Body = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  email: z.string().trim().email("Invalid email address.").transform(normalizeEmail),
  password: passwordSchema,
  /** A sign-up invitation's token, when sign-ups are closed (or the invite cookie). */
  invite: z.string().trim().max(200).optional(),
});

/** The one success body, new address or taken (the form signs in next). */
const REGISTERED = { ok: true } as const;

const LIMIT = 10; // max registrations
const WINDOW = RATE_LIMIT_WINDOW_LONG_MS;

export async function POST(req: NextRequest) {
  // Before anything reads the body or the database: while sign-ups are closed
  // (lib/auth/signup-gate.ts) only an invitation opens this door, and with no
  // token in sight the answer is the same for every address.
  const cookieInvite = inviteTokenFromCookieHeader(req.headers.get("cookie"));
  const bodyInvite = signupsOpen() ? null : await peekInvite(req);
  const inviteToken = bodyInvite ?? cookieInvite;
  if (!signupsOpen() && !looksLikeInviteToken(inviteToken)) return signupsPausedResponse();
  if (!checkRateLimit(`register:${getClientIp(req)}`, LIMIT, WINDOW)) {
    return NextResponse.json(
      { error: "Too many registration attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": "3600" } },
    );
  }

  const dataOrResp = await readJsonBody(req, Body);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { name, email, password } = dataOrResp;

  // Closed: the invitation decides, BEFORE anything looks the address up, so
  // a taken address and a free one get the same refusal (Skif DLE-24 S1).
  if (!signupsOpen() && !(await inviteWouldAdmit(inviteToken, email).catch(() => false)))
    return signupsPausedResponse();

  // An address that already has an account gets the same answer a new one
  // does, and nothing is created: the form's sign-in step then fails as any
  // wrong password does. The answer never tells who has an account: the same
  // body, and the same password-hash work first on both branches, so the
  // time to answer does not tell either (Skif DLE-24 N-S1).
  const passwordHash = await hashPassword(password);
  const existing = await getUserByEmail(email);
  if (existing) return NextResponse.json(REGISTERED, { status: 201 });

  let user: { id: string };
  try {
    user = await createUser({ name, email, passwordHash, inviteToken });
  } catch (error) {
    // The invitation did not admit this address: the one generic answer.
    if (isSignupsPausedError(error)) return signupsPausedResponse();
    throw error;
  }

  // Send verification + welcome emails (fire-and-forget — don't block registration)
  try {
    const token = await createEmailVerificationToken(user.id);
    const verifyUrl = `${appUrl()}/verify-email/${token}`;
    const { subject, html, text } = verifyEmailTemplate(verifyUrl, name);
    sendEmailFire(email, subject, html, text);
  } catch (err) {
    console.error("[register] failed to create verification token:", err);
  }

  try {
    const { subject, html, text } = welcomeEmailTemplate(name);
    sendEmailFire(email, subject, html, text);
  } catch (err) {
    console.error("[register] failed to send welcome email:", err);
  }

  return NextResponse.json(REGISTERED, { status: 201 });
}
