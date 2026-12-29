/**
 * What a machine needs, as suggestions in a fixed order (redesign PRD 7.3,
 * 7.3.1; items R12, R12.1). Pure and tested: it is given readings and returns
 * sentences. It reads nothing and changes nothing.
 *
 * The order never varies: (1) fix or clean what exists, (2) use what is idle,
 * (3) things only the owner decides, (4) add capacity, and that last one only
 * when the first three would still leave the machine short, or queued work
 * waited too long twice in a day.
 *
 * A reading that was not taken is "not reported". It produces no suggestion
 * and is never read as zero (PRD 2.1). Every number in a sentence is the
 * reading's own, with the time it was read.
 */
import { MACHINE_THRESHOLDS as T } from "@/config/machine-thresholds";

export type MachineFacts = {
  /** The machine's own name: a hostname, or "Loki Cloud". */
  name: string;
  /** Whether Loki can clean it (a runner with cleanup rights). */
  canClean: boolean;
  diskTotalBytes: number | null;
  diskFreeBytes: number | null;
  memAvailableBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  load: number | null;
  cores: number | null;
  /** How long load has been above the limit, ms; null when not tracked. */
  loadHighForMs: number | null;
  /**
   * It reports its readings, and its live connection to Loki is down: keys,
   * resizes and new work sent to it do not arrive (11 Dec 2026: a laptop
   * went on reporting for hours while everything typed to it was dropped).
   */
  reportsNotConnected?: boolean;
  /** Folders more than one AI tool session works in at once. */
  sharedFolders?: Array<{ folder: string; sessions: number }>;
  /** Last heartbeat, epoch ms, and its interval; null when never seen. */
  lastHeartbeatAt: number | null;
  heartbeatIntervalMs: number | null;
  /** When these readings were taken, epoch ms. */
  readAt: number;
  /** What a cleanup would free, when a plan was made; null when none was. */
  cleanupWouldFreeBytes: number | null;
  /** The last automatic cleanup's result, when the machine reports one. */
  lastCleanup: { at: number; freedBytes: number } | null;
  /** Failed scheduled units, by name. */
  failedUnits: string[];
  /** Sessions with no output for a long time that are not waiting for the owner. */
  idleSessions: Array<{ name: string; idleMs: number }>;
  /** Space held by things only the owner decides about (backups, dumps). */
  ownerDecides: Array<{ what: string; bytes: number }>;
  /** Times in the last 24 h that queued work waited past the limit. */
  queuedWaits: number;
};

export type SuggestionKind = "fix" | "use-idle" | "owner-decides" | "add-capacity";
export type Suggestion = {
  machine: string;
  kind: SuggestionKind;
  /** Bad needs attention now; warn is worth knowing. */
  level: "bad" | "warn";
  text: string;
  /** What pressing it does, or null when it only informs. */
  action:
    | "clean"
    | "see-space"
    | "see-unit"
    | "close-idle"
    | "choose-backups"
    | "more-power"
    | "see-sessions"
    | "offload"
    | null;
  /** When `action === "offload"`, which healthier machine or server can take work. */
  targetMachineId?: string | null;
  targetChannel?: "cloud" | "local";
  targetName?: string;
};

const GB = 1024 ** 3;
const gb = (bytes: number) =>
  bytes >= 10 * GB ? `${Math.round(bytes / GB)} GB` : `${(bytes / GB).toFixed(1)} GB`;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const utcClock = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const hours = (ms: number) => `${Math.round(ms / 3_600_000)} h`;

const ORDER: SuggestionKind[] = ["fix", "use-idle", "owner-decides", "add-capacity"];

export function diskLevel(f: Pick<MachineFacts, "diskTotalBytes" | "diskFreeBytes">): {
  level: "ok" | "warn" | "bad" | "not-reported";
  used: number | null;
} {
  if (f.diskTotalBytes === null || f.diskFreeBytes === null || f.diskTotalBytes <= 0) {
    return { level: "not-reported", used: null };
  }
  const used = 1 - f.diskFreeBytes / f.diskTotalBytes;
  if (used >= T.disk.badUsed || f.diskFreeBytes < T.disk.badFreeBytes)
    return { level: "bad", used };
  if (used >= T.disk.warnUsed || f.diskFreeBytes < T.disk.warnFreeBytes) {
    return { level: "warn", used };
  }
  return { level: "ok", used };
}

export function suggestionsFor(
  f: MachineFacts,
  now: number,
  /** How a time of day is written for the reader; UTC when none is given. */
  at: (ms: number) => string = utcClock,
): Suggestion[] {
  const out: Suggestion[] = [];
  const add = (s: Omit<Suggestion, "machine">) => out.push({ machine: f.name, ...s });
  const disk = diskLevel(f);
  const diskShort = disk.level === "warn" || disk.level === "bad";

  // ── 1. Fix or clean what exists ───────────────────────────────────────────
  if (
    f.lastHeartbeatAt !== null &&
    f.heartbeatIntervalMs !== null &&
    now - f.lastHeartbeatAt > T.staleHeartbeatIntervals * f.heartbeatIntervalMs
  ) {
    add({
      kind: "fix",
      level: "bad",
      text: `No word from ${f.name} since ${at(f.lastHeartbeatAt)}. What follows is its last reading, not its state now.`,
      action: null,
    });
  }
  if (f.reportsNotConnected) {
    add({
      kind: "fix",
      level: "bad",
      text: `${f.name} reports but is not connected: what is typed or sent to it from Loki does not arrive. It reconnects by itself; if this stays, restart Loki on that machine.`,
      action: null,
    });
  }
  for (const shared of (f.sharedFolders ?? []).slice(0, 3)) {
    add({
      kind: "fix",
      level: "warn",
      text: `${shared.sessions} sessions are working in the folder ${shared.folder.split("/").filter(Boolean).at(-1) ?? shared.folder} at once. They overwrite each other's files and commits: give each a worktree of its own.`,
      action: "see-sessions",
    });
  }
  if (diskShort && disk.used !== null && f.diskFreeBytes !== null) {
    const reading = `Disk ${pct(disk.used)} full, ${gb(f.diskFreeBytes)} free · read ${at(f.readAt)}`;
    const level = disk.level === "bad" ? "bad" : "warn";
    if (f.cleanupWouldFreeBytes !== null && f.cleanupWouldFreeBytes > 0 && f.canClean) {
      add({
        kind: "fix",
        level,
        text: `${reading} · a cleanup of regenerable files would free ${gb(f.cleanupWouldFreeBytes)}`,
        action: "clean",
      });
    } else if (f.lastCleanup && f.lastCleanup.freedBytes === 0) {
      add({
        kind: "fix",
        level,
        text: `${reading} · automatic cleanup found nothing to remove at ${at(f.lastCleanup.at)} · see what is taking space`,
        action: "see-space",
      });
    } else {
      add({
        kind: "fix",
        level,
        text: f.canClean
          ? `${reading} · leftover session worktrees and regenerable caches are the first things to clear. Nothing is deleted until you say so.`
          : `${reading} · empty the trash and remove downloads you no longer need. Once Loki Desktop on it is up to date, Loki can make room for you.`,
        action: f.canClean ? "clean" : "see-space",
      });
    }
  }
  for (const unit of f.failedUnits) {
    add({
      kind: "fix",
      level: "warn",
      text: `A scheduled job failed: ${unit}`,
      action: "see-unit",
    });
  }

  // ── 2. Use what is idle ───────────────────────────────────────────────────
  const swapUsed =
    f.swapTotalBytes !== null && f.swapUsedBytes !== null && f.swapTotalBytes > 0
      ? f.swapUsedBytes / f.swapTotalBytes
      : null;
  const memoryShort =
    (f.memAvailableBytes !== null && f.memAvailableBytes < T.memory.heavyStepAvailableBytes) ||
    (swapUsed !== null && swapUsed > T.swap.highUsed);
  const idle = f.idleSessions.filter((s) => s.idleMs >= T.idleSessionMs);
  if (memoryShort) {
    const reading =
      swapUsed !== null && swapUsed > T.swap.highUsed
        ? `Swap ${pct(swapUsed)} used`
        : `${gb(f.memAvailableBytes ?? 0)} of memory available`;
    add({
      kind: "use-idle",
      level: "warn",
      text:
        idle.length > 0
          ? `${reading} · read ${at(f.readAt)} · ${idle.length === 1 ? "1 session has" : `${idle.length} sessions have`} printed nothing for ${hours(Math.min(...idle.map((s) => s.idleMs)))} or more and could be closed`
          : f.memAvailableBytes !== null && f.memAvailableBytes < T.memory.heavyStepAvailableBytes
            ? `${reading} · read ${at(f.readAt)} · new sessions wait until more is free`
            : // Swap alone holds nothing back (lane-admission): it only slows.
              `${reading} · read ${at(f.readAt)} · work here may be slow; new sessions still start`,
      action: idle.length > 0 ? "close-idle" : null,
    });
  }
  const loadHigh =
    f.load !== null &&
    f.cores !== null &&
    f.load > T.load.perCore * f.cores &&
    f.loadHighForMs !== null &&
    f.loadHighForMs >= T.load.forMs;
  if (loadHigh && f.load !== null && f.cores !== null) {
    add({
      kind: "use-idle",
      level: "warn",
      text: `Load ${f.load.toFixed(1)} on ${f.cores} cores for ${Math.round((f.loadHighForMs ?? 0) / 60_000)} minutes · read ${at(f.readAt)}`,
      action: null,
    });
  }

  // ── 3. Only the owner decides ─────────────────────────────────────────────
  if (diskShort && f.ownerDecides.length > 0) {
    const sum = f.ownerDecides.reduce((n, d) => n + d.bytes, 0);
    add({
      kind: "owner-decides",
      level: "warn",
      text: `${gb(sum)} is held by ${f.ownerDecides.map((d) => `${d.what} (${gb(d.bytes)})`).join(", ")}. Loki never removes these; you choose which stay.`,
      action: "choose-backups",
    });
  }

  // ── 4. Add capacity, only when 1 to 3 would still leave it short ──────────
  const freeAfter =
    f.diskFreeBytes !== null
      ? f.diskFreeBytes +
        (f.cleanupWouldFreeBytes ?? 0) +
        f.ownerDecides.reduce((n, d) => n + d.bytes, 0)
      : null;
  const stillShort =
    disk.level === "bad" &&
    freeAfter !== null &&
    f.cleanupWouldFreeBytes !== null &&
    freeAfter < T.disk.warnFreeBytes;
  const waitedTooOften = f.queuedWaits >= T.queuedWaitTimesPerDay;
  if (stillShort || waitedTooOften) {
    add({
      kind: "add-capacity",
      level: "warn",
      text: waitedTooOften
        ? `Queued work waited more than ${T.queuedWaitMs / 60_000} minutes ${f.queuedWaits} times in the last 24 hours. More room would let it start sooner.`
        : `Even after cleaning and with every backup removed, ${f.name} would have ${gb(freeAfter ?? 0)} free. It needs more disk.`,
      action: "more-power",
    });
  }

  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** The overview shows at most three, across machines: order first, then bad before warn. */
export function topSuggestions(all: Suggestion[], limit = 3): Suggestion[] {
  return [...all]
    .sort(
      (a, b) =>
        ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) ||
        (a.level === b.level ? 0 : a.level === "bad" ? -1 : 1),
    )
    .slice(0, limit);
}
