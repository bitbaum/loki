/**
 * Gemini CLI adapter, signed in with the person's Google account.
 *
 * Google's other tool, Antigravity (`agy`), is not started in its place: a
 * person who chose Gemini gets Gemini, or is told why it cannot start (G,
 * 29 Dec 2026). An API key in the machine's environment is never used either:
 * it would be billed by the use.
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
import { GEMINI_KEY_ENVS, GEMINI_SIGN_IN_ENV } from "./provider-specs";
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

/** Shell words that leave the Google sign-in as the only way in. */
const GOOGLE_SIGN_IN_ONLY = [
  `unset ${GEMINI_KEY_ENVS.join(" ")}`,
  ...Object.entries(GEMINI_SIGN_IN_ENV).map(([name, value]) => `export ${name}=${value}`),
].join("; ");

export const geminiAdapter: AgentAdapter = {
  id: "gemini",
  label: "Gemini",
  processMatchers: ["gemini"],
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
    if (findCommandInPath("gemini")) return { available: true };
    if (existsSync(path.join(HOME, ".gemini"))) {
      return {
        available: false,
        availabilityReason:
          "Gemini configuration exists, but its CLI command is not installed on PATH.",
      };
    }
    return {
      available: false,
      availabilityReason: "Gemini CLI is not installed on this machine.",
    };
  },

  readConfiguredModel(): string | null {
    return null;
  },

  async readModelCatalog(bin = findCommandInPath("gemini") ?? undefined) {
    if (!bin) return null;
    const listed = await readCliModelCatalog(bin);
    if (listed?.models.length) return listed;
    const help = await readModelCommand(bin, ["--help"]);
    return help ? parseGeminiHelpModels(help) : null;
  },

  buildLaunchCommand({ dir, model, sessionId, permission }: AgentRuntimeConfig): string {
    // Implement is unattended, like cursor --trust --yolo: without auto-approve
    // Gemini 0.65 stops at "Allow execution of [Shell]?" while the run reads
    // Working (Substrata, 2026-10-21). --approval-mode=yolo is 0.65's flag.
    const binary = findCommandInPath("gemini");
    if (!binary) throw new Error("Gemini CLI is not installed on this machine.");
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
    return `source ~/.bashrc >/dev/null 2>&1 || true; ${GOOGLE_SIGN_IN_ONLY}; cd ${shellEscape(dir)} && ${resumeOr(base, sessionId)}`;
  },
};
