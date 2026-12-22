/**
 * How much memory one box holds, without double-counting shared pages.
 *
 * On 21 Dec 2026 Loki Cloud stopped a Cursor session four times with
 * "over-memory (13.9 GB held, one box may hold 7.0 GB)" while `free -m` still
 * showed about 6.4 GB available on the whole 15.6 GB machine. One box cannot
 * hold 13.9 GB of a machine that still has 6.4 GB free. The 19:24 stop killed
 * 167 processes: adding each process's memory counts libc, the node binary
 * and gVisor's sandbox mappings once per process. The reader summed PSS of
 * every pid in the box, including those stubs.
 *
 * A measurement of the same mistake on a smaller scale: 41 processes mapping
 * one 32 MB file summed to 1631 MB of RSS and 63 MB of PSS.
 *
 * The order of sources, most accurate first:
 *   1. the container's own cgroup: memory.current minus inactive_file
 *      (reclaimable page cache is not memory the box is holding);
 *   2. PSS from smaps_rollup, which splits shared pages among the mappers;
 *   3. RSS, last, and only when neither of the above can be read.
 *
 * gVisor boxes are read differently (22 Dec 2026). They start with runsc's
 * `ignore-cgroups`, so they have no cgroup of their own, and each keeps 44 to
 * 76 `[gvisor_sentry]` processes that all map one shared memory file
 * (`/memfd:runsc-memory`). The rule above still summed those: it looked for
 * stubs named `exe` only, reported "30.3 GB held" on a 15 GB machine whose
 * whole builder held about 0.9 GB, and a working session was stopped. A gVisor
 * box holds its memory file, counted once, plus what its few real helpers
 * hold outside that file (`measureBoxMemory`).
 *
 * No reading is acted on when it is larger than what contains it
 * (`boxMemoryBound`): a box cannot hold more than the machine has, nor, when
 * it shares the builder's cgroup, more than that cgroup is charged.
 *
 * Pure: parsers and the choice of source. desktop/src/main/box-watch.ts
 * reads /proc and the cgroup.
 */

export type BoxMemorySource = "cgroup" | "pss" | "rss" | "memory-file";

export type BoxMemoryReading = {
  bytes: number;
  source: BoxMemorySource;
};

/** Working set of a cgroup: current usage without reclaimable file cache. */
export function cgroupWorkingSetBytes(
  memoryCurrent: number,
  inactiveFile: number | null,
): number | null {
  if (!Number.isFinite(memoryCurrent) || memoryCurrent < 0) return null;
  const cache =
    inactiveFile !== null && Number.isFinite(inactiveFile) ? Math.max(0, inactiveFile) : 0;
  return Math.max(0, memoryCurrent - cache);
}

export function parseMemoryStatInactiveFile(stat: string): number | null {
  const m = stat.match(/^inactive_file (\d+)/m);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

export function parseSmapsPssBytes(text: string): number | null {
  const m = text.match(/^Pss:\s+(\d+)\s*kB/m);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n * 1024 : null;
}

/**
 * A process's share of memory that is not shared memory. gVisor's memory file
 * is a memfd, which the kernel counts as shmem, and the sandbox maps it; the
 * file is counted whole on its own, so its mapped share must not be added
 * again. A kernel that does not split PSS gives the plain figure.
 */
export function parseSmapsPssOutsideShmemBytes(text: string): number | null {
  const pss = parseSmapsPssBytes(text);
  if (pss === null) return null;
  const m = text.match(/^Pss_Shmem:\s+(\d+)\s*kB/m);
  return Math.max(0, pss - (m ? Number(m[1]) * 1024 : 0));
}

export function parseStatusRssBytes(text: string): number | null {
  const m = text.match(/^VmRSS:\s+(\d+)\s*kB/m);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n * 1024 : null;
}

const base = (p: string | undefined) => (p ?? "").split("/").pop() ?? "";

/**
 * A gVisor stub: the host process that stands in for one guest task. `ps`
 * shows it as `[gvisor_sentry]` (older releases: `exe`). It unmaps its own
 * arguments, so its command line usually reads as empty: the brackets are how
 * `ps` prints a process without one.
 */
export function isGvisorStub(args: readonly string[]): boolean {
  const name = base(args[0]).replace(/^\[|\]$/g, "");
  return name === "" || name === "exe" || name === "gvisor_sentry";
}

/** The few real processes of a gVisor box, which hold memory of their own. */
export function isGvisorHelper(args: readonly string[]): boolean {
  if (isGvisorStub(args)) return false;
  const name = base(args[0]);
  return name.startsWith("runsc") || name === "conmon" || name === "slirp4netns";
}

export function boxUsesGvisor(
  pids: readonly number[],
  argsOf: (pid: number) => readonly string[],
): boolean {
  return pids.some((pid) => argsOf(pid).some((a) => a.includes("runsc")));
}

/**
 * Processes whose PSS or RSS may be summed. Under gVisor only its helpers
 * (the sandbox, the gofer, the monitor and the network process); under runc
 * every process of the box is a real holder of its own pages.
 */
export function pidsForProcessMemory(
  pids: readonly number[],
  argsOf: (pid: number) => readonly string[],
): number[] {
  if (!boxUsesGvisor(pids, argsOf)) return [...pids];
  return pids.filter((pid) => isGvisorHelper(argsOf(pid)));
}

/**
 * The cgroup is the box's own only when it is not the runner's. With
 * `--cgroups=disabled` or runsc `ignore-cgroups`, every box shares the unit,
 * and that reading would be the whole builder.
 */
export function cgroupIsTheBox(boxCgroup: string | null, runnerCgroup: string | null): boolean {
  if (!boxCgroup || boxCgroup === "/") return false;
  if (!runnerCgroup) return true;
  if (boxCgroup === runnerCgroup) return false;
  // An ancestor of the runner is the shared unit, not this box.
  if (runnerCgroup.startsWith(`${boxCgroup}/`)) return false;
  return true;
}

/**
 * Pick the most accurate reading that was actually measured. `memoryFile` is
 * gVisor's in-memory guest RAM; it is used with PSS or RSS when it is larger,
 * because not every guest page is mapped by a host process at that moment
 * (the 7.5 GB of 10 Dec).
 */
export function chooseBoxMemory(input: {
  cgroupBytes: number | null;
  pssBytes: number | null;
  rssBytes: number | null;
  memoryFileBytes: number;
}): BoxMemoryReading | null {
  if (input.cgroupBytes !== null) return { bytes: input.cgroupBytes, source: "cgroup" };
  const file = input.memoryFileBytes > 0 ? input.memoryFileBytes : 0;
  if (input.pssBytes !== null) {
    if (file > input.pssBytes) return { bytes: file, source: "memory-file" };
    return { bytes: input.pssBytes, source: "pss" };
  }
  if (input.rssBytes !== null) {
    if (file > input.rssBytes) return { bytes: file, source: "memory-file" };
    return { bytes: input.rssBytes, source: "rss" };
  }
  if (file > 0) return { bytes: file, source: "memory-file" };
  return null;
}

/**
 * What one box holds, from readers of single values (desktop/src/main/box-watch
 * reads /proc). A box with its own cgroup is read from it. A gVisor box without
 * one is its memory file plus its helpers' memory outside that file. Any other
 * box is the sum of its processes' shares.
 */
export function measureBoxMemory(input: {
  pids: readonly number[];
  argsOf: (pid: number) => readonly string[];
  /** The box's own cgroup; null when it has none. */
  cgroupBytes: number | null;
  /** The size of gVisor's memory file; 0 when there is none or it is unreadable. */
  memoryFileBytes: number;
  pssOf: (pid: number) => number | null;
  /** PSS without shared memory (`parseSmapsPssOutsideShmemBytes`). */
  pssOutsideShmemOf: (pid: number) => number | null;
  rssOf: (pid: number) => number | null;
}): BoxMemoryReading | null {
  const { pids, argsOf, cgroupBytes, memoryFileBytes } = input;
  if (cgroupBytes !== null) return { bytes: cgroupBytes, source: "cgroup" };
  const measured = pidsForProcessMemory(pids, argsOf);
  if (memoryFileBytes > 0 && boxUsesGvisor(pids, argsOf)) {
    const helpers = sumMeasured(measured.map(input.pssOutsideShmemOf)) ?? 0;
    return { bytes: memoryFileBytes + helpers, source: "memory-file" };
  }
  const pssBytes = sumMeasured(measured.map(input.pssOf));
  return chooseBoxMemory({
    cgroupBytes: null,
    pssBytes,
    rssBytes: pssBytes === null ? sumMeasured(measured.map(input.rssOf)) : null,
    memoryFileBytes,
  });
}

/**
 * The most a box can truthfully be said to hold. The machine's total bounds
 * every reading. The builder's own cgroup bounds a reading that was added up
 * from processes and files, because such a box has no cgroup of its own and
 * is charged to the builder's; a reading from the box's own cgroup is not.
 * Null when neither is known.
 */
export function boxMemoryBound(
  source: BoxMemorySource | null,
  limits: { builderBytes: number | null; machineTotalBytes: number | null },
): number | null {
  const bounds = [
    limits.machineTotalBytes,
    source === "cgroup" ? null : limits.builderBytes,
  ].filter((n): n is number => n !== null && n > 0);
  return bounds.length > 0 ? Math.min(...bounds) : null;
}

/** Sum of per-process readings, skipping those that could not be read. */
export function sumMeasured(values: readonly (number | null)[]): number | null {
  let sum = 0;
  let any = false;
  for (const v of values) {
    if (v === null) continue;
    sum += v;
    any = true;
  }
  return any ? sum : null;
}

/**
 * What summing RSS of the 21 Dec tree would report, from the stop line:
 * 13.9 GB across 167 processes. Used by the tests as the overcount fixture.
 */
export const INCIDENT_21_DEC_RSS_SUM_BYTES = Math.round(13.9 * 1024 ** 3);
export const INCIDENT_21_DEC_PROCESS_COUNT = 167;
export const INCIDENT_21_DEC_CAP_BYTES = Math.round(7.0 * 1024 ** 3);
export const INCIDENT_21_DEC_AVAILABLE_BYTES = Math.round(6.4 * 1024 ** 3);
export const INCIDENT_21_DEC_TOTAL_BYTES = Math.round(15.6 * 1024 ** 3);
