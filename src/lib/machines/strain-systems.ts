/**
 * Reads what macOS and Windows say about their memory into the shape of
 * lib/machines/strain. Pure: the commands run in desktop/src/main/machine-strain.
 */
import { programName, type ProgramUse, type StrainReading } from "./strain";

export type MemoryLook = Pick<
  StrainReading,
  "totalMb" | "availableMb" | "swapUsedMb" | "waiting" | "programs"
>;
const MB = 1024 * 1024;

/** An app's helpers belong to the app: ".../Google Chrome.app/.../Helper" is Google Chrome. */
function macName(file: string): string | null {
  const app = file.match(/\/([^/]+)\.app\//)?.[1];
  return programName(app ?? file.split("/").at(-1) ?? "", null);
}

/** From `vm_stat`, `sysctl -n vm.swapusage` and `ps -axo rss=,comm=`. */
export function macMemory(input: {
  totalMb: number;
  vmStat: string | null;
  swap: string | null;
  ps: string | null;
}): MemoryLook | null {
  const page = Number(input.vmStat?.match(/page size of (\d+) bytes/)?.[1]);
  const pages = (key: string) =>
    Number(input.vmStat?.match(new RegExp(`^Pages ${key}:\\s+(\\d+)`, "m"))?.[1] ?? NaN);
  const free = pages("free") + pages("inactive");
  const swap = input.swap?.match(/used = ([\d.]+)([KMG])/);
  if (!page || !Number.isFinite(free) || !swap) return null;
  const unit = { K: 1 / 1024, M: 1, G: 1024 }[swap[2] as "K" | "M" | "G"];
  return {
    totalMb: input.totalMb,
    availableMb: Math.min(input.totalMb, (free * page) / MB),
    swapUsedMb: Number(swap[1]) * unit,
    waiting: null,
    programs: (input.ps ?? "").split("\n").flatMap((line): ProgramUse[] => {
      const m = line.match(/^\s*(\d+)\s+(.+)$/);
      const name = m && macName(m[2]!.trim());
      return m && name ? [{ name, mb: Number(m[1]) / 1024 }] : [];
    }),
  };
}

/** Names and sizes only; the 20 largest are enough to name six. */
export const WINDOWS_MEMORY_QUERY = [
  "$ErrorActionPreference='SilentlyContinue'",
  "$o=Get-CimInstance Win32_OperatingSystem -Property TotalVisibleMemorySize,FreePhysicalMemory",
  "$s=(Get-CimInstance Win32_PageFileUsage -Property CurrentUsage|Measure-Object CurrentUsage -Sum).Sum",
  "$p=@(Get-Process|Group-Object ProcessName|%{[pscustomobject]@{name=$_.Name;bytes=($_.Group|Measure-Object PrivateMemorySize64 -Sum).Sum}}|Sort-Object bytes -Descending|Select-Object -First 20)",
  "@{totalKb=$o.TotalVisibleMemorySize;freeKb=$o.FreePhysicalMemory;swapMb=[int64]$s;programs=$p}|ConvertTo-Json -Compress -Depth 3",
].join(";");

export function windowsMemory(json: string | null): MemoryLook | null {
  let r: Record<string, unknown>;
  try {
    r = (JSON.parse(json ?? "null") ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
  const total = Number(r.totalKb);
  const free = Number(r.freeKb);
  if (!(total > 0) || !(free >= 0)) return null;
  return {
    totalMb: total / 1024,
    availableMb: Math.min(total, free) / 1024,
    swapUsedMb: Number(r.swapMb) || 0,
    waiting: null,
    programs: (Array.isArray(r.programs) ? r.programs : []).flatMap((entry): ProgramUse[] => {
      const p = (entry ?? {}) as Record<string, unknown>;
      const name = typeof p.name === "string" ? programName(p.name, null) : null;
      const bytes = Number(p.bytes);
      return name && bytes > 0 ? [{ name, mb: bytes / MB }] : [];
    }),
  };
}
