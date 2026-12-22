import { busyLine, type MachineInfo } from "@/lib/machine-info";
import { diskLevel } from "@/lib/machines/suggestions";

/** One reading of a computer, as a sentence; `look` marks the ones to act on. */
export type HealthLine = { name: string; text: string; look: boolean };

const gb = (mb: number) => {
  const n = mb / 1024;
  return `${n >= 10 || Number.isInteger(n) ? Math.round(n) : n.toFixed(1)} GB`;
};

/** Under this much memory a new session has to wait (box admission). */
const LITTLE_MEMORY_MB = 1024;

/**
 * A computer's own readings in plain words (redesign sheet u-machine-health).
 * A reading it did not send has no line: nothing here is guessed.
 */
export function healthLines(info: MachineInfo): HealthLine[] {
  const lines: HealthLine[] = [
    {
      name: "Memory",
      text: `${gb(info.memAvailableMb)} available of ${gb(info.memTotalMb)}.`,
      look: info.memAvailableMb < LITTLE_MEMORY_MB,
    },
  ];
  if (info.swapTotalMb && info.swapFreeMb !== undefined) {
    const used = info.swapTotalMb - info.swapFreeMb;
    lines.push({
      name: "Swap",
      text: `${Math.round((used / info.swapTotalMb) * 100)}% used, ${gb(used)} of ${gb(info.swapTotalMb)}.`,
      look: false,
    });
  }
  if (info.diskTotalMb && info.diskFreeMb !== undefined) {
    const { level } = diskLevel({
      diskTotalBytes: info.diskTotalMb * 1024 * 1024,
      diskFreeBytes: info.diskFreeMb * 1024 * 1024,
    });
    lines.push({
      name: "Disk",
      text: `${gb(info.diskFreeMb)} free of ${gb(info.diskTotalMb)}.${level === "bad" ? " Nearly full." : ""}`,
      look: level === "bad",
    });
  }
  const load = busyLine(info);
  if (load) lines.push({ name: "Load", text: `${load}.`, look: load.startsWith("Overloaded") });
  return lines;
}
