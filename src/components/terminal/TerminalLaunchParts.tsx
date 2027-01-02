import { Segmented } from "@/components/ui/segmented";
import type { LaunchMachineView, LaunchWorktreeView } from "@/lib/agents/launch-options";
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";
import { timeAgo } from "@/lib/dates";

/** What tells two choices apart: the computer, or the machine when it has no id. */
export const launchMachineKey = (m: Pick<LaunchMachineView, "id" | "computer">): string =>
  m.computer ?? m.id;

/** One question of the form with one answer: a model, an effort, a permission. */
export function LaunchChoices<T extends string>({
  id,
  label,
  choices,
  picked,
  onPick,
  unavailable = null,
  hint = null,
}: {
  id: string;
  label: string;
  choices: readonly { id: T; title: string; detail?: string }[];
  picked: T | null;
  onPick: (id: T) => void;
  /** Why the rest of the list is missing, in the list's place. */
  unavailable?: string | null;
  hint?: string | null;
}) {
  return (
    <section className="ui-launch-section" aria-labelledby={`launch-${id}-label`}>
      <h3 id={`launch-${id}-label`} className="ui-micro-label">
        {label}
      </h3>
      <div className="ui-launch-list" role="listbox" aria-label={label}>
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            role="option"
            data-launch-choice=""
            aria-selected={picked === choice.id}
            className={picked === choice.id ? "ui-launch-row-active" : "ui-launch-row"}
            onClick={() => onPick(choice.id)}
          >
            <span className="ui-launch-row-title">{choice.title}</span>
            {choice.detail ? <span className="ui-launch-row-detail">{choice.detail}</span> : null}
          </button>
        ))}
        {unavailable ? <p className="ui-launch-reason">{unavailable}</p> : null}
      </div>
      {hint ? <p className="ui-launch-hint">{hint}</p> : null}
    </section>
  );
}

export function LaunchSkeleton() {
  return (
    <div className="ui-launch-skeleton" aria-busy="true" aria-live="polite">
      <p className="sr-only">Reading machines and AI tools</p>
      {["Project", "AI tool"].map((label) => (
        <div key={label} className="ui-launch-section">
          <div className="ui-launch-skel-label" />
          <div className="ui-launch-skel-row" />
          <div className="ui-launch-skel-row" />
        </div>
      ))}
    </div>
  );
}

export function MachineRow({
  machine,
  blocked = null,
  selected,
  onSelect,
}: {
  machine: LaunchMachineView;
  /** Why the chosen project cannot start here. */
  blocked?: string | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const off = machine.disabledReason ?? blocked;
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
      disabled={Boolean(off)}
      title={off ?? undefined}
      className={
        off ? "ui-launch-row-disabled" : selected ? "ui-launch-row-active" : "ui-launch-row"
      }
      onClick={onSelect}
    >
      <span className="ui-launch-row-title">{machine.name}</span>
      <span className="ui-launch-row-detail">{detail}</span>
      {(off ?? machine.wait) ? (
        <span className="ui-launch-reason">
          {off ?? `${machine.wait} It starts by itself then.`}
        </span>
      ) : null}
    </button>
  );
}

export function ToolRow({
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

/** The reason the Start button is off, or nothing. */
export function WhyNoStart({ reason }: { reason: string | null | undefined }) {
  return reason ? <p className="ui-launch-reason">Start is off: {reason}</p> : null;
}

/** Where it works: a new copy from a branch, or one an ended session left. */
export function WorktreeChoice({
  kept,
  useKept,
  keptDir,
  onUseKept,
  onKeptDir,
  baseBranch,
  onBaseBranch,
}: {
  kept: readonly LaunchWorktreeView[];
  useKept: boolean;
  keptDir: string | undefined;
  onUseKept: (kept: boolean) => void;
  onKeptDir: (folder: string) => void;
  baseBranch: string;
  onBaseBranch: (branch: string) => void;
}) {
  return (
    <section className="ui-launch-section" aria-labelledby="launch-worktree-label">
      <h3 id="launch-worktree-label" className="ui-micro-label">
        Worktree
      </h3>
      {kept.length > 0 ? (
        <Segmented
          label="Worktree"
          value={useKept ? "existing" : "new"}
          onChange={(id) => onUseKept(id === "existing")}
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
            onChange={(e) => onKeptDir(e.target.value)}
          >
            {kept.map((w) => (
              <option key={w.folder} value={w.folder}>
                {[w.branch, w.commit, w.title, w.endedAt ? timeAgo(Date.parse(w.endedAt)) : null]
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
            onChange={(e) => onBaseBranch(e.target.value)}
            maxLength={120}
          />
        </label>
      )}
    </section>
  );
}
