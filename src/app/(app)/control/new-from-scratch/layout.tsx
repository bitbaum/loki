import { Suspense } from "react";
import { PageLayout } from "@/components/ui/page-layout";
import { StartHere } from "@/components/projects/StartHere";
import { isSiteOperator } from "@/db/queries/users";
import { NAV } from "@/config/navigation";
import { NEW_HERE_COPY } from "@/config/new-here";
import { OPERATOR_ONLY_MESSAGE } from "@/lib/repo-create-gate";
import { getSessionUserId } from "@/lib/session";

/**
 * "Start a new project from scratch" makes a repository in the fleet's
 * organisation, so it is the operator's tool for now (lib/repo-create-gate.ts;
 * POST /api/projects/create-with-github refuses everyone else too). Everyone
 * else starts something new on a computer of their own.
 */
export default async function NewFromScratchLayout({ children }: { children: React.ReactNode }) {
  const userId = await getSessionUserId();
  if (userId && (await isSiteOperator(userId).catch(() => false))) return <>{children}</>;
  // Anyone else begins on their own computer, with their words carried over; a
  // website goes on to the page where Loki writes it (StartHere).
  if (userId) {
    return (
      <PageLayout
        title={NEW_HERE_COPY.title}
        subtitle={NEW_HERE_COPY.lead}
        back={{ href: NAV.projects.href, label: NAV.projects.label }}
      >
        <Suspense fallback={null}>
          <StartHere />
        </Suspense>
      </PageLayout>
    );
  }
  return (
    <PageLayout title="New project" back={{ href: "/projects", label: "Projects" }}>
      <p className="text-sm text-text-secondary">{OPERATOR_ONLY_MESSAGE}</p>
    </PageLayout>
  );
}
