import { type OrchestrationTaskIntentId } from "@/lib/orchestration";

/** What a person reads for a kind of work, wherever a run is listed.
 *  Keys must exist in ORCHESTRATION_INTENTS — TypeScript enforces this. */
const INTENT_LABELS: Partial<Record<OrchestrationTaskIntentId, string>> = {
  next_best: "Next best",
  test_and_fix: "Test & fix",
  quality: "Quality",
  commit_push: "Commit",
  full_audit: "Full audit",
  product: "Product review",
  ux_review: "UX review",
  deploy_check: "Deploy check",
  close_session: "Close session",
  hard_stop: "Hard stop",
};

export function getIntentLabel(id: string): string {
  return INTENT_LABELS[id as OrchestrationTaskIntentId] ?? id.replace(/_/g, " ");
}

export function getAdapterLabel(adapter: string): string {
  if (adapter === "openclaw") return "OpenClaw";
  return adapter.charAt(0).toUpperCase() + adapter.slice(1);
}
