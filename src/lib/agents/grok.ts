/**
 * Grok adapter — x.ai's `grok` CLI.
 *
 * Grok writes its own session log to ~/.grok/sessions so Loki's
 * watcher tails that directory for direct-activity events instead of
 * relying on hooks (which Grok doesn't expose).
 *
 * One-click install link points at the official x.ai installer; the
 * /control "Install Grok" button shells out to it.
 */

import path from "path";
import { existsSync } from "fs";
import { HOME } from "@/lib/constants";
import { resumeOr, shellEscape } from "@/lib/shell-escape";
import { lastCliModelCatalog, modelForTool, readCliModelCatalog } from "./model-catalog";
import { MODEL_FAMILY } from "./model-family";
import { commandExistsInPath, findCommandInPath } from "./helpers";
import type { AgentAdapter, AgentAvailability, AgentRuntimeConfig } from "./types";

export const grokAdapter: AgentAdapter = {
  id: "grok",
  label: "Grok",
  processMatchers: ["grok"],
  defaultModel: "",
  modelSuggestions: [],
  switchable: true,
  quitCommand: "/exit",
  installCommand: "curl -fsSL https://x.ai/cli/install.sh | bash",
  sessionDir: "~/.grok/sessions",
  directActivitySource: "native-session-log",
  capabilities: {
    tabSwitching: true,
    manualPromptInjection: true,
    autonomousPromptLoop: true,
    sessionLifecycleSignals: true,
  },

  detectAvailable(): AgentAvailability {
    if (commandExistsInPath("grok")) return { available: true };
    if (existsSync(path.join(HOME, ".grok"))) {
      return {
        available: false,
        availabilityReason:
          "Grok config exists (~/.grok), but the `grok` CLI is not on $PATH. Run the installer from the web UI.",
      };
    }
    return {
      available: false,
      availabilityReason:
        "Grok CLI is not installed. Click Install Grok in the Control panel to get the one-click terminal installer.",
    };
  },

  readConfiguredModel(): string | null {
    return null;
  },

  readModelCatalog(bin = findCommandInPath("grok") ?? undefined) {
    return bin ? readCliModelCatalog(bin) : null;
  },

  buildLaunchCommand({ dir, model, permission, sessionId }: AgentRuntimeConfig): string {
    // Keep the PTY in browser scrollback and let an Implement run use tools
    // without waiting for an invisible approval prompt. Workspace trust is
    // prepared by Loki Desktop before this command starts.
    const selected = modelForTool(
      model,
      lastCliModelCatalog(findCommandInPath("grok")),
      MODEL_FAMILY.grok,
    );
    const modelFlag = selected && selected !== "auto" ? ` --model ${shellEscape(selected)}` : "";
    return `source ~/.bashrc >/dev/null 2>&1 || true; cd ${shellEscape(dir)} && ${resumeOr(`grok${permission === "ask" ? "" : " --always-approve"} --no-alt-screen${modelFlag}`, sessionId)}`;
  },
};
