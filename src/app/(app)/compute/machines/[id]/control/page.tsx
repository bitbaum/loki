import { RemoteViewer } from "@/components/compute/remote/RemoteViewer";
import { PageLayout } from "@/components/ui/page-layout";
import { listMachines } from "@/db/queries/machines";
import { UNNAMED_COMPUTER } from "@/lib/machine-name";
import { namesOfMachines } from "@/lib/machines/names";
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
  const userId = await requirePageUserId();
  const id = plainId((await params).id);
  const machineId = plainId((await searchParams).machine ?? id);
  const names = namesOfMachines(await listMachines(userId));
  const machineName = names.byId[machineId] ?? UNNAMED_COMPUTER;
  return (
    <PageLayout
      title="Control"
      back={{ href: `/compute/machines/${encodeURIComponent(id)}`, label: "Machine" }}
      pushed
    >
      <RemoteViewer machineId={machineId} machineName={machineName} permission="control" />
    </PageLayout>
  );
}
