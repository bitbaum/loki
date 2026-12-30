import { ShareThisScreen } from "@/components/compute/remote/ShareThisScreen";
import { PageLayout } from "@/components/ui/page-layout";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Share this screen" };

export default async function ShareScreenPage() {
  await requirePageUserId();
  return (
    <PageLayout title="Share this screen" back={{ href: "/compute", label: "Compute" }} pushed>
      <ShareThisScreen />
    </PageLayout>
  );
}
