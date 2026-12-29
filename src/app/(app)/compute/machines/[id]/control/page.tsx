import { RemoteViewer } from "@/components/compute/remote/RemoteViewer";
import { PageLayout } from "@/components/ui/page-layout";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Control" };

function plainId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function ControlMachinePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ machine?: string }>;
}) {
  await requirePageUserId();
  const id = plainId((await params).id);
  const machineId = plainId((await searchParams).machine ?? id);
  return (
    <PageLayout
      title="Control"
      back={{ href: `/compute/machines/${encodeURIComponent(id)}`, label: "Machine" }}
      pushed
    >
      <RemoteViewer machineId={machineId} machineName="This computer" permission="control" />
    </PageLayout>
  );
}
