import { requirePageUserId } from "@/lib/session";
import { MachinesView } from "@/components/machines/MachinesView";
import { MACHINES_COPY } from "@/config/machines";

export const metadata = { title: MACHINES_COPY.title };

export default async function MachinesPage() {
  await requirePageUserId();
  return <MachinesView />;
}
