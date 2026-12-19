/**
 * In flight, for one person: their projects' repositories (forge), their
 * computers' unpushed work (runner heartbeats), and what their sites serve
 * (live probes) — reasoned over by model.ts.
 *
 * SCALE. Nothing here runs on a timer. It runs when someone opens the page,
 * paid from that person's own GitHub token, and the answer is reused for
 * USER_TTL_MS (a reload, a second tab, Loki's chat asking the same question)
 * with concurrent requests sharing one read. Site probes are public facts,
 * so they are cached by URL across users. A million people who are not
 * looking cost nothing; one who is costs ⌈repos/25⌉ GitHub requests and two
 * small GETs per live site, at most once a minute.
 */
import { getUserProjects } from "@/db/queries/user-projects";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getRepoWriteToken } from "@/lib/github-org-token";
import { DAEMON_OFFLINE_THRESHOLD_MS } from "@/lib/constants/daemon";
import {
  buildInFlight,
  commitsBehind,
  type InFlight,
  type LiveVersion,
  type LocalBranchInput,
  type MachineInput,
  type RepoInput,
} from "./model";
import { compareLiveToMain, parseGithubRepo, readGithub, type RepoRef } from "./github";
import { readLiveVersion } from "./live";
import { localGitStatesFor } from "./local-git-store";

const USER_TTL_MS = 60_000;
/** A forced refresh still may not hammer GitHub. */
const MIN_REFRESH_MS = 15_000;
const LIVE_TTL_MS = 5 * 60_000;
const LIVE_CONCURRENCY = 6;
const MAX_USERS_CACHED = 5_000;

type CacheEntry = {
  at: number;
  value: Promise<InFlight>;
  /** The last COMPLETED answer — what a returning visitor sees at once. */
  settled: InFlight | null;
  refreshing: boolean;
};
const userCache = new Map<string, CacheEntry>();
const liveCache = new Map<string, { at: number; value: Promise<LiveVersion | null> }>();
/** Older than this, a stale answer is not shown — the visitor waits for a new one. */
const STALE_MAX_MS = 30 * 60_000;

/**
 * Fresh within USER_TTL_MS. Older than that but younger than STALE_MAX_MS, the
 * last answer is returned AT ONCE (its generatedAt says how old) while a new
 * read runs behind it — a returning visitor never waits on GitHub; only the
 * very first visit does. `fresh` (the refresh button) waits for the new read.
 */
export async function getInFlight(
  userId: string,
  opts: { fresh?: boolean } = {},
): Promise<InFlight> {
  const hit = userCache.get(userId);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age < (opts.fresh ? MIN_REFRESH_MS : USER_TTL_MS)) return hit.value;
  if (hit?.settled && !opts.fresh && age < STALE_MAX_MS) {
    if (!hit.refreshing) void start(userId, hit.settled).value.catch(() => undefined);
    return hit.settled;
  }
  return start(userId, hit?.settled ?? null).value;
}

function start(userId: string, previous: InFlight | null): CacheEntry {
  const entry: CacheEntry = {
    at: Date.now(),
    value: collect(userId),
    settled: previous,
    refreshing: true,
  };
  entry.value.then(
    (v) => {
      entry.settled = v;
      entry.refreshing = false;
    },
    () => {
      // Never cache a failure: keep the last good answer (as stale), or nothing.
      if (previous) {
        userCache.set(userId, {
          at: 0,
          value: Promise.resolve(previous),
          settled: previous,
          refreshing: false,
        });
      } else userCache.delete(userId);
    },
  );
  userCache.delete(userId); // re-insert = newest last, so eviction drops the oldest
  userCache.set(userId, entry);
  while (userCache.size > MAX_USERS_CACHED)
    userCache.delete(userCache.keys().next().value as string);
  return entry;
}

async function collect(userId: string): Promise<InFlight> {
  const gaps: string[] = [];
  const [projects, snapshots, auth] = await Promise.all([
    getUserProjects(userId),
    getRuntimeSnapshots(userId).catch(() => []),
    getRepoWriteToken(userId).catch(() => null),
  ]);

  // Repositories: GitHub ones are read; others are named as unread, never dropped silently.
  const refs: RepoRef[] = [];
  const liveUrlByRepo = new Map<string, string>();
  const seen = new Set<string>();
  for (const p of projects) {
    const gh = parseGithubRepo(p.gitUrl);
    if (!gh) {
      if (p.gitUrl)
        gaps.push(`${p.name}: its repository is not on GitHub, so its changes are not shown yet.`);
      continue;
    }
    const key = `${gh.owner}/${gh.name}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({ ...gh, projectId: p.entityProjectId ?? null, projectName: p.name });
    if (p.liveUrl) liveUrlByRepo.set(key, p.liveUrl);
  }

  let repos: RepoInput[] = [];
  let forgeOk = false;
  if (!refs.length) {
    gaps.push("No project has a GitHub repository yet. Link one on a project's page.");
  } else if (!auth) {
    gaps.push("Connect GitHub in Settings so Loki can read your pull requests.");
  } else {
    const read = await readGithub(refs, auth.token);
    repos = read.repos;
    gaps.push(...read.gaps);
    forgeOk = read.repos.length > 0;
  }

  // What each site serves. The site's own word beats a deployment record.
  const probes = repos
    .map((r) => ({ r, url: liveUrlByRepo.get(r.repo.toLowerCase()) }))
    .filter((x): x is { r: RepoInput; url: string } => Boolean(x.url));
  await pool(probes, LIVE_CONCURRENCY, async ({ r, url }) => {
    const site = await cachedLive(url, r.repo);
    if (site) r.live = site;
  });

  // Only a site whose sha is outside the history already read costs a call:
  // GitHub places it exactly, or says it has never seen the commit.
  if (auth) {
    // The site's own word only. A deployment RECORD far behind main is
    // ambiguous (deploys may have stopped recording there), and placing it
    // precisely turned "unknown" into "1783 behind" for sites serving main.
    const unplaced = repos.filter((r) => r.live?.source === "site" && commitsBehind(r) === -1);
    await pool(unplaced, LIVE_CONCURRENCY, async (r) => {
      if (!r.live) return;
      const behindBy = await compareLiveToMain(r.repo, r.live.sha, r.defaultBranch, auth.token);
      if (behindBy !== null) r.live = { ...r.live, behindBy };
    });
  }

  // Computers.
  const now = Date.now();
  const machines: MachineInput[] = snapshots.map((s) => {
    const seenAt = s.observedAt ?? s.updatedAt;
    const online = seenAt ? now - seenAt.getTime() < DAEMON_OFFLINE_THRESHOLD_MS : false;
    return {
      id: `runner:${s.channel}`,
      label: s.channel === "cloud" ? "Cloud builder" : "Desktop runner",
      kind: s.channel === "cloud" ? "cloud" : "computer",
      seenAt: seenAt?.toISOString() ?? null,
      online,
      note: s.openTabs.length
        ? `${s.openTabs.length} agent session${s.openTabs.length === 1 ? "" : "s"} open`
        : null,
    };
  });
  machines.push({
    id: "forge:github",
    label: "GitHub",
    kind: "forge",
    seenAt: forgeOk ? new Date(now).toISOString() : null,
    online: forgeOk,
    note: forgeOk
      ? `${repos.length} repositories read`
      : auth
        ? "Could not be read"
        : "Not connected",
  });
  if (probes.length) {
    // Only the site's own word counts as "says"; a GitHub record is not the site.
    const reporting = repos.filter((r) => r.live?.source === "site").length;
    machines.push({
      id: "sites",
      label: "Your sites",
      kind: "server",
      seenAt: new Date(now).toISOString(),
      online: reporting > 0,
      note: `${reporting} of ${probes.length} say which version they run`,
    });
    if (reporting < probes.length) {
      gaps.push(
        `${probes.length - reporting} site${probes.length - reporting === 1 ? "" : "s"} do not say which version they run, so "merged but not live" cannot be seen for them. Publish /.well-known/fleet-release.json or a "commit" in /api/health.`,
      );
    }
  }

  const local: LocalBranchInput[] = [];
  const projectIdByName = new Map(
    projects.map((p) => [p.name.toLowerCase(), p.entityProjectId ?? null]),
  );
  const reports = localGitStatesFor(userId);
  for (const report of reports) {
    for (const repo of report.repos) {
      for (const b of repo.branches) {
        local.push({
          machine: report.machine,
          machineId: report.machineId,
          repo: repo.repo,
          projectId: projectIdByName.get(repo.repo.toLowerCase()) ?? null,
          branch: b.branch,
          unpushed: b.unpushed,
          lastCommitAt: b.lastCommitAt,
          subject: b.subject,
        });
      }
    }
  }
  if (!reports.length && machines.some((m) => m.kind === "computer")) {
    gaps.push(
      "No desktop runner has reported unpushed work yet. Local branches appear after an up-to-date runner reports them.",
    );
  }
  // A machine that reported git state names itself — show that name.
  for (const m of machines) {
    if (m.kind === "computer" && reports.length === 1) m.label = reports[0].machine;
  }

  return buildInFlight({ repos, local, machines, gaps, now });
}

function cachedLive(url: string, repo: string): Promise<LiveVersion | null> {
  const key = `${url}\u0000${repo.toLowerCase()}`;
  const hit = liveCache.get(key);
  if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.value;
  const value = readLiveVersion(url, repo).catch(() => null);
  liveCache.set(key, { at: Date.now(), value });
  if (liveCache.size > MAX_USERS_CACHED * 4)
    liveCache.delete(liveCache.keys().next().value as string);
  return value;
}

async function pool<T>(xs: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (i < xs.length) await fn(xs[i++]);
    }),
  );
}
