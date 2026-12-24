import type { OrchestrationRunPayload } from "@/db/schema/orchestration-runs";
import { isBuilderChannel } from "@/lib/constants/statuses";
import { sessionOpenUrl } from "@/lib/dispatch-card";

/** Where a person looks at a run: its session, on the builder it runs on. */
export function runSessionUrl(run: {
  id: string;
  projectKey: string;
  payload: OrchestrationRunPayload | null;
}): string {
  const channel = run.payload?.ranOn?.channel ?? run.payload?.oneOffChannel;
  return sessionOpenUrl(
    run.payload?.sessionTab ?? run.projectKey,
    isBuilderChannel(channel) ? channel : null,
    run.id,
  );
}

/** What a person reads when a run stops to ask, and where they answer it. */
export function questionNotice(
  run: { id: string; projectKey: string; payload: OrchestrationRunPayload | null },
  question: string | null,
): { title: string; body: string; url: string } {
  return {
    title: `${run.projectKey} is asking you something`,
    body: `${question?.trim() || "It wants permission to run a tool."} It waits until you answer.`,
    url: runSessionUrl(run),
  };
}
