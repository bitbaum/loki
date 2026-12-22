import { PageLayout } from "@/components/ui/page-layout";
import { SpeedPanel } from "@/components/machines/SpeedPanel";
import { MACHINES_COPY } from "@/config/machines";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Speed" };

/** Where one project's shipping time went, worst first (PRD R925). */
export default async function ComputeSpeedPage() {
  await requirePageUserId();
  return (
    <PageLayout title={MACHINES_COPY.title}>
      <SpeedPanel />
    </PageLayout>
  );
}
