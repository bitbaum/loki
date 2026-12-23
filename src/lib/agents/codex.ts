/**
 * Codex adapter — OpenAI's `codex` CLI.
 *
 * Codex doesn't ship session lifecycle signals (no session.md), so the
 * autopilot loop can't auto-fire based on handoffs. Users dispatch
 * manually; the activity log relies on explicit prompts they enter.
 *
 * Per-user model config lives in ~/.codex/config.toml as a TOML string.
 * `readConfiguredModel` parses it so the UI defaults reflect the user's
 * choice outside Loki.
 */

import { codexSteering } from "./session-steering";
import fs from "fs";
import path from "path";
import { existsSync } from "fs";
import { HOME } from "@/lib/constants";
import { shellEscape } from "@/lib/shell-escape";
import { commandExistsInPath, parseTomlStringField } from "./helpers";
import { connectorApprovals } from "./connector-approvals";
import { isModelId, type ToolModelCatalog } from "./model-catalog";
import type { AgentAdapter, AgentAvailability, AgentRuntimeConfig } from "./types";

function codexHome(): string {
  return process.env.CODEX_HOME?.trim() || path.join(HOME, ".codex");
}

function readConfiguredModel(): string | null {
  try {
    const raw = fs.readFileSync(path.join(codexHome(), "config.toml"), "utf-8");
    const model = parseTomlStringField(raw, "model");
    return isModelId(model) ? model : null;
  } catch {
    return null;
  }
}

/** What a session started now loads for its connectors (R58). */
export function readConnectorApprovals(): string | null {
  try {
    return connectorApprovals(fs.readFileSync(path.join(codexHome(), "config.toml"), "utf-8"));
  } catch {
    return null;
  }
}

function readModelCatalog(): ToolModelCatalog | null {
  try {
    const raw: { models?: Array<{ slug?: unknown; visibility?: string } | null> } = JSON.parse(
      fs.readFileSync(path.join(codexHome(), "models_cache.json"), "utf-8"),
    );
    if (!Array.isArray(raw?.models)) return null;
    const models = raw.models
      .filter((entry) => entry?.visibility === "list" || entry?.visibility === undefined)
      .map((entry) => entry?.slug)
      .filter(isModelId);
    return { models: [...new Set(models)], defaultModel: readConfiguredModel() };
  } catch {
    return null;
  }
}

/** Names Codex itself uses. Another tool's model never reaches the command (R34). */
const CODEX_FAMILY = /^(?:gpt-|o[0-9]|codex)/i;

/**
 * The model the person chose for Codex. A Codex model stays even when this
 * computer's list does not name it: dropping it would start a different model
 * with no word said. Another tool's model is left off, and Codex starts on
 * its own.
 */
export function codexModelOverride(model?: string | null): string | undefined {
  const requested = model?.trim();
  if (!isModelId(requested)) return undefined;
  const catalog = readModelCatalog();
  if (requested === readConfiguredModel() || catalog?.models.includes(requested)) return requested;
  return CODEX_FAMILY.test(requested) ? requested : undefined;
}

/** Said when the chosen Codex model is not the one this computer's Codex lists. */
export function codexModelWarning(model?: string | null): string | null {
  const requested = codexModelOverride(model);
  if (!requested) return null;
  const catalog = readModelCatalog();
  if (!catalog) return null;
  if (requested === readConfiguredModel() || catalog.models.includes(requested)) return null;
  return `Codex on this computer does not list ${requested}. The session still starts with that model.`;
}

export const codexAdapter: AgentAdapter = {
  id: "codex",
  label: "Codex",
  processMatchers: ["codex"],
  defaultModel: "",
  modelSuggestions: [],
  readConfiguredModel,
  readModelCatalog,
  switchable: true,
  steering: codexSteering,
  quitCommand: "q",
  capabilities: {
    tabSwitching: true,
    manualPromptInjection: true,
    autonomousPromptLoop: false,
    sessionLifecycleSignals: false,
  },

  detectAvailable(): AgentAvailability {
    if (commandExistsInPath("codex")) return { available: true };
    if (existsSync(codexHome())) {
      return {
        available: false,
        availabilityReason:
          "Codex configuration exists, but no Codex CLI command is installed on PATH.",
      };
    }
    return {
      available: false,
      availabilityReason: "Codex CLI is not installed on this machine.",
    };
  },

  buildLaunchCommand({ dir, model, resumeLatest, effort, permission }: AgentRuntimeConfig): string {
    const override = codexModelOverride(model);
    const modelFlag = override ? ` --model ${shellEscape(override)}` : "";
    const effortId = effort?.trim().toLowerCase();
    const effortFlag =
      effortId && /^(none|minimal|low|medium|high|xhigh|max)$/.test(effortId)
        ? ` -c ${shellEscape(`model_reasoning_effort="${effortId}"`)}`
        : "";
    // `codex resume --last` reopens the newest session started in this
    // folder (Codex filters by the working directory unless given --all).
    // The launch options go before the subcommand, where the root command
    // reads them. A folder with no session yet: the resume fails and the
    // plain launch runs — a fresh session, as Claude's Resume does.
    // The level picked for this session (lib/permission-level). Omitted leaves
    // Codex on the machine's own config.toml.
    const permissionFlag = permission
      ? {
          ask: " --sandbox read-only --ask-for-approval on-request",
          auto: ` --sandbox workspace-write --ask-for-approval on-request -c ${shellEscape(
            "sandbox_workspace_write.network_access=true",
          )}`,
          full: " --dangerously-bypass-approvals-and-sandbox",
        }[permission]
      : "";
    const base = `codex${modelFlag}${effortFlag}${permissionFlag} --no-alt-screen`;
    const run = resumeLatest ? `${base} resume --last || ${base}` : base;
    return `source ~/.bashrc >/dev/null 2>&1 || true; cd ${shellEscape(dir)} && ${run}`;
  },
};
