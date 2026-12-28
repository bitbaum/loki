/**
 * Clean up this machine (redesign PRD 7.4, R74): plan, confirm, act, record.
 * The rules are in lib/machines/cleanup-plan; this file only reads the facts
 * and does the removing. Nothing goes that was not in the plan a person
 * confirmed, and every item is read again just before it goes.
 *
 * The command never carries a path: only the id of the plan made here.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CLEANUP_DEFAULTS,
  buildCleanupPlan,
  cleanupVerdict,
  confirmCleanup,
  mayRemoveNow,
  type CleanupCandidate,
  type CleanupPlan,
  type CleanupRules,
} from "@/lib/machines/cleanup-plan";
import { sanitizeCleanupRecord, type CleanupRecord } from "@/lib/machines/cleanup-record";
import { LANE_CONTAINER_PREFIX, LANE_LIVE_QUIET_MS } from "@/lib/agent-execution/lane-admission";
import { closeLaneContainer, type LaneExec } from "@/lib/agent-execution/lane-close";
import { longWords } from "@/lib/machines/forgotten";
import { closeProgram, hiddenPrograms, type HiddenProgram } from "./forgotten-programs";

/** Caches a package manager fills again by itself, under the home folder. */
const CACHES = [
  ".cache/pnpm",
  ".cache/pip",
  ".cache/node-gyp",
  ".cache/yarn",
  ".cache/go-build",
  ".npm/_cacache",
];
/** The same where macOS and Windows keep them. */
const MAC_CACHES = ["Library/Caches/pnpm", "Library/Caches/pip", "Library/Caches/Yarn", "Library/Caches/go-build"];
const WINDOWS_CACHES = ["npm-cache", "pnpm-cache", "pip/Cache", "Yarn/Cache", "go-build"];

/** Every cache folder that may go, by name: nothing else in a cache folder is touched. */
export function cacheFolders(home: string, system: NodeJS.Platform = process.platform): string[] {
  const at = (root: string, names: string[]) => names.map((n) => path.join(root, n));
  if (system === "win32") return at(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), WINDOWS_CACHES);
  return at(home, system === "darwin" ? [...CACHES, ...MAC_CACHES] : CACHES);
}

/** The person's own trash. macOS keeps other programs out of it, Windows has no such folder. */
const trashFolder = (home: string) => path.join(home, ".local", "share", "Trash");

/** The rules read paths as "/a/b"; Windows writes "C:\\a\\b". */
const plain = (p: string): string =>
  p && process.platform === "win32" ? `/${p.replace(/\\/g, "/")}` : p;

/** Build output, and the ignored names git may show that a build makes again. */
const BUILD_DIRS = [".next", ".turbo"];
const REGENERABLE =
  /(^|\/)(node_modules|\.next|\.turbo|dist|dist-electron|out|build|coverage|\.cache|__pycache__|\.venv|test-results|playwright-report|next-env\.d\.ts|[^/]+\.tsbuildinfo|\.eslintcache|\.DS_Store)\/?$/;

export type CleanupPlaces = {
  home: string;
  worktrees: string;
  /** Checkouts whose build output may go; null on a person's own computer. */
  devRoot: string | null;
  personalComputer: boolean;
  podman: boolean;
};

export function cleanupPlaces(env: Record<string, string | undefined> = process.env): CleanupPlaces {
  const home = os.homedir();
  const cloud = (env.LOKI_RUNNER_PRESENCE_CHANNEL ?? "local").trim() === "cloud";
  return {
    home,
    worktrees: env.LOKI_WORKTREES_ROOT || path.join(home, ".loki", "worktrees"),
    devRoot: cloud ? env.LOKI_BOX_DEV_ROOT?.trim() || null : null,
    personalComputer: !cloud,
    podman: (env.LOKI_SANDBOX_RUNTIME ?? "").trim() === "podman",
  };
}

export type InUse = {
  /** Folders a session or any process works in; null when they could not be read. */
  folders: readonly string[] | null;
  /** Some session is working: a shared cache may be in use. */
  working: boolean;
};

const run: LaneExec = (cmd, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) =>
      resolve({ ok: !error, stdout: String(stdout ?? "") }),
    );
  });

const git = async (dir: string, args: string[]): Promise<string | null> => {
  const r = await run("git", ["-C", dir, ...args], 30_000);
  return r.ok ? r.stdout.trimEnd() : null;
};

const real = (p: string): string | null => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};
const list = (dir: string): string[] => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};
const changed = (p: string): number => {
  try {
    return fs.lstatSync(p).mtimeMs;
  } catch {
    return 0;
  }
};
const idOf = (kind: string, p: string) =>
  createHash("sha256").update(`${kind}|${p}`).digest("hex").slice(0, 16);
const isoOf = (ms: number) => (ms > 0 ? new Date(ms).toISOString() : "");
const within = (child: string, parent: string) =>
  child === parent || child.startsWith(`${parent}${path.sep}`);

async function sizeOf(dir: string): Promise<number | null> {
  if (process.platform === "win32") return walkedSize(dir);
  const r = await run("du", ["-sk", dir], 120_000);
  // du says what it could read and exits 1 on the rest: then it is not known.
  const kb = r.ok ? Number.parseInt(r.stdout, 10) : NaN;
  return Number.isFinite(kb) ? kb * 1024 : null;
}

/** Where there is no du: every file, links not followed. Null when something could not be read. */
export async function walkedSize(dir: string): Promise<number | null> {
  let bytes = 0;
  const folders = [dir];
  try {
    for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
      for (const entry of await fs.promises.readdir(at, { withFileTypes: true })) {
        const full = path.join(at, entry.name);
        if (entry.isDirectory()) folders.push(full);
        else if (entry.isFile()) bytes += (await fs.promises.lstat(full)).size;
      }
    }
    return bytes;
  } catch {
    return null;
  }
}

/** What fills this home folder: shown, never offered. Only a person's own computer is asked. */
export async function largestFolders(home: string): Promise<Array<{ path: string; bytes: number }>> {
  if (process.platform === "win32") return [];
  // Some folders cannot be read, and du then exits 1; what it did read counts.
  const { stdout } = await run("du", ["-xk", "-d", "2", home], 120_000);
  const all = stdout.split("\n").flatMap((line) => {
    const [kb, at] = line.split("\t");
    const bytes = Number.parseInt(kb ?? "", 10) * 1024;
    return at && at !== home && bytes >= 1e9 ? [{ path: at, bytes }] : [];
  });
  // A folder stands for what is in it, unless one folder inside is most of it.
  const inside = (parent: string) => all.filter((f) => path.dirname(f.path) === parent);
  return all
    .filter((f) => !inside(f.path).some((c) => c.bytes > f.bytes * 0.8))
    .filter((f) => {
      const parent = all.find((p) => p.path === path.dirname(f.path));
      return !parent || f.bytes > parent.bytes * 0.8;
    })
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 8);
}

const usedBy = (dir: string, inUse: InUse): boolean | undefined =>
  inUse.folders === null ? undefined : inUse.folders.some((f) => within(f, dir));

/**
 * Whether a worktree holds anything that is nowhere else. Files git ignores
 * count too, unless a build makes them again: a hand-written .env is work.
 */
async function hasOwnFiles(dir: string): Promise<boolean | undefined> {
  const out = await git(dir, ["status", "--porcelain", "--ignored", "-z"]);
  if (out === null) return undefined;
  return out
    .split("\0")
    .filter(Boolean)
    .some((entry) => {
      const file = entry.slice(3).replace(/\/$/, "");
      if (entry.startsWith("!!") && REGENERABLE.test(file)) return false;
      if (!entry.startsWith("!!") && !entry.startsWith("??")) return true;
      try {
        // Links Loki made to the main checkout's node_modules and .env.
        return !fs.lstatSync(path.join(dir, file)).isSymbolicLink();
      } catch {
        return true;
      }
    });
}

async function worktreeFacts(dir: string, inUse: InUse): Promise<CleanupCandidate> {
  const common = await git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const own = await git(dir, ["rev-parse", "--path-format=absolute", "--git-dir"]);
  const onlyHere = await git(dir, ["rev-list", "--count", "HEAD", "--not", "--remotes"]);
  const remotes = await git(dir, ["for-each-ref", "--count=1", "--format=%(refname)", "refs/remotes"]);
  const committed = Date.parse((await git(dir, ["log", "-1", "--format=%cI"])) ?? "") || 0;
  return {
    id: idOf("worktree", dir),
    kind: "worktree",
    path: dir,
    realPath: plain(real(dir) ?? ""),
    bytes: 0,
    lastUsedAt: isoOf(
      Math.max(changed(dir), committed, own ? changed(path.join(own, "index")) : 0),
    ),
    uncommitted: await hasOwnFiles(dir),
    tipOnRemote: onlyHere === "0" && Boolean(remotes),
    primaryCheckout: common && own ? common === own : undefined,
    boundToSession: usedBy(real(dir) ?? dir, inUse),
  };
}

function folderFacts(
  kind: "cache" | "build-output" | "trash",
  dir: string,
  bound: boolean | undefined,
): CleanupCandidate {
  return {
    id: idOf(kind, dir),
    kind,
    path: dir,
    realPath: plain(real(dir) ?? ""),
    bytes: 0,
    lastUsedAt: isoOf(Math.max(changed(dir), ...list(dir).map((n) => changed(path.join(dir, n))))),
    boundToSession: bound,
  };
}

type PodmanRow = { id: string; name: string; image: string; state: string; at: number };

const at = (raw: unknown): number =>
  typeof raw === "number" ? (raw < 1e12 ? raw * 1000 : raw) : Date.parse(String(raw)) || 0;

/** Every container, or null when podman did not answer. */
async function containers(): Promise<PodmanRow[] | null> {
  const r = await run("podman", ["ps", "-a", "--format", "json"], 15_000);
  if (!r.ok) return null;
  try {
    return (JSON.parse(r.stdout) as Array<Record<string, unknown>>).map((c) => ({
      id: String(c.Id ?? ""),
      name: String((Array.isArray(c.Names) ? c.Names[0] : c.Names) ?? ""),
      image: String(c.ImageID ?? ""),
      state: String(c.State ?? "").toLowerCase(),
      // A container that never ran has a zero start and end: then its creation.
      at: Math.max(at(c.ExitedAt), at(c.StartedAt), at(c.Created)),
    }));
  } catch {
    return null;
  }
}

let counted: { at: number; counts: { running: number; stopped: number } | null } | null = null;

/** Loki's containers on this machine, for the heartbeat; asked every five minutes. */
export async function containerCounts(
  now = Date.now(),
): Promise<{ running: number; stopped: number } | null> {
  if (!cleanupPlaces().podman) return null;
  if (counted && now - counted.at < 5 * 60_000) return counted.counts;
  const lanes = (await containers())?.filter((c) => c.name.startsWith(LANE_CONTAINER_PREFIX));
  const running = lanes?.filter((c) => c.state === "running").length ?? 0;
  counted = { at: now, counts: lanes ? { running, stopped: lanes.length - running } : null };
  return counted.counts;
}

async function podmanFacts(): Promise<CleanupCandidate[]> {
  const boxes = await containers();
  if (!boxes) return [];
  const out: CleanupCandidate[] = boxes
    .filter((c) => c.name.startsWith(LANE_CONTAINER_PREFIX))
    .map((c) => ({
      id: idOf("container", c.name),
      kind: "container" as const,
      path: c.name,
      realPath: c.name,
      bytes: null,
      lastUsedAt: isoOf(c.at),
      usedByLane: !["exited", "stopped", "dead", "created"].includes(c.state),
    }));
  // Only images nothing names any more: an old build of the lane image.
  const r = await run("podman", ["images", "--filter", "dangling=true", "--format", "json"], 15_000);
  if (!r.ok) return out;
  try {
    for (const image of JSON.parse(r.stdout) as Array<Record<string, unknown>>) {
      const id = String(image.Id ?? "").replace(/^sha256:/, "");
      const name = `sha256:${id}`;
      out.push({
        id: idOf("lane-image", name),
        kind: "lane-image",
        path: name,
        realPath: name,
        bytes: typeof image.Size === "number" ? image.Size : null,
        lastUsedAt: isoOf(at(image.Created)),
        usedByLane: boxes.some((c) => c.image.replace(/^sha256:/, "") === id),
      });
    }
  } catch {
    /* no images read, none offered */
  }
  return out;
}

/** A browser without a window. Its name and age stand where a folder has its path. */
function programFacts(p: HiddenProgram, now: number): CleanupCandidate {
  return {
    id: idOf("program", p.key),
    kind: "program",
    path: `${p.name}, running for ${longWords(now - p.startedAt)}, ${Math.round(p.memoryMb)} MB of memory`,
    realPath: p.key,
    // It frees memory, not disk.
    bytes: null,
    lastUsedAt: isoOf(p.lastUsedAt),
    starterGone: p.starterGone,
    connected: p.connected,
  };
}

/** An allowed folder as the rules read it. */
const rootOf = (folder: string): string => plain(real(folder) ?? folder);
/** One allowed by its own name. When it is itself a link it is not followed:
 *  where it leads was never allowed. */
const namedRoot = (folder: string): string => {
  const parent = real(path.dirname(folder));
  return plain(parent ? path.join(parent, path.basename(folder)) : folder);
};

export function rulesFor(kind: CleanupCandidate["kind"], places: CleanupPlaces): CleanupRules {
  const own = places.personalComputer;
  // On a person's own computer each cache is allowed by its full name.
  const byName =
    kind === "cache" ? cacheFolders(places.home) : kind === "trash" ? [trashFolder(places.home)] : [];
  const named = own ? byName.map(namedRoot) : [];
  const roots: Record<CleanupCandidate["kind"], string[]> = {
    worktree: [places.worktrees],
    cache: own ? [] : [path.join(places.home, ".cache"), path.join(places.home, ".npm")],
    trash: [],
    "build-output": [places.worktrees, ...(places.devRoot ? [places.devRoot] : [])],
    container: [],
    "lane-image": [],
    program: [],
  };
  return {
    allowedRoots: [...roots[kind].map(rootOf), ...named],
    ...CLEANUP_DEFAULTS,
    personalComputer: places.personalComputer,
    lokiFolders: [
      ...[path.join(places.home, ".loki"), places.worktrees].map(rootOf),
      ...named,
    ],
  };
}

/** One thing's facts as they are now; null when it is gone. */
async function readAgain(
  c: Pick<CleanupCandidate, "id" | "kind" | "path">,
  inUse: InUse,
): Promise<CleanupCandidate | null> {
  if (c.kind === "program") {
    const now = Date.now();
    return hiddenPrograms(now).map((p) => programFacts(p, now)).find((p) => p.id === c.id) ?? null;
  }
  if (c.kind === "container" || c.kind === "lane-image") {
    return (await podmanFacts()).find((p) => p.id === c.id) ?? null;
  }
  if (!fs.existsSync(c.path)) return null;
  if (c.kind === "worktree") return worktreeFacts(c.path, inUse);
  if (c.kind === "trash") return folderFacts("trash", c.path, usedBy(c.path, inUse));
  const bound =
    c.kind === "cache"
      ? inUse.folders === null
        ? undefined
        : inUse.working
      : usedBy(path.dirname(real(c.path) ?? c.path), inUse);
  return folderFacts(c.kind, c.path, bound);
}

/** Everything cleanup may look at, with its facts. One git at a time. */
export async function cleanupCandidates(
  places: CleanupPlaces,
  inUse: InUse,
  now: number,
  only?: "program",
): Promise<CleanupCandidate[]> {
  const found: CleanupCandidate[] = places.personalComputer
    ? hiddenPrograms(now).map((p) => programFacts(p, now))
    : [];
  if (only) return found;
  const checkouts: string[] = [];
  for (const dir of list(places.worktrees)) {
    for (const lane of list(path.join(places.worktrees, dir))) {
      const folder = path.join(places.worktrees, dir, lane);
      if (!fs.existsSync(path.join(folder, ".git"))) continue;
      checkouts.push(folder);
      found.push(await worktreeFacts(folder, inUse));
    }
  }
  const going = new Set(
    found.filter((c) => cleanupVerdict(c, rulesFor(c.kind, places), now).remove).map((c) => c.path),
  );
  if (places.devRoot) {
    for (const name of list(places.devRoot)) {
      const folder = path.join(places.devRoot, name);
      if (fs.existsSync(path.join(folder, ".git"))) checkouts.push(folder);
    }
  }
  for (const folder of checkouts) {
    // The output of a worktree that goes as a whole is not listed twice.
    if (going.has(folder)) continue;
    for (const name of BUILD_DIRS) {
      const dir = path.join(folder, name);
      try {
        if (!fs.lstatSync(dir).isDirectory()) continue;
      } catch {
        continue;
      }
      // Output a project commits is not regenerable.
      if ((await git(folder, ["check-ignore", "-q", name])) === null) continue;
      found.push(folderFacts("build-output", dir, usedBy(real(folder) ?? folder, inUse)));
    }
  }
  for (const dir of cacheFolders(places.home)) {
    if (!fs.existsSync(dir)) continue;
    found.push(folderFacts("cache", dir, inUse.folders === null ? undefined : inUse.working));
  }
  const trash = trashFolder(places.home);
  if (places.personalComputer && list(path.join(trash, "files")).length > 0) {
    found.push(folderFacts("trash", trash, usedBy(trash, inUse)));
  }
  if (places.podman) found.push(...(await podmanFacts()));
  // Shown with its size, never offered: a person decides about backups.
  const backups = path.join(places.home, ".loki", "backups");
  if (fs.existsSync(backups)) {
    found.push({ ...folderFacts("cache", backups, false), bytes: await sizeOf(backups) });
  }

  // Only what may go is measured: sizing a folder reads all of it.
  for (const c of found) {
    if (c.path === backups || c.kind === "program" || c.kind === "container" || c.kind === "lane-image") continue;
    c.bytes = cleanupVerdict(c, rulesFor(c.kind, places), now).remove ? await sizeOf(c.path) : null;
  }
  return found;
}

let lastPlan: CleanupPlan | null = null;
const confirmed: string[] = [];

export async function planCleanup(
  places: CleanupPlaces,
  inUse: InUse,
  clock: () => number = Date.now,
  /** Programs alone: no folder is read, so the answer takes a second. */
  only?: "program",
): Promise<CleanupPlan> {
  const found = await cleanupCandidates(places, inUse, clock(), only);
  lastPlan = buildCleanupPlan(found, (c) => rulesFor(c.kind, places), clock());
  if (only || !places.personalComputer) return lastPlan;
  return { ...lastPlan, largest: await largestFolders(places.home) };
}

function freeBytes(home: string): number | null {
  try {
    const s = fs.statfsSync(home);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

async function removeOne(c: CleanupCandidate): Promise<boolean> {
  if (c.kind === "program") return closeProgram(c.realPath);
  if (c.kind === "container") return (await closeLaneContainer(c.path, { exec: run })).gone;
  if (c.kind === "lane-image") {
    // Without --force: podman itself refuses an image something uses.
    return (await run("podman", ["rmi", c.path.replace(/^sha256:/, "")], 60_000)).ok;
  }
  if (c.kind === "worktree") {
    const common = await git(c.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if (!common) return false;
    // --force for the links Loki made; the tree was read clean a moment ago.
    const gone = await run("git", ["--git-dir", common, "worktree", "remove", "--force", c.path], 120_000);
    await run("git", ["--git-dir", common, "worktree", "prune"], 30_000);
    try {
      fs.rmdirSync(path.dirname(c.path)); // only when it is empty
    } catch {
      /* another worktree of the project is still there */
    }
    return gone.ok && !fs.existsSync(c.path);
  }
  try {
    await fs.promises.rm(c.path, { recursive: true, force: true });
    return !fs.existsSync(c.path);
  } catch {
    return false;
  }
}

export type CleanupOutcome =
  | { ok: true; record: CleanupRecord }
  | { ok: false; why: "another plan" | "stale" | "already confirmed" | "nothing to remove" };

/** Do what one confirmed plan says. `inUse` is asked again for every item. */
export async function runCleanup(
  planId: string,
  places: CleanupPlaces,
  inUse: () => Promise<InUse>,
  clock: () => number = Date.now,
): Promise<CleanupOutcome> {
  if (!lastPlan) return { ok: false, why: "another plan" };
  const yes = confirmCleanup({
    plan: lastPlan,
    confirmedPlanId: planId,
    now: clock(),
    alreadyConfirmed: confirmed,
  });
  if (!yes.ok) return yes;
  confirmed.push(planId);
  const plan = lastPlan;
  const before = freeBytes(places.home);
  let removed = 0;
  let left = 0;
  // Containers first: an image is only free once the last one of it is gone.
  const order = [...plan.remove].sort(
    (a, b) => Number(a.kind === "lane-image") - Number(b.kind === "lane-image"),
  );
  for (const item of order) {
    const current = await readAgain(item, await inUse());
    if (!current) continue;
    const may = mayRemoveNow({
      confirmedIds: yes.ids,
      current,
      rules: rulesFor(current.kind, places),
      now: clock(),
    });
    if (may.remove && (await removeOne(current))) removed += 1;
    else left += 1;
  }
  const after = freeBytes(places.home);
  const record: CleanupRecord = {
    at: new Date(clock()).toISOString(),
    removed,
    left,
    freedBytes: before !== null && after !== null ? Math.max(0, after - before) : null,
  };
  saveRecord(record);
  return { ok: true, record };
}

const recordFile = () => path.join(os.homedir(), ".loki", "last-cleanup.json");

function saveRecord(record: CleanupRecord): void {
  try {
    fs.mkdirSync(path.dirname(recordFile()), { recursive: true });
    fs.writeFileSync(recordFile(), JSON.stringify(record));
  } catch (e) {
    console.warn(`[machine-cleanup] could not record it: ${(e as Error).message}`);
  }
}

/** The last cleanup, for the heartbeat; null when there was none. */
export function lastCleanupRecord(): CleanupRecord | null {
  try {
    return sanitizeCleanupRecord(JSON.parse(fs.readFileSync(recordFile(), "utf8")));
  } catch {
    return null;
  }
}

/** The folders every process this user can see works in (Linux). */
function processFolders(): string[] {
  return list("/proc")
    .filter((n) => /^\d+$/.test(n))
    .flatMap((pid) => {
      try {
        return [fs.readlinkSync(`/proc/${pid}/cwd`)];
      } catch {
        return [];
      }
    });
}

/** What sessions and processes use on this machine now. */
export async function machineInUse(): Promise<InUse> {
  const { listPtyTabs, ptyDirForTab, ptyLastOutputAt } = await import("./pty-runtime");
  const { rememberedTabs } = await import("./tab-memory");
  const { readSessionCensus } = await import("./session-census");
  const census = await readSessionCensus(Date.now()).catch(() => null);
  if (!census) return { folders: null, working: true };
  const open = census.sessions.filter((s) => s.state !== "ended");
  const tabs = listPtyTabs();
  const folders = [
    ...tabs.map((t) => ptyDirForTab(t)),
    ...rememberedTabs().map((t) => t.dir),
    ...open.flatMap((s) => [s.cwd, s.worktree]),
    ...processFolders(),
  ].filter((f): f is string => Boolean(f));
  return {
    folders: [...new Set(folders.map((f) => real(f) ?? f))],
    working:
      open.some((s) => s.state === "working") ||
      tabs.some((t) => Date.now() - (ptyLastOutputAt(t) ?? 0) < LANE_LIVE_QUIET_MS),
  };
}
