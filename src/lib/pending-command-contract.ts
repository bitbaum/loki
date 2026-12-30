export const PENDING_COMMAND_TYPES = [
  "inject",
  // Atomic "make it happen" command: ensure the project's agent terminal
  // (owned PTY) exists, launch the agent there if one isn't already running, then inject the
  // prompt — verified, in one runner-side step. This is the reliable product
  // loop (explicit user dispatch); `inject` alone assumes an agent is already
  // up, which silently no-ops when it isn't.
  "dispatch",
  "close_tab",
  "launch_agent",
  "switch_agent",
  "auto_continue",
  "install_cli",
  "peek_tab",
  // Live terminal (docs/architecture/embedded-terminal.md): start/stop
  // streaming a tab's owned PTY output to the cloud.
  "peek_start",
  "peek_stop",
  "transcribe",
  "repair_helper",
  // A form Loki fills in the operator's own browser and hands back one click
  // short of done (config/browser-tasks.ts). Always channel "local".
  "browser_task",
  // A plain shell on a builder (lib/shell-session.ts): a bash login shell in a
  // PTY the builder owns, no project, no agent. Queued only by /api/shell/open.
  "open_shell",
  // The provider sign-in panel's Sign in button (lib/agents/provider-login-run.ts):
  // the runner spawns the CLI's own device/OAuth login and answers with only
  // the user code and approval link. Owner-only; queued by /api/control/providers/login.
  "provider_login",
  // Compute's "Check AI tools now": the runner re-probes every tool (version
  // identity, sign-in, subscription prompt) and pushes a fresh report.
  "provider_check",
  // Compute's cleanup (redesign PRD 7.4): make a plan of what may go, or do
  // the one plan a person confirmed. Carries a plan id, never a path.
  "machine_cleanup",
  // Compute's "Update": Loki Desktop installs its newest version there
  // (lib/machines/app-update). It names no file and no address.
  "app_update",
  // A site review's browser worker, started by the runner as its own process
  // (R134 item 1a). Never tied to an AI session.
  "review_run",
  // The computer's own screen in Loki (lib/computer-screen): start/stop
  // capturing while someone watches, and press a tap or key. Always "local";
  // the runner refuses all three unless the person at the computer allowed it.
  "screen_start",
  "screen_stop",
  "screen_input",
  // Live WebRTC view and control of one machine (lib/remote-session).
  "remote_start",
  "remote_stop",
  "remote_revoke",
  // Ask this computer to confirm an away setting. The web app alone cannot turn it on.
  "away_ask",
] as const;

export type PendingCommandType = (typeof PENDING_COMMAND_TYPES)[number];

export const FLEET_RUNNER_COMMAND_TYPES = [
  "inject",
  "dispatch",
  "close_tab",
  "launch_agent",
  "switch_agent",
  "auto_continue",
  "install_cli",
  "peek_tab",
  "peek_start",
  "peek_stop",
  "browser_task",
  "open_shell",
  "provider_login",
  // Compute's "Check AI tools now": the runner re-probes every tool (version
  // identity, sign-in, subscription prompt) and pushes a fresh report.
  "provider_check",
  "machine_cleanup",
  "app_update",
  "review_run",
  "screen_start",
  "screen_stop",
  "screen_input",
  "remote_start",
  "remote_stop",
  "remote_revoke",
  "away_ask",
] as const satisfies readonly PendingCommandType[];

export type FleetRunnerCommandType = (typeof FLEET_RUNNER_COMMAND_TYPES)[number];

export const FLEET_RUNNER_COMMAND_TYPES_PARAM = FLEET_RUNNER_COMMAND_TYPES.join(",");

export function isFleetRunnerCommandType(type: string): type is FleetRunnerCommandType {
  return (FLEET_RUNNER_COMMAND_TYPES as readonly string[]).includes(type);
}
