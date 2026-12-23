/** Compute > Health in plain words: only what a computer reported is said. */
import assert from "node:assert/strict";
import { healthLines } from "@/lib/machines/health-lines";
import type { MachineInfo } from "@/lib/machine-info";

const bare: MachineInfo = {
  hostname: "gitea",
  platform: "linux",
  cpus: 2,
  load1: null,
  memTotalMb: 3789,
  memAvailableMb: 2500,
  gpus: [],
};
assert.deepEqual(healthLines(bare), [
  { name: "Memory", text: "2.4 GB available of 3.7 GB.", look: false },
]);

const full = healthLines({
  ...bare,
  load1: 9,
  memAvailableMb: 500,
  swapTotalMb: 4096,
  swapFreeMb: 1024,
  diskTotalMb: 40 * 1024,
  diskFreeMb: 1024,
});
assert.deepEqual(
  full.map((l) => [l.name, l.look]),
  [
    ["Memory", true],
    ["Swap", false],
    ["Disk", true],
    ["Load", true],
  ],
);
assert.equal(full[1]!.text, "75% used, 3 GB of 4 GB.");
assert.equal(full[2]!.text, "1 GB free of 40 GB. Nearly full.");
console.log("machine-health-lines: ok");
