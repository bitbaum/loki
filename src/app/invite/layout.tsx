import type { Metadata } from "next";
import { APP_NAME } from "@/config/brand";
// `absolute` bypasses the root layout's "%s — Loki" template so this renders
// literally as "Join Loki" instead of "Join Loki — Loki".
export const metadata: Metadata = { title: { absolute: `Join ${APP_NAME}` } };
export default function InviteLayout({ children }: { children: React.ReactNode }) {
  // A sign-up invitation (/invite/<token>) is THE way in while sign-ups are
  // closed (lib/auth/signup-invites.ts): the page checks the link itself.
  // A project invitation is not: see ./project/layout.tsx.
  return <>{children}</>;
}
