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
 * gVisor stub processes (`exe`) map the sandbox. They are left out of a PSS
 * or RSS sum: the sandbox and its memory file already hold that memory, and
 * counting the stubs again is the overcount of 21 Dec.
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

export function parseStatusRssBytes(text: string): number | null {
  const m = text.match(/^VmRSS:\s+(\d+)\s*kB/m);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n * 1024 : null;
}

const base = (p: string | undefined) => (p ?? "").split("/").pop() ?? "";

/** A gVisor stub: the host process that stands in for one guest task. */
export function isGvisorStub(args: readonly string[]): boolean {
  return base(args[0]) === "exe";
}

export function boxUsesGvisor(
  pids: readonly number[],
  argsOf: (pid: number) => readonly string[],
): boolean {
  return pids.some((pid) => argsOf(pid).some((a) => a.includes("runsc")));
}

/**
 * Processes whose PSS or RSS may be summed. Under gVisor the stubs are left
 * out; under runc every process of the box is a real holder of its own pages.
 */
export function pidsForProcessMemory(
  pids: readonly number[],
  argsOf: (pid: number) => readonly string[],
): number[] {
  if (!boxUsesGvisor(pids, argsOf)) return [...pids];
  return pids.filter((pid) => !isGvisorStub(argsOf(pid)));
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
