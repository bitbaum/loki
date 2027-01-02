import { computerSharingOpen } from "@/lib/machines/shares";
import { splitUnnamed } from "@/lib/machines/session-rows";
import { groupSessions } from "@/lib/compute/session-groups";
import { computePageNow, type ComputePageNow } from "@/lib/compute/page-now";
import { readStatus } from "@/lib/status/read";
import { workNow } from "@/lib/status/work-now";
import { failedCheckWords } from "@/lib/compute/tool-check";
import { newModelsLine } from "@/lib/models/known-models";
import { modelsAsKnown } from "@/lib/models/store-catalog";
import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import {
  diskLine,
  machineStatusOf,
  memoryLine,
  ownerClock,
  machineLine,
  sessionLine,
  swapLine,
  swapMeterLine,
  LOKI_CLOUD,
  type MachineStatus,
  type SessionStatus,
} from "@/lib/status/model";
import { diskLevel, topSuggestions, type Suggestion } from "@/lib/machines/suggestions";
import { sessionDisplayName } from "@/lib/machines/session-display-name";
import { getHetznerKey } from "@/db/queries/hetzner-keys";
import { getExecutionAccess } from "@/lib/execution-access";
import { isOperatorId } from "@/lib/auth/operator";
import { buildPanel, type PanelRowView } from "@/lib/agents/provider-auth";
import { isPersonTab } from "@/lib/home-terminal";
import { openSessionTabs } from "@/lib/session-status";
import type { ProductSwap } from "@/lib/product-swap";
import { busyLine, capacityLine, workLabel, type WorkItem } from "@/lib/machine-info";
import { openSecret } from "@/lib/secret-box";
import { readAiTools } from "@/lib/machines/ai-tools";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import { accountOffWords, parkedWords } from "@/lib/agents/turned-off";
import { toolFactsLine } from "@/lib/machines/tool-facts";
import { isServerMachine } from "@/lib/machines/names";
import { softwareWords } from "@/lib/machines/software";
import { computeProvider } from "@/lib/machines/provider-registry";
import { hetznerView, typedServers, type ServerView } from "@/lib/machines/own-servers";
import { MACHINES_COPY, SWITCHABLE_AI_TOOLS, AI_TOOLS_OFF_UNTIL_CHOSEN } from "@/config/machines";
import { capacitySummary, type CapacityExtras, type CapacitySummary } from "@/lib/compute/capacity";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { toolCommandsLine, toolModelsLine, toolVersionLine } from "@/lib/agents/tool-updates";
import { limitLines } from "@/lib/agents/tool-limits";
import { toolStateLabel } from "@/lib/tool-state-label";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { formatViewerDateTime, timeAgo } from "@/lib/dates";
import { WRONG_TOOL, type ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { CENSUS_STATE, censusLine } from "@/lib/agents/session-census";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { advisePlacement, type PlacementAdvice } from "@/lib/compute/advice";
import {
  offloadRecommendations,
  type OffloadAdvice,
  type OffloadMachine,
} from "@/lib/machines/offload";

import { listMachines } from "@/db/queries/machines";
import { listOwnServers } from "@/db/queries/own-servers";
import type { MachineRow } from "@/db/schema";
import { knownMachines, mainMachine, type KnownMachine } from "@/lib/machines/identity";
import { aboutMachine, aboutUnlisted, type MachineAbout } from "@/lib/machines/about";
import { getUserProjects } from "@/db/queries/user-projects";
import { getProjectsLastDispatch } from "@/db/queries/projects";
import { listWaitingStarts } from "@/db/queries/waiting-starts";
import { getGithubToken } from "@/lib/github-token";
import { githubRepoPath } from "@/lib/register/repo-records";
import { failedTestsOfJob, githubAsk } from "@/lib/ci-checks-read";
import { toolUseLine } from "@/lib/machines/tool-use";
import { failedWords } from "@/lib/ci-failed-tests";
import { ciJobFromRun, shownCiJobs, withCiParts, type CiJob } from "@/lib/ci-jobs";
import { keepAndRefresh } from "@/lib/keep-and-refresh";
import { memoryGauge, type MemoryGauge } from "@/lib/session-memory";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { PRODUCT_LIMITS } from "@/config/product-limits";

async function readCapacity(userId: string): Promise<CapacitySummary> {
  const [{ machines, snapshots }, starts] = await Promise.all([
    loadLaunchMachines(userId, { eachComputer: true }),
    listWaitingStarts(userId).catch(() => []),
  ]);
  const inLine = (channel: string) =>
    starts.filter((s) => s.held && !s.starting && (s.channel ?? "cloud") === channel).length;
  return capacitySummary({
    machines,
    queued: { cloud: inLine("cloud"), local: inLine("local") },
    extras: snapshots.map((s): CapacityExtras => {
      const ollama = s.machine?.software?.tools.find((t) => t.id === "ollama" && t.installed);
      return {
        id: s.channel,
        gpus: s.machine?.gpus.map((g) => g.name) ?? [],
        ollama: ollama ? { models: ollama.models ?? null } : null,
      };
    }),
  });
}

type CiRead = { jobs: CiJob[]; error: string | null };

/** The page asks every 15 seconds, and each reading is up to 20 requests to
 *  GitHub and a second of waiting: the last one is shown, and read again behind. */
const keptCiJobs = keepAndRefresh<CiRead>({ freshMs: 60_000, keepMs: 5 * 60_000, max: 200 });

async function readCiJobs(userId: string): Promise<CiRead> {
  const token = await getGithubToken(userId).catch(() => null);
  if (!token) return { jobs: [], error: "GitHub is not connected, so CI jobs cannot be read." };
  const [projects, worked] = await Promise.all([
    getUserProjects(userId).catch(() => []),
    getProjectsLastDispatch(userId).catch((): Record<string, string> => ({})),
  ]);
  // Only a few are asked: the ones worked on last, not the first by name.
  const at = (id: string | null) => (id ? (worked[id] ?? "") : "");
  projects.sort((a, b) => at(b.entityProjectId).localeCompare(at(a.entityProjectId)));
  const jobs: CiJob[] = [];
  let failed = 0;
  const ask = githubAsk(token);
  // Asked side by side: eight repositories one after another held the whole
  // page back for as long as GitHub took to answer all of them.
  const repos = [
    ...new Set(
      projects
        .map((project) => githubRepoPath(project.gitUrl))
        .filter((repo): repo is string => Boolean(repo)),
    ),
  ].slice(0, 8);
  const tried = repos.length;
  await Promise.all(
    repos.map(async (repo) => {
      try {
        const res = await ask(`${repo}/actions/runs?per_page=5`);
        if (!res.ok) {
          failed += 1;
          return;
        }
        const body = (await res.json()) as { workflow_runs?: Array<Record<string, unknown>> };
        for (const run of body.workflow_runs ?? []) {
          const job = ciJobFromRun(
            repo,
            run as Parameters<typeof ciJobFromRun>[1],
            typeof run.runner_name === "string" ? run.runner_name : "GitHub Actions",
          );
          if (job) jobs.push(job);
        }
      } catch {
        failed += 1;
      }
    }),
  );
  if (tried > 0 && failed === tried) {
    return { jobs: [], error: "GitHub could not be read, so CI jobs are not shown." };
  }
  // Which part failed or runs now, only for the runs that are shown and where
  // it says something: a run that passed has nothing to name.
  const shown = await Promise.all(
    shownCiJobs(jobs).map(async (job) => {
      if (job.conclusion && job.conclusion !== "failure") return job;
      try {
        const res = await ask(`${job.repo}/actions/runs/${job.id}/jobs?per_page=50`);
        if (!res.ok) return job;
        const body = (await res.json()) as { jobs?: Parameters<typeof withCiParts>[1] };
        const told = withCiParts(job, body.jobs ?? []);
        const tests = await Promise.all(
          (told.failedIds ?? []).slice(0, 4).map((id) => failedTestsOfJob(ask, job.repo, id)),
        );
        return {
          ...told,
          failed: told.failed?.map((part, i) => failedWords(part, tests[i])),
        };
      } catch {
        return job;
      }
    }),
  );
  const read = new Map(shown.map((job) => [job.id, job]));
  const all = jobs.map((job) => read.get(job.id) ?? job);
  return { jobs: all, error: failed > 0 ? "Some repositories' CI jobs could not be read." : null };
}

export const dynamic = "force-dynamic";

export type MachineTool = {
  id: string;
  label: string;
  /** "Ready", "Ready until 11 Dec", "Not working", "Signed out", "Off"… */
  status: string;
  tone: "positive" | "warning" | "neutral";
  /** The one thing to do about it, in a few words; null when nothing. */
  note: string | null;
  /** This account may switch it on or off (Grok, Cursor). */
  switchable: boolean;
  /** Loki can run this tool's own sign-in on the machine: "Sign in", "Sign in again", or null. */
  signIn: "Sign in" | "Sign in again" | null;
  on: boolean;
  /**
   * What pays for it and when it last really answered, as the machine
   * reported ("Subscription · Answered 10 Dec, 07:20"); null when the machine
   * sent no list.
   */
  facts?: string | null;
  /** The subscription's limits: each window, plan, credits, when read (R71). */
  limits?: string[];
  /** Its version there and what Loki last did about it, and its models (R137.5). */
  version?: string | null;
  models?: string | null;
  /** The ones the labs have only just brought out. */
  newModels?: string | null;
  /** Where Loki has its commands from (R62). */
  commands?: string | null;
  /** "Working in 2 sessions", "Idle, 1 session open", "Idle" (R94); only for one that can work. */
  use?: string;
};

export type MachineCard = {
  id: "cloud" | "local";
  /** Its name and note, what it is made of, and its own address. */
  about: MachineAbout;
  /** Its own id, so what is asked of it is answered by it and no other of the
   *  person's computers; absent for Loki Cloud and for an older runner. */
  computer?: string;
  allowViewAway?: boolean;
  allowControlAway?: boolean;
  /** Others can be invited to it (lib/machines/shares computerSharingOpen). */
  shareable?: boolean;
  /** A server the person added, not a computer they sit at. */
  server?: boolean;
  /** Its open sessions are not in this answer: only the computer that spoke
   *  last sends them. `placesTaken` says how many work there. */
  sessionsUnread?: boolean;
  name: string;
  /** What kind of machine, in a few words. */
  kind: string;
  /** It reported within the heartbeat window. Never false for a live machine. */
  online: boolean;
  /** On and connected, so a new session can start there. */
  takesWork: boolean;
  /** Its state in the words every screen uses (lib/status/model machineLine). */
  stateLine: string;
  lastSeen: string | null;
  version: string | null;
  /** What the machine reported it can do with its screen. */
  screen?: { graphical: boolean; portal: boolean; canShareScreen?: boolean };
  /** "8 cores · 16 GB, 9 GB free · …", or a sentence for a shared machine. */
  size: string | null;
  gpus?: string[];
  gpuCards?: Array<{
    name: string;
    memoryMb: number | null;
    memoryUsedMb: number | null;
  }>;
  tools: MachineTool[];
  sessions: string[];
  /** "Very busy · load 20 on 4 cores", from its last report. */
  busy: string | null;
  /** Heavy work taking turns here: what runs now and what waits, oldest
   *  first, in words; null where the machine has no queue. */
  queue: { running: QueueItem | null; waiting: QueueItem[] } | null;
  /** As measured by the machine; null reads "not reported". Loki Cloud's
   *  are the owner's to see: an invited account sees what it gets of it. */
  disk: string | null;
  memory: string | null;
  swap: string | null;
  /** Swap with its unit, for the labelled meter; null when not reported. */
  swapMeter?: string | null;
  /** How full, 0 to 1, for the meter under each line; null when not reported. */
  diskUsed: number | null;
  memoryUsed: number | null;
  swapUsed?: number | null;
  runnerLimits?: import("@/lib/machine-info").RunnerLimits;
  memoryRemedy?: import("@/lib/machine-info").MachineInfo["memoryRemedy"];
  healCheck?: import("@/lib/machine-info").MachineInfo["healCheck"];
  /** "ok", or how much attention the disk needs (lib/machines/suggestions). */
  diskLevel: "ok" | "warn" | "bad" | "not-reported";
  /**
   * The tools a job can need, as the machine last read them (redesign PRD
   * 7.11, the machine profile); null reads "not reported".
   */
  software: { installed: string; missing: string | null; read: string } | null;
  /**
   * Every AI tool session on the machine, started by Loki or not, as the
   * tools themselves report (PRD 6.5.1 point 5); null from a machine that
   * does not report it yet. `rows`: name, AI tool, state, folder.
   */
  reported?: { line: string; read: string; rows: string[][] } | null;
  /** The AI tools in one line: "Claude Code ready · 2 not signed in". */
  toolsLine: string | null;
  /** "checked 5h ago", once the last check is over an hour old; else null. */
  toolsChecked?: string | null;
  /** Each session there: what it is, which AI tool runs it, and its state. */
  sessionRows: MachineSession[];
  /** Working places taken, as the builder counts them for admission. */
  placesTaken?: number | null;
  /** Processes nobody can name: "Claude Code is also open 7 times outside Loki". */
  unnamedSessions?: string[];
  /** The last cleanup, or null for none yet; absent where Loki cannot clean
   *  this machine or it is not this account's to clean. */
  lastCleanup?: import("@/lib/machines/cleanup-record").CleanupRecord | null;
  /** "1 running · 95 stopped"; absent where the machine uses none. */
  containers?: string;
  /** Active (non-EXITED) Zellij sessions reported by this machine. */
  zellijSessions?: string[];
  /** Top running apps / processes by memory (`ps -o comm,%cpu,rss`). */
  topProcesses?: import("@/lib/machine-info").TopProcess[];
  /** Proactive recommendation to move work to a healthier owned device/server. */
  offload?: OffloadAdvice | null;
  /** What the machine needs, most useful first; empty when nothing. */
  care: Suggestion[];
};

export type MachineSession = {
  tab: string;
  name: string;
  /** What it holds now against what it may hold; null when not measured. */
  memory?: MemoryGauge | null;
  aiTool: string | null;
  model: string | null;
  state: SessionStatus["state"];
  /** "Working", "Idle since 14:02", "Asking for permission"… */
  line: string;
  /** How many copies of this same session were grouped. */
  count?: number;
};

export type QueueItem = { what: string; since: string };

export type MachinesResponse = {
  /** When this answer was put together, and GitHub and the host were asked. */
  readAt: string;
  /** operator: owns Loki's computers; invited: may use them directly;
   *  client: the studio builds for them there. */
  role: "operator" | "invited" | "client";
  /** Loki's computers as this account may see them; null for a client. */
  loki: MachineCard | null;
  computer: MachineCard | null;
  servers:
    | { connected: false }
    | { connected: true; ok: true; list: ServerView[] }
    | { connected: true; ok: false; error: string };
  /** Servers at other companies, as this person typed them in. */
  typedServers: ServerView[];
  toolsOn: string[];
  /** The shared work line, from the same status model Inbox and Activity read. */
  building: string;
  /** Where Loki Cloud is, from the Hetzner list or LOKI_CLOUD_PLACE; null when unknown. */
  cloudPlace: string | null;
  /** The most useful next step across the machines, or null. */
  nextStep: (Suggestion & { machineId: "cloud" | "local"; computer?: string }) | null;
  /**
   * Where each kind of job would go now, by the placement rule over the
   * machines shown. Advice only: nothing is routed by it yet
   * (docs/architecture/compute-many-machines.md, phase 0).
   */
  placement: PlacementAdvice[];
  /**
   * Every computer of this account's own that has reported, each by its own
   * id (R914). The cards above are still one per kind of machine; this is the
   * list that tells two laptops apart. Loki's own computers are not in it.
   */
  known: KnownMachine[];
  /** A card for each of those that is not `computer`, with its own readings. */
  others: MachineCard[];
  productSwap?: ProductSwap[];
  /** Sessions Loki Cloud's pending update is waiting for. */
  restartWaiting?: string[] | null;
  ciJobs: CiJob[];
  productLimits: Array<{ unit: string; memoryMax: string; cpuQuota: string }>;
  ciError: string | null;
  /** What works, what is out and where the next job goes (R75, R89). */
  capacity: CapacitySummary | null;
  /** The three answers at the top, from this same reading (R75, R94). */
  now: ComputePageNow;
};

/** What a card is made from: a runner's last full report, or what one of the
 *  person's other computers last said about itself. */
type CardSource = Pick<
  Awaited<ReturnType<typeof getRuntimeSnapshots>>[number],
  | "channel"
  | "observedAt"
  | "runnerVersion"
  | "machine"
  | "powerSource"
  | "panes"
  | "providerInventory"
  | "openTabs"
> & { reporting?: boolean };

const sourceOfRow = (row: MachineRow, reporting: boolean): CardSource => ({
  channel: "local",
  observedAt: row.lastSeenAt,
  runnerVersion: row.runnerVersion,
  machine: row.info,
  powerSource: null,
  panes: row.info?.panes ?? [],
  providerInventory: row.aiTools,
  openTabs: row.info?.openTabs ?? [],
  reporting,
});

const queueItem = (w: WorkItem): QueueItem => ({ what: workLabel(w.label), since: w.since });

function gpuFields(
  seesReadings: boolean,
  info: {
    gpus: Array<{ name: string; memoryMb: number | null; memoryUsedMb?: number | null }>;
  } | null,
) {
  if (!seesReadings || !info) return {};
  return {
    gpus: info.gpus.map((gpu) => gpu.name),
    gpuCards: info.gpus.map((gpu) => ({
      name: gpu.name,
      memoryMb: gpu.memoryMb,
      memoryUsedMb: gpu.memoryUsedMb ?? null,
    })),
  };
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** One AI tool's row in a person's words (the panel speaks to operators). */
function toolRow(
  row: PanelRowView,
  entry: ProviderInventoryEntry | null,
  toolsOn: readonly string[],
  timeZone: string,
): MachineTool {
  const switchable = (SWITCHABLE_AI_TOOLS as readonly string[]).includes(row.id);
  const on = !switchable || toolsOn.includes(row.id);
  const s = row.status;
  const works = s.state === "signed_in" || s.state === "expires";
  // "Signed in" is what the file says; the probe is a real call. A copied
  // sign-in reads as signed in and fails every call.
  // Signed in on paper and failing every call: the repair is the same sign-in.
  if (switchable && !on)
    return {
      id: row.id,
      label: row.label,
      status: "Turned off",
      tone: "neutral",
      note: accountOffWords((AI_TOOLS_OFF_UNTIL_CHOSEN as readonly string[]).includes(row.id)),
      switchable,
      signIn: null,
      on,
    };
  const status =
    s.state === "expires"
      ? `Ready until ${DAY.format(new Date(s.expiresAt))}`
      : s.state === "error"
        ? failedCheckWords(entry?.probe?.detail).status
        : toolStateLabel(s.state);
  // Grok and Cursor sign in on the machine itself: say where.
  const signInHere =
    s.state === "signed_out" && !row.canSignIn ? "sign in from its terminal" : null;
  return {
    id: row.id,
    label: row.label,
    status,
    tone:
      row.warn || s.state === "quota" || s.state === "error"
        ? "warning"
        : works
          ? "positive"
          : "neutral",
    // "Ready until 11 Dec" already says when; "sign in again soon" beside it
    // said it twice (G, 8 Dec 2026). A Gemini API key is still worth a word.
    note:
      entry?.probe?.detail === WRONG_TOOL
        ? WRONG_TOOL
        : s.state === "quota"
          ? "wait for the limit to reset"
          : s.state === "off"
            ? parkedWords(entry?.disabledNote)
            : s.state === "error"
              ? failedCheckWords(entry?.probe?.detail).note
              : s.state === "unknown"
                ? "not checked yet"
                : row.warn && s.state !== "expires"
                  ? (row.note ?? null)
                  : signInHere,
    // Off because its program was put aside on the machine: the account's own
    // switch cannot bring it back, so no button says "Turn off" beside "Turned off".
    switchable: switchable && s.state !== "off",
    signIn: row.canSignIn ? (row.action ?? "Sign in") : null,
    on,
    ...(entry?.installed && (works || s.state === "quota")
      ? {
          limits: limitLines(
            { id: row.id, label: row.label, limits: entry.limits },
            Date.now(),
            timeZone,
          ),
        }
      : {}),
  };
}

/**
 * The AI tools in one line: which are ready, by name, and how many of the
 * rest are not, by reason. "Claude Code ready · 2 signed out · 1 not installed".
 */
export function toolsSummary(
  tools: readonly Pick<MachineTool, "label" | "status" | "tone">[],
): string {
  const ready = tools.filter((t) => t.tone === "positive").map((t) => t.label);
  const rest = new Map<string, number>();
  for (const t of tools) {
    if (t.tone === "positive") continue;
    const why = t.status.toLowerCase();
    rest.set(why, (rest.get(why) ?? 0) + 1);
  }
  const parts = [
    ready.length > 0 ? `${ready.join(", ")} ready` : "No AI tool ready",
    ...[...rest].map(([why, n]) => `${n} ${why}`),
  ];
  return parts.join(" · ");
}

/** The newest check of any AI tool there, said once it is old (R75). */
function staleCheck(
  inventory: readonly ProviderInventoryEntry[] | null,
  now: number,
): string | null {
  const newest = Math.max(
    0,
    ...(inventory ?? []).map((e) => (e.probe ? Date.parse(e.probe.at) || 0 : 0)),
  );
  return newest && now - newest > 60 * 60_000 ? `checked ${timeAgo(newest)}` : null;
}

/**
 * GET /api/machines — the computers this account's work runs on, its own
 * servers, and the AI tools on each (docs/architecture/machines-and-engines.md).
 * Every account sees only its own: its computers, its Hetzner key's servers.
 */
/** Each session on a machine: what it is, its AI tool, its state, its memory. */
function sessionRowsOf(
  named: readonly SessionStatus[],
  panes: readonly PaneRecord[],
  clock: (at: number) => string,
): MachineSession[] {
  return groupSessions(
    named.map((s) => ({
      tab: s.tab,
      name: sessionDisplayName(s.tab, s.label),
      aiTool: s.aiTool,
      model: s.model,
      state: s.state,
      line: sessionLine(s, s.since ? clock(Date.parse(s.since)) : null),
    })),
  ).map((s) => ({
    tab: s.tab,
    name: s.count > 1 ? `${s.name} · ${s.count}` : s.name,
    aiTool: s.aiTool,
    model: s.model,
    state: s.state as SessionStatus["state"],
    line: s.line,
    count: s.count,
    memory:
      s.count === 1
        ? memoryGauge(panes.find((p) => p.tab === s.tab && p.paneIndex === 0)?.memory)
        : null,
  }));
}

/**
 * Every AI tool on a machine. One that sent no list has not said a tool is
 * missing: its rows read "Not reported", never "Not installed" (missing is
 * never zero).
 */
function toolsOf(
  inventory: readonly ProviderInventoryEntry[] | null,
  status: MachineStatus | null,
  viewer: {
    toolsOn: readonly string[];
    timeZone: string;
    known: Awaited<ReturnType<typeof modelsAsKnown>>;
  },
): MachineTool[] {
  const { toolsOn, timeZone, known } = viewer;
  /** "10 Dec, 07:20" in the person's own zone, for when a tool last answered. */
  const shortWhen = (iso: string) => formatViewerDateTime(iso, timeZone);
  const list = inventory ? [...inventory] : null;
  return buildPanel(list, Date.now(), toolsOn).map((row) => {
    const entry = list?.find((e) => e.id === row.id) ?? null;
    const tool = toolRow(row, entry, toolsOn, timeZone);
    // A state a person can act on says what to do, not "not checked yet"
    // (G, 15 Dec 2026: "is it off? how do I turn it on? why not here?").
    const plain =
      tool.status === "Off"
        ? MACHINES_COPY.tools.offWhy
        : tool.status === "Not set up" || tool.status === "Not installed"
          ? MACHINES_COPY.tools.notSetUpWhy
          : tool.status === "Signed out"
            ? MACHINES_COPY.tools.signedOutWhy
            : null;
    const use =
      list && status?.on && tool.tone === "positive"
        ? { use: toolUseLine(aiToolName(row.id) ?? row.label, status.sessions) }
        : {};
    return list || tool.status === "Off"
      ? {
          ...tool,
          ...use,
          ...(entry?.installed
            ? {
                version: toolVersionLine(entry, shortWhen),
                models: toolModelsLine(entry.models),
                commands: toolCommandsLine(entry),
                newModels: newModelsLine(entry.models, known),
              }
            : {}),
          facts: plain ?? (list ? toolFactsLine(entry, shortWhen) : null),
        }
      : {
          ...tool,
          status: "Not reported",
          tone: "neutral" as const,
          note: null,
          facts: null,
          signIn: null,
        };
  });
}

/** What a computer is, from its profile: "Laptop", or "Computer" while unknown. */
const kindOf = (about: MachineAbout) => ({ about, kind: about.kind ?? "Computer" });

/** A machine's last report, as the status model reads it. */
const readingOf = (s: CardSource) => ({
  channel: s.channel,
  observedAt: s.observedAt,
  runnerVersion: s.runnerVersion,
  machine: s.machine,
  powerSource: s.powerSource,
  panes: s.panes,
  aiTools: s.providerInventory,
});

function attachFleetOffloads(
  allCards: MachineCard[],
  rows: MachineRow[],
  snapshots: Awaited<ReturnType<typeof getRuntimeSnapshots>>,
  computer: MachineCard | null,
  loki: MachineCard | null,
) {
  const offloadInputs: OffloadMachine[] = allCards.map((c) => {
    const row = c.computer ? rows.find((r) => r.machineId === c.computer) : undefined;
    const snap =
      c.id === "cloud"
        ? snapshots.find((s) => s.channel === "cloud")
        : snapshots.find((s) => s.channel === "local");
    const info = (c === computer || c === loki ? snap?.machine : undefined) ?? row?.info ?? null;
    const isSrv = Boolean(c.server || c.id === "cloud");
    return {
      id: c.computer ?? c.id,
      machineId: c.computer ?? null,
      channel: c.id,
      name: c.name,
      online: c.online,
      server: isSrv,
      alwaysOn: isSrv,
      cpus: info?.cpus ?? null,
      load1: info?.load1 ?? null,
      memTotalMb: info?.memTotalMb ?? null,
      memAvailableMb: info?.memAvailableMb ?? null,
      swapTotalMb: info?.swapTotalMb ?? null,
      swapFreeMb: info?.swapFreeMb ?? null,
      diskTotalMb: info?.diskTotalMb ?? null,
      diskFreeMb: info?.diskFreeMb ?? null,
      workingSessions: c.placesTaken ?? c.sessionRows.length,
      workingMax: c.runnerLimits?.workingMax ?? null,
      newSessionHold: Boolean(info?.newSessionHold),
      readyTools: c.tools.filter((t) => t.tone === "positive").map((t) => t.id),
    };
  });
  const offloadMap = offloadRecommendations(offloadInputs);
  for (const c of allCards) {
    const advice = offloadMap.get(c.computer ?? c.id) ?? null;
    c.offload = advice;
    if (!advice) continue;
    c.care = [
      ...c.care,
      {
        machine: c.name,
        kind: "use-idle",
        level: advice.pressure.severity,
        text: advice.summary,
        action: "offload",
        targetMachineId: advice.target.machineId,
        targetChannel: advice.target.channel,
        targetName: advice.target.name,
      },
    ];
  }
}

function pageNowOf(
  accountStatus: Awaited<ReturnType<typeof readStatus>>,
  places: MachineCard[],
  ciJobs: CiJob[],
  ciError: string | null,
  capacity: CapacitySummary | null,
) {
  return computePageNow({
    work: workNow(accountStatus),
    places,
    ciJobs,
    ciRead: !ciError,
    ciReason: ciError,
    capacity,
  });
}

function awayOf(row: { allowViewAway: boolean; allowControlAway: boolean } | undefined) {
  return {
    allowViewAway: row?.allowViewAway === true,
    allowControlAway: row?.allowControlAway === true,
  };
}

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [snapshots, presence, access, key, toolsOn, known, prefs] = await Promise.all([
    getRuntimeSnapshots(userId).catch(() => []),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
    getExecutionAccess(userId).catch(() => null),
    getHetznerKey(userId).catch(() => null),
    readAiTools(userId).catch(() => aiToolsFromSettings({})),
    modelsAsKnown().catch(() => []),
    getUserPreferences(userId).catch(() => null),
  ]);
  const timeZone = getActiveTimezone(prefs);
  const operator = isOperatorId(userId);
  const role: MachinesResponse["role"] = operator
    ? "operator"
    : access?.cloudBuilderAllowed
      ? "invited"
      : "client";

  // Two of a person's computers are two machines: the one that spoke last has
  // the full card, and every other has its own from its own report (R914).
  const [allRows, serverRows] = await Promise.all([
    listMachines(userId).catch(() => []),
    listOwnServers(userId).catch(() => []),
  ]);
  const rows = allRows.filter((m) => m.channel === "local");
  const ownMachines = knownMachines(rows, Date.now());
  const about = (id: string | undefined, kind: "cloud" | "local") => {
    const row = allRows.find((r) =>
      kind === "cloud" ? r.channel === "cloud" : r.machineId === id,
    );
    return row ? aboutMachine(row, Date.now(), kind === "local" || operator) : aboutUnlisted(kind);
  };
  const report = snapshots.find((s) => s.channel === "local");
  const mainRow = report
    ? mainMachine(ownMachines, {
        hostname: report.machine?.hostname ?? null,
        id: report.machine?.capacity?.machine_id,
      })
    : null;
  const cloudAbout = about(undefined, "cloud");

  const card = (
    id: "cloud" | "local",
    { name, other }: { name?: string; other?: CardSource } = {},
  ): Omit<MachineCard, "about"> | null => {
    const snap: CardSource | null = other ?? snapshots.find((s) => s.channel === id) ?? null;
    const cloud = id === "cloud";
    if (cloud && role === "client") return null;
    if (!cloud && !snap) return null; // no computer has ever connected
    const info = snap?.machine ?? null;
    // Loki Cloud is shared: its disk and memory are the operator's to see.
    const seesReadings = !cloud || operator;
    const status = snap
      ? machineStatusOf(readingOf(snap), {
          // Loki's own link is per kind of machine; another computer is
          // connected while its own reports keep arriving.
          connected: other ? other.reporting === true : cloud ? presence.cloud : presence.local,
          now: new Date(),
          name,
        })
      : null;
    const reported = Boolean(snap?.providerInventory);
    const tools = toolsOf(snap?.providerInventory ?? null, status, { toolsOn, timeZone, known });
    const sessions = splitUnnamed((status?.sessions ?? []).filter((s) => !isPersonTab(s.tab)));
    return {
      id,
      name: status?.name ?? (cloud ? LOKI_CLOUD : MACHINES_COPY.computer.title),
      kind: cloud ? (cloudPlace ? `Server · ${cloudPlace}` : "Server") : "Computer",
      // On is the heartbeat alone (src/lib/status/model.ts): a machine that
      // reports is never shown Off. Whether it can take new work is the
      // second fact, and the screen says so instead of calling it Off.
      online: status?.on ?? false,
      takesWork: status?.takesWork ?? false,
      stateLine: status ? machineLine(status) : "Never connected",
      lastSeen: snap?.observedAt ? snap.observedAt.toISOString() : null,
      version: snap?.runnerVersion?.replace(/^box-/, "") ?? null,
      ...(info?.screen ? { screen: info.screen } : {}),
      // Loki's computers are shared: the operator sees the server, an
      // invited account what it gets of it.
      size: cloud
        ? operator && info
          ? capacityLine(info)
          : MACHINES_COPY.loki.shared
        : info
          ? capacityLine(info)
          : null,
      ...gpuFields(seesReadings, info),
      tools,
      sessions: openSessionTabs(snap?.openTabs),
      diskUsed:
        seesReadings && status?.disk ? 1 - status.disk.freeBytes / status.disk.totalBytes : null,
      memoryUsed:
        seesReadings && status && status.memoryFreeMb !== null && status.memoryTotalMb
          ? 1 - status.memoryFreeMb / status.memoryTotalMb
          : null,
      diskLevel:
        seesReadings && status?.disk
          ? diskLevel({
              diskTotalBytes: status.disk.totalBytes,
              diskFreeBytes: status.disk.freeBytes,
            }).level
          : "not-reported",
      software: seesReadings ? softwareWords(status?.software ?? null, ownerClock) : null,
      reported:
        seesReadings && status?.census
          ? {
              line: censusLine(status.census, aiToolName),
              read: ownerClock(status.census.readAt),
              // Ended sessions are counted in the line, not listed as open.
              rows: status.census.sessions
                .filter((s) => s.state !== "ended")
                .slice(0, 12)
                .map((s) => [
                  s.name ?? (s.from === "process" ? "A running process" : "No name"),
                  aiToolName(s.tool) ?? s.tool,
                  CENSUS_STATE[s.state],
                  s.worktree ?? s.cwd,
                ]),
            }
          : null,
      toolsLine: reported ? toolsSummary(tools) : null,
      toolsChecked: staleCheck(snap?.providerInventory ?? null, Date.now()),
      disk: seesReadings && status ? diskLine(status) : null,
      memory: seesReadings && status ? memoryLine(status) : null,
      swap: seesReadings && status ? swapLine(status) : null,
      swapMeter: seesReadings && status ? swapMeterLine(status) : null,
      swapUsed:
        seesReadings && status?.swap && status.swap.totalBytes > 0
          ? status.swap.usedBytes / status.swap.totalBytes
          : null,
      runnerLimits: seesReadings ? info?.runnerLimits : undefined,
      memoryRemedy: seesReadings ? info?.memoryRemedy : undefined,
      healCheck: seesReadings ? info?.healCheck : undefined,
      unnamedSessions: sessions.unnamed,
      placesTaken: seesReadings ? (info?.capacity?.lanes.working ?? null) : null,
      sessionRows: sessionRowsOf(sessions.named, snap?.panes ?? [], ownerClock),
      ...(seesReadings && info?.lastCleanup !== undefined ? { lastCleanup: info.lastCleanup } : {}),
      ...(seesReadings && info?.containers
        ? {
            containers: `${info.containers.running} running · ${info.containers.stopped} stopped`,
          }
        : {}),
      ...(seesReadings && info?.zellijSessions?.length
        ? { zellijSessions: info.zellijSessions }
        : {}),
      ...(seesReadings && info?.topProcesses?.length ? { topProcesses: info.topProcesses } : {}),
      care: seesReadings ? (status?.care ?? []) : [],
      // Load is the operator's to see on Loki's shared server.
      busy: info && (!cloud || operator) ? busyLine(info) : null,
      queue:
        info?.work && (!cloud || operator)
          ? {
              running: info.work.running ? queueItem(info.work.running) : null,
              waiting: info.work.waiting.map(queueItem),
            }
          : null,
    };
  };

  let servers: MachinesResponse["servers"] = { connected: false };
  const secret = key ? openSecret(key.sealed) : null;
  if (key && !secret) {
    servers = { connected: true, ok: false, error: MACHINES_COPY.servers.errors.rejected };
  } else if (secret) {
    const list = await computeProvider("hetzner").listServers(userId, secret);
    const hostnames = new Set(
      snapshots.map((s) => s.machine?.hostname?.toLowerCase()).filter(Boolean),
    );
    servers = list.ok
      ? {
          connected: true,
          ok: true,
          list: list.servers.map((s) =>
            hetznerView(s, serverRows, {
              usedByLoki:
                hostnames.has(s.name.toLowerCase()) ||
                allRows.some((r) => r.name?.toLowerCase() === s.name.toLowerCase()),
              machineKey: null,
            }),
          ),
        }
      : { connected: true, ok: false, error: MACHINES_COPY.servers.errors[list.reason] };
  }

  const cloudHost = snapshots.find((s) => s.channel === "cloud")?.machine?.hostname?.toLowerCase();
  const cloudPlace =
    servers.connected && servers.ok
      ? (servers.list.find((s) => (s.ownName ?? s.name).toLowerCase() === cloudHost)?.place ?? null)
      : process.env.LOKI_CLOUD_PLACE?.trim() || null;

  const main = card("local", { name: mainRow?.name });
  const cloud = card("cloud", { name: cloudAbout.chosen ?? undefined });
  const loki = cloud && { ...cloud, about: cloudAbout };
  // The same question for the one that spoke last as for the others: it stood
  // under Computers whatever it is, and changed lists when another one spoke.
  const mainServer = rows.some((r) => r.machineId === mainRow?.id && isServerMachine(r));
  const computer = main && {
    ...main,
    ...kindOf(about(mainRow?.id, "local")),
    ...(mainServer ? { kind: MACHINES_COPY.known.server, server: true } : {}),
    ...(mainRow && !mainRow.legacy
      ? {
          computer: mainRow.id,
          shareable: computerSharingOpen(),
          ...awayOf(rows.find((r) => r.machineId === mainRow.id)),
        }
      : {}),
  };
  const others = ownMachines
    .filter((m) => m.id !== mainRow?.id)
    .flatMap((m): MachineCard[] => {
      const row = rows.find((r) => r.machineId === m.id);
      const made = row && card("local", { name: m.name, other: sourceOfRow(row, m.online) });
      if (!made) return [];
      const server = isServerMachine(row);
      const hasPerMachineTabs = row.info?.openTabs !== undefined;
      return [
        {
          ...made,
          ...kindOf(about(m.id, "local")),
          ...(server ? { kind: MACHINES_COPY.known.server } : {}),
          ...(m.legacy ? {} : { computer: m.id, shareable: computerSharingOpen(), ...awayOf(row) }),
          server,
          sessionsUnread: !hasPerMachineTabs,
        },
      ];
    });
  const shown = [computer, loki].filter((c): c is MachineCard => c !== null);

  // Cross-device low-capacity detection across ALL owned computers, always-on
  // Hetzner servers, and Loki Cloud.
  attachFleetOffloads([...shown, ...others], rows, snapshots, computer, loki);
  // A rented server Loki works on is that machine, when its card is shown here.
  const cardOn = (host: string): string | null => {
    if (loki && host === cloudHost) return loki.about.key;
    const id = rows.find((r) => r.name?.toLowerCase() === host)?.machineId;
    return [...shown, ...others].find((c) => c.about.key === id)?.about.key ?? null;
  };
  if (servers.connected && servers.ok)
    for (const s of servers.list) s.machineKey = cardOn((s.ownName ?? s.name).toLowerCase());
  // A computer that is off is not the one to act on now.
  const cared = [...shown, ...others.filter((c) => c.online)];
  const top = topSuggestions(
    cared.flatMap((c) => c.care),
    1,
  )[0];
  const topCard = top ? cared.find((c) => c.care.includes(top)) : undefined;
  // The rule sees the machines this account sees. A client never sees Loki
  // Cloud, so it takes no part; an invited account sees it without figures.
  const now = new Date();
  const statuses = [
    ...snapshots
      .filter((s) => (s.channel === "cloud" ? loki !== null : computer !== null))
      .map((s) =>
        machineStatusOf(readingOf(s), {
          connected: s.channel === "cloud" ? presence.cloud : presence.local,
          now,
          name: s.channel === "cloud" ? cloudAbout.chosen : mainRow?.name,
        }),
      ),
    ...ownMachines
      .filter((m) => m.id !== mainRow?.id && m.online)
      .flatMap((m) => {
        const row = rows.find((r) => r.machineId === m.id);
        if (!row) return [];
        return [
          machineStatusOf(readingOf(sourceOfRow(row, m.online)), {
            connected: m.online,
            now,
            name: row.displayName ?? m.name,
          }),
        ];
      }),
  ];
  const placement = advisePlacement(statuses, now.getTime(), {
    hidden: operator ? new Set() : new Set(["cloud"]),
    at: ownerClock,
  });
  const [ciRead, capacity, accountStatus] = await Promise.all([
    keptCiJobs(userId, () => readCiJobs(userId)).catch(() => null),
    readCapacity(userId).catch(() => null),
    // The same reading every other page uses for what runs now.
    readStatus(userId, now),
  ]);
  const ciJobs = ciRead?.jobs ?? [];
  const ciError = ciRead ? ciRead.error : "GitHub could not be read, so CI jobs are not shown.";
  const pageNow = pageNowOf(accountStatus, [...shown, ...others], ciJobs, ciError, capacity);
  const body: MachinesResponse = {
    role,
    loki,
    computer,
    servers,
    typedServers: typedServers(serverRows),
    toolsOn,
    building: pageNow.runningLine,
    cloudPlace,
    nextStep: top
      ? {
          ...top,
          machineId: topCard?.id ?? "local",
          ...(topCard?.sessionsUnread && topCard.computer ? { computer: topCard.computer } : {}),
        }
      : null,
    readAt: now.toISOString(),
    placement,
    known: ownMachines,
    others,
    ciJobs,
    ciError,
    capacity,
    now: pageNow,
    // The live products are the operator's: nobody else is told their names.
    productLimits: operator ? [...PRODUCT_LIMITS] : [],
    restartWaiting: snapshots.find((s) => s.channel === "cloud")?.machine?.restartWaiting ?? null,
    // The server's own readings are the operator's to see, like its disk.
    productSwap: operator
      ? (snapshots.find((s) => s.channel === "cloud")?.machine?.productSwap ??
        snapshots.find((s) => s.channel === "local")?.machine?.productSwap ??
        [])
      : [],
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
