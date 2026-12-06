import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { APP_NAME } from "@/config/brand";
import { WAITLIST_PATH, signupsOpen } from "@/lib/auth/signup-gate";
// `absolute` bypasses the root layout's "%s — Loki" template so this renders
// literally as "Join Loki" instead of "Join Loki — Loki".
export const metadata: Metadata = { title: { absolute: `Join ${APP_NAME}` } };
export default function InviteLayout({ children }: { children: React.ReactNode }) {
  // While sign-ups are closed an invitation is not a way in either
  // (lib/auth/signup-gate.ts; the accept endpoints refuse too).
  if (!signupsOpen()) redirect(`${WAITLIST_PATH}?from=invite`);
  return <>{children}</>;
}
