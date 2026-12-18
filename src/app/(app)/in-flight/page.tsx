import { PageLayout } from "@/components/ui/page-layout";
import { InFlightBoard } from "@/components/in-flight/InFlightBoard";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "In flight" };

/**
 * Every change a person has between "written" and "live", across their
 * computers, their repositories and their sites — and whose move each one is.
 * The reasoning is lib/in-flight/model.ts; the reading is lib/in-flight/collect.ts.
 * The board reads on the client so the page opens at once and fills in.
 */
export default async function InFlightPage() {
  await requirePageUserId();
  return (
    <PageLayout title="In flight" maxWidth="max-w-7xl">
      <InFlightBoard />
    </PageLayout>
  );
}
