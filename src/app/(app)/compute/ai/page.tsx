import { ComputeAiView } from "@/components/machines/ComputeAiView";
import { getAllSubscriptions } from "@/db/queries/money";
import { SUB_STATUS } from "@/lib/constants/statuses";
import { isPrivateZoneLocked } from "@/lib/private-zone";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "AI tools" };

/** The AI tools each machine has. What is paid for them is private money: it
 *  shows only while the Private area is open. */
export default async function ComputeAiPage() {
  const id = await requirePageUserId();
  if (await isPrivateZoneLocked(id)) return <ComputeAiView subscriptions={null} />;
  const subscriptions = await getAllSubscriptions(id)
    .then((rows) =>
      rows
        .filter((row) => row.status !== SUB_STATUS.CANCELLED)
        .map(({ id, name, status }) => ({ id, name, status })),
    )
    .catch(() => null);
  return <ComputeAiView subscriptions={subscriptions} />;
}
