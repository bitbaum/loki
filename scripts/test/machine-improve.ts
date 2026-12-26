/**
 * What is going on in a computer and the best way to improve it (R130). The
 * first case is the owner's Dell Latitude 5420, read from the real one on
 * 26 Dec 2026: two slots, one 16 GB module, the other empty, swap full.
 *
 * Run: npx tsx scripts/test/machine-improve.ts
 */
import assert from "node:assert/strict";
import { sanitizeMachineInfo } from "@/lib/machine-info";
import { evigRequest } from "@/lib/machines/evig-request";
import { improveComputer, needLine } from "@/lib/machines/improve";
import {
  parseMemorySlots,
  sanitizeSlots,
  slotsLine,
  type MemorySlot,
} from "@/lib/machines/memory-slots";
import { macProfile, windowsProfile, type MachineProfile } from "@/lib/machines/profile";
import { macMemory, windowsMemory } from "@/lib/machines/strain-systems";
import {
  addReading,
  demandMb,
  groupPrograms,
  programName,
  ranShort,
  sanitizeHours,
  sanitizeStrain,
  summarise,
  type Strain,
  type StrainHour,
  type StrainReading,
} from "@/lib/machines/strain";

const HOUR = 3_600_000;
const UDEV = `I:1
E:MEMORY_ARRAY_MAX_CAPACITY=274877906944
E:MEMORY_DEVICE_0_PRESENT=0
E:MEMORY_DEVICE_0_LOCATOR=DIMM B
E:MEMORY_DEVICE_1_SIZE=17179869184
E:MEMORY_DEVICE_1_FORM_FACTOR=SODIMM
E:MEMORY_DEVICE_1_TYPE=DDR4
E:MEMORY_DEVICE_1_SPEED_MTS=2667
E:MEMORY_DEVICE_1_SERIAL_NUMBER=SECRET1
E:MEMORY_ARRAY_NUM_DEVICES=2
`;

// ── The slots ────────────────────────────────────────────────────────────────
const slots = parseMemorySlots(UDEV)!;
assert.deepEqual(slots, [
  { sizeMb: 0 },
  { sizeMb: 16384, type: "DDR4", form: "SODIMM", speed: 2667 },
]);
assert.ok(!JSON.stringify(slots).includes("SECRET"), "no serial number");
assert.equal(slotsLine(slots), "16 GB DDR4, 1 slot empty");
assert.equal(parseMemorySlots(null), undefined, "not readable is not known");
assert.equal(parseMemorySlots(UDEV.replace("DEVICE_0_PRESENT", "X")), undefined, "half is a guess");
assert.equal(sanitizeSlots([{ sizeMb: 0 }]), undefined);
assert.equal(sanitizeSlots([{ sizeMb: "16" }]), undefined);

// ── What is measured ─────────────────────────────────────────────────────────
const reading = (over: Partial<StrainReading> = {}): StrainReading => ({
  at: 1000 * HOUR,
  totalMb: 15377,
  availableMb: 1912,
  swapUsedMb: 7688,
  waiting: 0.5,
  programs: [{ name: "Brave", mb: 4800 }],
  ...over,
});
assert.equal(Math.round(demandMb(reading())), 21153);
assert.equal(ranShort(reading()), true, "little left and half moved out");
assert.equal(ranShort(reading({ availableMb: 8000 })), false, "swap in use alone is healthy");
assert.equal(ranShort(reading({ availableMb: 8000, waiting: 12 })), true, "programs stood still");
assert.equal(
  ranShort(reading({ availableMb: 3500 })),
  true,
  "asked for a fifth more than there is",
);
assert.equal(ranShort(reading({ swapUsedMb: 0, availableMb: 500 })), true, "nothing left");

assert.equal(programName(".claude-wrapped", null), "Claude Code");
assert.equal(programName(".plasmashell-wr", null), "The desktop itself");
assert.equal(programName("next-server (v1", null), "Website previews (Next.js)");
assert.equal(programName("MainThread", "/nix/store/x-nodejs/bin/node"), "Node programs");
assert.equal(programName("htop", null), "htop");
assert.deepEqual(
  groupPrograms([
    { name: "a", mb: 90 },
    { name: "b", mb: 300 },
    { name: "a", mb: 400 },
    { name: "tiny", mb: 5 },
  ]),
  [
    { name: "a", mb: 490 },
    { name: "b", mb: 300 },
  ],
);

let kept: StrainHour[] = [];
for (let h = 0; h < 400; h++)
  for (const part of [0, 0.5])
    kept = addReading(
      kept,
      reading({ at: (1000 + h + part) * HOUR, ...(h % 2 ? {} : { availableMb: 9000 }) }),
    );
assert.equal(kept.length, 336, "two weeks, no more");
const strain = summarise(kept, [{ name: "Brave", mb: 4800 }])!;
assert.equal(strain.shortHours, 168);
assert.equal(strain.peakMb, 21153);
assert.deepEqual(sanitizeStrain(JSON.parse(JSON.stringify(strain))), strain);
assert.deepEqual(sanitizeHours(JSON.parse(JSON.stringify(kept))), kept);
assert.deepEqual(sanitizeHours("broken"), []);
assert.equal(sanitizeStrain({}), undefined);
const sent = sanitizeMachineInfo({
  hostname: "g",
  cpus: 8,
  memTotalMb: 15377,
  memAvailableMb: 1912,
  profile: { memorySlots: slots },
  strain,
})!;
assert.deepEqual(sent.strain, strain);
assert.deepEqual(sent.profile?.memorySlots, slots);

// ── The advice ───────────────────────────────────────────────────────────────
const laptop: MachineProfile = {
  form: "laptop",
  memoryMb: 15377,
  memorySlots: slots,
  battery: { health: 47 },
};
const advice = improveComputer(laptop, strain)!;
assert.equal(advice.headline, "Add memory. No need to replace it");
assert.deepEqual(advice.best, {
  title: "Add memory: 16 GB becomes 48 GB",
  buy: "One 32 GB module, DDR4-3200 SO-DIMM (260 pins)",
  gives: "It goes into the empty slot. What is in there now stays.",
});
assert.equal(advice.other?.title, "Fill every slot: 64 GB");
assert.equal(advice.other?.buy, "Two 32 GB modules, DDR4-3200 SO-DIMM (260 pins)");
assert.match(advice.free!, /^Today, for nothing: Brave holds 5 GB\./);
assert.match(advice.checks.find((c) => c.part === "Battery")!.says, /47%.*worth replacing/);

const calm: Strain = { ...strain, shortHours: 0, peakMb: 9000 };
assert.equal(improveComputer(laptop, calm)!.state, "enough");
assert.equal(improveComputer(laptop, calm)!.best, null, "nothing to buy");
assert.equal(improveComputer(laptop, { ...calm, hours: 3 })!.state, "watching");
assert.equal(improveComputer(laptop, undefined), null);

const with_ = (memorySlots: MemorySlot[] | undefined, peakMb = strain.peakMb) =>
  improveComputer({ ...laptop, memorySlots }, { ...strain, peakMb })!;
const module_ = (gb: number, form: MemorySlot["form"] = "SODIMM"): MemorySlot => ({
  sizeMb: gb * 1024,
  type: "DDR4",
  form,
});
const board = with_([module_(8, "soldered"), module_(8, "soldered")]);
assert.match(board.headline, /^Replace it/);
assert.equal(board.best?.title, "A computer with 64 GB of memory");
assert.match(with_([module_(32), module_(32)], 80_000).headline, /^Replace it/);
assert.equal(with_([module_(8), module_(8)]).best?.title, "Fill every slot: 64 GB");
const unknown = with_(undefined);
assert.equal(unknown.best, null, "never a guess");
assert.match(unknown.unknown!, /could not read/);
assert.equal(improveComputer({ ...laptop, form: "virtual" }, strain), null);

// ── The processor and the disk ───────────────────────────────────────────────
let worked: StrainHour[] = [];
for (let h = 0; h < 40; h++)
  worked = addReading(worked, reading({ at: (1000 + h) * HOUR, busy: h % 2 ? 97.4 : 20 }));
const busy = summarise(worked, [])!;
assert.equal(busy.cpuHours, 40);
assert.equal(busy.busyHours, 20);
assert.deepEqual(sanitizeStrain(JSON.parse(JSON.stringify(busy))), busy);
assert.deepEqual(sanitizeHours(JSON.parse(JSON.stringify(worked))), worked);
assert.equal(strain.cpuHours, 0, "hours kept before the processor was measured");
const part = (
  name: string,
  s: Strain,
  disk: { totalMb: number; freeMb: number } | null = null,
  p: MachineProfile = laptop,
) => improveComputer(p, s, disk)!.checks.find((c) => c.part === name);
assert.equal(part("Processor", strain), undefined, "not measured is not said");
assert.equal(part("Processor", busy)!.state, "bad");
assert.match(part("Processor", busy)!.says, /20 of 40 hours\. It cannot be changed in a laptop\./);
assert.equal(part("Processor", { ...busy, busyHours: 2 })!.state, "good");
assert.equal(part("Processor", { ...busy, cpuHours: 5, busyHours: 5 })!.state, "watching");
const nvme = { ...laptop, diskKind: "nvme" as const };
assert.equal(part("Disk", strain, { totalMb: 238_000, freeMb: 64_000 }, nvme)!.state, "good");
const full = part("Disk", strain, { totalMb: 238_000, freeMb: 6_000 }, nvme)!;
assert.match(full.says, /^6 GB of 232 GB free\. .*a 512 GB NVMe SSD/);
assert.equal(part("Disk", strain, null, { ...laptop, diskKind: "hdd" })!.state, "bad");

// ── One line for the card and the chat, and the request to Evig ──────────────
assert.match(needLine(advice)!, /^Add memory\. No need to replace it\. .*One 32 GB module/);
const healthy = { ...laptop, battery: { health: 90 } };
assert.equal(needLine(improveComputer(healthy, calm)), null);
const named: MachineProfile = { ...laptop, maker: "Dell", model: "Latitude 5420" };
const url = new URL(evigRequest(named, advice)!);
assert.equal(url.search, "", "nothing in the part of the address a browser sends");
assert.match(url.hash, /^#request-mine\?/);
const note = new URLSearchParams(url.hash.split("?")[1]).get("note")!;
assert.match(note, /Latitude 5420/);
assert.match(note, /What I need: Add memory: 16 GB becomes 48 GB\. One 32 GB module/);
assert.match(note, /Battery: It holds 47%/);
assert.ok(!note.includes("Brave"), "what runs on it is nobody else's business");
assert.match(evigRequest(named, board)!, /#request-used\?/, "cannot be upgraded: a used one");
assert.equal(evigRequest(healthy, improveComputer(healthy, calm)!), null, "nothing to ask for");

// ── macOS and Windows, from what their own commands print ────────────────────
const mac = macMemory({
  totalMb: 16384,
  vmStat: `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               12800.
Pages active:                            400000.
Pages inactive:                           64000.
`,
  swap: "total = 2048.00M  used = 1.50G  free = 512.00M  (encrypted)",
  ps: `  512000 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
  204800 /Applications/Google Chrome.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper
  307200 /opt/homebrew/bin/node
`,
})!;
assert.equal(mac.availableMb, 1200);
assert.equal(mac.swapUsedMb, 1536);
assert.deepEqual(groupPrograms(mac.programs), [
  { name: "Google Chrome", mb: 700 },
  { name: "Node programs", mb: 300 },
]);
assert.equal(macMemory({ totalMb: 16384, vmStat: null, swap: null, ps: null }), null);
const win = windowsMemory(
  JSON.stringify({
    totalKb: 16_000_000,
    freeKb: 2_000_000,
    swapMb: 900,
    programs: [{ name: "chrome", bytes: 3 * 1024 ** 3 }],
  }),
)!;
assert.deepEqual([win.totalMb, win.availableMb, win.swapUsedMb], [15625, 1953.125, 900]);
assert.deepEqual(win.programs, [{ name: "Chrome", mb: 3072 }]);
assert.equal(windowsMemory("not json"), null);

const apple = macProfile({
  sysctl: "Apple M2\n8\n17179869184",
  version: "15.1",
  kernel: "24",
  profiler: null,
});
assert.match(improveComputer(apple, strain)!.headline, /^Replace it/, "Apple's own chips");
const pc = (slotCount: number, type: number, form: number) =>
  windowsProfile(
    JSON.stringify({
      slots: slotCount,
      modules: [{ size: 8 * 1024 ** 3, type, form, speed: 3200 }],
    }),
    "10",
  ).memorySlots;
assert.deepEqual(pc(2, 26, 12), [
  { sizeMb: 8192, type: "DDR4", form: "SODIMM", speed: 3200 },
  { sizeMb: 0 },
]);
assert.equal(pc(1, 35, 0)![0]!.form, "soldered", "low-power memory is on the board");
assert.equal(pc(0, 26, 12), undefined, "fewer slots than modules is not believed");

console.log("machine-improve: ok");
