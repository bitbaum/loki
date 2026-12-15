import { requirePageUserId } from "@/lib/session";
import { MachinesView } from "@/components/machines/MachinesView";

export const metadata = { title: "Machines" };

export default async function MachinesPage() {
  await requirePageUserId();
  return <MachinesView />;
}
