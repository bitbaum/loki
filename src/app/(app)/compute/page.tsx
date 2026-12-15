import { isPrivateZoneLocked } from "@/lib/private-zone";
import { requirePageUserId } from "@/lib/session";
import { MachinesView } from "@/components/machines/MachinesView";
import { MACHINES_COPY } from "@/config/machines";
import { getAllSubscriptions } from "@/db/queries/money";
import { SUB_STATUS } from "@/lib/constants/statuses";

export const metadata = { title: MACHINES_COPY.title };

export default async function MachinesPage() {
  const id = await requirePageUserId();
  if (await isPrivateZoneLocked(id)) return <MachinesView />;
  const subscriptions = await getAllSubscriptions(id)
    .then((rows) =>
      rows
        .filter((row) => row.status !== SUB_STATUS.CANCELLED)
        .map(({ id, name, status }) => ({ id, name, status })),
    )
    .catch(() => null);
  return <MachinesView subscriptions={subscriptions} />;
}
