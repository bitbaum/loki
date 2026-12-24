import { MachineProfilePage } from "@/components/compute/machine/MachineProfilePage";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Machine" };

/** An id Loki made holds no "%", so reading it twice changes nothing. */
function plainId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** One machine's own page; whose it is, the reading behind it decides. */
export default async function MachinePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUserId();
  return <MachineProfilePage machineKey={plainId((await params).id)} />;
}
