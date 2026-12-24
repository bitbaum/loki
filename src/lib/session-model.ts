/**
 * Which model a new agent session starts on, and what it is called.
 *
 * The model is given to the CLI at spawn (`claude --model`), so every session
 * Loki starts says what it runs on instead of inheriting whatever the last
 * `/model` left in the builder's shared settings.
 *
 * Order: what the caller asked for, then the project's stored choice, then —
 * for the owner's own asks — the newest Opus the builder's CLI offers
 * (read from `claude --help` by the runner, lib/agents/claude-models). Owner
 * work used to start on the CLI's default, and the chip read "Sonnet" on work
 * the owner expected the strongest model for (2026-12-05). Anyone else keeps
 * the CLI's default: their plan, their choice.
 */
import { claudeModelArg, defaultClaudeModel } from "@/lib/agents/claude-models";
import { modelOfTool } from "@/lib/agents/model-family";
import { taskNotResumeWords } from "@/lib/session-end";
import { taskTitle } from "@/lib/task-title";
import { UNTRUSTED_PREAMBLE } from "@/lib/feedback/untrusted";

export type SessionModelSource = "asked" | "project" | "owner-default" | "cli-default";

/**
 * Pure: the model and why. `cliModels` is what the builder's CLI reported. A
 * model saved for another AI tool is passed over (R34), so what is recorded
 * and shown is what the tool really starts on.
 */
export function chooseSessionModel(input: {
  adapter: string;
  asked?: string | null;
  projectPref?: string | null;
  isOwner: boolean;
  cliModels?: readonly string[] | null;
}): { model: string | undefined; source: SessionModelSource } {
  const usable = (m: string | null | undefined) =>
    input.adapter === "claude"
      ? (claudeModelArg(m) ?? undefined)
      : modelOfTool(input.adapter, m, input.cliModels);
  const asked = usable(input.asked);
  if (asked) return { model: asked, source: "asked" };
  const project = usable(input.projectPref);
  if (project) return { model: project, source: "project" };
  if (input.adapter === "claude" && input.isOwner) {
    return { model: defaultClaudeModel(input.cliModels), source: "owner-default" };
  }
  return { model: undefined, source: "cli-default" };
}

type ReportedModels = ReadonlyArray<{
  channel: string;
  providerInventory?: ReadonlyArray<{ id: string; models?: string[] }> | null;
}>;

/** The models a builder's Claude CLI offers, most capable first. */
export const claudeModelsOf = (snapshots: ReportedModels, channel?: string | null) =>
  toolModelsOf("claude", snapshots, channel);

/** What an AI tool says it can run, on that machine before any other. */
export function toolModelsOf(
  tool: string,
  snapshots: ReportedModels,
  channel?: string | null,
): string[] {
  const ordered = channel
    ? [...snapshots].sort((a, b) => Number(b.channel === channel) - Number(a.channel === channel))
    : snapshots;
  for (const snap of ordered) {
    const models = snap.providerInventory?.find((p) => p.id === tool)?.models;
    if (models?.length) return models;
  }
  return [];
}

/** The model for a session this account starts now (reads the database). */
export async function sessionModelFor(
  userId: string,
  input: {
    adapter: string;
    asked?: string | null;
    projectPref?: string | null;
    channel?: string | null;
  },
): Promise<{ model: string | undefined; source: SessionModelSource }> {
  const first = chooseSessionModel({ ...input, isOwner: false });
  if (input.adapter !== "claude") {
    // Its name says another tool's: only this tool's own list knows better.
    const wanted = input.asked?.trim() || input.projectPref?.trim();
    if (!wanted || first.model === wanted) return first;
    const { getRuntimeSnapshots } = await import("@/db/queries/runtime-snapshots");
    const reported = await getRuntimeSnapshots(userId).catch(() => []);
    const cliModels = toolModelsOf(input.adapter, reported, input.channel);
    return chooseSessionModel({ ...input, isOwner: false, cliModels });
  }
  if (first.model) return first;
  const { isFleetInfrastructureAllowed } = await import("@/lib/execution-access");
  if (!(await isFleetInfrastructureAllowed(userId).catch(() => false))) return first;
  const { getRuntimeSnapshots } = await import("@/db/queries/runtime-snapshots");
  const snapshots = await getRuntimeSnapshots(userId).catch(() => []);
  return chooseSessionModel({
    ...input,
    isOwner: true,
    cliModels: claudeModelsOf(snapshots, input.channel),
  });
}

/**
 * A session's title: what its tab and the CLI's own header say. The caller's
 * words when it gave some (`title`, or the older `name`); otherwise the
 * request itself, cut to a line — never the tab's id ("Heidi~8ff7d94e"), nor
 * the message Loki writes when it resumes a session.
 */
export function sessionTitleFor(input: {
  title?: string | null;
  request?: string | null;
}): string | undefined {
  const clean = (value: string | null | undefined) => {
    const n = taskNotResumeWords(value)
      ?.replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!n) return undefined;
    // The CLI's --name is shortened separately. The stored title keeps the
    // task, so a list can show a short line and the full words on hover.
    return n.length > 400 ? n.slice(0, 400).trimEnd() : n;
  };
  const given = clean(input.title);
  if (given) return given;
  // A report from a site is named by what it asks for: its first line is what
  // Loki tells the agent, the same sentence on every one of them.
  if (input.request?.includes(UNTRUSTED_PREAMBLE)) return clean(taskTitle(input.request));
  // Loki's own words for resuming are not what a session is for (R36).
  const firstLine = taskNotResumeWords(input.request)
    ?.split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^(?:#|<|\[|NOTE:|This is a one-off session)/i.test(l));
  return clean(firstLine);
}
