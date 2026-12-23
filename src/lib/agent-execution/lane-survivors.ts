/**
 * What is left of a lane after it was closed (R140.1).
 *
 * 23 Dec 2026, runner:orangecat: the sandbox ignored the kill, podman's
 * client and conmon stayed alive, and podman itself no longer knew the
 * container. The runner counts a box by its monitor process, so a lane with
 * no agent and no folder held one of two working places until someone looked.
 *
 * Two pure rules: which processes still belong to a container, and which
 * containers nobody works in any more. The executor (./sandbox) acts on them.
 */
import fs from "node:fs";

export type HostProcess = { pid: number; args: string[] };

const base = (arg: string | undefined) => (arg ?? "").split("/").pop() ?? "";

/** The programs a lane's container consists of on the host. Nothing else is
 *  ever killed for merely naming one (a log reader, an agent's grep). */
function isContainerProgram(args: readonly string[]): boolean {
  const program = base(args[0]);
  if (program === "podman") return args.includes("run");
  return program === "conmon" || program === "crun" || program.startsWith("runsc");
}

/** The container id a monitor was started for (`conmon -c <id> -n <name>`). */
function monitoredId(p: HostProcess, name: string): string | null {
  if (base(p.args[0]) !== "conmon" || !p.args.includes(name)) return null;
  const at = p.args.findIndex((a) => a === "-c" || a === "--cid");
  const id = at >= 0 ? p.args[at + 1] : undefined;
  return id && id.length >= 12 ? id : null;
}

/** Every process that is still this container, by its name or its id. */
export function containerProcesses(
  rows: readonly HostProcess[],
  container: { name: string; id?: string | null },
): number[] {
  const ids = new Set<string>();
  if (container.id && container.id.length >= 12) ids.add(container.id);
  for (const row of rows) {
    const id = monitoredId(row, container.name);
    if (id) ids.add(id);
  }
  return rows
    .filter(
      (row) =>
        row.pid > 1 &&
        isContainerProgram(row.args) &&
        (row.args.includes(container.name) ||
          row.args.some((arg) => [...ids].some((id) => arg.includes(id)))),
    )
    .map((row) => row.pid);
}

/** Every process the host shows with its arguments. Empty where there is no /proc. */
export function readHostProcesses(procRoot = "/proc"): HostProcess[] {
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(procRoot);
  } catch {
    return [];
  }
  const rows: HostProcess[] = [];
  for (const entry of entries) {
    if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
    try {
      const args = fs
        .readFileSync(`${procRoot}/${entry}/cmdline`, "utf8")
        .split("\0")
        .filter(Boolean);
      if (args.length > 0) rows.push({ pid: Number(entry), args });
    } catch {
      /* gone mid-scan */
    }
  }
  return rows;
}

/** The lane containers that have a monitor or client on the host now. */
export function laneNamesOnHost(rows: readonly HostProcess[], prefix: string): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    if (!isContainerProgram(row.args)) continue;
    for (const arg of row.args) if (arg.startsWith(prefix)) names.add(arg);
  }
  return [...names];
}

export type LaneFacts = {
  name: string;
  /** This process holds a live session in it. */
  held: boolean;
  /** This process closed it, or its session ended here. */
  ended: boolean;
  /** False only when podman answered that it knows no such container. */
  known: boolean;
  /** Its sandbox process runs. Null when nobody could say. */
  agentAlive: boolean | null;
  /** The folder it was started in is still on disk. Null when unknown. */
  folderExists: boolean | null;
};

/**
 * Why a lane may be removed, or null to leave it. A lane this process holds
 * is never touched. One it did not start (it survived a restart) goes only on
 * positive evidence that nobody works in it: podman does not know it, its
 * sandbox is gone, or its folder is. "Could not say" is not evidence.
 */
export function survivorReason(lane: LaneFacts): string | null {
  if (lane.held) return null;
  if (lane.ended) return "its session ended";
  if (!lane.known) return "podman no longer knows it";
  if (lane.agentAlive === false) return "no agent runs in it";
  if (lane.folderExists === false) return "its folder is gone";
  return null;
}

/**
 * The lanes to remove this pass: a reason that held on the pass before too,
 * so a container that is starting or being tidied up is never caught.
 */
export function lanesToReap(
  lanes: readonly LaneFacts[],
  seenBefore: ReadonlySet<string>,
): { reap: { name: string; why: string }[]; seen: Set<string> } {
  const seen = new Set<string>();
  const reap: { name: string; why: string }[] = [];
  for (const lane of lanes) {
    const why = survivorReason(lane);
    if (!why) continue;
    seen.add(lane.name);
    if (seenBefore.has(lane.name)) reap.push({ name: lane.name, why });
  }
  return { reap, seen };
}
