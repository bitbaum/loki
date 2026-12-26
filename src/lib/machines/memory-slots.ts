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
    const form = (["SODIMM", "DIMM", "soldered"] as const).find((f) => f === s.form);
    const type = typeof s.type === "string" && /^(?:LP)?DDR\d[A-Z]?$/.test(s.type) ? s.type : null;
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
