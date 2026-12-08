import { redirect } from "next/navigation";
import { WAITLIST_PATH, signupsOpen } from "@/lib/auth/signup-gate";
import { getSessionUserId } from "@/lib/session";

export default async function ProjectInviteLayout({ children }: { children: React.ReactNode }) {
  // While sign-ups are closed a PROJECT invitation is not a way in for someone
  // new (lib/auth/signup-gate.ts): only the operator's sign-up invitations are
  // (/invite/<token>, lib/auth/signup-invites.ts). Signed out, the waitlist
  // answers; someone already signed in may still take their seat.
  if (!signupsOpen() && !(await getSessionUserId())) redirect(`${WAITLIST_PATH}?from=invite`);
  return <>{children}</>;
}
