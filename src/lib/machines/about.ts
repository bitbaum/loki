/**
 * One machine's profile as its page and its card show it: its name and note,
 * what it is made of, and which Loki Desktop it runs. Built on the server
 * from the machine's own row, so one that is off still has it. Pure.
 */
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";
import { MACHINES_COPY } from "@/config/machines";
import type { MachineInfo } from "@/lib/machine-info";
import { evigRequest } from "./evig-request";
import { diskNow, improveComputer, type ImproveAdvice } from "./improve";
import { slotsLine } from "./memory-slots";
import type { Strain } from "./strain";
import { compareVersions } from "@/lib/prd/changes";
import { isServerMachine, type NamedRow } from "./names";
import { DISK_WORDS, FORM_WORDS, friendlyName, type MachineProfile } from "./profile";
import { assessMachineSecurity, type MachineSecurityAssessment } from "./security";

const C = MACHINES_COPY.profile;

/** Which picture stands for it. */
export type MachineLook = "laptop" | "desktop" | "server" | "cloud";
export type Fact = { label: string; value: string };

export type MachineAbout = {
  /** Its address: /compute/machines/<key>. */
  key: string;
  look: MachineLook;
  /** "Laptop", "Server"; null while it has not said what it is. */
  kind: string | null;
  /** The name the person gave it; null: Loki names it from what it is. */
  chosen: string | null;
  note: string | null;
  firstSeen: string | null;
  /** New here and not named yet: the page asks what it is called. */
  isNew: boolean;
  groups: Array<{ title: string; facts: Fact[] }>;
  /** What an older Loki Desktop leaves out, said once. */
  missing: string | null;
  battery: string | null;
  /** What uses its memory, and the best way to make it better. */
  strain: Strain | null;
  improve: ImproveAdvice | null;
  /** The advice as a request on Evig's page; null when there is nothing to get. */
  evig: string | null;
  desktop: { version: string; latest: string; behind: boolean } | null;
  /** OS name & version from `/etc/os-release` (e.g. "Tlonix 26.11", "Ubuntu 24.04"). */
  osName?: string | null;
  /** Pending OS update staged on the machine (e.g. Tlonix). */
  osUpdate?: { ready: true; builtAt: string | null; changeCount: number } | null;
  /** Truthful security posture checks measured on this machine. */
  security?: MachineSecurityAssessment | null;
  canName: boolean;
  canRemove: boolean;
};

export type AboutRow = NamedRow & {
  runnerVersion: string | null;
  note?: string | null;
  info: MachineInfo | null;
};

/** How long a computer counts as just added. */
const NEW_MS = 24 * 60 * 60_000;

/** The form in the row, else what is plain without a profile. */
function lookOf(row: AboutRow): MachineLook {
  if (row.channel === "cloud") return "cloud";
  if (isServerMachine(row)) return "server";
  return row.profile?.form === "desktop" ? "desktop" : "laptop";
}

const gb = (mb: number) => `${Math.round(mb / 1024)} GB`;
/** Disks are sold in billions of bytes: a 256 GB disk is called that. */
const diskSize = (bytes: number) =>
  bytes >= 1e12 ? `${Math.round(bytes / 1e11) / 10} TB` : `${Math.round(bytes / 1e9)} GB`;

const facts = (rows: Array<[string, string | null | undefined]>): Fact[] =>
  rows.flatMap(([label, value]) => (value ? [{ label, value }] : []));

function insideFacts(p: MachineProfile, info: MachineInfo | null): Fact[] {
  const threads = info?.cpus ?? null;
  const cores = p.cores
    ? threads && threads !== p.cores
      ? C.cores(p.cores, threads)
      : C.coresOnly(p.cores)
    : threads
      ? C.threads(threads)
      : null;
  const memory = p.memoryMb ?? info?.memTotalMb;
  const disk = p.diskBytes ?? (info?.diskTotalMb ? info.diskTotalMb * 1024 * 1024 : null);
  const graphics = p.graphics ?? info?.gpus.map((g) => g.name) ?? [];
  return facts([
    [C.facts.processor, [p.processor, cores].filter(Boolean).join(" · ")],
    [C.facts.memory, memory ? gb(memory) : null],
    [C.facts.memorySlots, slotsLine(p.memorySlots)],
    [C.facts.graphics, graphics.join(", ")],
    [
      C.facts.disk,
      disk
        ? [diskSize(disk), p.diskKind && DISK_WORDS[p.diskKind]].filter(Boolean).join(" ")
        : null,
    ],
    [C.facts.screen, p.screen],
    [C.facts.battery, p.battery && p.battery.health !== null ? C.health(p.battery.health) : null],
  ]);
}

/** "84%, charging": the battery now; null on a machine without one. */
function batteryLine(info: MachineInfo | null): string | null {
  const b = info?.battery;
  return b ? C.batteryNow[b.state](b.percent) : null;
}

/**
 * Loki Desktop's version against the newest. Loki Cloud is kept up to date by
 * Loki itself, and a version that is not three numbers is not compared.
 */
function desktopOf(row: AboutRow): MachineAbout["desktop"] {
  const version = row.runnerVersion;
  const latest = FLEET_RUNNER_RELEASES[0]?.version;
  if (row.channel === "cloud" || !latest || !version || !/^\d+\.\d+\.\d+$/.test(version))
    return null;
  return { version, latest, behind: compareVersions(version, latest) < 0 };
}

/** The system's name as a computer's page shows it: what it said, else its platform's. */
export function systemNameOf(
  profile: MachineProfile,
  info: MachineInfo | null | undefined,
): string | null {
  return profile.system ?? (info?.platform ? (C.platforms[info.platform] ?? null) : null);
}

export function aboutMachine(row: AboutRow, now: number, seesReadings: boolean): MachineAbout {
  const cloud = row.channel === "cloud";
  const profile = seesReadings ? (row.profile ?? row.info?.profile ?? {}) : {};
  const info = seesReadings ? row.info : null;
  const known = Object.keys(profile).length > 0;
  const improve = improveComputer(profile, info?.strain, diskNow(info));
  const groups = [
    {
      title: C.groups.what,
      facts: facts([
        [C.facts.model, friendlyName(profile) ?? profile.model],
        [C.facts.kind, profile.form && FORM_WORDS[profile.form]],
        [C.facts.host, seesReadings ? row.name : null],
      ]),
    },
    { title: C.groups.inside, facts: insideFacts(profile, info) },
    {
      title: C.groups.system,
      facts: facts([
        [C.facts.system, profile.system ?? (info?.platform ? C.platforms[info.platform] : null)],
        [C.facts.kernel, profile.kernel],
      ]),
    },
  ];
  const desktop = desktopOf(row);
  const osName = systemNameOf(profile, info);
  const osUpdate = info?.osUpdate?.ready
    ? {
        ready: true as const,
        builtAt: info.osUpdate.builtAt ?? null,
        changeCount: info.osUpdate.changeCount ?? 0,
      }
    : null;
  const security =
    !cloud && seesReadings
      ? assessMachineSecurity({
          posture: info?.security ?? null,
          desktop,
          osName,
          osUpdate,
          server: isServerMachine(row),
        })
      : null;
  return {
    key: cloud ? "cloud" : row.machineId,
    look: lookOf(row),
    kind: profile.form ? FORM_WORDS[profile.form] : null,
    chosen: row.displayName ?? null,
    note: row.note ?? null,
    firstSeen: row.firstSeenAt.toISOString(),
    isNew: !cloud && !row.displayName && now - row.firstSeenAt.getTime() < NEW_MS,
    groups: groups.filter((g) => g.facts.length > 0),
    missing: !known && seesReadings && !cloud ? C.missing : null,
    battery: batteryLine(info),
    strain: info?.strain ?? null,
    improve,
    evig: improve && evigRequest(profile, improve),
    desktop,
    osName,
    osUpdate,
    security,
    canName: true,
    canRemove: !cloud,
  };
}

/** A machine with no row of its own here: Loki Cloud for an invited account. */
export function aboutUnlisted(id: "cloud" | "local"): MachineAbout {
  return {
    key: id,
    look: id === "cloud" ? "cloud" : "laptop",
    kind: null,
    chosen: null,
    note: null,
    firstSeen: null,
    isNew: false,
    groups: [],
    missing: null,
    battery: null,
    strain: null,
    improve: null,
    evig: null,
    desktop: null,
    canName: false,
    canRemove: false,
  };
}
