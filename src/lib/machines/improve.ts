/**
 * The best way to make a computer better, from what it is made of
 * (lib/machines/profile, memory-slots) and what was measured on it
 * (lib/machines/strain): add memory, or say that it cannot take more and a
 * different computer is the better buy, or that nothing needs buying.
 *
 * Pure. It never guesses: without the slots it says what to look up, and
 * without readings it says it is still watching.
 */
import type { MemorySlot } from "./memory-slots";
import type { MachineProfile } from "./profile";
import type { Strain } from "./strain";

export type Improvement = {
  title: string;
  /** What to buy, in the words a shop uses. */
  buy: string;
  /** What it gives, and what happens to what is in there now. */
  gives: string;
};
export type ImproveAdvice = {
  /** `short` needs something, `enough` needs nothing, `watching` is not known yet. */
  state: "short" | "enough" | "watching";
  headline: string;
  why: string;
  best: Improvement | null;
  /** The other sensible way, when there is one. */
  other: Improvement | null;
  /** What helps today and costs nothing. */
  free: string | null;
  /** Other parts worth changing. */
  also: string[];
};

const GB = 1024;
const gb = (mb: number) => `${Math.round(mb / GB)} GB`;

/** Short in at least this share of the hours watched: a habit, not one bad evening. */
const SHORT_SHARE = 0.05;
/** Without a shortage, this much watching before Loki says "enough". */
const WATCH_HOURS = 24;
/**
 * A computer that runs short holds its programs back, so what was measured is
 * less than what they wanted. Twice the peak leaves room for that and to grow.
 */
const ROOM = 2;
const BATTERY_WORN = 60;

/** The largest single module of each kind that shops sell, and what to ask for. */
const MODULES: Record<string, { largestMb: number; ask: string }> = {
  "DDR3 SODIMM": { largestMb: 8 * GB, ask: "DDR3L-1600 SO-DIMM (204 pins)" },
  "DDR4 SODIMM": { largestMb: 32 * GB, ask: "DDR4-3200 SO-DIMM (260 pins)" },
  "DDR5 SODIMM": { largestMb: 48 * GB, ask: "DDR5-5600 SO-DIMM (262 pins)" },
  "DDR4 DIMM": { largestMb: 32 * GB, ask: "DDR4-3200 DIMM (288 pins)" },
  "DDR5 DIMM": { largestMb: 48 * GB, ask: "DDR5-5600 DIMM (288 pins)" },
};

type Way = { totalMb: number; improvement: Improvement };

const many = (n: number, sizeMb: number, ask: string) =>
  `${n === 1 ? "One" : n === 2 ? "Two" : n} ${gb(sizeMb)} ${n === 1 ? "module" : "modules"}, ${ask}`;

/** Every way to give it more memory, the smallest first. Null: the slots do not say. */
function waysToAdd(slots: readonly MemorySlot[]): Way[] | null {
  const filled = slots.filter((s) => s.sizeMb > 0);
  const kinds = new Set(filled.map((s) => `${s.type} ${s.form}`));
  if (filled.some((s) => s.form === "soldered") && filled.length === slots.length) return [];
  const kind = kinds.size === 1 ? MODULES[[...kinds][0]!] : undefined;
  if (!kind) return null;
  const has = filled.reduce((n, s) => n + s.sizeMb, 0);
  const empty = slots.length - filled.length;
  const ways: Way[] = [];
  for (let size = 8 * GB; size <= kind.largestMb; size = size === 32 * GB ? 48 * GB : size * 2) {
    if (empty > 0) {
      const totalMb = has + empty * size;
      ways.push({
        totalMb,
        improvement: {
          title: `Add memory: ${gb(has)} becomes ${gb(totalMb)}`,
          buy: many(empty, size, kind.ask),
          gives: `${empty === 1 ? "It goes into the empty slot" : "They go into the empty slots"}. What is in there now stays.`,
        },
      });
    }
    const totalMb = slots.length * size;
    if (totalMb > has)
      ways.push({
        totalMb,
        improvement: {
          title: `Fill every slot: ${gb(totalMb)}`,
          buy: many(slots.length, size, kind.ask),
          gives: "What is in there now comes out.",
        },
      });
  }
  // The same size twice: the way that keeps what is there was pushed first.
  return ways
    .sort((a, b) => a.totalMb - b.totalMb)
    .filter((w, i, all) => i === 0 || all[i - 1]!.totalMb < w.totalMb);
}

/** "One 16 GB module; one slot is empty"; null when the slots were not read. */
export function slotsLine(slots: readonly MemorySlot[] | undefined): string | null {
  if (!slots) return null;
  const filled = slots.filter((s) => s.sizeMb > 0);
  const empty = slots.length - filled.length;
  if (filled.every((s) => s.form === "soldered") && empty === 0) return "Built into the board";
  const what = filled.map((s) => [gb(s.sizeMb), s.type].filter(Boolean).join(" ")).join(" + ");
  return `${what}, ${empty === 0 ? "no slot empty" : empty === 1 ? "1 slot empty" : `${empty} slots empty`}`;
}

/** The size a new computer should have: the next one sold above the need. */
const sold = (mb: number) => [16, 32, 64, 96, 128].map((n) => n * GB).find((n) => n >= mb);

export function improveComputer(
  profile: MachineProfile,
  strain: Strain | undefined,
): ImproveAdvice | null {
  // A rented server is changed at its provider, not with a screwdriver.
  if (!strain || profile.form === "virtual" || profile.form === "server") return null;
  const also: string[] = [];
  const health = profile.battery?.health;
  if (typeof health === "number" && health < BATTERY_WORN)
    also.push(`The battery holds ${health}% of what it held when new. It is worth replacing.`);
  if (profile.diskKind === "hdd")
    also.push("Its disk is a spinning one. An SSD makes everything on it start faster.");

  const { hours, shortHours, peakMb } = strain;
  const watched =
    hours < 48 ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${Math.round(hours / 24)} days`;
  const nothing = { best: null, other: null, free: null, also };
  if (shortHours / hours < SHORT_SHARE)
    return hours < WATCH_HOURS
      ? {
          ...nothing,
          state: "watching",
          headline: "Loki is still getting to know this computer",
          why: `It has watched for ${watched} of use. After ${WATCH_HOURS} it can say whether the memory is enough.`,
        }
      : {
          ...nothing,
          state: "enough",
          headline: "Its memory is enough. Nothing to buy",
          why: `In ${watched} of use the most its programs asked for at once was ${gb(peakMb)}.`,
        };

  const memoryMb = profile.memorySlots?.reduce((n, s) => n + s.sizeMb, 0) || profile.memoryMb;
  const why = `It ran short in ${shortHours} of the ${hours} ${hours === 1 ? "hour" : "hours"} Loki watched. Its programs asked for ${gb(peakMb)} at once${memoryMb ? `, and it has ${gb(memoryMb)}` : ""}.`;
  const largest = strain.now[0];
  const free = largest
    ? `Today, for nothing: ${largest.name} holds ${gb(largest.mb) === "0 GB" ? "the most" : gb(largest.mb)}. Closing what you do not need there helps at once. New sessions can also run on another computer or on Loki Cloud.`
    : null;
  const short = { state: "short" as const, why, free, also };
  const need = peakMb * ROOM;
  const bigger = `A computer with ${sold(need) ? gb(sold(need)!) : "128 GB or more"} of memory`;

  const ways = profile.memorySlots ? waysToAdd(profile.memorySlots) : null;
  if (!ways)
    return {
      ...short,
      headline: "It needs more memory",
      best: null,
      other: null,
      also: [
        "Loki could not read this computer's memory slots, so it does not know whether they take more. Its maker's page for the model says how much it can hold.",
        ...also,
      ],
    };
  const top = ways.at(-1);
  if (!top || top.totalMb <= peakMb)
    return {
      ...short,
      headline: "Replace it: it cannot hold enough memory",
      best: {
        title: bigger,
        buy: "Choose one whose memory comes in slots, so it can grow later.",
        gives: top
          ? `The most this one can hold is ${gb(top.totalMb)}, less than its programs already ask for.`
          : "In this one the memory is built into the board and cannot be changed.",
      },
      other: null,
    };
  const best = ways.find((w) => w.totalMb >= need) ?? top;
  return {
    ...short,
    headline: "Add memory. No need to replace it",
    best: best.improvement,
    other: top === best ? null : top.improvement,
  };
}
