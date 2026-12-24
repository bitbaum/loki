import { postJson, throwApiError } from "@/lib/api/fetch";
import { refreshInbox } from "@/hooks/use-inbox-count";

/** Approve or decline a build request; the queue and the Inbox both send this.
 *  Throws the reason, in words, when it did not go through. */
export async function decideRequest(
  id: string,
  decision: "approve" | "decline",
  note = "",
): Promise<void> {
  const res = await postJson(
    `/api/build-requests/${id}`,
    decision === "approve" ? { decision } : { decision, note: note.trim() || null },
  );
  if (!res.ok) await throwApiError(res, "That did not go through. Try again.");
  refreshInbox();
}
