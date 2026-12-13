/**
 * The laptop's check queue on the Machines page (desktop/src/main/work-queue,
 * lib/machine-info): what runs, what waits in order, in a person's words, and
 * a job whose process is gone left out.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readWorkQueue } from "../../desktop/src/main/work-queue";
import { busyLine, sanitizeMachineInfo, workLabel } from "@/lib/machine-info";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "work-queue-"));
fs.writeFileSync(path.join(dir, ".run.100"), "record:kits@64ca92a93d41\n");
fs.writeFileSync(path.join(dir, "1796695063086608749.300"), "record:loki@f38e7eafaa7f");
fs.writeFileSync(path.join(dir, "1796694927266965278.200"), "record:solon@f6c25cc66123");
fs.writeFileSync(path.join(dir, "1796695762505042872.400"), "loki#1795@dd72247ad10e");
fs.writeFileSync(path.join(dir, "1796694000000000000.999"), "kits#35@110294b132cf"); // gone

const q = readWorkQueue(dir, (pid) => pid !== 999)!;
assert.equal(q.running?.label, "record:kits@64ca92a93d41");
assert.deepEqual(
  q.waiting.map((w) => w.label),
  ["record:solon@f6c25cc66123", "record:loki@f38e7eafaa7f", "loki#1795@dd72247ad10e"],
  "oldest first, the dead one left out",
);
assert.equal(readWorkQueue(path.join(dir, "missing")), undefined, "no queue, no field");
fs.rmSync(dir, { recursive: true });

assert.equal(workLabel("loki#1795@dd72247ad10e"), "Check before merging loki #1795");
assert.equal(workLabel("record:solon@f6c25cc66123"), "A session checking solon");
assert.equal(busyLine({ load1: 20.3, cpus: 4 }), "Overloaded · load 20 on 4 cores");
assert.equal(busyLine({ load1: 1, cpus: 8 }), "Quiet · load 1 on 8 cores");
assert.equal(busyLine({ load1: null, cpus: 4 }), null);

// Only well-formed labels reach the page.
const info = sanitizeMachineInfo({
  hostname: "g-latitudee7470",
  cpus: 4,
  memTotalMb: 32000,
  memAvailableMb: 16000,
  work: {
    running: { label: "loki#1791@3a89f30a752f", since: "2026-12-08T00:55:00Z" },
    waiting: [
      { label: "<script>@x", since: "2026-12-08T00:56:00Z" },
      { label: "kits#36@fb8286933694", since: "not a date" },
      { label: "record:aoz-begleitung@5718a8199968", since: "2026-12-08T00:57:00Z" },
    ],
  },
});
assert.equal(info?.work?.running?.label, "loki#1791@3a89f30a752f");
assert.deepEqual(
  info?.work?.waiting.map((w) => w.label),
  ["record:aoz-begleitung@5718a8199968"],
);

console.log(
  "✓ work-queue: running and waiting in order, dead jobs dropped, plain words, safe labels",
);
