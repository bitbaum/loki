import { redirect } from "next/navigation";
import { PageLayout } from "@/components/ui/page-layout";
import { MorningBrief } from "@/components/inbox/MorningBrief";
import { InboxList } from "@/components/inbox/InboxList";
import { PullToRefresh } from "@/components/shared/PullToRefresh";
import { oldInboxLinkTarget } from "@/lib/inbox/old-links";

export const metadata = { title: "Inbox" };

/**
 * The brief, then every decision that waits, one line each. Nothing else: the
 * list's number is the only number on the page.
 */
export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const moved = oldInboxLinkTarget(await searchParams);
  if (moved) redirect(moved);
  return (
    <PullToRefresh>
      <PageLayout title="Inbox" kind="split">
        <MorningBrief />
        <InboxList />
      </PageLayout>
    </PullToRefresh>
  );
}
