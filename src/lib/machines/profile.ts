/**
 * What a machine is made of: maker, model, processor, graphics, system,
 * battery. Read once by its runner (desktop/src/main/machine-profile), sent
 * with each heartbeat and kept on the machine's row, so one that is off still
 * says what it is.
 *
 * Every fact is optional: one that could not be read is left out and never
 * guessed. Serial numbers, UUIDs, network addresses and user names are not
 * facts about a machine that Loki needs: no reader asks for them, and
 * `plainFact` drops a text that carries one.
 *
 * Pure: the readers' parsers live here, so a sample file can test them.
 */
import {
  UDEV_DMI,
  parseMemorySlots,
  sanitizeSlots,
  windowsSlots,
  type MemorySlot,
} from "./memory-slots";

export type MachineForm = "laptop" | "desktop" | "server" | "virtual";
type DiskKind = "nvme" | "ssd" | "hdd";

export type MachineProfile = {
  maker?: string;
  model?: string;
  processor?: string;
  /** Physical cores; the threads are `cpus` in the readings. */
  cores?: number;
  form?: MachineForm;
  /** Every graphics card by name, those built into the processor included. */
  graphics?: string[];
  /** Name and version: "NixOS 26.05". */
  system?: string;
  kernel?: string;
  memoryMb?: number;
  /** What is in each memory slot; absent where the system does not say. */
  memorySlots?: MemorySlot[];
  diskBytes?: number;
  diskKind?: DiskKind;
  /** The built-in screen: "1920 × 1080". */
  screen?: string;
  /** Present on a machine with a battery. `health` is what it holds now
   *  against what it held new, in percent; null when it does not say. */
  battery?: { health: number | null };
};

/** The battery now, read with every heartbeat. */
export type BatteryNow = { percent: number; state: "charging" | "full" | "in-use" };

// ── Cleaning ────────────────────────────────────────────────────────────────

/** What makers leave in the field when they filled nothing in. */
const NOTHING_SAID =
  /^(?:to be filled.*|default string|system (?:product name|manufacturer|version)|not (?:specified|applicable|available)|none|unknown|undefined|n\/a|o\.?e\.?m\.?|invalid|0+)$/i;
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i;
const MAC = /(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i;
const IP = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;

/** One short line of plain text, or undefined when it says nothing usable. */
export function plainFact(raw: unknown, max = 80): string | undefined {
  if (typeof raw !== "string") return undefined;
  const text = raw
    .replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  if (!text || NOTHING_SAID.test(text)) return undefined;
  return UUID.test(text) || MAC.test(text) || IP.test(text) ? undefined : text;
}

const whole = (raw: unknown, min: number, max: number): number | undefined =>
  typeof raw === "number" && Number.isFinite(raw) && raw >= min && raw <= max
    ? Math.round(raw)
    : undefined;

const FORMS: readonly MachineForm[] = ["laptop", "desktop", "server", "virtual"];
const DISKS: readonly DiskKind[] = ["nvme", "ssd", "hdd"];

/** A profile with nothing undefined in it; undefined when nothing is left. */
function compact(profile: MachineProfile): MachineProfile | undefined {
  const kept = Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined));
  return Object.keys(kept).length > 0 ? (kept as MachineProfile) : undefined;
}

/** What a runner sent, field by field: anything not named here is dropped. */
export function sanitizeProfile(raw: unknown): MachineProfile | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const battery = r.battery as { health?: unknown } | null | undefined;
  const graphics = Array.isArray(r.graphics)
    ? [...new Set(r.graphics.slice(0, 8).flatMap((g) => plainFact(g) ?? []))]
    : [];
  return compact({
    maker: plainFact(r.maker, 40),
    model: plainFact(r.model),
    processor: plainFact(r.processor),
    cores: whole(r.cores, 1, 4096),
    form: FORMS.find((f) => f === r.form),
    graphics: graphics.length > 0 ? graphics : undefined,
    system: plainFact(r.system, 60),
    // "10.0.22631.1" is a Windows build, not an address.
    kernel:
      typeof r.kernel === "string" && /^[\w.+~-]{1,60}$/.test(r.kernel) ? r.kernel : undefined,
    memoryMb: whole(r.memoryMb, 1, 1e8),
    memorySlots: sanitizeSlots(r.memorySlots),
    diskBytes: whole(r.diskBytes, 1, 1e16),
    diskKind: DISKS.find((d) => d === r.diskKind),
    screen:
      typeof r.screen === "string" && /^\d{3,5} × \d{3,5}$/.test(r.screen) ? r.screen : undefined,
    battery:
      battery && typeof battery === "object"
        ? { health: whole(battery.health, 0, 100) ?? null }
        : undefined,
  });
}

export function sanitizeBattery(raw: unknown): BatteryNow | undefined {
  const r = (raw ?? {}) as Record<string, unknown>;
  const percent = whole(r.percent, 0, 100);
  const state = (["charging", "full", "in-use"] as const).find((s) => s === r.state);
  return percent === undefined || !state ? undefined : { percent, state };
}

// ── Names ───────────────────────────────────────────────────────────────────

const MAKERS: ReadonlyArray<[RegExp, string]> = [
  [/^dell\b/i, "Dell"],
  [/^lenovo\b/i, "Lenovo"],
  [/^(?:hp|hewlett)\b/i, "HP"],
  [/^asus/i, "ASUS"],
  [/^acer\b/i, "Acer"],
  [/^apple\b/i, "Apple"],
  [/^micro-star/i, "MSI"],
  [/^gigabyte/i, "Gigabyte"],
  [/^samsung/i, "Samsung"],
  [/^microsoft/i, "Microsoft"],
  [/^framework\b/i, "Framework"],
  [/^intel/i, "Intel"],
  [/^hetzner/i, "Hetzner"],
  [/^supermicro/i, "Supermicro"],
];

/** The maker as people say it: "Dell Inc." is Dell. */
function makerName(vendor: string | undefined): string | undefined {
  const text = plainFact(vendor, 60);
  if (!text) return undefined;
  const known = MAKERS.find(([re]) => re.test(text))?.[1];
  return (
    known ??
    (text.replace(/[,.]?\s*(?:inc|corp|corporation|ltd|gmbh|co|computer)\.?$/i, "").trim() || text)
  );
}

/** "Dell Latitude 5420"; null when the facts do not say enough to name it. */
export function friendlyName(p: MachineProfile | null | undefined): string | null {
  if (!p?.model) return p?.maker === "Hetzner" ? "Hetzner server" : null;
  if (p.form === "virtual") return p.maker === "Hetzner" ? "Hetzner server" : null;
  // Apple's own names stand alone: nobody says "Apple MacBook Pro".
  if (!p.maker || p.maker === "Apple") return p.model;
  return p.model.toLowerCase().startsWith(p.maker.toLowerCase())
    ? p.model
    : `${p.maker} ${p.model}`;
}

/** Laptop, desktop, server or virtual, in words. */
export const FORM_WORDS: Record<MachineForm, string> = {
  laptop: "Laptop",
  desktop: "Desktop computer",
  server: "Server",
  virtual: "Virtual server",
};

export const DISK_WORDS: Record<DiskKind, string> = {
  nvme: "NVMe SSD",
  ssd: "SSD",
  hdd: "hard disk",
};

// ── Linux ───────────────────────────────────────────────────────────────────

/** Reads one file whole, or null; and lists one folder, or []. */
export type FactFiles = { read: (path: string) => string | null; list: (dir: string) => string[] };

const VIRTUAL =
  /qemu|kvm|vmware|virtualbox|innotek|xen|bochs|parallels|openstack|digitalocean|amazon ec2|google compute|hetzner vserver|virtual machine/i;

/** SMBIOS chassis types, as the DMTF numbers them. */
function formOf(chassis: number, vendorAndModel: string): MachineForm | undefined {
  if (VIRTUAL.test(vendorAndModel)) return "virtual";
  if ([8, 9, 10, 11, 14, 30, 31, 32].includes(chassis)) return "laptop";
  if ([3, 4, 5, 6, 7, 13, 15, 16, 24, 35, 36].includes(chassis)) return "desktop";
  if ([17, 22, 23, 28, 29].includes(chassis)) return "server";
  return undefined;
}

/** "11th Gen Intel(R) Core(TM) i5-1145G7 @ 2.60GHz" is an Intel Core i5-1145G7. */
function processorName(raw: string | null | undefined): string | undefined {
  return plainFact(
    raw
      ?.replace(/\((?:R|TM|C)\)/gi, " ")
      .replace(/@.*$/, " ")
      .replace(/\b\d+(?:st|nd|rd|th) Gen\b/i, " ")
      .replace(/\b(?:CPU|Processor|\d+-Core)\b/g, " "),
  );
}

/** The processor and its physical cores, from /proc/cpuinfo. */
function parseCpuinfo(text: string): { processor?: string; cores?: number } {
  const cores = new Set<string>();
  for (const block of text.split(/\n\s*\n/)) {
    const field = (key: string) => block.match(new RegExp(`^${key}\\s*:\\s*(.+)$`, "m"))?.[1];
    const core = field("core id");
    if (core !== undefined) cores.add(`${field("physical id") ?? 0}:${core}`);
  }
  return {
    processor: processorName(text.match(/^model name\s*:\s*(.+)$/m)?.[1]),
    ...(cores.size > 0 ? { cores: cores.size } : {}),
  };
}

/** "NixOS 26.05" from /etc/os-release: without the release's nickname. */
function parseOsRelease(text: string): string | undefined {
  const field = (key: string) =>
    text
      .match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, "");
  const pretty = field("PRETTY_NAME")?.replace(/\s*\([^)]*\)\s*$/, "");
  return plainFact(pretty || [field("NAME"), field("VERSION_ID")].filter(Boolean).join(" "), 60);
}

const GPU_MAKERS: ReadonlyArray<[RegExp, string]> = [
  [/intel/i, "Intel"],
  [/nvidia/i, "NVIDIA"],
  [/advanced micro|\bamd\b|\bati\b/i, "AMD"],
];

/** The graphics cards in `lspci -mm`: the name in brackets is the one people know. */
function parseLspci(text: string): string[] {
  return text.split("\n").flatMap((line) => {
    const [kind, vendor, device] = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
    if (!kind || !device || !/VGA|3D controller|Display controller/i.test(kind)) return [];
    const maker = GPU_MAKERS.find(([re]) => re.test(vendor ?? ""))?.[1];
    // A virtual machine's stand-in screen is no graphics card.
    if (!maker) return [];
    const name = plainFact(device.match(/\[([^\]]+)\]\s*$/)?.[1] ?? device) ?? "graphics";
    return [name.toLowerCase().startsWith(maker.toLowerCase()) ? name : `${maker} ${name}`];
  });
}

const DRM_MAKERS: Record<string, string> = {
  "0x8086": "Intel graphics",
  "0x1002": "AMD graphics",
  "0x10de": "NVIDIA graphics",
};

/** Whose graphics card it is, where no program can name it. */
function drmGraphics(files: FactFiles): string[] {
  return files
    .list("/sys/class/drm")
    .filter((n) => /^card\d+$/.test(n))
    .flatMap((card) => {
      const vendor = files.read(`/sys/class/drm/${card}/device/vendor`)?.trim() ?? "";
      return DRM_MAKERS[vendor] ?? [];
    });
}

/** The largest disk built in: not a USB stick, not a memory or loop device. */
function linuxDisk(files: FactFiles): Pick<MachineProfile, "diskBytes" | "diskKind"> {
  const disks = files
    .list("/sys/block")
    .filter((n) => /^(?:nvme|sd|vd|xvd|mmcblk)/.test(n) && !/boot|rpmb/.test(n))
    .filter((n) => files.read(`/sys/block/${n}/removable`)?.trim() !== "1")
    .map((n) => ({
      name: n,
      // Always in units of 512 bytes, whatever the disk's own sector is.
      bytes: Number(files.read(`/sys/block/${n}/size`)?.trim()) * 512,
      spins: files.read(`/sys/block/${n}/queue/rotational`)?.trim() === "1",
    }))
    .filter((d) => Number.isFinite(d.bytes) && d.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);
  const disk = disks[0];
  if (!disk) return {};
  return {
    diskBytes: disk.bytes,
    diskKind: disk.name.startsWith("nvme") ? "nvme" : disk.spins ? "hdd" : "ssd",
  };
}

/** The built-in screen's own size; one on a cable is not part of the machine. */
function linuxScreen(files: FactFiles): string | undefined {
  for (const name of files.list("/sys/class/drm")) {
    if (!/^card\d+-(?:eDP|LVDS|DSI)-/.test(name)) continue;
    const mode = files.read(`/sys/class/drm/${name}/modes`)?.match(/^(\d{3,5})x(\d{3,5})/);
    if (mode) return `${mode[1]} × ${mode[2]}`;
  }
  return undefined;
}

const SUPPLY = "/sys/class/power_supply";

/** The machine's own batteries: a wireless mouse lists its battery here too. */
function ownBatteries(files: FactFiles): string[] {
  return files.list(SUPPLY).filter((n) => {
    const read = (key: string) => files.read(`${SUPPLY}/${n}/${key}`)?.trim();
    return read("type") === "Battery" && read("scope") !== "Device";
  });
}

/** One amount over every battery (some laptops have two), in whichever unit it reports. */
function batterySum(files: FactFiles, names: string[], key: string): number | null {
  let sum = 0;
  for (const name of names) {
    const read = (unit: string) => files.read(`${SUPPLY}/${name}/${unit}_${key}`)?.trim();
    const value = Number(read("energy") || read("charge") || NaN);
    if (!Number.isFinite(value) || value < 0) return null;
    sum += value;
  }
  return names.length > 0 ? sum : null;
}

function linuxBattery(files: FactFiles): MachineProfile["battery"] {
  const names = ownBatteries(files);
  if (names.length === 0) return undefined;
  const full = batterySum(files, names, "full");
  const design = batterySum(files, names, "full_design");
  // A battery that holds more than it promised is still "100%".
  return {
    health: full !== null && design ? Math.min(100, Math.round((full / design) * 100)) : null,
  };
}

export function linuxBatteryNow(files: FactFiles): BatteryNow | undefined {
  const names = ownBatteries(files);
  if (names.length === 0) return undefined;
  const now = batterySum(files, names, "now");
  const full = batterySum(files, names, "full");
  const said = Number(files.read(`${SUPPLY}/${names[0]}/capacity`)?.trim() || NaN);
  const percent = names.length > 1 && now !== null && full ? (now / full) * 100 : said;
  if (!Number.isFinite(percent)) return undefined;
  const states = names.map((n) => files.read(`${SUPPLY}/${n}/status`)?.trim());
  return {
    percent: Math.min(100, Math.max(0, Math.round(percent))),
    state: states.includes("Discharging")
      ? "in-use"
      : states.includes("Charging")
        ? "charging"
        : "full",
  };
}

const DMI = "/sys/class/dmi/id";

/** Lenovo puts a parts number in the model and the name people know in the family. */
function linuxModel(files: FactFiles, maker: string | undefined): string | undefined {
  const dmi = (key: string) => plainFact(files.read(`${DMI}/${key}`) ?? undefined);
  return maker === "Lenovo"
    ? (dmi("product_family") ?? dmi("product_name"))
    : (dmi("product_name") ?? dmi("product_family"));
}

/** Everything Linux says about the machine without root. */
export function linuxProfile(files: FactFiles, lspci: string | null): MachineProfile {
  const vendor = files.read(`${DMI}/sys_vendor`)?.trim() ?? "";
  const maker = makerName(vendor);
  const model = linuxModel(files, maker);
  const chassis = Number(files.read(`${DMI}/chassis_type`)?.trim());
  const battery = linuxBattery(files);
  const form = formOf(chassis, `${vendor} ${model ?? ""}`) ?? (battery ? "laptop" : undefined);
  const memoryKb = files.read("/proc/meminfo")?.match(/^MemTotal:\s+(\d+)\s*kB/m)?.[1];
  const named = lspci ? parseLspci(lspci) : [];
  const graphics = named.length > 0 ? named : drmGraphics(files);
  const disk = linuxDisk(files);
  return {
    maker,
    model,
    form,
    ...parseCpuinfo(files.read("/proc/cpuinfo") ?? ""),
    graphics,
    system: parseOsRelease(files.read("/etc/os-release") ?? ""),
    kernel: files.read("/proc/sys/kernel/osrelease")?.trim(),
    memoryMb: memoryKb ? Math.round(Number(memoryKb) / 1024) : undefined,
    // A virtual machine is told about slots that do not exist.
    memorySlots: form === "virtual" ? undefined : parseMemorySlots(files.read(UDEV_DMI)),
    diskBytes: disk.diskBytes,
    // A virtual disk calls itself a spinning one; what is under it is not said.
    diskKind: form === "virtual" ? undefined : disk.diskKind,
    screen: linuxScreen(files),
    battery,
  };
}

// ── macOS ───────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;
const rows = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((v): v is Json => Boolean(v) && typeof v === "object") : [];
const text = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const parsed = (json: string | null): Json => {
  try {
    return (JSON.parse(json ?? "{}") ?? {}) as Json;
  } catch {
    return {};
  }
};

/**
 * From `sysctl -n machdep.cpu.brand_string hw.physicalcpu hw.memsize`,
 * `sw_vers -productVersion` and `system_profiler -json -detailLevel mini`,
 * the level Apple leaves serial numbers out of.
 */
export function macProfile(input: {
  sysctl: string | null;
  version: string | null;
  kernel: string;
  profiler: string | null;
}): MachineProfile {
  const [processor, cores, bytes] = (input.sysctl ?? "").split("\n").map((l) => l.trim());
  const report = parsed(input.profiler);
  const displays = rows(report.SPDisplaysDataType);
  const inner = displays
    .flatMap((d) => rows(d.spdisplays_ndrvs))
    .find((d) => d.spdisplays_connection_type === "spdisplays_internal");
  const pixels = text(inner?._spdisplays_pixels)?.match(/^(\d{3,5}) x (\d{3,5})/);
  const health = rows(report.SPPowerDataType)
    .map((p) => p.sppower_battery_health_info as Json | undefined)
    .find(Boolean);
  const percent = Number.parseInt(text(health?.sppower_battery_health_maximum_capacity) ?? "", 10);
  const model = text(rows(report.SPHardwareDataType)[0]?.machine_name);
  return {
    maker: "Apple",
    model,
    form: health || /book/i.test(model ?? "") ? "laptop" : "desktop",
    processor: processorName(processor),
    cores: Number(cores) || undefined,
    memoryMb: Number(bytes) ? Math.round(Number(bytes) / 1024 / 1024) : undefined,
    // Apple's own chips carry their memory. An Intel Mac does not say whether
    // its modules come out, so its slots stay unknown.
    memorySlots:
      processor?.startsWith("Apple") && Number(bytes)
        ? [{ sizeMb: Math.round(Number(bytes) / 1024 / 1024), form: "soldered" }]
        : undefined,
    graphics: displays.flatMap((d) => text(d.sppci_model) ?? []),
    system: input.version?.trim() ? `macOS ${input.version.trim()}` : undefined,
    kernel: input.kernel,
    screen: pixels ? `${pixels[1]} × ${pixels[2]}` : undefined,
    battery: health ? { health: Number.isFinite(percent) ? percent : null } : undefined,
  };
}

/** `pmset -g batt`: "…-InternalBattery-0 … 84%; discharging; 5:12 remaining". */
export function macBatteryNow(pmset: string): BatteryNow | undefined {
  const m = pmset.match(/InternalBattery[^\n]*?(\d{1,3})%;\s*([a-z ]+)/i);
  if (!m) return undefined;
  const state = m[2]!.trim().toLowerCase();
  return {
    percent: Math.min(100, Number(m[1])),
    state: state === "discharging" ? "in-use" : state === "charging" ? "charging" : "full",
  };
}

// ── Windows ─────────────────────────────────────────────────────────────────

/** Named properties only: a whole CIM object carries serial numbers. */
export const WINDOWS_QUERY = [
  "$ErrorActionPreference='SilentlyContinue'",
  "$c=Get-CimInstance Win32_ComputerSystem -Property Manufacturer,Model,TotalPhysicalMemory",
  "$p=@(Get-CimInstance Win32_Processor -Property Name,NumberOfCores)",
  "$o=Get-CimInstance Win32_OperatingSystem -Property Caption",
  "$e=Get-CimInstance Win32_SystemEnclosure -Property ChassisTypes",
  "$g=@(Get-CimInstance Win32_VideoController -Property Name|%{$_.Name})",
  "$d=@(Get-CimInstance Win32_DiskDrive -Property Size,MediaType|?{$_.MediaType -like 'Fixed*'}|%{$_.Size})",
  "$b=@(Get-CimInstance Win32_Battery -Property Availability).Count",
  "$a=(Get-CimInstance Win32_PhysicalMemoryArray -Property MemoryDevices|Measure-Object MemoryDevices -Sum).Sum",
  "$r=@(Get-CimInstance Win32_PhysicalMemory -Property Capacity,SMBIOSMemoryType,FormFactor,Speed|%{@{size=$_.Capacity;type=$_.SMBIOSMemoryType;form=$_.FormFactor;speed=$_.Speed}})",
  "@{maker=$c.Manufacturer;model=$c.Model;memory=$c.TotalPhysicalMemory;processor=$p[0].Name;cores=($p|Measure-Object NumberOfCores -Sum).Sum;system=$o.Caption;chassis=@($e.ChassisTypes)[0];graphics=$g;disks=$d;batteries=$b;slots=$a;modules=$r}|ConvertTo-Json -Compress -Depth 3",
].join(";");

export function windowsProfile(json: string, kernel: string): MachineProfile {
  const r = parsed(json);
  const vendor = text(r.maker) ?? "";
  const maker = makerName(vendor);
  const model = plainFact(r.model);
  const laptop = Number(r.batteries) > 0;
  // PowerShell writes a list of one as the one thing.
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
  const disk = Math.max(0, ...list(r.disks).map((d) => Number(d) || 0));
  return {
    maker,
    model,
    form: formOf(Number(r.chassis), `${vendor} ${model ?? ""}`) ?? (laptop ? "laptop" : undefined),
    processor: processorName(text(r.processor)),
    cores: Number(r.cores) || undefined,
    memoryMb: Number(r.memory) ? Math.round(Number(r.memory) / 1024 / 1024) : undefined,
    memorySlots: windowsSlots(r.slots, list(r.modules)),
    graphics: list(r.graphics).flatMap((g) => text(g)?.replace(/\((?:R|TM)\)/gi, "") ?? []),
    system: text(r.system)?.replace(/^Microsoft\s+/, ""),
    kernel,
    diskBytes: disk || undefined,
    battery: laptop ? { health: null } : undefined,
  };
}
