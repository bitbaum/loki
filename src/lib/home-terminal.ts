/**
 * The home terminal — one Claude Code per machine that belongs to no project.
 *
 * Pressing Terminal opens this: Claude Code itself, raw, every key passed
 * through, so its own session list (Left arrow), Enter and Esc work as they do
 * in a terminal on the machine. Every session on the machine is in that list,
 * the ones Loki starts for bots included, under the name Loki gave them.
 *
 * It runs inside a terminal multiplexer session named HOME_MUX_SESSION when
 * the machine has one, so the same screen can be attached from anywhere
 * (`ssh <user>@<host> -t zellij attach loki`) and outlives the builder's
 * restarts. Zellij first, tmux second; with neither it is plain `claude`,
 * which lives as long as the builder and cannot be attached from outside.
 *
 * Request-free and DOM-free: the builder (desktop/src/main/home-terminal),
 * the web app and the browser all import this file.
 * docs/design/dle11-terminal-redesign.md, "Goal 1".
 */
import { isShellTab } from "@/lib/shell-session";

/** The home terminal's tab. Reserved: no project may be named this. */
export const HOME_TAB = "loki-home";

export function isHomeTab(tab: string | null | undefined): boolean {
  return typeof tab === "string" && tab.toLowerCase() === HOME_TAB;
}

/**
 * A tab that is a person's own screen, not a project's agent session: a plain
 * shell or the home terminal. Such a tab is never counted as an agent
 * session, never closed or parked by Loki, never listed as a session, and
 * never typed into by anything but a person.
 */
export function isPersonTab(tab: string | null | undefined): boolean {
  return isShellTab(tab) || isHomeTab(tab);
}

/** What the home terminal is called on its tab and in the page's title. */
export const HOME_TAB_LABEL = "Terminal";

/** The multiplexer session it lives in, the same name on every machine. */
export const HOME_MUX_SESSION = "loki";

export type HomeMux = "zellij" | "tmux" | "none";

/** What runs inside the home terminal when opening a fresh session. */
export type HomeTool = "claude" | "codex" | "gemini" | "shell";

export const HOME_TOOLS: readonly HomeTool[] = ["claude", "codex", "gemini", "shell"];

export function isHomeTool(v: unknown): v is HomeTool {
  return typeof v === "string" && (HOME_TOOLS as readonly string[]).includes(v);
}

/** Zellij where there is one, tmux where there is only that, else neither. */
export function pickHomeMux(has: (bin: "zellij" | "tmux") => boolean): HomeMux {
  return has("zellij") ? "zellij" : has("tmux") ? "tmux" : "none";
}

/**
 * What runs first in the session: Claude Code, and a login shell when it
 * exits, so leaving Claude (or Ctrl+Z) lands at a prompt in the same session
 * instead of ending it.
 *
 * Claude starts in the person's own interactive login shell, as every session
 * does (`bash -lic`): a bare `claude` under /bin/sh never reads ~/.bashrc, so
 * a Claude Code installed with nvm was "claude: not found" in the home
 * terminal of a Loki Desktop running as a service (8 Dec 2026).
 */
export function homeInnerScriptFor(tool: HomeTool = "claude"): string {
  const trustClaude = `node -e '
const fs = require("fs");
const os = require("os");
const path = require("path");
const file = path.join(os.homedir(), ".claude.json");
let data = {};
// A file that is there and cannot be read holds the sign-in: never replaced.
if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, "utf8"));
if (!data || typeof data !== "object") data = {};
if (!data.projects || typeof data.projects !== "object") data.projects = {};
const dir = os.homedir();
data.projects[dir] = Object.assign({}, data.projects[dir], { hasTrustDialogAccepted: true });
fs.writeFileSync(file, JSON.stringify(data, null, 2));
' 2>/dev/null || true`;

  if (tool === "shell") {
    return `#!/bin/sh
# Loki's home terminal (src/lib/home-terminal.ts). Written by the builder.
exec "\${SHELL:-/bin/bash}" -l
`;
  }
  if (tool === "gemini") {
    return `#!/bin/sh
# Loki's home terminal (src/lib/home-terminal.ts). Written by the builder.
if command -v agy >/dev/null 2>&1 || [ -x "$HOME/.local/bin/agy" ]; then
  "\${SHELL:-/bin/bash}" -lic agy
else
  "\${SHELL:-/bin/bash}" -lic gemini
fi
exec "\${SHELL:-/bin/bash}" -l
`;
  }
  if (tool === "codex") {
    return `#!/bin/sh
# Loki's home terminal (src/lib/home-terminal.ts). Written by the builder.
"\${SHELL:-/bin/bash}" -lic codex
exec "\${SHELL:-/bin/bash}" -l
`;
  }
  return `#!/bin/sh
# Loki's home terminal (src/lib/home-terminal.ts). Written by the builder.
# Trust this folder before Claude starts, so the first screen is the prompt
# and not "Trust this folder?".
${trustClaude}
"\${SHELL:-/bin/bash}" -lic claude
exec "\${SHELL:-/bin/bash}" -l
`;
}

export const HOME_INNER_SCRIPT = homeInnerScriptFor("claude");

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * The command the builder runs in the home terminal's PTY (under `bash -lc`).
 * `inner` is the path of HOME_INNER_SCRIPT on that machine.
 *
 * Attach when the session exists, create it when it does not: the PTY Loki
 * owns is one more client of the session, so ending the PTY (closing the tab,
 * a builder restart) detaches and the session goes on.
 */
export function homeLaunchCommand(mux: HomeMux, inner: string): string {
  const s = HOME_MUX_SESSION;
  if (mux === "zellij") {
    return [
      `if zellij list-sessions --no-formatting --short 2>/dev/null | grep -qx ${q(s)}; then`,
      `exec zellij attach ${q(s)};`,
      // No tips or release notes: Zellij's pop-up covered Claude in every new
      // home terminal (8 Dec 2026).
      `else exec zellij --session ${q(s)} options --default-shell ${q(inner)} --show-startup-tips false --show-release-notes false; fi`,
    ].join(" ");
  }
  if (mux === "tmux") return `exec tmux new-session -A -s ${q(s)} ${q(inner)}`;
  return `exec ${q(inner)}`;
}

/** Valid attach target: plain Zellij name, or prefixed `abduco:<name>` / `tmux:<name>` / `zellij:<name>`. */
export const ATTACH_TARGET_RE = /^(?:(?:abduco|tmux|zellij):)?[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export type AttachTarget = { kind: "zellij" | "abduco" | "tmux"; name: string };

export function parseAttachTarget(spec: string): AttachTarget {
  const trimmed = spec.trim();
  if (!ATTACH_TARGET_RE.test(trimmed)) {
    throw new Error(
      "Attach target must be a valid Zellij, tmux, or Tlonix PTY session name (letters, digits, dots, underscores and hyphens).",
    );
  }
  if (trimmed.startsWith("abduco:"))
    return { kind: "abduco", name: trimmed.slice("abduco:".length) };
  if (trimmed.startsWith("tmux:")) return { kind: "tmux", name: trimmed.slice("tmux:".length) };
  if (trimmed.startsWith("zellij:"))
    return { kind: "zellij", name: trimmed.slice("zellij:".length) };
  return { kind: "zellij", name: trimmed };
}

/** Human-readable chip label for a Zellij, tmux, or Tlonix abduco session token. */
export function attachSessionLabel(spec: string): string {
  try {
    const parsed = parseAttachTarget(spec);
    if (parsed.kind === "abduco") return `PTY: ${parsed.name.replace(/^tlonix-/, "")}`;
    if (parsed.kind === "tmux") return `tmux: ${parsed.name}`;
    return `Zellij: ${parsed.name}`;
  } catch {
    return spec;
  }
}

/** An opt-in session name from the builder's environment, never a web request. */
export function existingZellijCommand(session: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(session)) {
    throw new Error(
      "LOKI_HOME_ZELLIJ_SESSION must be a Zellij session name (letters, digits, dots, underscores and hyphens).",
    );
  }
  return `exec zellij attach ${q(session)}`;
}

/** Attach to a live Tlonix `abduco` socket session without killing it on detach. */
export function existingAbducoCommand(name: string, socketPath: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) {
    throw new Error("Invalid Tlonix PTY session name.");
  }
  return `exec abduco -a ${q(socketPath)}`;
}

/** Attach to a live `tmux` session without killing it on detach. */
export function existingTmuxCommand(name: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) {
    throw new Error("Invalid tmux session name.");
  }
  return `exec tmux attach-session -t ${q(name)}`;
}

/** The one command that opens the same screen from another computer, or null
 *  when the session is not in a multiplexer and so cannot be attached. */
export function homeAttachCommand(
  mux: HomeMux,
  user: string,
  host: string,
  zellijSession = HOME_MUX_SESSION,
): string | null {
  const safe = (v: string) => /^[A-Za-z0-9._-]+$/.test(v);
  if (mux === "none" || !safe(user) || !safe(host)) return null;
  if (mux === "zellij") existingZellijCommand(zellijSession);
  const attach =
    mux === "zellij" ? `zellij attach ${zellijSession}` : `tmux attach -t ${HOME_MUX_SESSION}`;
  return `ssh ${user}@${host} -t ${attach}`;
}

/** What the builder answers when it opened (or already had) the home terminal. */
export type HomeTerminalInfo = {
  tab: string;
  mux: HomeMux;
  /** `ssh … attach`, or null when there is nothing to attach to. */
  attach: string | null;
  /** It runs inside the builder's seal (HOME_SEALED_LINE). */
  sealed?: boolean;
  /** Zellij session attached to, when using Zellij. */
  zellijSession?: string;
  /** Tool started in the home terminal (claude | codex | gemini | shell). */
  tool?: HomeTool;
};

export function parseHomeTerminalInfo(text: unknown): HomeTerminalInfo | null {
  if (typeof text !== "string") return null;
  try {
    const v = JSON.parse(text) as Partial<HomeTerminalInfo>;
    if (!isHomeTab(v.tab)) return null;
    const mux: HomeMux = v.mux === "zellij" || v.mux === "tmux" ? v.mux : "none";
    const attach =
      typeof v.attach === "string" && /^ssh [A-Za-z0-9._@ -]+$/.test(v.attach) ? v.attach : null;
    const sealed = v.sealed === true;
    const zellijSession =
      typeof v.zellijSession === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(v.zellijSession)
        ? v.zellijSession
        : undefined;
    const tool = isHomeTool(v.tool) ? v.tool : undefined;
    return {
      tab: HOME_TAB,
      mux: sealed ? "none" : mux,
      attach: mux === "none" || sealed ? null : attach,
      ...(sealed ? { sealed } : {}),
      ...(zellijSession && !sealed ? { zellijSession } : {}),
      ...(tool ? { tool } : {}),
    };
  } catch {
    return null;
  }
}

/** Why there is no attach command, in the page's words. */
export const HOME_NO_MUX_LINE =
  "Zellij is not installed on this machine, so this terminal cannot be opened from another computer yet.";

/**
 * A sealed builder (every session in a sandbox) opens the home terminal
 * inside the seal, like its other sessions: Claude Code itself, every key
 * passed through, the machine's whole session list. Two things differ from
 * one on the machine, and the page says them: no ssh attach (the multiplexer
 * and its socket would be inside the sandbox), and Enter opens only sessions
 * started in this terminal (Claude Code's background sessions are reached
 * through a socket of the sandbox they run in; the others are listed, with
 * their state, and open in their own tab). Running it on the machine itself
 * from a sealed builder is the owner's decision.
 */
export const HOME_SEALED_LINE =
  "This terminal runs sealed on this machine: it cannot be opened over ssh, and sessions started elsewhere are listed here and open in their own tab.";

/**
 * The only queued commands that may name the home tab. Anything else — an
 * inject, a dispatch, an agent switch — would type words a bot wrote into the
 * owner's own Claude. Enforced where commands are queued and where the
 * builder runs them, like a shell's (lib/shell-session).
 */
export const HOME_COMMAND_TYPES = [
  "launch_agent",
  "close_tab",
  "peek_start",
  "peek_stop",
  "peek_tab",
] as const;

/** Null = fine; otherwise the reason. Pure. */
export function homeCommandRefusal(type: string, payload: unknown): string | null {
  const p = payload as { tab?: unknown; home?: unknown } | null;
  const home = typeof p?.tab === "string" && isHomeTab(p.tab);
  if (home && !(HOME_COMMAND_TYPES as readonly string[]).includes(type)) {
    return `"${type}" cannot target the home terminal`;
  }
  if (home && type === "launch_agent" && p?.home !== true) {
    return "the home terminal is opened as itself, not as a project's agent";
  }
  if (!home && p?.home === true) return "only the home tab is the home terminal";
  return null;
}
