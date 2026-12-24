import type { LaunchMachineView } from "@/lib/agents/launch-options";
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";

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
