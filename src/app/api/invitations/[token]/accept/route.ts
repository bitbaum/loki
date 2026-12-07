import { NextRequest, NextResponse } from "next/server";
import { acceptInvitation } from "@/db/queries/invitations";
import { hashPassword } from "@/lib/password";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { passwordSchema } from "@/lib/password-schema";
import { SignupsPausedError, signupsPausedResponse } from "@/lib/auth/signup-gate";

const AcceptBody = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  password: passwordSchema,
  email: z.string().email().optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  // Accepting creates a new account. While sign-ups are closed only an
  // invitation made for a named address may do it, accepted as that address
  // (inviteAdmits in db/queries/invitations.ts); everything else gets the one
  // generic refusal (lib/auth/signup-gate.ts).
  const { token } = await params;

  const dataOrResp = await readJsonBody(req, AcceptBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { name, password, email } = dataOrResp;

  const passwordHash = await hashPassword(password);
  let result: Awaited<ReturnType<typeof acceptInvitation>>;
  try {
    result = await acceptInvitation(token, name, passwordHash, email);
  } catch (e) {
    if (e instanceof SignupsPausedError) return signupsPausedResponse();
    // Lost the race to a second accept of the same invitation.
    if (e instanceof Error && e.message === "Invitation already used.") {
      return NextResponse.json({ error: e.message }, { status: 409 });
    }
    throw e;
  }

  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, userId: result.userId });
}
