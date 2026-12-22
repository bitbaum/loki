"use client";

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
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";
import {
  defaultLaunchPermission,
  LAUNCH_PERMISSION_CHOICES,
  launchPermissionsFor,
  type LaunchPermission,
} from "@/lib/permission-level";
import { Segmented } from "@/components/ui/segmented";
import { timeAgo } from "@/lib/dates";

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

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: LaunchOptions };

export function TerminalLaunch({
  activeProject,
  channel,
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
  const [baseBranch, setBaseBranch] = useState("main");
  const [worktreeChoice, setWorktreeChoice] = useState<"new" | "existing">("new");
  const [worktreeDir, setWorktreeDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [startedAs, setStartedAs] = useState<string | null>(null);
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

  useEffect(() => {
    let cancelled = false;
    reload()
      .then((data) => {
        if (cancelled) return;
        setLoad({ status: "ready", data });
        setMachineId((prev) => prev ?? data.recommended.machineId);
        setToolId((prev) => prev ?? data.recommended.toolId);
        setProjectName((prev) => prev ?? data.recommended.project);
        setModelId(AUTO_CHOICE);
        setEffortId(AUTO_CHOICE);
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
  }, [reload]);

  const data = load.status === "ready" ? load.data : null;
  const machine = data?.machines.find((m) => m.id === machineId) ?? data?.machines[0] ?? null;
  const tools = machine?.tools ?? [];
  const pickedToolId =
    toolId && tools.some((t) => t.id === toolId && t.startable)
      ? toolId
      : machine
        ? pickLaunchTool(
            machine.tools.map((t) => ({ id: t.id, ready: t.startable, lastResort: t.lastResort })),
            toolId,
          )
        : "";
  const tool = tools.find((t) => t.id === pickedToolId) ?? null;
  const checkFailed = tools.some((t) => t.state === "check_failed");
  useEffect(() => {
    if (!checkFailed || checking || !machine) return;
    void checkAgain();
    // Once per dialog open, when a tool's last check failed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkFailed, machine?.id]);
  const project =
    data?.projects.find((p) => p.name === (projectName ?? data.recommended.project)) ??
    data?.projects[0] ??
    null;
  const machineTabs = machine?.sessions.length ? machine.sessions : openTabs;
  const running = project ? sessionsOfProject(machineTabs, project.name) : [];
  const elsewhere = running.find((tab) => tab !== currentTab) ?? running[0] ?? null;
  const full = running.length > MAX_PARALLEL_LANES_PER_PROJECT;
  const spec = tool ? launchTool(tool.id) : undefined;

  const levels = launchPermissionsFor(tool?.id);
  const levelDefault = defaultLaunchPermission({
    tool: tool?.id,
    isOwner: data?.ownerDefaults ?? false,
  });
  const permission =
    permissionId && levels.includes(permissionId) ? permissionId : (levelDefault?.level ?? null);
  const kept = (data?.worktrees ?? []).filter(
    (w) => w.project === project?.name && w.machineId === machine?.id,
  );
  const useKept = worktreeChoice === "existing" && kept.length > 0;
  const keptDir = kept.some((w) => w.folder === worktreeDir) ? worktreeDir : kept[0]?.folder;

  const start = async () => {
    if (!project || !tool?.startable || !machine || machine.disabledReason) return;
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
        dir: project.dir,
        agent: tool.id,
        channel: machine.id,
        ...(modelId !== AUTO_CHOICE ? { model: modelId } : {}),
        ...(sessionName.trim() ? { name: sessionName.trim() } : {}),
        ...(useKept && keptDir
          ? { worktreeDir: keptDir }
          : baseBranch.trim()
            ? { baseBranch: baseBranch.trim() }
            : {}),
        ...(effortId !== AUTO_CHOICE ? { effort: effortId } : {}),
        ...(permission ? { permission } : {}),
      });
      if (!response.ok) await throwApiError(response, "The session could not open.");
      const { commandId } = (await response.json()) as { commandId?: string };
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

  const checkAgain = async () => {
    if (!machine) return;
    setChecking(true);
    setError("");
    try {
      const response = await postJson("/api/machines/ai-tools/check", { machine: machine.id });
      if (!response.ok) await throwApiError(response, "The check did not start.");
      const { resultUrl } = (await response.json()) as { resultUrl?: string };
      if (resultUrl) {
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          const poll = await fetch(resultUrl, { cache: "no-store" });
          const body = (await poll.json().catch(() => ({}))) as { status?: string; error?: string };
          if (body.status === "ready") break;
          if (body.status === "error") throw new Error(body.error ?? "The check failed.");
        }
      }
      const dataNext = await reload();
      setLoad({ status: "ready", data: dataNext });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The check failed.");
    } finally {
      setChecking(false);
    }
  };

  const signIn = async (id: string) => {
    if (!machine) return;
    setError("");
    const response = await postJson("/api/control/providers/login", {
      provider: id,
      channel: machine.id,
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
    return (
      <p
        className="flex items-center justify-center gap-2 text-center text-sm text-text-secondary"
        role="status"
      >
        <Loader2 className="ui-spinner h-4 w-4 shrink-0" aria-hidden="true" />
        Opening {startedAs} in “{project?.name ?? ""}” — the session appears here in a moment.
      </p>
    );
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
                  key={m.id}
                  machine={m}
                  selected={machine?.id === m.id}
                  onSelect={() => {
                    if (m.disabledReason) return;
                    setMachineId(m.id);
                    setToolId(null);
                    setModelId(AUTO_CHOICE);
                    setEffortId(AUTO_CHOICE);
                  }}
                />
              ))}
            </div>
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
                  onCheck={() => void checkAgain()}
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

          <section className="ui-launch-section" aria-labelledby="launch-model-label">
            <h3 id="launch-model-label" className="ui-micro-label">
              Model
            </h3>
            <div className="ui-launch-list" role="listbox" aria-label="Model">
              <button
                type="button"
                role="option"
                data-launch-choice=""
                aria-selected={modelId === AUTO_CHOICE}
                className={modelId === AUTO_CHOICE ? "ui-launch-row-active" : "ui-launch-row"}
                onClick={() => setModelId(AUTO_CHOICE)}
              >
                <span className="ui-launch-row-title">{AUTO_MODEL_LABEL}</span>
              </button>
              {tool?.modelsUnavailable ? (
                <p className="ui-launch-reason">{tool.modelsUnavailable}</p>
              ) : (
                tool?.models.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    data-launch-choice=""
                    aria-selected={modelId === id}
                    className={modelId === id ? "ui-launch-row-active" : "ui-launch-row"}
                    onClick={() => setModelId(id)}
                  >
                    <span className="ui-launch-row-title">{id}</span>
                  </button>
                ))
              )}
            </div>
            {tool?.modelsReadAt ? (
              <p className="ui-launch-hint">
                Model list read {new Date(tool.modelsReadAt).toLocaleString("en-GB")}.
              </p>
            ) : null}
          </section>

          {spec?.supportsEffort ? (
            <section className="ui-launch-section" aria-labelledby="launch-effort-label">
              <h3 id="launch-effort-label" className="ui-micro-label">
                Effort
              </h3>
              <div className="ui-launch-list" role="listbox" aria-label="Effort">
                {spec.efforts.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    role="option"
                    data-launch-choice=""
                    aria-selected={effortId === choice.id}
                    className={effortId === choice.id ? "ui-launch-row-active" : "ui-launch-row"}
                    onClick={() => setEffortId(choice.id)}
                  >
                    <span className="ui-launch-row-title">{choice.label}</span>
                    <span className="ui-launch-row-detail">{choice.means}</span>
                  </button>
                ))}
              </div>
              {effortId !== AUTO_CHOICE ? (
                <p className="ui-launch-hint">The session starts on {effortId} effort.</p>
              ) : null}
            </section>
          ) : null}

          {levels.length > 0 ? (
            <section className="ui-launch-section" aria-labelledby="launch-permission-label">
              <h3 id="launch-permission-label" className="ui-micro-label">
                Permission
              </h3>
              <div className="ui-launch-list" role="listbox" aria-label="Permission">
                {levels.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    data-launch-choice=""
                    aria-selected={permission === id}
                    className={permission === id ? "ui-launch-row-active" : "ui-launch-row"}
                    onClick={() => setPermissionId(id)}
                  >
                    <span className="ui-launch-row-title">
                      {LAUNCH_PERMISSION_CHOICES[id].label}
                    </span>
                    <span className="ui-launch-row-detail">
                      {LAUNCH_PERMISSION_CHOICES[id].means}
                    </span>
                  </button>
                ))}
              </div>
              {levelDefault ? <p className="ui-launch-hint">{levelDefault.why}</p> : null}
            </section>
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
                      {[w.title, w.endedAt ? timeAgo(Date.parse(w.endedAt)) : null]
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
                  disabled={
                    busy || !tool?.startable || !machine || Boolean(machine.disabledReason) || full
                  }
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
              disabled={
                busy || !project || !tool?.startable || !machine || Boolean(machine.disabledReason)
              }
            >
              {busy ? <Loader2 className="ui-spinner" /> : null}
              Start
            </button>
          )}
          {tool && !tool.startable ? (
            <p className="ui-launch-reason">Start is off: {tool.reason}</p>
          ) : null}
          {machine?.disabledReason ? (
            <p className="ui-launch-reason">Start is off: {machine.disabledReason}</p>
          ) : null}
        </>
      )}
      {error && <p className="ui-error">{error}</p>}
    </div>
  );
}

function LaunchSkeleton() {
  return (
    <div className="ui-launch-skeleton" aria-busy="true" aria-live="polite">
      <p className="sr-only">Reading machines and AI tools</p>
      {["Machine", "AI tool", "Model", "Project"].map((label) => (
        <div key={label} className="ui-launch-section">
          <div className="ui-launch-skel-label" />
          <div className="ui-launch-skel-row" />
          <div className="ui-launch-skel-row" />
        </div>
      ))}
    </div>
  );
}

function MachineRow({
  machine,
  selected,
  onSelect,
}: {
  machine: LaunchMachineView;
  selected: boolean;
  onSelect: () => void;
}) {
  const detail = [
    machine.online ? "Online" : "Offline",
    machine.memoryLabel,
    machine.sessionCount === 1 ? "1 session" : `${machine.sessionCount} sessions`,
    machine.readyTools.length ? `${machine.readyTools.join(", ")} ready` : "No tool ready",
    machine.disabledReason ? null : machine.lastSeenLabel,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      role="option"
      data-launch-choice=""
      aria-selected={selected}
      disabled={Boolean(machine.disabledReason)}
      title={machine.disabledReason ?? undefined}
      className={
        machine.disabledReason
          ? "ui-launch-row-disabled"
          : selected
            ? "ui-launch-row-active"
            : "ui-launch-row"
      }
      onClick={onSelect}
    >
      <span className="ui-launch-row-title">{machine.name}</span>
      <span className="ui-launch-row-detail">{detail}</span>
      {machine.disabledReason ? (
        <span className="ui-launch-reason">{machine.disabledReason}</span>
      ) : null}
    </button>
  );
}

function ToolRow({
  tool,
  selected,
  checking,
  onSelect,
  onTurnOn,
  onSignIn,
  onCheck,
}: {
  tool: LaunchToolView;
  selected: boolean;
  checking: boolean;
  onSelect: () => void;
  onTurnOn: () => void;
  onSignIn: () => void;
  onCheck: () => void;
}) {
  return (
    <div className={selected ? "ui-launch-tool-active" : "ui-launch-tool"}>
      <button
        type="button"
        role="option"
        data-launch-choice=""
        aria-selected={selected}
        disabled={!tool.startable}
        title={tool.startable ? undefined : tool.reason}
        className="ui-launch-tool-pick"
        onClick={onSelect}
      >
        <span className="ui-launch-row-title">{tool.label}</span>
        <span className="ui-launch-row-detail">{tool.reason}</span>
      </button>
      {tool.action === "turn_on" ? (
        <button type="button" className="ui-btn-secondary" onClick={onTurnOn}>
          Turn on
        </button>
      ) : null}
      {tool.action === "sign_in" ? (
        <button type="button" className="ui-btn-secondary" onClick={onSignIn}>
          Sign in
        </button>
      ) : null}
      {tool.action === "check_again" ? (
        <button type="button" className="ui-btn-secondary" onClick={onCheck} disabled={checking}>
          {checking ? "Checking…" : "Check again"}
        </button>
      ) : null}
    </div>
  );
}
