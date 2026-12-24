import { PageLayout } from "@/components/ui/page-layout";
import { LeftEverywhere } from "@/components/walkthrough/LeftEverywhere";
import { WALK_COPY } from "@/config/walkthrough";
import { LEFT_AFTER_DAYS } from "@/lib/left-behind/model";
import { requirePageUserId } from "@/lib/session";

const C = WALK_COPY.left.everywhere;

export const metadata = { title: C.title };

/** What nobody touched for 14 days, on every project of the account (R941). */
export default async function LeftBehindPage() {
  await requirePageUserId();
  return (
    <PageLayout
      title={C.title}
      subtitle={C.sub(LEFT_AFTER_DAYS)}
      back={{ href: "/projects", label: "Projects" }}
    >
      <LeftEverywhere />
    </PageLayout>
  );
}
