"use client";

import { useState } from "react";
import { Loader2, Play } from "lucide-react";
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

/**
 * Start an agent from the empty session view, in place.
 *
 * The empty state used to end in "go to Loki / go to Control" — the one page
 * whose whole job is the live session sent you elsewhere to create one. This
 * posts the same /api/agent/launch the Control launch modal uses, pinned to the
 * builder the user is currently looking at, so the session appears in the very
 * strip above this form within one poll.
 *
 * `activeProject` is the project the operator is already looking at. It used to
 * default to `projects[0]` — whichever project happened to sort first — while
 * the breadcrumb above said something else entirely, so the obvious click
 * started an agent in the wrong repository. The agent select was already
 * careful to honour `project.agentPref`; it was just reading the preference off
 * a project nobody had chosen.
 */
/**
 * Which project the launcher offers before the operator picks one.
 *
 * Pure and exported so the rule can be pinned without React: the bug it fixes
 * was invisible in every test that rendered nothing, and reads as a styling
 * choice on screen.
 */
export function preferredLaunchProject(
  projects: TerminalLaunchProject[],
  activeProject: string | null | undefined,
  /** Sessions already open, when the form is opened from inside one. Then a
   *  project that has none is the likelier ask: from the Orangecat session,
   *  "New session" opened on Orangecat with a warning and a primary button
   *  that started a duplicate (audit, 2026-11-12). */
  openTabs: readonly string[] = [],
): string {
  // Only when it is actually launchable — a project in scope but with no linked
  // directory cannot be started, and pre-selecting it would offer a button that
  // fails every time.
  const active =
    activeProject && projects.some((p) => p.name === activeProject) ? activeProject : null;
  const free = (name: string) => sessionsOfProject(openTabs, name).length === 0;
  if (active && free(active)) return active;
  return projects.find((p) => free(p.name))?.name ?? active ?? projects[0]?.name ?? "";
}

export function TerminalLaunch({
  projects,
  agents,
  defaultAgent,
  activeProject,
  channel,
  openTabs = [],
  reservedTabs = [],
  currentTab = null,
  onStarted,
  onOpenSession,
  framed = true,
  where = null,
}: {
  projects: TerminalLaunchProject[];
  /** Each agent, and whether it can start here (signed in, installed). */
  agents: { id: string; label: string; available?: boolean; availabilityReason?: string }[];
  defaultAgent: string | null;
  /** Null until the client knows it (SSR) or when no project is in scope. */
  activeProject?: string | null;
  channel: BuilderChannel;
  /** Sessions already open on this builder. Starting a project that has one
   *  opens a SECOND session beside it (its own worktree), never a replacement. */
  openTabs?: readonly string[];
  /** Tabs that must not be reused, including stopped lanes the index still
   *  lists (`loki~12d228a6`). Defaults to `openTabs`. */
  reservedTabs?: readonly string[];
  /** The session on screen when the form was opened, if any. */
  currentTab?: string | null;
  /** The tab the new session will appear as — the caller switches to it. */
  onStarted?: (tab: string, commandId?: string) => void;
  /** Go to a session that is already open instead of starting another. */
  onOpenSession?: (tab: string) => void;
  /** False inside a sheet, which is already the frame. */
  framed?: boolean;
  /** Where it runs, chosen in the form (Cloud / This computer); null where
   *  the place is already decided. */
  where?: {
    value: string;
    options: { id: string; label: string; disabledReason: string | null }[];
    onChange: (id: string) => void;
  } | null;
}) {
  const [projectOverride, setProjectOverride] = useState<string | null>(null);
  const [agentOverride, setAgentOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [startedAs, setStartedAs] = useState<string | null>(null);

  // DERIVED, not initial state. `activeProject` is null on the first render —
  // it comes from a store the server cannot read — and arrives a tick later.
  // A `useState(initialiser)` would capture that null forever and quietly go
  // back to picking the first project in the list, which is the bug this is
  // fixing. Same shape as the agent selection just below: the operator's own
  // pick wins, and until they make one the scope answers.
  const projectName =
    projectOverride ?? preferredLaunchProject(projects, activeProject, currentTab ? openTabs : []);
  const project = projects.find((p) => p.name === projectName) ?? null;
  // Per-project preference wins until the user explicitly picks an agent.
  const ready = (id: string) => agents.find((a) => a.id === id)?.available !== false;
  const preferred =
    agentOverride ??
    (project?.agentPref && agents.some((a) => a.id === project.agentPref)
      ? project.agentPref
      : (defaultAgent ?? agents[0]?.id ?? ""));
  // An agent that cannot start here is never the one picked for you.
  const agentId = ready(preferred) ? preferred : (agents.find((a) => ready(a.id))?.id ?? "");

  const whereControl = where && where.options.length > 1 && (
    <div className="flex flex-col gap-1">
      <span className="ui-micro-label">Runs on</span>
      <div className="ui-term-views self-start" role="radiogroup" aria-label="Runs on">
        {where.options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={where.value === o.id}
            disabled={Boolean(o.disabledReason)}
            title={o.disabledReason ?? undefined}
            className={where.value === o.id ? "ui-term-view-active" : "ui-term-view"}
            onClick={() => where.onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (projects.length === 0 || agents.length === 0) {
    // Not a blank form: say what is missing and where to get it.
    return (
      <div className="flex w-full flex-col gap-3 text-left">
        <h2 className="ui-section-heading">New session</h2>
        {whereControl}
        <p className="text-sm text-text-secondary">
          {agents.length === 0
            ? "No agent is set up on this machine yet. Sign one in from Settings → Agent."
            : "Add a project first: a session works in a project's folder."}
        </p>
        <a
          className="ui-btn-primary self-start"
          href={agents.length === 0 ? "/settings#agent" : "/projects"}
        >
          {agents.length === 0 ? "Sign in an agent" : "Add a project"}
        </a>
      </div>
    );
  }

  const running = project ? sessionsOfProject(openTabs, project.name) : [];
  const full = running.length > MAX_PARALLEL_LANES_PER_PROJECT;
  // "Go to its session" leads somewhere else; the one on screen is not that.
  const elsewhere = running.find((tab) => tab !== currentTab) ?? null;

  if (startedAs) {
    // A live state, drawn as one: it used to be a sentence with no spinner,
    // and read as a dead end until the session appeared (owner, 2026-10-19).
    return (
      <p
        className="flex items-center justify-center gap-2 text-center text-sm text-text-secondary"
        role="status"
      >
        <Loader2 className="ui-spinner h-4 w-4 shrink-0" aria-hidden="true" />
        Opening {startedAs} in “{projectName}” — the session appears here in a moment.
      </p>
    );
  }

  const start = async () => {
    if (!project || !agentId) return;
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
        agent: agentId,
        channel,
      });
      if (!response.ok) await throwApiError(response, "The session could not open.");
      const { commandId } = (await response.json()) as { commandId?: string };
      setStartedAs(agents.find((a) => a.id === agentId)?.label ?? agentId);
      onStarted?.(tab, commandId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Launch failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        framed
          ? "ui-card-shell mt-3 flex w-full max-w-xl flex-col gap-3 p-3 text-left"
          : "flex w-full flex-col gap-3 text-left"
      }
    >
      <h2 className="ui-section-heading">New session</h2>
      {whereControl}
      <div className="flex flex-col gap-1">
        <span className="ui-micro-label">Agent</span>
        <div
          className="ui-filter-chip-row ui-scroll-fade-right"
          role="radiogroup"
          aria-label="Agent"
        >
          {agents
            .filter((a) => a.available !== false)
            .map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={agentId === a.id}
                className={agentId === a.id ? "ui-chip-toggle-active" : "ui-chip-toggle"}
                onClick={() => setAgentOverride(a.id)}
              >
                {a.label}
              </button>
            ))}
        </div>
        {/* The rest in one quiet line, not a row of greyed-out choices. */}
        {agents.some((a) => a.available === false) && (
          <p className="text-xs text-text-tertiary">
            {/* Not installed here, or off for this account: Compute says
                which, and turns them on. */}
            Not ready here:{" "}
            {agents
              .filter((a) => a.available === false)
              .map((a) => a.label)
              .join(", ")}
            .{" "}
            <a className="ui-link-subtle" href="/compute">
              See Compute
            </a>
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3">
        <label className="flex flex-col gap-1">
          <span className="ui-micro-label">Project</span>
          <select
            id="terminal-launch-project"
            className="ui-input-compact"
            value={projectName}
            onChange={(e) => setProjectOverride(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.name} value={p.name}>
                {projectTitle(p)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {running.length > 0 && (
        <p className="text-xs text-text-secondary">
          {full
            ? `${projectTitle({ name: projectName })} already has ${running.length} sessions, the most one project runs at once. Close one to start another.`
            : `${projectTitle({ name: projectName })} already has a session. Another one works in its own copy, so the two never get in each other’s way.`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="ui-btn-primary"
          onClick={() => void start()}
          disabled={busy || !project || !agentId || full}
        >
          {busy ? <Loader2 className="ui-spinner" /> : <Play className="h-3.5 w-3.5" />}
          {running.length > 0 ? "Start another session" : "Start"}
        </button>
        {/* Never the session already on screen: the button only closed the
            sheet. */}
        {elsewhere && onOpenSession ? (
          <button
            type="button"
            className="ui-btn-secondary"
            onClick={() => onOpenSession(elsewhere)}
          >
            Go to its session
          </button>
        ) : null}
      </div>
      {error && <p className="ui-error">{error}</p>}
    </div>
  );
}
