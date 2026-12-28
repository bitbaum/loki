"use client";

import type { ReactNode } from "react";
import type { MachinesResponse } from "@/app/api/machines/route";
import { PageLayout } from "@/components/ui/page-layout";
import { MACHINES_COPY as C } from "@/config/machines";
import { usePoll } from "@/hooks/use-poll";
import { InferencePanel } from "./InferencePanel";

/** Compute → AI tools: what each machine can run, and what pays for it. */
export function ComputeAiView({
  subscriptions,
  accounts,
}: {
  subscriptions: Array<{ id: string; name: string; status: string | null }> | null;
  /** Plans, balances and what they went to (R132), streamed in by the page. */
  accounts: ReactNode;
}) {
  const { data, loading, refetch } = usePoll<MachinesResponse>("/api/machines", 15_000);
  return (
    <PageLayout title={C.title}>
      {accounts}
      <InferencePanel
        data={data}
        loading={loading}
        refetch={refetch}
        subscriptions={subscriptions}
      />
    </PageLayout>
  );
}
