import { Suspense } from "react";
import { requirePageUserId } from "@/lib/session";
import { MorePowerPage } from "@/components/redesign/marketplace/MorePowerPage";
import { AppRouteLoading } from "@/components/redesign/app/route-loading";

export const metadata = { title: "More power" };

export default async function ComputeMoreRoute() {
  await requirePageUserId();
  return (
    <Suspense fallback={<AppRouteLoading title="More power" />}>
      <MorePowerPage />
    </Suspense>
  );
}
