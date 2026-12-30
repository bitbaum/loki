/**
 * New session's typed view of the provider table.
 *
 * The dialog never names a tool or a model of its own. It reads this registry,
 * which is derived from PROVIDERS (provider-specs.ts): id, display name, CLI
 * command, how models are listed, and how sign-in and limit status are read.
 */
import { CLAUDE_EFFORT_CHOICES } from "@/config/agent-commands";
import {
  PROVIDERS,
  sessionToolLabel,
  sessionToolSpecs,
  type ModelListHow,
  type ProviderSpec,
} from "./provider-specs";
import type { ToolRoom } from "./tool-order";

export type LaunchEffortChoice = { id: string; label: string; means: string };

export type LaunchToolSpec = {
  id: string;
  label: string;
  command: string;
  install: string;
  lastResort: boolean;
  accountSwitch: boolean;
  supportsEffort: boolean;
  modelsHow: ModelListHow;
  signInHow: "cli-status" | "login-file" | "env-key";
  limitHow: "probe";
  efforts: readonly LaunchEffortChoice[];
};

export const AUTO_CHOICE = "auto";
export const AUTO_MODEL_LABEL = "Auto: Loki picks the model and effort for this job";

const AUTO_EFFORT: LaunchEffortChoice = {
  id: AUTO_CHOICE,
  label: "Auto",
  means: "Loki picks the effort for this job.",
};

function signInHow(spec: ProviderSpec): LaunchToolSpec["signInHow"] {
  if (spec.statusArgs?.length) return "cli-status";
  if (spec.loginFiles.length) return "login-file";
  return "env-key";
}

function effortsFor(spec: ProviderSpec): readonly LaunchEffortChoice[] {
  if (!spec.supportsEffort) return [];
  return [AUTO_EFFORT, ...CLAUDE_EFFORT_CHOICES];
}

function toLaunchTool(spec: ProviderSpec): LaunchToolSpec {
  return {
    id: spec.id,
    label: sessionToolLabel(spec),
    command: spec.bins[0] ?? spec.id,
    install: spec.install,
    lastResort: spec.lastResort === true,
    accountSwitch: spec.accountSwitch === true,
    supportsEffort: spec.supportsEffort === true,
    modelsHow: spec.modelsHow ?? "none",
    signInHow: signInHow(spec),
    limitHow: "probe",
    efforts: effortsFor(spec),
  };
}

/** Every tool New session can start, Grok last. */
const SESSION_TOOL_ORDER = ["claude", "codex", "gemini", "grok"] as const;

export const LAUNCH_TOOLS: readonly LaunchToolSpec[] = sessionToolSpecs().map(toLaunchTool);

export function launchTool(id: string): LaunchToolSpec | undefined {
  return LAUNCH_TOOLS.find((t) => t.id === id);
}

/** Known CLI tools the machine may report that New session cannot start. */
export function extraReportedTools(
  reportedIds: readonly string[],
): Array<{ id: string; label: string; install: string }> {
  const launchable = new Set(LAUNCH_TOOLS.map((t) => t.id));
  return PROVIDERS.filter(
    (p) => p.kind === "cli" && reportedIds.includes(p.id) && !launchable.has(p.id),
  ).map((p) => ({ id: p.id, label: p.label, install: p.install }));
}

/** Engine order for the start and continuation of a terminal session. */
export function sessionEngineOrder(saved?: readonly string[] | null): string[] {
  return [...new Set([...(saved ?? []), ...SESSION_TOOL_ORDER])].filter((id) =>
    SESSION_TOOL_ORDER.some((tool) => id === tool),
  );
}

/** First ready engine in the saved order, with billed tools behind subscriptions. */
export function pickLaunchTool(
  tools: ReadonlyArray<{ id: string; startable: boolean } & ToolRoom>,
  preferred?: string | null,
  order?: readonly string[],
): string {
  const ready = tools.filter((t) => t.startable && t.left !== 0);
  const ordered = sessionEngineOrder(order);
  if (
    preferred &&
    ordered.includes(preferred) &&
    ready.some((t) => t.id === preferred && !t.lastResort)
  )
    return preferred;
  const ranked = ordered.flatMap((id) => {
    const tool = ready.find((t) => t.id === id);
    return tool ? [tool] : [];
  });
  return (
    (ranked.find((t) => !t.lastResort && !t.billed) ?? ranked.find((t) => !t.lastResort))?.id ?? ""
  );
}
