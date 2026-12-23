/**
 * Claude Code adapter — Anthropic's `claude` CLI.
 *
 * Claude is the default agent + the one with the most Loki
 * integration: hooks-based activity tracking, session.md handoffs, full
 * lifecycle signals. The capability flags reflect that — `claude` is
 * the reference implementation every other adapter is measured against.
 *
 * Two distinct config locations on disk:
 *   - ~/.claude/settings.json    (the canonical one Claude reads)
 *   - ~/dev/dotfiles/.claude/... (some user setups symlink instead)
 * `readConfiguredModel` checks both; `syncSelectedModel` writes only to
 * the canonical one (the symlink target picks it up automatically).
 */

import { claudeSteering } from "./session-steering";
import { claudeModelArg, parseClaudeModelAliases, sessionNameArg } from "./claude-models";
import { claudeLimitSettings } from "./claude-limits";
import { claudeSessionSettings } from "./claude-prompt-id";
import { readModelCommand } from "./model-catalog";
import fs from "fs";
import path from "path";
import { HOME } from "@/lib/constants";
import { shellEscape } from "@/lib/shell-escape";
import { findCommandInPath } from "./helpers";
import { cannotStart } from "./start-failure";
import { linkedClaudeVersion } from "./claude-versions";
import { execFileSync } from "node:child_process";
import type { AgentAdapter, AgentAvailability, AgentRuntimeConfig } from "./types";

const SETTINGS_FILE = path.join(HOME, ".claude", "settings.json");
const DOTFILES_SETTINGS_FILE = path.join(HOME, "dev", "dotfiles", ".claude", "settings.json");

function readModelFromSettings(file: string): string | null {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as { model?: unknown };
    return typeof raw.model === "string" && raw.model.trim() ? raw.model.trim() : null;
  } catch {
    return null;
  }
}

/** Reads the id out of what `claude --bg` prints ("claude attach 88437455"). */
export const CLAUDE_BG_ID_SED = String.raw`sed -n 's/.*claude attach \([0-9a-f]\{8\}\).*/\1/p'`;

export const claudeAdapter: AgentAdapter = {
  id: "claude",
  label: "Claude",
  processMatchers: ["claude"],
  defaultModel: "",
  modelSuggestions: [],
  switchable: true,
  steering: claudeSteering,
  quitCommand: "/exit",
  directActivitySource: "hooks",
  capabilities: {
    tabSwitching: true,
    manualPromptInjection: true,
    autonomousPromptLoop: true,
    sessionLifecycleSignals: true,
  },

  detectAvailable(): AgentAvailability {
    const binary = findCommandInPath("claude");
    if (!binary)
      return {
        available: false,
        availabilityReason: "Claude Code is not installed on this machine.",
      };
    try {
      execFileSync(binary, ["--version"], { timeout: 3000, stdio: "ignore" });
      return { available: true };
    } catch (e) {
      const why = cannotStart(e);
      if (why) {
        const version = linkedClaudeVersion(HOME);
        const name = version ? `Claude Code ${version}` : "Claude Code";
        return {
          available: false,
          cannotStart: `${name} can't start: ${why}`,
          availabilityReason: `${name} can't start on this machine: ${why}.`,
        };
      }
      return {
        cannotStart: "Claude Code did not answer its version check",
        available: false,
        availabilityReason:
          "Claude Code did not answer its version check. Open it on this machine to check it.",
      };
    }
  },

  readConfiguredModel(): string | null {
    return readModelFromSettings(SETTINGS_FILE) ?? readModelFromSettings(DOTFILES_SETTINGS_FILE);
  },

  async readModelCatalog(bin = findCommandInPath("claude") ?? undefined) {
    if (!bin) return null;
    const help = await readModelCommand(bin, ["--help"]);
    const models = parseClaudeModelAliases(help);
    if (!models.length) return null;
    return {
      models,
      defaultModel:
        readModelFromSettings(SETTINGS_FILE) ?? readModelFromSettings(DOTFILES_SETTINGS_FILE),
    };
  },

  buildLaunchCommand({
    dir,
    sessionId,
    model,
    name,
    effort,
    permission,
  }: AgentRuntimeConfig): string {
    // Plain launch. Unattended hosts (the box-runner) run claude without
    // prompts via a settings.json permissions allow-list seeded by
    // box-workspace — NOT --dangerously-skip-permissions, which has its own
    // one-time interactive "Yes, I accept" gate that would hang the agent.
    const resume = sessionId ? ` --resume ${shellEscape(sessionId)}` : "";
    // The model and the label are given at spawn. Typing `/model` afterwards
    // would rewrite the shared default for every other session (claude-models).
    const modelArg = claudeModelArg(model);
    const withModel = modelArg ? ` --model ${shellEscape(modelArg)}` : "";
    const nameArg = sessionNameArg(name);
    const withName = nameArg ? ` --name ${shellEscape(nameArg)}` : "";
    // `--effort` is session-only (Claude Code CLI). Auto / an unknown word
    // leaves the CLI on its own default.
    const effortId = effort?.trim().toLowerCase();
    const withEffort =
      effortId && /^(low|medium|high|xhigh|max)$/.test(effortId)
        ? ` --effort ${shellEscape(effortId)}`
        : "";
    // The level picked for this session (lib/permission-level). Omitted leaves
    // Claude on the machine's own setting, never on full access by accident.
    const permissionMode = permission
      ? { ask: "manual", auto: "auto", full: "bypassPermissions" }[permission]
      : null;
    const withPermission = permissionMode ? ` --permission-mode ${permissionMode}` : "";
    // Its 5-hour and weekly limits, read at no cost (claude-limits, R71).
    const limits = claudeLimitSettings([
      SETTINGS_FILE,
      path.join(dir, ".claude", "settings.json"),
      path.join(dir, ".claude", "settings.local.json"),
    ]);
    // And the id each prompt is recorded under, for its commits (R138).
    const withSettings = ` --settings ${shellEscape(claudeSessionSettings(limits))}`;
    const args = `${resume}${withModel}${withName}${withEffort}${withPermission}${withSettings}`;
    const enter = `source ~/.bashrc >/dev/null 2>&1 || true; cd ${shellEscape(dir)} && `;
    if (!nameArg) return `${enter}claude${args}`;
    // A named session is started as one of Claude Code's own background
    // sessions and this terminal attaches to it. Only background sessions
    // are in Claude Code's session view (Left arrow); one started plainly
    // with --name is listed by `claude agents` and never shown there
    // (measured with 2.1.337, 2026-12-05). Attached, the screen and the keys
    // are the session's, so a prompt typed here lands in it as before, and
    // the session outlives this terminal. `--bg` prints "claude attach <id>";
    // a Claude Code without `--bg` prints no id, and the plain launch runs.
    //
    // The session ends with its terminal, as it always has: closing the tab
    // (or the builder stopping) hangs up this shell, and it stops the
    // session on its way out. Without that a closed tab's session would go
    // on working under Claude Code's daemon with nothing showing it.
    return (
      `${enter}{ LOKI_BG=$(claude --bg${args} </dev/null 2>/dev/null | ${CLAUDE_BG_ID_SED} | head -n 1); ` +
      `if [ -n "$LOKI_BG" ]; then ` +
      `loki_bg_end() { [ -n "$LOKI_BG" ] && claude stop "$LOKI_BG" >/dev/null 2>&1; LOKI_BG=; }; ` +
      `trap loki_bg_end EXIT; trap 'loki_bg_end; exit 129' HUP TERM; ` +
      `claude attach "$LOKI_BG"; ` +
      `else claude${args}; fi; }`
    );
  },

  syncSelectedModel(model: string): void {
    try {
      let settings: Record<string, unknown> = {};
      try {
        settings = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8")) as Record<string, unknown>;
      } catch {
        // Fall through with an empty object.
      }
      settings.model = model.trim();
      fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    } catch {
      // Don't fail Loki updates if the agent settings sync fails.
    }
  },
};
