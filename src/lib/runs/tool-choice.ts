/**
 * A job whose AI tool cannot start now, held for the person (R70). Three ways
 * on: approve runs it on the offered tool, reject cancels it, and doing
 * nothing waits until the tool it was meant for is back.
 */
import {
  approveAction,
  getActionById,
  getPendingActions,
  markActionExecuted,
} from "@/db/queries/actions";
import { getUserProjects } from "@/db/queries/user-projects";
import { providerLabel } from "@/config/quota-alternatives";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { holdSentence, type ToolHold } from "@/lib/agent-reroute";
import { agentAvoidingSpent } from "@/lib/dispatch-agent-route";
import type { InjectParams } from "@/lib/inject-core";
import { projectTitle } from "@/lib/project-display";
import {
  parseToolChoicePayload,
  type HeldStart,
  type ToolChoicePayload,
} from "./tool-choice-payload";

export async function holdForTool(userId: string, hold: ToolHold, start: HeldStart) {
  const tool = hold.offer ?? hold.meant;
  const project = projectTitle({
    name: start.type === "prompt" ? start.params.tab : start.project,
  });
  const payload: ToolChoicePayload = { kind: "tool_choice", meant: hold.meant, tool, start };
  const sentence = holdSentence(hold);
  // Titles of pending drafts are unique: two held jobs of one project differ.
  const at = new Date().toISOString().slice(11, 19);
  const title = `Run ${project}'s job on ${providerLabel(tool)}`;
  const base = { type: ACTION_TYPE.OTHER, description: sentence, payload } as const;
  let queued = await enqueueAction(userId, { ...base, title }, { origin: "loki" });
  if (queued.result === "deduped") {
    queued = await enqueueAction(
      userId,
      { ...base, title: `${title} (${at} UTC)` },
      { origin: "loki" },
    );
  }
  return { sentence, actionId: queued.action?.id ?? null, title };
}

export async function startHeld(
  userId: string,
  held: ToolChoicePayload,
  tool: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { status, body } =
    held.start.type === "feedback"
      ? await (
          await import("@/lib/feedback/implement")
        ).implementFeedback(userId, held.start.feedbackId, { agent: tool, once: true })
      : await (
          await import("@/lib/inject-core")
        ).injectPrompt({ ...held.start.params, adapter: tool as InjectParams["adapter"] }, userId);
  return status < 400
    ? { ok: true }
    : { ok: false, error: typeof body.error === "string" ? body.error : "It was not accepted." };
}

/** Starts every held job whose own tool can run again. */
export async function releaseHeldJobs(userId: string): Promise<number> {
  let started = 0;
  const waiting = (await getPendingActions(userId)).flatMap((action) => {
    const held = parseToolChoicePayload(action.payload);
    return held ? [{ action, held }] : [];
  });
  if (waiting.length === 0) return 0;
  const projects = await getUserProjects(userId);
  for (const { action, held } of waiting) {
    const { start } = held;
    const id = start.type === "prompt" ? start.params.projectId : undefined;
    const name = (start.type === "prompt" ? start.params.tab : start.project).toLowerCase();
    const project = projects.find((p) =>
      id ? p.entityProjectId === id || p.id === id : p.name.toLowerCase() === name,
    );
    if (!project) continue;
    const now = await agentAvoidingSpent(userId, project, held.meant);
    if (now.hold || now.agent !== held.meant) continue;
    // Taken first, so a tap at the same moment cannot start it twice.
    if ((await getActionById(userId, action.id))?.status !== action.status) continue;
    if (!(await approveAction(action.id, userId))) continue;
    const sent = await startHeld(userId, held, held.meant);
    if (sent.ok) started++;
    else console.error(`[held-job] ${action.id}: ${sent.error}`);
    await markActionExecuted(action.id, userId);
  }
  return started;
}
