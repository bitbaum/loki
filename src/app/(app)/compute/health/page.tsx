import { ComputeHealthPage } from "@/components/redesign/compute/ComputeHealthPage";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Health" };

/** Machine health in plain words (R74). The old system cards lived here;
 *  they described the server in operator language and did not match Compute. */
export default async function ComputeHealthRoute() {
  await requirePageUserId();
  return <ComputeHealthPage />;
}
