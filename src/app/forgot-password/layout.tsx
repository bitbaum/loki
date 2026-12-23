import type { Metadata } from "next";

export const metadata: Metadata = { title: "Reset your password" };
export const dynamic = "force-dynamic";

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
