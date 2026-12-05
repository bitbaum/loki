/**
 * LocalPtyExecutor — the first real Executor: spawns each agent in a node-pty
 * PTY this process owns, on the local machine. Serves dev + single-box
 * self-host, and proves the whole interface end-to-end (PTY <-> browser xterm)
 * with ZERO zellij. The production SandboxExecutor implements the same interface
 * against Firecracker/gVisor/K8s/Fly/e2b without touching the control plane.
 *
 * Status is event-sourced from the owned process: output flowing => "running",
 * quiet for IDLE_MS => "idle", process exit => "exited". No /proc, no /tmp, no
 * screen-scraping — these are facts about a process we control.
 *
 * Everything that is not "how the process is born" lives in PtyExecutor, which
 * SandboxExecutor shares. All this class owns is the spawn.
 */
// node-pty is loaded when a terminal is opened, not when this file is
// imported. Its native binary is built where `pnpm install` ran, and a lane's
// sandbox with an older glibc cannot load it — which used to fail every test
// that merely imported the runner's modules, though it opened no terminal.
import type { IPty } from "node-pty";
import { agentEnvironment } from "./agent-env";
import { PtyExecutor } from "./pty-executor";
import type { WorkspaceSpec } from "./types";

export { MAX_BUFFERED_EVENTS } from "./pty-executor";

export class LocalPtyExecutor extends PtyExecutor {
  protected async launch(spec: WorkspaceSpec): Promise<{ pty: IPty; meta: undefined }> {
    const { spawn } = await import("node-pty");
    const pty = spawn(spec.command, spec.args ?? [], {
      name: "xterm-color",
      cwd: spec.cwd,
      cols: spec.cols ?? 120,
      rows: spec.rows ?? 32,
      // On the box an allowlist (agent-env.ts); elsewhere the inheritance a
      // laptop expects.
      env: agentEnvironment(process.env, spec.env, { plainShell: spec.plainShell }),
    });
    return { pty, meta: undefined };
  }
}
