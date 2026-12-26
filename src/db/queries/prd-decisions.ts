import { answeredKeys } from "@/db/queries/prd-suggestion-answers";
import { decisionNotes } from "@/db/queries/work-notes";
import { decisionKey, openDecisions, type OpenDecision } from "@/lib/prd/decided";

/** This account's decisions on a project (by any of its names) that are in no
 *  plan and not set aside, newest first. */
export async function loadOpenDecisions(userId: string, keys: string[]): Promise<OpenDecision[]> {
  const notes = await decisionNotes(userId, keys);
  if (notes.length === 0) return [];
  const answered = await answeredKeys(
    userId,
    notes.map((n) => decisionKey(n.id)),
  );
  return openDecisions(notes, answered);
}
