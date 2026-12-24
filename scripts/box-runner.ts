/**
 * Headless Loki box-runner.
 *
 * Loki Desktop's core — poller (drains pending_commands), pusher
 * (runtime-state heartbeat), bridge subscriber (fast-path wake + presence), and
 * owned PTYs (LocalPtyExecutor) — running as a systemd service on the always-on
 * box, with NO Electron, window, or tray. This is the piece that deletes the
 * "laptop must be on" dependency: dispatches execute server-side in
 * Loki-owned PTYs, presence stays online via the bridge SSE connection,
 * and it survives web-app deploys because it is its own service.
 *
 * It reuses the EXACT desktop modules (desktop/src/main/{poller,pusher,...}) —
 * that core is already Electron-free (pusher's lone app.getVersion() was lifted
 * to LOKI_RUNNER_VERSION). Same control-plane contract as the desktop:
 * HTTP + a ck_ runner token, no direct DB. Run via tsx from
 * /opt/loki/runner. See docs/architecture/box-owned-pty-executor.md.
 */
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import {
  startPoller,
  stopPoller,
  onPollerStatus,
  formatTrayTooltip,
} from "../desktop/src/main/poller";
import { startHealCheck } from "../desktop/src/main/heal-check";
import { startPromptReporter } from "../desktop/src/main/prompt-reporter";
import { startGuestWork, stopGuestWork } from "../desktop/src/main/guest-work";
import { pushNow, startPusher, stopPusher } from "../desktop/src/main/pusher";
import { loadToken } from "../desktop/src/main/token-store";
import { APP_URL } from "@/config/brand";
import { startWatcher } from "../home/watcher";
import { homedir } from "os";
import {
  enableTabMemory,
  noteWorkingTabs,
  restoreTabs,
  tabsBeforeRestart,
  WORK_LOOK_MS,
} from "../desktop/src/main/tab-memory";
import {
  closeIdleSessions,
  isPtyBacked,
  isPtyBusy,
  launchAgentPty,
  listPtyTabs,
  noteSessionEnd,
  ptyDirForTab,
} from "../desktop/src/main/pty-runtime";
import { SNAPSHOT_URGENT_MS, snapshotWorktree } from "@/lib/session-snapshot";
import { startLaneReconcile } from "../desktop/src/main/lane-census";
import { startBoxWatch } from "../desktop/src/main/box-watch";
import { startCommandAllowances } from "../desktop/src/main/command-allowance";
import { startOomWatch } from "../desktop/src/main/oom-watch";
import { startToolUpdates } from "../desktop/src/main/tool-updates";
import { probeProviderInventory } from "@/lib/agents/provider-inventory";
import { goOnAfterRestart, startSessionHeal } from "../desktop/src/main/session-heal";
import { isPersonTab } from "@/lib/home-terminal";
import { openHomePty } from "../desktop/src/main/home-terminal";
import { newestLog } from "../desktop/src/main/transcript-streamer";
import {
  newestFolderSessionId,
  newestGeminiSessionId,
} from "../desktop/src/main/session-transcript-read";
import { isServerRunner } from "@/lib/machines/server-role";
import { installConsoleRedaction } from "@/lib/console-redact";
import { redactedErrorText } from "@/lib/secret-redact";

// Every line this process writes goes to journald: none may carry a secret,
// whatever formatted it (lib/console-redact, 2026-12-13).
installConsoleRedaction();

/**
 * Version comes from the deployed code itself (desktop/package.json — the
 * modules this runner actually executes), never from a hand-maintained env.
 * The systemd unit pinned LOKI_RUNNER_VERSION=box-0.8.9 and nobody
 * bumped it across three releases, so Settings showed a version the box was
 * not running. Env stays as fallback only for the odd manual invocation.
 */
function boxRunnerVersion(): string {
  // The one-file agent a server installs carries its version in the build
  // (scripts/build-agent-runner.mjs); there is no package.json beside it.
  const built = process.env.LOKI_RUNNER_BUILT_VERSION;
  if (built) return `box-${built}`;
  try {
    const pkgPath = join(dirname(fileURLToPath(import.meta.url)), "..", "desktop", "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
    if (pkg.version) return `box-${pkg.version}`;
  } catch {
    /* fall through to env */
  }
  return process.env.LOKI_RUNNER_VERSION ?? "box";
}

// LOKI_RUNNER_AS=desktop: the same core as a person's own computer (no "box-"
// version, presence "local"), so "This computer" can be walked for real
// without the Electron app — the local walk runs one of each.
// LOKI_RUNNER_AS=server: a server the person added (packages/agent). Their own
// machine too, but it takes only work addressed to it and never answers for
// "your computer" (lib/machines/server-role).
const AS_SERVER = isServerRunner();
const AS_DESKTOP = process.env.LOKI_RUNNER_AS === "desktop" || AS_SERVER;
const VERSION = AS_DESKTOP ? boxRunnerVersion().replace(/^box-/, "") : boxRunnerVersion();
// The pusher reports whatever this env holds (lazily) — publish the derived
// version so the heartbeat and Settings agree with the log line below.
process.env.LOKI_RUNNER_VERSION = VERSION;
// Bridge presence must register as cloud. The systemd unit sets this too, but
// deploy syncs code without rewriting the unit — if the env is missing, a
// default of "local" in bridge-subscriber made /terminal say the cloud builder
// was offline while this process was the one shipping the work.
if (!process.env.LOKI_RUNNER_PRESENCE_CHANNEL?.trim()) {
  process.env.LOKI_RUNNER_PRESENCE_CHANNEL = AS_DESKTOP ? "local" : "cloud";
}
const WEB = (process.env.LOKI_WEB_URL || "").trim() || APP_URL;

function log(msg: string): void {
  // journald captures stdout; keep a stable prefix for `journalctl -u`.
  console.log(`[box-runner] ${msg}`);
}

function main(): void {
  const token = loadToken();
  if (!token) {
    console.error(
      "[box-runner] no runner token at ~/.config/loki/fleet-runner-token — cannot authenticate. Exiting.",
    );
    process.exit(1);
  }
  log(`v${VERSION} → ${WEB} (token ${token.slice(0, 9)}…)`);

  // The desktop refreshes a tray tooltip from every poller status event
  // (~every 2s). Headless, that verbatim stream wrote "connected · last poll
  // 0s ago" to journald 40k times a day. Log only when the STATE changes
  // (ignoring the volatile "last poll Ns ago" segment), plus a 15-minute
  // liveness heartbeat so a quiet journal still proves the runner is alive.
  let lastStatusLine = "";
  let lastHeartbeatMs = 0;
  onPollerStatus((s) => {
    const line = formatTrayTooltip(s);
    const stable = line.replace(/ · last poll \d+s ago/, "");
    const now = Date.now();
    if (stable !== lastStatusLine || now - lastHeartbeatMs > 15 * 60 * 1000) {
      lastStatusLine = stable;
      lastHeartbeatMs = now;
      log(line);
    }
  });

  // Unlike the desktop, the box has no static projects.conf: its projects are
  // cloned on demand. Watch every Loki-owned handoff and push immediately
  // so a completed run never waits for the five-minute liveness heartbeat.
  const watcher = startWatcher({
    acceptUnregistered: true,
    onIdle: () => {
      void pushNow();
    },
  });

  // Poller starts the bridge subscriber (presence + fast-path wake) itself; the
  // pusher publishes runtime state and the watcher pushes completion handoffs.
  startPoller();
  startPusher();
  startPromptReporter();
  // A server somebody added is theirs to share; Loki Cloud never is.
  if (AS_SERVER) startGuestWork();
  log("poller + pusher started; presence via bridge SSE");

  // Reopen the sessions that were open when this process last stopped — a
  // deploy's restart ends them, and Claude Code resumes each conversation.
  enableTabMemory(join(homedir(), ".loki", "open-tabs.json"));
  // Browser tests inside a session run one at a time, with a memory ceiling.
  // The one-file agent has no wrappers beside it.
  if (!AS_SERVER) {
    try {
      const bin = join(homedir(), ".loki", "bin");
      mkdirSync(bin, { recursive: true });
      const here = dirname(fileURLToPath(import.meta.url));
      for (const name of ["playwright", "chromium"] as const) {
        const dest = join(bin, name);
        copyFileSync(join(here, "loki-bin", name), dest);
        chmodSync(dest, 0o755);
      }
      chmodSync(join(here, "browser-step.sh"), 0o755);
    } catch (e) {
      log(`browser-step wrappers: ${redactedErrorText(e)}`);
    }
  }
  startOomWatch();
  // Read before anything reopens: a session that opens is written down anew.
  const { tabs: openBefore, seenAt } = tabsBeforeRestart();
  setInterval(() => noteWorkingTabs(isPtyBusy), WORK_LOOK_MS).unref();
  void restoreTabs({
    isLive: isPtyBacked,
    // Codex finds its own newest conversation in the folder (resumeLatest).
    launch: (tab, dir, agent, sessionId, started) =>
      agent === "shell"
        ? // Never reached: tab memory does not hand back a shell (restorableTabs).
          Promise.reject(new Error("a shell is not reopened after a restart"))
        : agent === "home"
          ? // The home terminal: attach to its session again (it outlived us).
            openHomePty(tab).then(() => undefined)
          : launchAgentPty(tab, dir, agent, started?.model, sessionId, agent === "codex", {
              name: started?.name,
              effort: started?.effort,
              permission: started?.permission,
            }),
    sessionFor: async (dir, agent) => {
      if (agent === "gemini") return newestGeminiSessionId(dir);
      if (agent === "cursor" || agent === "grok") return newestFolderSessionId(agent, dir);
      const log = await newestLog(dir);
      return log
        ? (log.file
            .split("/")
            .pop()
            ?.replace(/\.jsonl$/, "") ?? null)
        : null;
    },
    log,
  }).then(async (restored) => {
    if (restored.length === 0) return;
    void pushNow();
    const back = new Set(restored.map((t) => t.toLowerCase()));
    await goOnAfterRestart(
      openBefore.filter((t) => back.has(t.tab.toLowerCase())),
      seenAt,
    );
    void pushNow();
  });

  let shuttingDown = false;
  const shutdown = (sig: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`${sig} → draining`);
    // A restart ends every PTY in this process. Write that down before the
    // process is gone, so a session that does not come back still has a
    // reason. One that is reopened is live again and leaves Earlier.
    try {
      for (const tab of listPtyTabs()) {
        if (isPersonTab(tab)) {
          noteSessionEnd(tab, "runner-restart", true);
          continue;
        }
        // Copied before the process is gone, like every other stop (R67).
        const copied = snapshotWorktree(tab, ptyDirForTab(tab), SNAPSHOT_URGENT_MS);
        noteSessionEnd(tab, "runner-restart", true, {
          filesKept: copied.ok,
          ...(copied.ok ? { snapshotDir: copied.dir } : { snapshotFailed: copied.reason }),
        });
      }
    } catch {
      /* best-effort */
    }
    try {
      stopPoller();
    } catch {
      /* best-effort */
    }
    try {
      stopPusher();
    } catch {
      /* best-effort */
    }
    stopGuestWork();
    try {
      watcher.close();
    } catch {
      /* best-effort */
    }
    // Let in-flight stop work settle, then exit so systemd sees a clean stop.
    setTimeout(() => process.exit(0), 300);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  // Sessions nobody has touched for hours are closed, so their memory comes
  // back (lib/idle-sessions). Checked every ten minutes; the heartbeat that
  // follows tells the app the tab is gone.
  setInterval(
    () => {
      void closeIdleSessions().then((closed) => {
        if (closed.length > 0) void pushNow();
      });
    },
    10 * 60 * 1000,
  );

  // Containers against sessions, once a minute: log-only until
  // LOKI_LANE_REAPER=act (admission control, design §4).
  startLaneReconcile();

  // A box that has frozen or holds more memory than one box may: stopped,
  // its session ended, and the next heartbeat drops the tab (box-watch).
  // A session stopped by the watch, a crash or the memory limit comes back by itself.
  startSessionHeal(() => void pushNow());
  startHealCheck(() => void pushNow());
  startBoxWatch(() => void pushNow());
  // One command that takes too much memory is stopped inside its session,
  // before the limit takes the session (R137.6).
  startCommandAllowances(() => void pushNow());
  // The AI tools here stay current, and never change under a working session.
  startToolUpdates(
    () => probeProviderInventory("cloud"),
    () => void pushNow(),
  );

  // Nothing else holds the event loop open (poller/pusher run on timers), so
  // keep the process alive explicitly until a signal arrives.
  setInterval(() => {
    /* keep-alive */
  }, 1 << 30);
}

main();
