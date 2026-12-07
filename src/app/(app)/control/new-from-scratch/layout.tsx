import { Suspense } from "react";
import { PageLayout } from "@/components/ui/page-layout";
import { StartSiteRedirect } from "@/components/control/StartSiteRedirect";
import { isSiteOperator } from "@/db/queries/users";
import { OPERATOR_ONLY_MESSAGE } from "@/lib/repo-create-gate";
import { getSessionUserId } from "@/lib/session";

/**
 * "Start a new project from scratch" makes a repository in the fleet's
 * organisation, so it is the operator's tool for now (lib/repo-create-gate.ts;
 * POST /api/projects/create-with-github refuses everyone else too). Anyone
 * else sees one plain sentence instead of a form that would refuse them.
 */
export default async function NewFromScratchLayout({ children }: { children: React.ReactNode }) {
  const userId = await getSessionUserId();
  if (userId && (await isSiteOperator(userId).catch(() => false))) return <>{children}</>;
  // Anyone else's new project is a site the studio builds for them: the
  // request flow on /change, with their words carried over.
  if (userId) {
    return (
      <PageLayout title="Start a new site">
        <Suspense fallback={null}>
          <StartSiteRedirect />
        </Suspense>
      </PageLayout>
    );
  }
  return (
    <PageLayout title="Start a new project" back={{ href: "/control", label: "Back to Home" }}>
      <p className="text-sm text-text-secondary">{OPERATOR_ONLY_MESSAGE}</p>
    </PageLayout>
  );
}
