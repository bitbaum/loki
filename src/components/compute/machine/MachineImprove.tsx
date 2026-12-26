import type { MachineCard } from "@/app/api/machines/route";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Section } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";
import { MACHINES_COPY } from "@/config/machines";
import type { Improvement, PartCheck } from "@/lib/machines/improve";
import type { ProgramUse } from "@/lib/machines/strain";

const C = MACHINES_COPY.profile.improve;

const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/** The best way to make this computer better, and why Loki says so (R130). */
export function MachineImprove({ machine }: { machine: MachineCard }) {
  const { improve, strain, evig } = machine.about;
  if (!improve || !strain) return null;
  return (
    <Section
      title={C.title}
      right={<WhereFrom of="machine-strain" readAt={machine.lastSeen} />}
      className="flex flex-col gap-3"
    >
      <div className="ui-mrow flex-col gap-3 p-4">
        <h3 className="text-base font-medium text-text-primary">{improve.headline}</h3>
        <p className="text-sm text-text-secondary">{improve.why}</p>
        {improve.best && <Way way={improve.best} label={improve.other ? C.best : null} />}
        {improve.other && <Way way={improve.other} label={C.other} />}
        {improve.free && <p className="text-sm text-text-secondary">{improve.free}</p>}
        {improve.unknown && <p className="text-sm text-text-secondary">{improve.unknown}</p>}
        {improve.checks.length > 0 && (
          <dl className="flex flex-col gap-3">
            {improve.checks.map((check) => (
              <Check key={check.part} check={check} />
            ))}
          </dl>
        )}
      </div>
      {evig && (
        <div className="flex flex-col gap-2">
          <a
            href={evig}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-btn-primary min-h-11 self-start"
          >
            {C.evig}
          </a>
          <p className="text-xs text-text-tertiary">{C.evigNote}</p>
        </div>
      )}
      <Programs title={C.now} programs={strain.now} />
      <Programs title={C.most} programs={strain.most} />
    </Section>
  );
}

function Way({ way, label }: { way: Improvement; label: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      {label && <p className="text-xs text-text-tertiary">{label}</p>}
      <p className="text-sm font-medium text-text-primary">{way.title}</p>
      <p className="text-sm text-text-primary">{way.buy}</p>
      <p className="text-sm text-text-secondary">{way.gives}</p>
    </div>
  );
}

function Check({ check }: { check: PartCheck }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="flex justify-between gap-3 text-sm">
        <span className="font-medium text-text-primary">{check.part}</span>
        <span className={check.state === "bad" ? "text-status-warning" : "text-text-tertiary"}>
          {C.state[check.state]}
        </span>
      </dt>
      <dd className="text-sm text-text-secondary">{check.says}</dd>
    </div>
  );
}

function Programs({ title, programs }: { title: string; programs: readonly ProgramUse[] }) {
  const largest = programs[0]?.mb;
  if (!largest) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-text-primary">{title}</h3>
      <ul className="flex flex-col gap-2">
        {programs.map((p) => (
          <li key={p.name} className="flex flex-col gap-1">
            <span className="flex justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-text-primary">{p.name}</span>
              <span className="shrink-0 tabular-nums text-text-secondary">{size(p.mb)}</span>
            </span>
            <ProgressBar
              label={`${p.name}: ${size(p.mb)}`}
              className="ui-mrow-bar"
              value={(p.mb / largest) * 100}
              minPercent={2}
              tone="neutral"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
