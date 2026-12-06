import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { APP_NAME } from "@/config/brand";
import { WAITLIST_PATH, signupsOpen } from "@/lib/auth/signup-gate";
import { getSessionUserId } from "@/lib/session";
// `absolute` bypasses the root layout's "%s — Loki" template so this renders
// literally as "Join Loki" instead of "Join Loki — Loki".
export const metadata: Metadata = { title: { absolute: `Join ${APP_NAME}` } };
export default async function InviteLayout({ children }: { children: React.ReactNode }) {
  // While sign-ups are closed an invitation is not a way in for someone new
  // (lib/auth/signup-gate.ts): signed out, the waitlist answers. Someone
  // already signed in may still take a seat on a project they were invited to.
  if (!signupsOpen() && !(await getSessionUserId())) redirect(`${WAITLIST_PATH}?from=invite`);
  return <>{children}</>;
}
