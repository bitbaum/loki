/**
 * Antigravity adapter: Google's `agy` command, or the older `gemini` one
 * where only that is installed (legacy internal ID: gemini). Their options
 * differ, so the command found decides them (R904).
 *
 * No session lifecycle signals (neither command sends any).
 * Model is passed via `-m <model>` flag at launch; no persistent config
 * file we read.
 */

import { geminiSteering } from "./session-steering";
import path from "path";
import { existsSync } from "fs";
import { HOME } from "@/lib/constants";
import { resumeOr, shellEscape } from "@/lib/shell-escape";
import { findCommandInPath } from "./helpers";
import { execFileSync } from "node:child_process";
import {
  isModelId,
  modelForTool,
  readCliModelCatalog,
  readModelCommand,
  type ToolModelCatalog,
} from "./model-catalog";
import { MODEL_FAMILY } from "./model-family";
import type { AgentAdapter, AgentAvailability, AgentRuntimeConfig } from "./types";

/** Models named in `gemini --help`'s -m/--model entry. Empty when help names none. */
export function parseGeminiHelpModels(help: string): ToolModelCatalog | null {
  const at = help.search(/^\s*-m,\s*--model\b|^\s*--model\b/m);
  if (at === -1) return null;
  const rest = help.slice(at + 1);
  const end = rest.search(/\n\s*-{1,2}[a-z]/);
  const entry = (end === -1 ? rest : rest.slice(0, end)).replace(/\s+/g, " ");
  const found = [...entry.matchAll(/['"]([a-z0-9][a-z0-9._:/@+-]{0,119})['"]/gi)]
    .map((m) => m[1]!)
    .filter(isModelId);
  const models = [...new Set(found)];
  return models.length ? { models, defaultModel: null } : null;
}

/** The newer command first; `path` so the options asked for are its own. */
export function findAntigravity(
  find: (command: string) => string | null = findCommandInPath,
): { command: "agy" | "gemini"; path: string } | null {
  for (const command of ["agy", "gemini"] as const) {
    const at = find(command);
    if (at) return { command, path: at };
  }
  return null;
}

/** `agy` with what the person allowed. */
export function agyCommand(
  model: string | undefined,
  permission: AgentRuntimeConfig["permission"],
) {
  const allow =
    permission === "ask"
      ? ""
      : permission === "auto"
        ? " --mode accept-edits"
        : " --dangerously-skip-permissions";
  return `agy${allow}${model ? ` --model ${shellEscape(model)}` : ""}`;
}

/** Resume by conversation id (`--resume`), newest (`--continue`), or fresh start with safe fallback. */
export function agyLaunchScript(
  start: string,
  opts: { sessionId?: string; resumeLatest?: boolean } = {},
): string {
  if (opts.sessionId) return resumeOr(start, opts.sessionId);
  if (opts.resumeLatest) return `{ ${start} --continue || ${start}; }`;
  return start;
}

export const geminiAdapter: AgentAdapter = {
  id: "gemini",
  label: "Antigravity",
  processMatchers: ["agy", "gemini"],
  defaultModel: "",
  modelSuggestions: [],
  switchable: true,
  steering: geminiSteering,
  quitCommand: "q",
  capabilities: {
    tabSwitching: true,
    manualPromptInjection: true,
    autonomousPromptLoop: false,
    sessionLifecycleSignals: false,
  },

  detectAvailable(): AgentAvailability {
    if (findAntigravity()) return { available: true };
    if (existsSync(path.join(HOME, ".gemini"))) {
      return {
        available: false,
        availabilityReason:
          "Antigravity configuration exists, but its CLI command is not installed on PATH.",
      };
    }
    return {
      available: false,
      availabilityReason: "Antigravity CLI is not installed on this machine.",
    };
  },

  readConfiguredModel(): string | null {
    return null;
  },

  async readModelCatalog(bin = findAntigravity()?.path) {
    if (!bin) return null;
    const listed = await readCliModelCatalog(bin);
    if (listed?.models.length) return listed;
    const help = await readModelCommand(bin, ["--help"]);
    return help ? parseGeminiHelpModels(help) : null;
  },

  buildLaunchCommand({
    dir,
    model,
    sessionId,
    resumeLatest,
    permission,
  }: AgentRuntimeConfig): string {
    // Implement is unattended, like cursor --trust --yolo: without auto-approve
    // Gemini 0.65 stops at "Allow execution of [Shell]?" while the run reads
    // Working (Substrata, 2026-10-21). --approval-mode=yolo is 0.65's flag.
    const found = findAntigravity();
    if (!found) throw new Error("Antigravity is not installed on this machine.");
    if (found.command === "agy") {
      const start = agyCommand(modelForTool(model, null, MODEL_FAMILY.gemini), permission);
      return `source ~/.bashrc >/dev/null 2>&1 || true; cd ${shellEscape(dir)} && ${agyLaunchScript(start, { sessionId, resumeLatest })}`;
    }
    const binary = found.path;
    let help: string;
    try {
      help = execFileSync(binary, ["--help"], { encoding: "utf8", timeout: 5000 });
    } catch {
      throw new Error(
        "Gemini CLI did not answer its help check. Open it on this machine and try again.",
      );
    }
    const approvalFlag = /--approval-mode\b/.test(help)
      ? ` --approval-mode=${permission === "ask" ? "default" : permission === "auto" ? "auto_edit" : "yolo"}`
      : /--yolo\b/.test(help)
        ? " --yolo"
        : "";
    if (!approvalFlag)
      throw new Error(
        "This Gemini CLI does not offer an unattended approval mode. Update the CLI and try again.",
      );
    const trustFlag = /--skip-trust\b/.test(help) ? " --skip-trust" : "";
    const m = modelForTool(model, null, MODEL_FAMILY.gemini);
    const modelFlag = m ? ` -m ${shellEscape(m)}` : "";
    // A restart continues the conversation by id (`gemini --resume <uuid>`).
    // It used to come back as a fresh session with the conversation gone.
    // A conversation that is no longer there: the plain launch runs instead.
    const base = `gemini${trustFlag}${approvalFlag}${modelFlag}`;
    return `source ~/.bashrc >/dev/null 2>&1 || true; cd ${shellEscape(dir)} && ${resumeOr(base, sessionId)}`;
  },
};
