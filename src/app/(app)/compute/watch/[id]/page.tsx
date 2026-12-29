import { RemoteViewer } from "@/components/compute/remote/RemoteViewer";
import { PageLayout } from "@/components/ui/page-layout";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Watch screen" };

export default async function WatchScreenPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUserId();
  const { id } = await params;
  return (
    <PageLayout title="Watch screen" back={{ href: "/compute", label: "Compute" }} pushed>
      <RemoteViewer
        machineId="browser"
        machineName="This computer"
        permission="view"
        sessionId={id}
      />
    </PageLayout>
  );
}
