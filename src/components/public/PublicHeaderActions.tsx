import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction } from "@/lib/public-story";
import { auth } from "@/auth";
import { PublicActions } from "@/components/public/PublicActions";

// The right side of the public header, by session. A server component so it
// can read the session and the sign-up gate: PublicSurface is imported by
// AuthShell, which client pages import, so the shell itself is bundled for
// the browser and cannot call auth(). What it draws is PublicActions.
export async function PublicHeaderActions() {
  const session = await auth();
  return <PublicActions signedIn={Boolean(session?.user)} start={startAction(signupsOpen())} />;
}
