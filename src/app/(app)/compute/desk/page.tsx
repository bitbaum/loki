import { DeskPage } from "@/components/desk/DeskPage";
import { PageLayout } from "@/components/ui/page-layout";
import { MACHINES_COPY } from "@/config/machines";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "My desk" };

/** The devices a person looks at Loki on, and what each shows (R27). */
export default async function ComputeDeskPage() {
  await requirePageUserId();
  return (
    <PageLayout title={MACHINES_COPY.title}>
      <DeskPage />
    </PageLayout>
  );
}
