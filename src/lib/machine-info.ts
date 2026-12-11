/**
 * What a machine is, measured by its own runner and sent with each heartbeat
 * (desktop/src/main/pusher.ts → /api/control/runtime-state →
 * runtime_snapshots.machine). Read by the Machines page.
 */
export type MachineGpu = { name: string; memoryMb: number | null };

export type MachineInfo = {
  /** The machine's own name, as the person knows it ("g-latitudee7470"). */
  hostname: string;
  platform: string;
  cpus: number;
  /** One-minute load average; null where the OS has none (Windows). */
  load1: number | null;
  memTotalMb: number;
  memAvailableMb: number;
  gpus: MachineGpu[];
  /** Heavy work that takes turns on this machine (the laptop's check slot,
   *  ~/forge-verify.lock): what runs now and what waits, oldest first. Absent
   *  where the machine has no such queue. */
  work?: MachineWork;
};

/** One job in a machine's queue: its label as the queue wrote it
 *  ("loki#1795@dd72247ad10e", "record:solon@f6c25cc66123") and since when. */
export type WorkItem = { label: string; since: string };
export type MachineWork = { running: WorkItem | null; waiting: WorkItem[] };

const LABEL = /^[A-Za-z0-9._:-]{1,60}(#\d{1,7})?@[0-9a-f]{6,40}$/;

function workItem(raw: unknown): WorkItem | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r.label !== "string" || !LABEL.test(r.label)) return null;
  const since = typeof r.since === "string" && !Number.isNaN(Date.parse(r.since)) ? r.since : null;
  return since ? { label: r.label, since } : null;
}

function sanitizeWork(raw: unknown): MachineWork | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const waiting = Array.isArray(r.waiting)
    ? r.waiting
        .slice(0, 40)
        .map(workItem)
        .filter((w): w is WorkItem => w !== null)
    : [];
  return { running: workItem(r.running), waiting };
}

/** A queue label in a person's words: "Check before merging loki #1795",
 *  "A session checking solon". */
export function workLabel(label: string): string {
  const [what] = label.split("@");
  if (what.startsWith("record:")) return `A session checking ${what.slice(7)}`;
  const [repo, pr] = what.split("#");
  return pr ? `Check before merging ${repo} #${pr}` : `Checking ${repo}`;
}

/** How busy a machine is, from its load against its cores: one word and the
 *  numbers it comes from ("Very busy · load 20 on 4 cores"). */
export function busyLine(m: Pick<MachineInfo, "load1" | "cpus">): string | null {
  if (m.load1 === null || !m.cpus) return null;
  const ratio = m.load1 / m.cpus;
  const word = ratio < 0.5 ? "Quiet" : ratio < 1 ? "Busy" : ratio < 2 ? "Very busy" : "Overloaded";
  return `${word} · load ${Math.round(m.load1)} on ${m.cpus} cores`;
}

const num = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;

/** What a runner sent, kept only where it is well-formed; null when unusable. */
export function sanitizeMachineInfo(raw: unknown): MachineInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const hostname = typeof r.hostname === "string" ? r.hostname.slice(0, 80) : "";
  const cpus = num(r.cpus, 4096);
  const memTotalMb = num(r.memTotalMb, 1e8);
  const memAvailableMb = num(r.memAvailableMb, 1e8);
  if (!hostname || cpus === null || memTotalMb === null || memAvailableMb === null) return null;
  const gpus = Array.isArray(r.gpus)
    ? r.gpus
        .slice(0, 16)
        .map((g) => g as Record<string, unknown>)
        .filter((g) => typeof g?.name === "string")
        .map((g) => ({ name: String(g.name).slice(0, 80), memoryMb: num(g.memoryMb, 1e7) }))
    : [];
  return {
    hostname,
    platform: typeof r.platform === "string" ? r.platform.slice(0, 20) : "",
    cpus,
    load1: num(r.load1, 1e5),
    memTotalMb,
    memAvailableMb: Math.min(memAvailableMb, memTotalMb),
    gpus,
    ...(sanitizeWork(r.work) ? { work: sanitizeWork(r.work) } : {}),
  };
}

/** "8 cores · 16 GB, 9 GB free · RTX 4090 24 GB" — the card's capacity line. */
export function capacityLine(m: MachineInfo): string {
  const gb = (mb: number) => `${Math.round(mb / 1024)} GB`;
  const parts = [
    `${m.cpus} cores`,
    `${gb(m.memTotalMb)}, ${gb(m.memAvailableMb)} free`,
    ...m.gpus.map((g) => (g.memoryMb ? `${g.name} ${gb(g.memoryMb)}` : g.name)),
  ];
  return parts.join(" · ");
}
