"use client";

import type { LaunchToolView } from "@/lib/agents/launch-tool-state";
import { PROJECT_DEFAULT_BASE } from "@/lib/project-default-base";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { postJson, throwApiError } from "@/lib/api/fetch";
import type { BuilderChannel } from "@/lib/event-stream-types";
import type { TerminalLaunchProject } from "@/app/api/terminal/context/route";
import {
  MAX_PARALLEL_LANES_PER_PROJECT,
  nextLaneTab,
  nextSessionTab,
  sessionsOfProject,
} from "@/lib/run-tab";
import { projectTitle } from "@/lib/project-display";
import { APP_URL } from "@/config/brand";
import {
  AUTO_CHOICE,
  AUTO_MODEL_LABEL,
  launchTool,
  pickLaunchTool,
} from "@/lib/agents/launch-registry";
import type { LaunchMachineView, LaunchOptions } from "@/lib/agents/launch-options";
import { projectBlockedOn, recommendLaunch } from "@/lib/agents/launch-recommend";
import {
  recommendLaunchPermission,
  LAUNCH_PERMISSION_CHOICES,
  launchPermissionsFor,
  type LaunchPermission,
} from "@/lib/permission-level";
import { Segmented } from "@/components/ui/segmented";
import { timeAgo } from "@/lib/dates";
import {
  LaunchChoices,
  LaunchSkeleton,
  MachineRow,
  ToolRow,
  WhyNoStart,
  launchMachineKey,
} from "./TerminalLaunchParts";

/**
 * Which project the launcher offers before the operator picks one.
 *
 * The page context wins, even when that project already has a session: the
 * dialog then offers Open it / Start another on the same screen.
 */
export function preferredLaunchProject(
  projects: TerminalLaunchProject[],
  activeProject: string | null | undefined,
  _openTabs: readonly string[] = [],
): string {
  const active =
    activeProject && projects.some((p) => p.name === activeProject) ? activeProject : null;
  return active ?? projects[0]?.name ?? "";
}

const lastCheckFailed = (machine: LaunchMachineView) =>
  machine.tools.some((t) => t.state === "check_failed");

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: LaunchOptions };

const modelChoices = (tool: LaunchToolView | null | undefined) =>
  (tool?.models ?? []).map((id) => ({
    id,
    title: tool?.modelNames?.[id] ?? id,
    detail: tool?.modelNews?.[id],
  }));

/** Has the machine look at its AI tools again, and waits for its answer. */
async function checkAiTools(machine: string, computer: LaunchMachineView["computer"]) {
  const response = await postJson("/api/machines/ai-tools/check", { machine, computer });
  if (!response.ok) await throwApiError(response, "The check did not start.");
  const { resultUrl } = (await response.json()) as { resultUrl?: string };
  if (!resultUrl) return;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const poll = await fetch(resultUrl, { cache: "no-store" });
    const body = (await poll.json().catch(() => ({}))) as { status?: string; error?: string };
    if (body.status === "ready") return;
    if (body.status === "error") throw new Error(body.error ?? "The check failed.");
  }
}

export function TerminalLaunch({
  activeProject,
  channel,
  pinChannel,
  openTabs = [],
  reservedTabs = [],
  currentTab = null,
  onStarted,
  onOpenSession,
  framed = true,
}: {
  projects: TerminalLaunchProject[];
  agents: { id: string; label: string; available?: boolean; availabilityReason?: string }[];
  defaultAgent?: string | null;
  activeProject?: string | null;
  channel: BuilderChannel;
  pinChannel?: boolean;
  openTabs?: readonly string[];
  /** Tabs that must not be reused, including stopped lanes the index still
   *  lists (`loki~12d228a6`). Defaults to `openTabs`. */
  reservedTabs?: readonly string[];
  /** The session on screen when the form was opened, if any. */
  currentTab?: string | null;
  onStarted?: (tab: string, commandId?: string) => void;
  onOpenSession?: (tab: string) => void;
  framed?: boolean;
  where?: {
    value: string;
    options: { id: string; label: string; disabledReason: string | null }[];
    onChange: (id: string) => void;
  } | null;
}) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [machineId, setMachineId] = useState<string | null>(null);
  const [toolId, setToolId] = useState<string | null>(null);
  const [modelId, setModelId] = useState(AUTO_CHOICE);
  const [effortId, setEffortId] = useState(AUTO_CHOICE);
  const [permissionId, setPermissionId] = useState<LaunchPermission | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [sessionName, setSessionName] = useState("");
  const [baseBranch, setBaseBranch] = useState("");
  const [worktreeChoice, setWorktreeChoice] = useState<"new" | "existing">("new");
  const [worktreeDir, setWorktreeDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [startedAs, setStartedAs] = useState<string | null>(null);
  const [startWarning, setStartWarning] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    const params = new URLSearchParams();
    if (channel) params.set("channel", channel);
    if (activeProject) params.set("project", activeProject);
    const response = await fetch(`/api/terminal/launch-options?${params}`, { cache: "no-store" });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? "The machines could not be read.");
    }
    return (await response.json()) as LaunchOptions & { ok: true };
  }, [activeProject, channel]);

  /** Reads the machine's AI tools again, then the form's lists. */
  const checkMachine = useCallback(
    async ({ id, computer }: Pick<LaunchMachineView, "id" | "computer">) => {
      setChecking(true);
      setError("");
      try {
        await checkAiTools(id, computer);
        const dataNext = await reload();
        setLoad({ status: "ready", data: dataNext });
      } catch (e) {
        setError(e instanceof Error ? e.message : "The check failed.");
      } finally {
        setChecking(false);
      }
    },
    [reload],
  );

  useEffect(() => {
    let cancelled = false;
    reload()
      .then((data) => {
        if (cancelled) return;
        setLoad({ status: "ready", data });
        const { machineId: id, computer } = data.recommended;
        const first = data.machines.find((m) => m.id === id && (m.computer ?? null) === computer);
        setProjectName((prev) => prev ?? data.recommended.project);
        setModelId(AUTO_CHOICE);
        setEffortId(AUTO_CHOICE);
        // A tool whose last check failed is asked again once, on opening.
        if (first && lastCheckFailed(first)) void checkMachine(first);
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setLoad({
            status: "error",
            message: e instanceof Error ? e.message : "The machines could not be read.",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [reload, checkMachine]);

  const data = load.status === "ready" ? load.data : null;
  const project =
    data?.projects.find((p) => p.name === (projectName ?? data.recommended.project)) ??
    data?.projects[0] ??
    null;
  // Until the person picks a machine or a tool, both follow the project.
  const suggested = recommendLaunch({
    machines: data?.machines ?? [],
    projects: project ? [project] : [],
    activeProject: project?.name,
    preferredChannel: channel,
  });
  const machine =
    data?.machines.find((m) => launchMachineKey(m) === machineId) ??
    (pinChannel
      ? data?.machines.find((m) => m.id === "cloud")
      : (data?.machines.find(
          (m) => m.id === suggested.machineId && (m.computer ?? null) === suggested.computer,
        ) ?? data?.machines[0])) ??
    null;
  const blocked = machine && (machine.disabledReason ?? projectBlockedOn(project, machine));
  const tools = machine?.tools ?? [];
  const pickedToolId =
    toolId && tools.some((t) => t.id === toolId && t.startable)
      ? toolId
      : machine
        ? pickLaunchTool(machine.tools, null, data?.engineOrder)
        : "";
  const tool = tools.find((t) => t.id === pickedToolId) ?? null;
  const machineTabs = machine?.sessions.length ? machine.sessions : openTabs;
  const running = project ? sessionsOfProject(machineTabs, project.name) : [];
  const elsewhere = running.find((tab) => tab !== currentTab) ?? running[0] ?? null;
  const full = running.length > MAX_PARALLEL_LANES_PER_PROJECT;
  const spec = tool ? launchTool(tool.id) : undefined;

  const levels = launchPermissionsFor(tool?.id);
  const levelDefault = recommendLaunchPermission({
    ...{ tool: tool?.id, live: project?.live ?? false },
    ...{ isOwner: data?.ownerDefaults ?? false, firstSession: data?.firstSession ?? false },
  });
  const permission =
    permissionId && levels.includes(permissionId) ? permissionId : (levelDefault?.level ?? null);
  const kept = (data?.worktrees ?? []).filter(
    (w) => !machine?.brief && w.project === project?.name && w.machineId === machine?.id,
  );
  const useKept = worktreeChoice === "existing" && kept.length > 0;
  const keptDir = kept.some((w) => w.folder === worktreeDir) ? worktreeDir : kept[0]?.folder;

  const start = async () => {
    if (!project || !tool?.startable || !machine || blocked) return;
    const tab =
      running.length > 0
        ? nextLaneTab([...openTabs, ...reservedTabs], project.name, crypto.randomUUID(), openTabs)
        : nextSessionTab(openTabs, project.name, crypto.randomUUID());
    if (!tab) return;
    setBusy(true);
    setError("");
    try {
      const response = await postJson("/api/agent/launch", {
        tab,
        ...(project.dir ? { dir: project.dir } : {}),
        agent: tool.id,
        channel: machine.id,
        ...(machine.computer ? { computer: machine.computer } : {}),
        ...(modelId !== AUTO_CHOICE ? { model: modelId } : {}),
        ...(sessionName.trim() ? { name: sessionName.trim() } : {}),
        ...(useKept && keptDir
          ? { worktreeDir: keptDir }
          : { baseBranch: baseBranch.trim() || PROJECT_DEFAULT_BASE }),
        ...(effortId !== AUTO_CHOICE ? { effort: effortId } : {}),
        ...(permission ? { permission } : {}),
      });
      if (!response.ok) await throwApiError(response, "The session could not open.");
      const started = (await response.json()) as { commandId?: string; warning?: string };
      const { commandId } = started;
      setStartWarning(started.warning ?? null);
      setStartedAs(tool.label);
      onStarted?.(tab, commandId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Launch failed");
    } finally {
      setBusy(false);
    }
  };

  const turnOn = async (id: string) => {
    setError("");
    try {
      const response = await postJson("/api/machines/ai-tools", { tool: id, on: true });
      if (!response.ok) await throwApiError(response, "The tool could not be turned on.");
      const dataNext = await reload();
      setLoad({ status: "ready", data: dataNext });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The tool could not be turned on.");
    }
  };

  const signIn = async (id: string) => {
    if (!machine) return;
    setError("");
    const response = await postJson("/api/control/providers/login", {
      provider: id,
      channel: machine.id,
      computer: machine.computer,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setError(
        `${body.error ?? "Sign-in could not start."} Open ${APP_URL}/compute to finish it there.`,
      );
      return;
    }
    setError(`Finish signing in, then choose Check again. ${APP_URL}/compute`);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      const tag = (event.target as HTMLElement).tagName;
      if (tag !== "TEXTAREA" && tag !== "SELECT") {
        event.preventDefault();
        void start();
      }
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const root = panelRef.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-launch-choice]:not([disabled])")];
    if (!items.length) return;
    const current = items.findIndex((el) => el === document.activeElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = items[(current + delta + items.length) % items.length] ?? items[0];
    event.preventDefault();
    next?.focus();
  };

  if (startedAs) {
    return <LaunchStarted tool={startedAs} project={project?.name ?? ""} warning={startWarning} />;
  }

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      className={framed ? "ui-card-shell ui-launch-panel" : "ui-launch-panel ui-launch-panel-flush"}
      onKeyDown={onKeyDown}
    >
      <div className="ui-launch-head">
        <h2 className="ui-section-heading" id="new-session-title">
          New session
        </h2>
        <p className="ui-launch-hint">Enter starts. Arrows move. Ctrl+Shift+N opens this panel.</p>
      </div>

      {load.status === "loading" && <LaunchSkeleton />}
      {load.status === "error" && (
        <div className="flex flex-col gap-2">
          <p className="ui-error">{load.message}</p>
          <button
            type="button"
            className="ui-btn-secondary self-start"
            onClick={() => {
              setLoad({ status: "loading" });
              reload()
                .then((data) => setLoad({ status: "ready", data }))
                .catch((e: unknown) =>
                  setLoad({
                    status: "error",
                    message: e instanceof Error ? e.message : "The machines could not be read.",
                  }),
                );
            }}
          >
            Try again
          </button>
        </div>
      )}

      {data && (
        <>
          <section className="ui-launch-section" aria-labelledby="launch-machine-label">
            <h3 id="launch-machine-label" className="ui-micro-label">
              Machine
            </h3>
            <div className="ui-launch-list" role="listbox" aria-label="Machine">
              {data.machines.map((m) => (
                <MachineRow
                  key={launchMachineKey(m)}
                  machine={m}
                  blocked={projectBlockedOn(project, m)}
                  selected={machine !== null && launchMachineKey(machine) === launchMachineKey(m)}
                  onSelect={() => {
                    setMachineId(launchMachineKey(m));
                    if (lastCheckFailed(m) && !checking) void checkMachine(m);
                    setToolId(null);
                    setModelId(AUTO_CHOICE);
                    setEffortId(AUTO_CHOICE);
                  }}
                />
              ))}
            </div>
            {suggested.why && !machineId && !pinChannel ? (
              <p className="ui-launch-hint" data-testid="launch-why">
                {suggested.why}
              </p>
            ) : null}
          </section>

          <section className="ui-launch-section" aria-labelledby="launch-tool-label">
            <h3 id="launch-tool-label" className="ui-micro-label">
              AI tool
            </h3>
            <div className="ui-launch-list" role="listbox" aria-label="AI tool">
              {tools.map((t) => (
                <ToolRow
                  key={t.id}
                  tool={t}
                  selected={tool?.id === t.id}
                  checking={checking}
                  onSelect={() => {
                    if (!t.startable) return;
                    setToolId(t.id);
                    setModelId(AUTO_CHOICE);
                    setEffortId(AUTO_CHOICE);
                  }}
                  onTurnOn={() => void turnOn(t.id)}
                  onSignIn={() => void signIn(t.id)}
                  onCheck={() => machine && void checkMachine(machine)}
                />
              ))}
            </div>
            {machine?.extraTools.length ? (
              <p className="ui-launch-hint">
                Also on this machine, not started from here:{" "}
                {machine.extraTools.map((t) => t.label).join(", ")}.
              </p>
            ) : null}
          </section>

          <LaunchChoices
            id="model"
            label="Model"
            picked={modelId}
            onPick={setModelId}
            choices={[
              { id: AUTO_CHOICE, title: AUTO_MODEL_LABEL },
              ...(tool?.modelsUnavailable ? [] : modelChoices(tool)),
            ]}
            unavailable={tool?.modelsUnavailable ?? null}
            hint={
              tool?.budget ??
              (tool?.modelsReadAt
                ? `Model list read ${new Date(tool.modelsReadAt).toLocaleString("en-GB")}.`
                : null)
            }
          />

          {spec?.supportsEffort ? (
            <LaunchChoices
              id="effort"
              label="Effort"
              picked={effortId}
              onPick={setEffortId}
              choices={spec.efforts.map((c) => ({ id: c.id, title: c.label, detail: c.means }))}
              hint={effortId !== AUTO_CHOICE ? `The session starts on ${effortId} effort.` : null}
            />
          ) : null}

          {levels.length > 0 ? (
            <LaunchChoices
              id="permission"
              label="Permission"
              picked={permission}
              onPick={setPermissionId}
              choices={levels.map((id) => ({
                id,
                title: LAUNCH_PERMISSION_CHOICES[id].label,
                detail: `${LAUNCH_PERMISSION_CHOICES[id].means} ${LAUNCH_PERMISSION_CHOICES[id].risk}`,
              }))}
              hint={levelDefault?.why ?? null}
            />
          ) : null}

          <section className="ui-launch-section" aria-labelledby="launch-name-label">
            <h3 id="launch-name-label" className="ui-micro-label">
              Session name
            </h3>
            <input
              className="ui-input-compact"
              aria-labelledby="launch-name-label"
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              placeholder="Optional name"
              maxLength={80}
            />
          </section>

          <section className="ui-launch-section" aria-labelledby="launch-worktree-label">
            <h3 id="launch-worktree-label" className="ui-micro-label">
              Worktree
            </h3>
            {kept.length > 0 ? (
              <Segmented
                label="Worktree"
                value={worktreeChoice}
                onChange={(id) => setWorktreeChoice(id === "existing" ? "existing" : "new")}
                options={[
                  { id: "new", label: "New worktree" },
                  { id: "existing", label: "Existing worktree" },
                ]}
              />
            ) : null}
            {useKept ? (
              <label className="flex flex-col gap-1">
                <span className="ui-launch-hint">
                  The files as an ended session left them, on its branch.
                </span>
                <select
                  className="ui-input-compact"
                  aria-label="Existing worktree"
                  value={keptDir}
                  onChange={(e) => setWorktreeDir(e.target.value)}
                >
                  {kept.map((w) => (
                    <option key={w.folder} value={w.folder}>
                      {[
                        w.branch,
                        w.commit,
                        w.title,
                        w.endedAt ? timeAgo(Date.parse(w.endedAt)) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="ui-launch-hint">Start from this branch</span>
                <input
                  className="ui-input-compact"
                  value={baseBranch}
                  placeholder="The project's main branch"
                  onChange={(e) => setBaseBranch(e.target.value)}
                  maxLength={120}
                />
              </label>
            )}
          </section>

          <section className="ui-launch-section" aria-labelledby="launch-project-label">
            <h3 id="launch-project-label" className="ui-micro-label">
              Project
            </h3>
            {data.projects.length === 0 ? (
              <p className="text-sm text-text-secondary">
                Add a project first: a session works in a project&apos;s folder.{" "}
                <Link className="ui-link-subtle" href="/projects">
                  Add a project
                </Link>
              </p>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="sr-only">Project</span>
                <select
                  id="terminal-launch-project"
                  className="ui-input-compact"
                  value={project?.name ?? ""}
                  onChange={(e) => setProjectName(e.target.value)}
                >
                  {data.projects.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.title?.trim() || p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>

          {running.length > 0 && project && (
            <div className="ui-launch-existing">
              <p className="text-sm text-text-secondary">
                {full
                  ? `${projectTitle(project)} already has ${running.length} sessions, the most one project runs at once.`
                  : `${projectTitle(project)} already has a session.`}
              </p>
              <div className="ui-launch-existing-actions">
                {elsewhere && onOpenSession ? (
                  <button
                    type="button"
                    className="ui-btn-secondary"
                    onClick={() => onOpenSession(elsewhere)}
                  >
                    Open it
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ui-btn-primary"
                  onClick={() => void start()}
                  disabled={busy || !tool?.startable || !machine || Boolean(blocked) || full}
                >
                  {busy ? <Loader2 className="ui-spinner" /> : null}
                  Start another
                </button>
              </div>
            </div>
          )}

          {running.length === 0 && (
            <button
              type="button"
              className="ui-btn-primary self-start"
              onClick={() => void start()}
              disabled={busy || !project || !tool?.startable || !machine || Boolean(blocked)}
            >
              {busy ? <Loader2 className="ui-spinner" /> : null}
              Start
            </button>
          )}
          <WhyNoStart reason={tool && !tool.startable ? tool.reason : null} />
          <WhyNoStart reason={blocked ?? null} />
        </>
      )}
      {error && <p className="ui-error">{error}</p>}
    </div>
  );
}

function LaunchStarted({
  tool,
  project,
  warning,
}: {
  tool: string;
  project: string;
  warning: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p
        className="flex items-center justify-center gap-2 text-center text-sm text-text-secondary"
        role="status"
      >
        <Loader2 className="ui-spinner h-4 w-4 shrink-0" aria-hidden="true" />
        Opening {tool} in “{project}”. The session appears here in a moment.
      </p>
      {warning && (
        <p className="text-center text-sm text-text-secondary" role="status">
          {warning}
        </p>
      )}
    </div>
  );
}
