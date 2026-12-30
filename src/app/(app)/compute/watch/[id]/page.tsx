import { RemoteViewer } from "@/components/compute/remote/RemoteViewer";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Watch screen" };

export default async function WatchScreenPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUserId();
  const { id } = await params;
  return <RemoteViewer machineId="" machineName="Computer" permission="view" sessionId={id} />;
}
