import { z } from "zod";
import { filterSecrets } from "@/lib/session-transcript";

const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\p{L}\p{N} ._@/+():~-]+$/u);
export const workNote = z
  .object({
    id: z.string().uuid(),
    project: label,
    item: label.optional(),
    speaker: label,
    target: label,
    model: label.optional(),
    kind: z.enum(["assignment", "update", "review", "decision"]),
    text: z.string().trim().min(1).max(12000),
  })
  .strict()
  .refine((note) => note.kind !== "assignment" || !!note.item)
  .refine((note) =>
    Object.values(note).every(
      (value) =>
        value === undefined ||
        (filterSecrets(value) === value &&
          !/(?:\bprivate\b|\boff the record\b|do not (?:save|share)|don't (?:save|share)|\b(?:password|token|secret|api[_ -]?key)\s*[:=]|-----BEGIN .*KEY-----)/i.test(
            value,
          )),
    ),
  );
export type WorkNote = z.infer<typeof workNote>;
export type WorkEntry = WorkNote & { at: string };
export type WorkPage = { entries: WorkEntry[]; next: string | null };
export function workRow(userId: string, note: WorkNote, at: string) {
  return {
    userId,
    msgId: "work:" + note.id,
    type: "work",
    ts: at,
    fromAgent: note.speaker,
    toAgent: note.target,
    re: note.project,
    body: JSON.stringify(note),
  };
}
