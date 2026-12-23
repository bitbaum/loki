/** A held job as its approval stores it (R70). Pure. */
import type { InjectParams } from "@/lib/inject-core";

export type HeldStart =
  | { type: "prompt"; params: Omit<InjectParams, "runId" | "adapter"> }
  | { type: "feedback"; feedbackId: string; project: string };

export type ToolChoicePayload = {
  kind: "tool_choice";
  meant: string;
  /** What an approval starts it on: the offered tool, else the meant one. */
  tool: string;
  start: HeldStart;
};

export function parseToolChoicePayload(raw: unknown): ToolChoicePayload | null {
  const p = (raw ?? {}) as Partial<ToolChoicePayload>;
  if (p.kind !== "tool_choice" || typeof p.meant !== "string" || typeof p.tool !== "string")
    return null;
  const start = p.start as HeldStart | undefined;
  const whole =
    start?.type === "prompt"
      ? typeof start.params?.tab === "string"
      : start?.type === "feedback" && typeof start.feedbackId === "string";
  return whole ? { kind: "tool_choice", meant: p.meant, tool: p.tool, start: start! } : null;
}
