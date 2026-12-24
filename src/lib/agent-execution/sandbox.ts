/**
 * SandboxExecutor — Docker-backed implementation of the Executor interface.
 *
 * This is Stage 3 of the execution-substrate migration: the control plane still
 * talks to `Executor`, but the process is now born inside an isolated container
 * with explicit resource limits and workspace-root enforcement. It is not a
 * public-hosted-execution entitlement by itself; product gates still decide who
 * may use hosted execution. This class is the substrate those gates can safely
 * point at.
 */
// node-pty is loaded when a terminal is opened, not when this file is
// imported. Its native binary is built where `pnpm install` ran, and a lane's
// sandbox with an older glibc cannot load it — which used to fail every test
// that merely imported the runner's modules, though it opened no terminal.
import type { IPty } from "node-pty";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WorkspaceId, WorkspaceSpec } from "./types";
import { PtyExecutor, type PtyWorkspaceState } from "./pty-executor";
import { closeLaneContainer, type LaneExec } from "./lane-close";
import { laneNamesOnHost, lanesToReap, readHostProcesses, type LaneFacts } from "./lane-survivors";
import { prepareSessionTmp, sweepSessionTmp } from "./session-tmp";
import { redactedErrorText } from "@/lib/secret-redact";

export type SandboxNetwork = "none" | "bridge";
export type SandboxUser = "current" | "root";
export type SandboxMountMode = "rw" | "ro";
/**
 * Two ways to be born in a container:
 * - "docker": the original hosted-sandbox shape — the project bound at
 *   /workspace, HOME=/tmp, network off, the docker CLI (root's).
 * - "podman": a PRIVATE BUILDER's sealed build (docs/master-plan-2026-10.md
 *   4.2). Rootless, as the tenant's own user (`--userns=keep-id`), with the
 *   tenant's HOME bound at the same path so the agent CLI finds its sign-in,
 *   its trust and its transcripts exactly where the runner looks for them;
 *   the project is under that home. Network on (the agent needs its vendor
 *   and GitHub); gVisor's runsc as the OCI runtime when the box has it
 *   (`ociRuntime`), so a tricked agent meets a user-space kernel, not the
 *   host's. `--cgroups=disabled` keeps the processes in the unit's cgroup,
 *   where the deploy's drain counts them.
 */
export type SandboxRuntime = "docker" | "podman";

export interface SandboxExecutorConfig {
  runtime: SandboxRuntime;
  image: string;
  workspaceRoot: string;
  network: SandboxNetwork;
  cpus: string;
  memory: string;
  pidsLimit: string;
  user: SandboxUser;
  mountMode: SandboxMountMode;
  extraRunArgs: string[];
  /** podman only: the OCI runtime to ask for (runsc), or null for the default. */
  ociRuntime: string | null;
  /** podman only: the home bound into the container at the same path. */
  home: string;
}

/** Every lane container's name starts with this. */
const LANE_PREFIX = "fc-ws-";
/** How often lanes that outlived their session are looked for. */
const SURVIVOR_SWEEP_MS = 60_000;
/** `podman inspect` of one lane: what the sweep decides on. */
const SURVIVOR_LOOKUP =
  '{{.State.Status}}|{{.State.Pid}}|{{.Config.WorkingDir}}|{{index .Config.Labels "loki.tab"}}';

/** Runs a command and says how it ended; `code` is null when it was killed. */
type LaneRun = (
  cmd: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ ok: boolean; stdout: string; code: number | null }>;

async function laneRun(): Promise<LaneRun> {
  const { execFile } = await import("node:child_process");
  return (cmd, args, timeoutMs) =>
    new Promise((resolve) => {
      execFile(cmd, args, { timeout: timeoutMs }, (error, stdout) =>
        resolve({
          ok: !error,
          stdout: String(stdout ?? ""),
          code: !error ? 0 : typeof error.code === "number" ? error.code : null,
        }),
      );
    });
}

/** All this backend remembers beyond the shared PTY state. */
type SandboxMeta = { containerName: string };

function envValue(name: string, fallback: string): string {
  const value = process.env[name]?.trim();
  return value || fallback;
}

export function resolveSandboxConfig(): SandboxExecutorConfig {
  const runtime: SandboxRuntime =
    envValue("LOKI_SANDBOX_RUNTIME", "docker") === "podman" ? "podman" : "docker";
  return {
    runtime,
    image: envValue(
      "LOKI_SANDBOX_IMAGE",
      runtime === "podman" ? "loki-agent:latest" : "ubuntu:24.04",
    ),
    // A private builder's root is its home: the project and its worktrees
    // are both under it, and the home is what the container is given.
    workspaceRoot: path.resolve(
      envValue(
        "LOKI_SANDBOX_WORKSPACE_ROOT",
        runtime === "podman" ? os.homedir() : path.join(os.homedir(), "dev"),
      ),
    ),
    network:
      envValue("LOKI_SANDBOX_NETWORK", runtime === "podman" ? "bridge" : "none") === "bridge"
        ? "bridge"
        : "none",
    cpus: envValue("LOKI_SANDBOX_CPUS", "2"),
    memory: envValue("LOKI_SANDBOX_MEMORY", "4g"),
    pidsLimit: envValue("LOKI_SANDBOX_PIDS", "512"),
    user: envValue("LOKI_SANDBOX_USER", "current") === "root" ? "root" : "current",
    mountMode: envValue("LOKI_SANDBOX_MOUNT", "rw") === "ro" ? "ro" : "rw",
    extraRunArgs: (process.env.LOKI_SANDBOX_DOCKER_ARGS ?? "").split(/\s+/).filter(Boolean),
    ociRuntime: process.env.LOKI_SANDBOX_OCI_RUNTIME?.trim() || null,
    home: os.homedir(),
  };
}

export function sandboxContainerName(id: WorkspaceId): string {
  const hash = createHash("sha256").update(id).digest("hex").slice(0, 24);
  return `${LANE_PREFIX}${hash}`;
}

export function assertSandboxCwdAllowed(cwd: string, workspaceRoot: string): string {
  const resolved = path.resolve(cwd);
  const root = path.resolve(workspaceRoot);
  const rel = path.relative(root, resolved);
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) return resolved;
  throw new Error(`Sandbox cwd ${resolved} is outside LOKI_SANDBOX_WORKSPACE_ROOT (${root})`);
}

export function buildDockerRunArgs(
  spec: WorkspaceSpec,
  config: SandboxExecutorConfig,
  containerName = sandboxContainerName(spec.id),
  /** The session's kept /tmp (./session-tmp); null: the container's own. */
  tmpDir: string | null = null,
): string[] {
  const cwd = assertSandboxCwdAllowed(spec.cwd, config.workspaceRoot);
  if (config.runtime === "podman")
    return buildPodmanRunArgs(spec, config, containerName, cwd, tmpDir);
  const userArgs =
    config.user === "current"
      ? ["--user", `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`]
      : [];
  const envArgs = Object.entries(spec.env ?? {}).flatMap(([key, value]) => [
    "--env",
    `${key}=${value}`,
  ]);
  const mountSuffix = config.mountMode === "ro" ? ":ro" : ":rw";

  return [
    "run",
    "--rm",
    "-i",
    "--name",
    containerName,
    "--workdir",
    "/workspace",
    "--mount",
    `type=bind,src=${cwd},dst=/workspace${mountSuffix}`,
    "--network",
    config.network,
    "--cpus",
    config.cpus,
    "--memory",
    config.memory,
    "--pids-limit",
    config.pidsLimit,
    "--security-opt",
    "no-new-privileges",
    "--cap-drop",
    "ALL",
    "--env",
    "TERM=xterm-256color",
    "--env",
    "HOME=/tmp",
    ...userArgs,
    ...envArgs,
    ...config.extraRunArgs,
    config.image,
    spec.command,
    ...(spec.args ?? []),
  ];
}

/**
 * Agent sign-in that lives in the runner's environment (the unit's env file).
 * A sealed build sees none of the runner's env unless named here, so Gemini
 * inside runsc exited with "When using Gemini API, you must specify the
 * GEMINI_API_KEY environment variable" six seconds after launch and every
 * Antigravity run failed as "never accepted the prompt" (Substrata,
 * 2026-10-21). Passed as `--env NAME` (value inherited from podman's own
 * environment), so no key ever appears on a command line.
 */
export const AGENT_CREDENTIAL_ENV = [
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_MODEL",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "OPENAI_API_KEY",
  "CURSOR_API_KEY",
  "XAI_API_KEY",
  "GROK_API_KEY",
  "OPENROUTER_API_KEY",
] as const;

export function agentCredentialEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of AGENT_CREDENTIAL_ENV) {
    const value = env[name];
    if (value) out[name] = value;
  }
  return out;
}

/**
 * Git inside a sealed build. The container has its own /etc and no host
 * gitconfig, so the agent's `git commit` died with "unable to auto-detect
 * email address (ubuntu@bitbaum.(none))" and nothing could be pushed
 * (Substrata on Antigravity, 2026-10-21). Identity comes from the host's git
 * config when it has one; pushes to GitHub use the run's GH_TOKEN through an
 * env-only credential helper, so no token is written to disk or argv.
 */
export function sealedGitEnv(
  readHostConfig: (key: string) => string | null = hostGitConfig,
): Record<string, string> {
  const name = readHostConfig("user.name") || "Loki builder";
  const email = readHostConfig("user.email") || "loki-builder@users.noreply.github.com";
  return {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "credential.https://github.com.helper",
    GIT_CONFIG_VALUE_0:
      '!f() { test "$1" = get || exit 0; echo username=x-access-token; echo "password=${GH_TOKEN:-$GITHUB_TOKEN}"; }; f',
    GIT_CONFIG_KEY_1: "safe.directory",
    GIT_CONFIG_VALUE_1: "*",
  };
}

function hostGitConfig(key: string): string | null {
  try {
    return (
      execFileSync("git", ["config", "--get", key], { encoding: "utf8", timeout: 2000 }).trim() ||
      null
    );
  } catch {
    return null;
  }
}

/** A private builder's sealed build (see SandboxRuntime). */
function buildPodmanRunArgs(
  spec: WorkspaceSpec,
  config: SandboxExecutorConfig,
  containerName: string,
  cwd: string,
  tmpDir: string | null,
): string[] {
  const envArgs = Object.entries(spec.env ?? {}).flatMap(([key, value]) => [
    "--env",
    `${key}=${value}`,
  ]);
  const gitArgs = Object.entries(sealedGitEnv())
    .filter(([name]) => !(spec.env && name in spec.env))
    .flatMap(([name, value]) => ["--env", `${name}=${value}`]);
  const credentialArgs = Object.keys(agentCredentialEnv())
    .filter((name) => !(spec.env && name in spec.env))
    .flatMap((name) => ["--env", name]);
  return [
    "run",
    "--rm",
    // -t as well as -i: the runner drives an interactive TUI through node-pty.
    // With -i alone the agent's stdin is a pipe, so Gemini CLI skips its
    // composer and exits ("No input provided via stdin") — measured in the
    // sealed container 2026-10-21; with -it the same image answers a prompt.
    "-i",
    "-t",
    // The name is per tab, and a container that died without podman's own
    // cleanup (killed with its PTY, a stop from outside) keeps it: every later
    // launch on that tab then failed before the container existed — "image
    // pull", no "create", and gemini → grok → cursor all "never accepted"
    // (Substrata, 2026-10-21 22:22). --replace takes the name back.
    "--replace",
    "--name",
    containerName,
    // Which tab the container serves, for the lane census
    // (lib/agent-execution/lane-admission): the name is a hash and a random
    // suffix, so without this a running container could not be tied to a tab.
    "--label",
    `loki.tab=${spec.id}`,
    // Same hostname as the host: CLIs that seal their stored sign-in to the
    // machine (Gemini's file keychain) read it as corrupted under a random one.
    "--hostname",
    os.hostname(),
    // The tenant inside is the tenant outside: files it writes are its own.
    "--userns=keep-id",
    // Stay in the unit's cgroup (rootless, no delegation needed), so the
    // deploy's drain sees these processes and MemoryMax still bounds them.
    // gVisor refuses NoCgroups (measured on the box 2026-10-21: "runsc is not
    // compatible with NoCgroups"), so under runsc podman keeps its default and
    // runsc is told to leave cgroups alone; crun/runc stay in the unit's cgroup.
    ...(config.ociRuntime === "runsc"
      ? ["--runtime-flag", "ignore-cgroups"]
      : ["--cgroups=disabled"]),
    ...(config.ociRuntime ? ["--runtime", config.ociRuntime] : []),
    "--workdir",
    cwd,
    "--mount",
    `type=bind,src=${config.home},dst=${config.home}`,
    ...(tmpDir ? ["--mount", `type=bind,src=${tmpDir},dst=/tmp`] : []),
    // Rootless "bridge" goes through pasta, which could not open its netns
    // under the runner unit on the box (2026-10-21); slirp4netns works.
    "--network",
    config.network === "bridge" ? "slirp4netns" : config.network,
    "--pids-limit",
    config.pidsLimit,
    "--security-opt",
    "no-new-privileges",
    "--cap-drop",
    "ALL",
    "--env",
    "TERM=xterm-256color",
    "--env",
    `HOME=${config.home}`,
    "--env",
    `PATH=${config.home}/.loki/bin:${config.home}/.local/bin:${config.home}/.npm-global/bin:/usr/local/bin:/usr/bin:/bin`,
    ...gitArgs,
    ...credentialArgs,
    ...envArgs,
    ...config.extraRunArgs,
    config.image,
    spec.command,
    ...(spec.args ?? []),
  ];
}

export class SandboxExecutor extends PtyExecutor<SandboxMeta> {
  /** Containers this process started and has not seen gone, by name. */
  private readonly started = new Map<string, WorkspaceId>();
  private readonly closing = new Set<string>();
  private survivorsSeen = new Set<string>();
  private sweeping = false;

  constructor(private readonly config = resolveSandboxConfig()) {
    super();
    if (config.runtime === "podman") {
      setInterval(() => void this.reapSurvivors(), SURVIVOR_SWEEP_MS).unref?.();
    }
  }

  protected async launch(spec: WorkspaceSpec): Promise<{ pty: IPty; meta: SandboxMeta }> {
    if (!fs.existsSync(spec.cwd)) throw new Error(`Sandbox cwd does not exist: ${spec.cwd}`);

    // podman: a fresh name per launch. A sealed container killed with its PTY
    // can be left Exited and UNREMOVABLE (runsc delete fails on its gVisor
    // filestore), so a per-tab name stayed taken and every later launch on
    // that tab died with exit 125 before the agent existed (Substrata,
    // 2026-10-21: fc-ws-ede9… held "runner:substrata" for two hours; --replace
    // cannot take it back either). The tab hash stays the prefix, so drains
    // and cleanups still recognise it.
    const containerName =
      this.config.runtime === "podman"
        ? `${sandboxContainerName(spec.id)}-${randomBytes(3).toString("hex")}`
        : sandboxContainerName(spec.id);
    const args = buildDockerRunArgs(spec, this.config, containerName, this.tmpFor(spec.id));
    const { spawn } = await import("node-pty");
    const pty = spawn(this.config.runtime, args, {
      name: "xterm-color",
      cwd: this.config.workspaceRoot,
      cols: spec.cols ?? 120,
      rows: spec.rows ?? 32,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? os.homedir(),
        // podman reads XDG_RUNTIME_DIR for its rootless state; the sealed
        // drop-in sets it on the unit.
        ...(process.env.XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR } : {}),
        ...(this.config.runtime === "podman" ? agentCredentialEnv() : {}),
      },
    });

    this.started.set(containerName, spec.id);
    return { pty, meta: { containerName } };
  }

  /** The session's own /tmp, and the week-old ones of others cleared away. */
  private tmpFor(id: WorkspaceId): string | null {
    // An operator who mounts something at /tmp has decided already.
    if (this.config.runtime !== "podman" || this.config.extraRunArgs.some((a) => /\/tmp\b/.test(a)))
      return null;
    sweepSessionTmp([...this.started.keys(), ...laneNamesOnHost(readHostProcesses(), LANE_PREFIX)]);
    return prepareSessionTmp(sandboxContainerName(id));
  }

  /**
   * podman: stop, kill, delete and remove until podman itself says the
   * container is gone (lib/agent-execution/lane-close). The runner waits for
   * the usual case (a stop of a few seconds); a container that resists keeps
   * being escalated in the background and, if it survives, is logged loudly
   * as stuck. It was one `rm -f` with a 5 s timeout and the result thrown
   * away: on 6 Dec a closed tab left its container running.
   * docker: the old best-effort remove.
   */
  protected async afterTerminate(state: PtyWorkspaceState<SandboxMeta>): Promise<void> {
    const name = state.meta.containerName;
    try {
      if (this.config.runtime !== "podman") {
        await (
          await laneRun()
        )(this.config.runtime, ["rm", "-f", name], 5000);
        this.started.delete(name);
        return;
      }
      await Promise.race([this.close(name), new Promise((r) => setTimeout(r, 10_000))]);
    } catch (e) {
      console.error(`[lane-close] ${name}: ${redactedErrorText(e)}`);
    }
  }

  /** Close one lane and remember it until it is really gone. */
  private async close(name: string, why?: string): Promise<void> {
    if (this.closing.has(name)) return;
    this.closing.add(name);
    try {
      const exec: LaneExec = await laneRun();
      const runtimeDir = process.env.XDG_RUNTIME_DIR;
      const r = await closeLaneContainer(name, {
        exec,
        runscRoot:
          this.config.ociRuntime === "runsc" && runtimeDir ? path.join(runtimeDir, "runsc") : null,
      });
      if (r.gone) this.started.delete(name);
      const line = `${name}${why ? ` (${why})` : ""}: ${r.steps.join(" → ")}`;
      if (!r.gone) console.error(`[lane-close] STUCK ${line}; tried again in a minute`);
      else if (why || r.steps.length > 2) console.warn(`[lane-close] ${line}`);
    } finally {
      this.closing.delete(name);
    }
  }

  /**
   * Lanes that outlived their session: a close that did not finish, a client
   * that died with its container still up, or a box from before this process
   * started. Left alone they hold a working place with nobody in them
   * (runner:orangecat, 23 Dec 2026). The rules are in ./lane-survivors: two
   * passes in a row, and never a lane this process holds or one that merely
   * could not be looked at.
   */
  private async reapSurvivors(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const names = new Set([
        ...this.started.keys(),
        ...laneNamesOnHost(readHostProcesses(), LANE_PREFIX),
      ]);
      const run = await laneRun();
      const facts = await Promise.all([...names].map((name) => this.laneFacts(name, run)));
      const { reap, seen } = lanesToReap(facts, this.survivorsSeen);
      this.survivorsSeen = seen;
      for (const lane of reap) await this.close(lane.name, lane.why);
    } catch (e) {
      console.error(`[lane-close] sweep: ${redactedErrorText(e)}`);
    } finally {
      this.sweeping = false;
    }
  }

  private async laneFacts(name: string, run: LaneRun): Promise<LaneFacts> {
    const id = this.started.get(name);
    const session = id === undefined ? undefined : this.workspaces.get(id);
    const live = session?.meta.containerName === name && session.handle.status !== "exited";
    const facts: LaneFacts = {
      name,
      held: live || this.closing.has(name),
      ended: id !== undefined && !live,
      known: true,
      agentAlive: null,
      folderExists: null,
    };
    if (facts.held || facts.ended) return facts;
    const looked = await run(
      "podman",
      ["inspect", "--type", "container", "--format", SURVIVOR_LOOKUP, name],
      8_000,
    );
    if (!looked.ok) {
      // Exit 1 is "no such container"; a timeout or any other error says nothing.
      const exists = await run("podman", ["container", "exists", name], 8_000);
      return { ...facts, known: exists.code !== 1 };
    }
    const [status = "", pid = "", folder = "", tab = ""] = looked.stdout.trim().split("|");
    // Another program's sandbox on this account is not the runner's to judge.
    if (!tab.startsWith("runner:")) return facts;
    const starting = status === "created" || status === "configured" || status === "initialized";
    return {
      ...facts,
      agentAlive: starting ? null : Number(pid) > 0 && fs.existsSync(`/proc/${pid}`),
      folderExists: folder ? fs.existsSync(folder) : null,
    };
  }
}
