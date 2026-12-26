/**
 * Claude unattended-launch prep — pure fs, no DB, safe in the desktop bundle.
 *
 * A runner-launched claude must never hang on an interactive gate nobody is
 * watching: the trust-folder dialog on a fresh workspace, or a permission ask
 * for a tool outside the allowlist. The box has done this since box-prepare
 * shipped; the DESKTOP launch path never did, so on a machine without a
 * hand-tuned ~/.claude/settings.json. Loki handoffs used to live under
 * Claude's protected ~/.claude tree, where even broad Write allow rules cannot
 * suppress a confirmation prompt. They now migrate to ~/.loki/sessions.
 *
 * Extracted from box-workspace.ts so both runners share ONE prep. Merge-only:
 * adds trust + allow rules, never removes or narrows anything the user set.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { migrateLegacyHandoffs } from "@/lib/session-paths";

export const UNATTENDED_ALLOW = [
  "Bash",
  "Edit",
  "Write",
  "Read",
  "Glob",
  "Grep",
  "WebFetch",
  "WebSearch",
  "MultiEdit",
  "TodoWrite",
];

/**
 * What a runner-launched claude writes under a commit and a pull request.
 * Org rule: no model identifier in anything pushed. Claude Code's default
 * trailer names the model ("Co-Authored-By: Claude Opus 5.5"), and a commit
 * Loki dispatched on 2026-11-11 (orangecat#1601) carried it.
 */
export const AGENT_ATTRIBUTION = {
  commit: "Co-Authored-By: Claude <noreply@anthropic.com>",
  pr: "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
} as const;

/**
 * Changes one of Claude's own JSON files, or leaves it exactly as it is.
 *
 * Only a file that does not exist counts as empty. One that cannot be read or
 * parsed (a typo by hand, another program halfway through writing) still holds
 * the person's settings: starting from {} there would wipe them. The new text
 * goes into a file beside it and is swapped in, so nobody ever reads half of it.
 */
function changeJson<T extends object>(file: string, change: (current: T) => void): void {
  let current = {} as T;
  let target = file;
  let mode = 0o600;
  try {
    target = fs.realpathSync(file);
    mode = fs.statSync(target).mode & 0o777;
    current = JSON.parse(fs.readFileSync(target, "utf-8")) as T;
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      throw new Error("not a JSON object");
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      // The parser's message can quote the file, which may hold keys.
      console.warn(`[claude-prep] ${path.basename(file)} cannot be read; left as it is`);
      return;
    }
  }
  change(current);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const beside = `${target}.loki-${process.pid}`;
  try {
    fs.writeFileSync(beside, JSON.stringify(current, null, 2), { mode });
    fs.renameSync(beside, target);
  } finally {
    fs.rmSync(beside, { force: true });
  }
}

export function ensureClaudeReady(dir: string): void {
  const home = os.homedir();
  migrateLegacyHandoffs(home);
  type Config = { projects?: Record<string, Record<string, unknown>> };
  changeJson<Config>(path.join(home, ".claude.json"), (cfg) => {
    cfg.projects ??= {};
    const existing = cfg.projects[dir] ?? {};
    cfg.projects[dir] = {
      ...existing,
      hasTrustDialogAccepted: true,
      projectOnboardingSeenCount: Math.max(1, Number(existing.projectOnboardingSeenCount) || 0),
    };
  });

  type Settings = { permissions?: { allow?: string[] }; attribution?: unknown };
  changeJson<Settings>(path.join(home, ".claude", "settings.json"), (settings) => {
    settings.permissions ??= {};
    settings.permissions.allow = [
      ...new Set([...(settings.permissions.allow ?? []), ...UNATTENDED_ALLOW]),
    ];
    // Only when nothing is set: a person who chose their own attribution (or
    // none) keeps it. Unset means Claude Code's default, which names the model.
    if (settings.attribution === undefined) settings.attribution = { ...AGENT_ATTRIBUTION };
  });
}
