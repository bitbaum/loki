/**
 * The memory slots of a computer: what is in each, and which are empty. Linux
 * keeps what the firmware says about them in udev's own file, readable without
 * root. Serial and part numbers are in that file too: none is read.
 *
 * Pure. A computer whose slots cannot be read has none here: "not known",
 * never "no slots".
 */
export type MemorySlot = {
  /** 0: the slot is empty. */
  sizeMb: number;
  /** "DDR4"; absent on an empty slot. */
  type?: string;
  /** A module that comes out, or chips on the board. */
  form?: "SODIMM" | "DIMM" | "soldered";
  speed?: number;
};

export const UDEV_DMI = "/run/udev/data/+dmi:id";
const MB = 1024 * 1024;

export function parseMemorySlots(udev: string | null): MemorySlot[] | undefined {
  if (!udev) return undefined;
  const at = (key: string) => udev.match(new RegExp(`^E:${key}=(.*)$`, "m"))?.[1]?.trim();
  const count = Number(at("MEMORY_ARRAY_NUM_DEVICES"));
  if (!Number.isInteger(count) || count < 1 || count > 64) return undefined;
  const slots: MemorySlot[] = [];
  for (let i = 0; i < count; i++) {
    const read = (key: string) => at(`MEMORY_DEVICE_${i}_${key}`);
    const bytes = Number(read("SIZE") ?? NaN);
    if (read("PRESENT") === "0") slots.push({ sizeMb: 0 });
    else if (Number.isFinite(bytes) && bytes > 0) {
      const form = read("FORM_FACTOR") ?? "";
      slots.push({
        sizeMb: Math.round(bytes / MB),
        type: read("TYPE"),
        form: form === "SODIMM" || form === "DIMM" ? form : soldered(form),
        speed: Number(read("SPEED_MTS")) || undefined,
      });
    }
    // One slot nobody can describe makes the whole list a guess.
    else return undefined;
  }
  return sanitizeSlots(slots);
}

const soldered = (form: string) => (/row of chips|chip|die/i.test(form) ? "soldered" : undefined);

export function sanitizeSlots(raw: unknown): MemorySlot[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 64) return undefined;
  const slots = raw.map((entry): MemorySlot | null => {
    const s = (entry ?? {}) as Record<string, unknown>;
    if (typeof s.sizeMb !== "number" || !(s.sizeMb >= 0 && s.sizeMb <= 1e7)) return null;
    if (s.sizeMb === 0) return { sizeMb: 0 };
    const type = typeof s.type === "string" && /^(?:LP)?DDR\d[A-Z]?$/.test(s.type) ? s.type : null;
    // Low-power memory sits on the board, whatever shape the firmware names.
    const form = type?.startsWith("LP")
      ? "soldered"
      : (["SODIMM", "DIMM", "soldered"] as const).find((f) => f === s.form);
    const speed =
      typeof s.speed === "number" && s.speed >= 100 && s.speed <= 20_000 ? s.speed : null;
    return {
      sizeMb: Math.round(s.sizeMb),
      ...(type ? { type } : {}),
      ...(form ? { form } : {}),
      ...(speed ? { speed: Math.round(speed) } : {}),
    };
  });
  const read = slots.filter((s) => s !== null);
  return read.length === slots.length && read.some((s) => s.sizeMb > 0) ? read : undefined;
}

const gb = (mb: number) => `${Math.round(mb / 1024)} GB`;

/** "One 16 GB module; one slot is empty"; null when the slots were not read. */
export function slotsLine(slots: readonly MemorySlot[] | undefined): string | null {
  if (!slots) return null;
  const filled = slots.filter((s) => s.sizeMb > 0);
  const empty = slots.length - filled.length;
  if (filled.every((s) => s.form === "soldered") && empty === 0) return "Built into the board";
  const what = filled.map((s) => [gb(s.sizeMb), s.type].filter(Boolean).join(" ")).join(" + ");
  return `${what}, ${empty === 0 ? "no slot empty" : empty === 1 ? "1 slot empty" : `${empty} slots empty`}`;
}

/** Windows' numbers for the kinds of memory a computer in use can have. */
const WINDOWS_TYPES: Record<number, string> = {
  24: "DDR3",
  26: "DDR4",
  29: "LPDDR3",
  30: "LPDDR4",
  34: "DDR5",
  35: "LPDDR5",
};

/** From Win32_PhysicalMemoryArray and Win32_PhysicalMemory (lib/machines/profile). */
export function windowsSlots(
  count: unknown,
  modules: readonly unknown[],
): MemorySlot[] | undefined {
  const total = Number(count);
  if (!Number.isInteger(total) || total < modules.length || total > 64) return undefined;
  const filled = modules.map((entry) => {
    const m = (entry ?? {}) as Record<string, unknown>;
    const form = Number(m.form);
    return {
      sizeMb: Number(m.size) / MB,
      type: WINDOWS_TYPES[Number(m.type)],
      form: form === 12 ? "SODIMM" : form === 8 ? "DIMM" : undefined,
      speed: Number(m.speed) || undefined,
    };
  });
  return sanitizeSlots([
    ...filled,
    ...Array.from({ length: total - filled.length }, () => ({ sizeMb: 0 })),
  ]);
}
