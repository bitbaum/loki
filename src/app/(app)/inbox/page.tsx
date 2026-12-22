import { Suspense } from "react";
import { PageLayout } from "@/components/ui/page-layout";
import { ControlPanel } from "@/components/control/ControlPanel";
import { MorningBrief } from "@/components/inbox/MorningBrief";
import { StartMyDay } from "@/components/control/StartMyDay";
import { InboxList } from "@/components/inbox/InboxList";
import { PullToRefresh } from "@/components/shared/PullToRefresh";
import { listSharedProjects } from "@/db/queries/project-access";
import { getSessionUserId } from "@/lib/session";

export const metadata = { title: "Inbox" };

export default async function InboxPage() {
  const userId = await getSessionUserId();
  const sharedProjects = userId ? await listSharedProjects(userId).catch(() => []) : [];
  return (
    <PullToRefresh>
      {/* Subtitle dropped 2026-05-31 — "Live agent state, project readiness,
          and next actions" was meaningless preamble taking space the runner-
          status banner needs. Title alone is enough; the chip strip + banner
          below tell the user what's actually happening. */}
      <PageLayout title="Inbox" kind="split">
        {/* The morning brief, in place of a separate Today page (redesign
            PRD 6.3): four lines at most, each opening where you act. */}
        <MorningBrief />
        {/* Every decision that waits, one line each, from wherever it was
            filed. What Home held (projects, the field to start work) follows
            below until Projects takes it over (R9). */}
        <InboxList />
        <StartMyDay onlyWithWork />
        <Suspense fallback={null}>
          <ControlPanel sharedProjects={sharedProjects} />
        </Suspense>
      </PageLayout>
    </PullToRefresh>
  );
}
