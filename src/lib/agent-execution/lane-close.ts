/**
 * Close a lane's container and make sure it is gone (design §4, Tech Lead
 * 6 Dec 2026: stop with a timeout, then SIGKILL the sandbox, then
 * `runsc delete --force`, then `podman rm -f`).
 *
 * It replaces one `podman rm -f` with a 5 s timeout whose result was
 * swallowed. On 6 Dec a closed tab left its container running and Causius
 * needed a SIGKILL by hand; a sentry thrashing on swap may not answer
 * `runsc kill` at all, so the kill here goes to the processes themselves.
 *
 * The commands are passed in (`exec`), so the escalation is tested without
 * podman (scripts/test/lane-close.ts).
 */

export type LaneExec = (
  cmd: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ ok: boolean; stdout: string }>;

export type LaneCloseResult = {
  /** True only when podman no longer knows the container. */
  gone: boolean;
  /** What was done, in order, for the one log line. */
  steps: string[];
};

type Seen = { status: string; pid: number; conmonPid: number; id: string } | null;

async function inspect(exec: LaneExec, runtime: string, name: string): Promise<Seen> {
  const r = await exec(
    runtime,
    ["inspect", "--format", "{{.State.Status}} {{.State.Pid}} {{.State.ConmonPid}} {{.Id}}", name],
    8_000,
  );
  if (!r.ok) return null; // no such container
  const [status = "", pid = "0", conmon = "0", id = ""] = r.stdout.trim().split(/\s+/);
  return { status, pid: Number(pid) || 0, conmonPid: Number(conmon) || 0, id };
}

const alive = (s: Seen) => s !== null && s.status !== "exited" && s.status !== "stopped";

/**
 * Stop, kill, delete, remove: each step only when the one before did not
 * finish the job. `gone: false` is loud in the caller (the lane is stuck:
 * the census holds new starts and the reaper tries again), never swallowed.
 */
export async function closeLaneContainer(
  name: string,
  opts: {
    exec: LaneExec;
    runtime?: string;
    /** runsc's state root, when the lane runs under gVisor. */
    runscRoot?: string | null;
    sleep?: (ms: number) => Promise<void>;
    /** Waits between remove attempts (design: 1, 3, 9 s). */
    backoffMs?: number[];
  },
): Promise<LaneCloseResult> {
  const { exec } = opts;
  const runtime = opts.runtime ?? "podman";
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const steps: string[] = [];

  let seen = await inspect(exec, runtime, name);
  if (!seen) return { gone: true, steps: ["already gone"] };

  // 1. Ask it to stop, briefly.
  if (alive(seen)) {
    await exec(runtime, ["stop", "--time", "5", name], 8_000);
    steps.push("stop");
    seen = await inspect(exec, runtime, name);
    if (!seen) return { gone: true, steps };
  }

  // 2. Still there: SIGKILL the sandbox's own processes. It does not depend
  //    on runsc answering an RPC, which a sentry deep in swap may not.
  if (alive(seen)) {
    const pids = [seen.pid, seen.conmonPid].filter((p) => p > 1);
    if (pids.length > 0) {
      await exec("kill", ["-9", ...pids.map(String)], 5_000);
      steps.push(`kill -9 ${pids.join(" ")}`);
    }
  }

  // 3. Remove, retrying, and believe only podman's own answer. After the
  //    first failed remove, gVisor's own record goes first: podman cannot
  //    always clear it (21 Oct: "runsc delete failed" kept a name taken for
  //    two hours). Not before: a container that exited cleanly is podman's
  //    to tidy, and deleting runsc's state under it would get in the way.
  const id = seen.id;
  const backoff = opts.backoffMs ?? [1_000, 3_000, 9_000];
  for (let attempt = 0; attempt <= backoff.length; attempt++) {
    await exec(runtime, ["rm", "--force", "--time", "0", name], 15_000);
    steps.push(attempt === 0 ? "rm -f" : `rm -f (retry ${attempt})`);
    if (!(await inspect(exec, runtime, name))) return { gone: true, steps };
    if (attempt === 0 && opts.runscRoot && id) {
      await exec("runsc", [`--root=${opts.runscRoot}`, "delete", "--force", id], 8_000);
      steps.push("runsc delete --force");
    }
    if (attempt < backoff.length) await sleep(backoff[attempt]!);
  }
  // Last resort: podman's storage still holds it.
  await exec(runtime, ["rm", "--force", "--storage", name], 15_000);
  steps.push("rm --storage");
  return { gone: !(await inspect(exec, runtime, name)), steps };
}
