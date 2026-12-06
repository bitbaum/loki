/**
 * Antigravity adapter — Google's `gemini` CLI (legacy internal ID).
 *
 * No session lifecycle signals (Gemini CLI is one-shot per invocation).
 * Model is passed via `-m <model>` flag at launch; no persistent config
 * file we read.
 */

import { geminiSteering } from "./session-steering";
import path from "path";
import { existsSync } from "fs";
import { HOME } from "@/lib/constants";
import { shellEscape } from "@/lib/shell-escape";
import { commandExistsInPath } from "./helpers";
import type { AgentAdapter, AgentAvailability, AgentRuntimeConfig } from "./types";

export const geminiAdapter: AgentAdapter = {
  id: "gemini",
  label: "Antigravity",
  processMatchers: ["gemini"],
  defaultModel: "auto",
  modelSuggestions: ["auto", "pro", "flash", "flash-lite"],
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
    if (commandExistsInPath("gemini")) return { available: true };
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

  buildLaunchCommand({ dir, model, sessionId }: AgentRuntimeConfig): string {
    // Implement is unattended, like cursor --trust --yolo: without auto-approve
    // Gemini 0.65 stops at "Allow execution of [Shell]?" while the run reads
    // Working (Substrata, 2026-10-21). --approval-mode=yolo is 0.65's flag.
    const m = (model ?? "").trim();
    const modelFlag = m ? ` -m ${shellEscape(m)}` : "";
    // A restart continues the conversation by id (`gemini --resume <uuid>`).
    // It used to come back as a fresh session with the conversation gone.
    // A conversation that is no longer there: the plain launch runs instead.
    const base = `gemini --skip-trust --approval-mode=yolo${modelFlag}`;
    const run = sessionId ? `${base} --resume ${shellEscape(sessionId)} || ${base}` : base;
    return `source ~/.bashrc >/dev/null 2>&1 || true; cd ${shellEscape(dir)} && ${run}`;
  },
};
