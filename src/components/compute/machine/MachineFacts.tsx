import Link from "next/link";
import type { MachineCard } from "@/app/api/machines/route";
import { Section, SectionHeading } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";
import { MACHINES_COPY } from "@/config/machines";
import { formatViewerDateTime } from "@/lib/dates";
import type { Fact } from "@/lib/machines/about";

const C = MACHINES_COPY.profile;

export function FactList({ facts }: { facts: readonly Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="ui-mfacts">
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the machine is made of, in calm groups. */
export function MachineFacts({ machine }: { machine: MachineCard }) {
  const { groups, missing } = machine.about;
  return (
    <>
      {groups.map((g, i) => (
        <section key={g.title}>
          <SectionHeading
            title={g.title}
            right={
              i === 0 ? <WhereFrom of="machine-profile" readAt={machine.lastSeen} /> : undefined
            }
          />
          <FactList facts={g.facts} />
        </section>
      ))}
      {missing && (
        <p className="text-sm text-text-secondary">
          {missing}{" "}
          <Link href="/download" className="underline underline-offset-2">
            {C.update}
          </Link>
        </p>
      )}
    </>
  );
}

/** Loki Desktop's version there, and when Loki first and last heard from it. */
export function MachineSeen({ machine }: { machine: MachineCard }) {
  const { desktop, firstSeen, look, osName, osUpdate } = machine.about;
  const facts: Fact[] = [];
  if (desktop)
    facts.push({
      label:
        osName && /^tlonix\b/i.test(osName.trim()) && machine.screen?.canShareScreen !== true
          ? "Loki agent"
          : C.desktop,
      value:
        osName && /^tlonix\b/i.test(osName.trim()) && desktop.behind
          ? `${desktop.version}, update with tlonix update`
          : `${desktop.version}, ${desktop.behind ? C.behind(desktop.latest) : C.latest}`,
    });
  else if (look !== "cloud")
    facts.push({
      label: C.desktop,
      value: machine.version ? `Not installed (agent ${machine.version})` : "Not installed",
    });
  if (osUpdate?.ready)
    facts.push({
      label: osName ?? "Tlonix",
      value: "Update ready",
    });
  if (firstSeen) facts.push({ label: C.firstSeen, value: formatViewerDateTime(firstSeen) });
  if (machine.lastSeen)
    facts.push({ label: C.lastSeen, value: formatViewerDateTime(machine.lastSeen) });
  if (facts.length === 0) return null;
  return (
    <Section
      title={C.seen}
      right={<WhereFrom of="machine-seen" readAt={machine.lastSeen} />}
      className="flex flex-col gap-3"
    >
      <FactList facts={facts} />
      {!desktop && look !== "cloud" && !machine.server && (
        <Link href="/download" className="ui-btn-secondary min-h-11 self-start">
          Install Loki Desktop
        </Link>
      )}
    </Section>
  );
}
