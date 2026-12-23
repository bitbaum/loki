import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { ROUTES } from "@/config/auth";
import { countActiveProjects } from "@/db/queries/user-projects";
import { getUserById } from "@/db/queries/users";
import { isOnboardingComplete } from "@/lib/onboarding";
import { getSessionUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Get Started" };

/**
 * A finished account does not sit on "This page is opening" while the form
 * asks the same question again. The form still opens for someone who has not
 * finished, and for a finished account that has no project yet.
 */
export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const userId = await getSessionUserId();
  if (userId) {
    const user = await getUserById(userId).catch(() => null);
    if (user && isOnboardingComplete(user) && (await countActiveProjects(userId)) > 0) {
      redirect(ROUTES.APP_HOME);
    }
  }
  return children;
}
