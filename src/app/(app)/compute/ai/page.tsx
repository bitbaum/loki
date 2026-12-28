import { Suspense } from "react";
import { AiAccounts, AiAccountsLoading } from "@/components/compute/AiAccounts";
import { ComputeAiView } from "@/components/machines/ComputeAiView";
import { getAllSubscriptions } from "@/db/queries/money";
import { SUB_STATUS } from "@/lib/constants/statuses";
import { isPrivateZoneLocked } from "@/lib/private-zone";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "AI tools" };

/** What a person has at each AI company, and the AI tools each machine has. What is paid for them is private money: it
 *  shows only while the Private area is open. */
export default async function ComputeAiPage() {
  const id = await requirePageUserId();
  // The companies are asked while the page is already there.
  const accounts = (
    <Suspense fallback={<AiAccountsLoading />}>
      <AiAccounts userId={id} />
    </Suspense>
  );
  if (await isPrivateZoneLocked(id))
    return <ComputeAiView subscriptions={null} accounts={accounts} />;
  const subscriptions = await getAllSubscriptions(id)
    .then((rows) =>
      rows
        .filter((row) => row.status !== SUB_STATUS.CANCELLED)
        .map(({ id, name, status }) => ({ id, name, status })),
    )
    .catch(() => null);
  return <ComputeAiView subscriptions={subscriptions} accounts={accounts} />;
}
