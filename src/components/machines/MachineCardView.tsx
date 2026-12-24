"use client";

import { useState } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { MachineCard, MachineTool } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { NAV } from "@/config/navigation";
import { ownerClock as clock } from "@/lib/status/model";
import { postJson } from "@/lib/api/fetch";
import { ToolSignInSteps, useToolSignIn } from "./ToolSignIn";
import { healCheckWords } from "@/lib/heal-check";
import { cn } from "@/lib/utils";
import { WhereFrom } from "@/components/ui/where-from";
import { CleanupPanel } from "./CleanupPanel";
import { LimitsPanel } from "./LimitsPanel";
import { MACHINE_NOT_CONNECTED } from "@/lib/status/model";

function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129_600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} days ago`;
}

/** One machine Loki works on: on or not, its size, what it is working on,
 *  and the AI tools there — each one a person can switch, switchable here. */
export function MachineCardView({
  m,
  icon: Icon,
  onChange,
  bare = false,
}: {
  m: MachineCard;
  icon: LucideIcon;
  onChange: () => void;
  /** Inside a list row that already shows the name, state and sessions. */
  bare?: boolean;
}) {
  return (
    <section
      className={cn(!bare && "ui-machine", bare && "flex flex-col gap-3")}
      aria-label={bare ? `${m.name}, in detail` : m.name}
    >
      {!bare && (
        <header className="ui-machine-head">
          <Icon className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="ui-machine-name">{m.name}</h2>
            <p className="ui-machine-kind">{m.kind}</p>
          </div>
          <span className={cn("ui-machine-state", m.online && "ui-machine-state-on")}>
            <span
              className={cn(
                "ui-dot",
                // Reporting with its connection down is a warning, not a green light.
                m.online ? (m.takesWork ? "ui-dot-positive" : "ui-dot-warning") : "ui-dot-neutral",
              )}
              aria-hidden="true"
            />
            {m.online ? (m.takesWork ? "Online" : MACHINE_NOT_CONNECTED) : "Off"}
          </span>
        </header>
      )}

      <dl className="ui-machine-facts">
        <dt>
          {C.facts.size} <WhereFrom of="machine-size" readAt={m.lastSeen} />
        </dt>
        <dd>{m.size ?? C.facts.notReported}</dd>
        {m.busy && (
          <>
            <dt>
              {C.facts.busy} <WhereFrom of="machine-busy" readAt={m.lastSeen} />
            </dt>
            <dd>{m.busy}</dd>
          </>
        )}
        {/* Online is the live connection; the rest is the machine's last
            full report, every 5 minutes. "Online · seen 20 min ago" read
            as a contradiction (G, 7 Dec 2026). */}
        <dt>
          {m.takesWork ? C.facts.connected : C.facts.lastSeen}{" "}
          <WhereFrom of="machine-seen" readAt={m.lastSeen} />
        </dt>
        <dd>
          {m.takesWork ? C.facts.now : ago(m.lastSeen)}
          {m.version
            ? m.id === "cloud"
              ? ` · version ${m.version}`
              : ` · Loki Desktop ${m.version}`
            : ""}
        </dd>
        {/* As the machine measured them. A reading it did not send says so:
            missing is never shown as zero (redesign PRD 2.1, 7.3.1). */}
        {(m.id !== "cloud" || m.disk || m.memory) && (
          <>
            <dt>
              {C.facts.disk} <WhereFrom of="machine-disk" readAt={m.lastSeen} />
            </dt>
            <dd>{m.disk ?? C.facts.readingMissing}</dd>
            <dt>
              {C.facts.memory} <WhereFrom of="machine-memory" readAt={m.lastSeen} />
            </dt>
            <dd>
              {m.memory ?? C.facts.readingMissing}
              {m.swap ? ` · ${m.swap}` : ""}
            </dd>
          </>
        )}
        {m.runnerLimits && (
          <>
            <dt>
              Builder limits <WhereFrom of="machine-limits" readAt={m.lastSeen} />
            </dt>
            <dd>
              {m.runnerLimits.workingMax} working · {m.runnerLimits.liveMax} open ·{" "}
              {m.runnerLimits.minAvailableMb} MB free required · {m.runnerLimits.boxMemoryMb} MB per
              session
              <span className="block text-xs text-text-tertiary">
                Tool detection {m.runnerLimits.agentDetectSeconds}s · AI tool check{" "}
                {m.runnerLimits.providerProbeSeconds}s · input pickup{" "}
                {m.runnerLimits.injectPickupSeconds}s
              </span>
              <LimitsPanel machineId={m.id} now={m.runnerLimits} />
            </dd>
          </>
        )}
        {m.healCheck && (
          <>
            <dt>
              Self-check <WhereFrom of="machine-heal-check" readAt={m.healCheck.at} />
            </dt>
            <dd className={m.healCheck.ok ? undefined : "text-status-warning"}>
              {healCheckWords(m.healCheck)}
            </dd>
          </>
        )}
        {m.memoryRemedy && (
          <>
            <dt>
              Last freed <WhereFrom of="machine-freed" readAt={m.memoryRemedy.at} />
            </dt>
            <dd>
              {m.memoryRemedy.line}{" "}
              <span className="text-text-tertiary">{ago(m.memoryRemedy.at)}</span>
            </dd>
          </>
        )}
        {/* What is installed, with the time it was read, and the rule for
            what is not (redesign PRD 7.11, R12.7). Loki Cloud's is the
            owner's to see, like its other readings. */}
        {(m.id !== "cloud" || m.software) && (
          <>
            <dt>
              {C.facts.software} <WhereFrom of="machine-software" readAt={m.lastSeen} />
            </dt>
            <dd>
              {m.software ? (
                <>
                  {m.software.installed}
                  <span className="block text-xs text-text-tertiary">
                    {[m.software.missing, m.software.read, C.facts.installs]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </>
              ) : (
                C.facts.softwareMissing
              )}
            </dd>
          </>
        )}
        {/* Every session of every AI tool there, as the tools report them:
            the ones Loki did not start are in it too (PRD 6.5.1 point 5). */}
        {m.reported && (
          <>
            <dt>
              {C.facts.allSessions} <WhereFrom of="machine-sessions" readAt={m.lastSeen} />
            </dt>
            <dd>
              {m.reported.line}
              <span className="block text-xs text-text-tertiary">read {m.reported.read}</span>
              {m.reported.rows.length > 0 && (
                <ul className="ui-machine-census">
                  {m.reported.rows.map(([name, tool, state, folder], i) => (
                    <li key={i}>
                      <span className="font-medium text-text-primary">{name}</span>
                      <span>
                        {tool} · {state}
                      </span>
                      <span className="ui-machine-census-folder">{folder}</span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </>
        )}
        {m.containers && (
          <>
            <dt>
              {C.facts.containers} <WhereFrom of="machine-containers" readAt={m.lastSeen} />
            </dt>
            <dd>{m.containers}</dd>
          </>
        )}
        <dt>
          {C.facts.working} <WhereFrom of="machine-sessions" readAt={m.lastSeen} />
        </dt>
        <dd>
          {m.sessions.length === 0
            ? C.facts.nothing
            : `${m.sessions.length} session${m.sessions.length === 1 ? "" : "s"}`}
        </dd>
      </dl>

      {m.care.length > 0 && (
        <ul className="ui-machine-care" aria-label={C.facts.care}>
          {m.care.map((c) => (
            <li key={c.text} className={cn(c.level === "bad" && "ui-machine-care-bad")}>
              {c.text}
            </li>
          ))}
        </ul>
      )}

      {!bare && m.sessionRows.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="ui-machine-engines-title">{C.facts.sessions}</h3>
          <ul className="ui-machine-engines" aria-label={C.facts.sessions}>
            {m.sessionRows.map((s) => (
              <li key={s.tab} className="ui-machine-session">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-text-primary">{s.name}</span>
                  <span className="block truncate text-xs text-text-tertiary">
                    {[s.aiTool ?? C.facts.aiToolMissing, s.model, s.line]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Link
                  href={`/terminal?source=${m.id === "cloud" ? "cloud" : "machine"}&tab=${encodeURIComponent(s.tab)}`}
                  className="ui-btn-ghost min-h-11 px-3 text-xs"
                  aria-label={`${C.facts.openSession} ${s.name}`}
                >
                  {C.facts.openSession}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!bare &&
        m.unnamedSessions?.map((line) => (
          <p key={line} className="text-xs text-text-tertiary">
            {line}
          </p>
        ))}

      {m.lastCleanup !== undefined && (
        <CleanupPanel
          machineId={m.id}
          computer={m.computer}
          last={m.lastCleanup}
          onDone={onChange}
        />
      )}

      {m.queue && <QueueView queue={m.queue} readAt={m.lastSeen} />}

      {m.tools.length > 0 && (
        <div className="flex flex-col gap-2">
          <div>
            <h3 className="ui-machine-engines-title">
              {C.tools.title} <WhereFrom of="machine-tools" readAt={m.lastSeen} />
            </h3>
            <p className="text-xs text-text-tertiary">{C.tools.why}</p>
          </div>
          <ul className="ui-machine-engines" aria-label={C.tools.title}>
            {m.tools.map((t) => (
              <ToolRow
                key={t.id}
                t={t}
                onChange={onChange}
                terminalHref={`/terminal?source=${m.id === "cloud" ? "cloud" : "machine"}`}
                machineId={m.id}
                computer={m.computer}
              />
            ))}
          </ul>
        </div>
      )}

      {m.tools.length > 0 && (
        <p className="text-xs text-text-tertiary">
          {C.tools.paidBy}{" "}
          <Link href={NAV.models.href} className="underline underline-offset-2">
            {C.tools.modelsLink}
          </Link>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/terminal?source=${m.id === "cloud" ? "cloud" : "machine"}`}
          className="ui-btn-secondary min-h-11"
        >
          Open its terminal
        </Link>
        <CheckAiToolsButton
          machineId={m.id}
          computer={m.computer}
          lastSeen={m.lastSeen}
          onDone={onChange}
        />
      </div>
    </section>
  );
}

/**
 * Ask this machine to re-probe every AI tool, then reload the new report.
 * Shows Checking… while it waits, and a clear error if the runner does not
 * answer in time.
 */
export function CheckAiToolsButton({
  machineId,
  computer,
  lastSeen,
  onDone,
}: {
  machineId: "cloud" | "local";
  /** Which of the person's computers is asked; no other one answers. */
  computer?: string;
  lastSeen: string | null;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const check = async () => {
    setBusy(true);
    setError(null);
    const started = Date.now();
    try {
      const r = await postJson("/api/machines/ai-tools/check", {
        machine: machineId,
        ...(computer ? { computer } : {}),
      }).catch(() => null);
      const j = (await r?.json().catch(() => null)) as {
        ok?: boolean;
        resultUrl?: string;
        error?: string;
      } | null;
      if (!r?.ok || !j?.resultUrl) {
        setError(j?.error ?? C.tools.checkNoAnswer);
        return;
      }
      while (Date.now() - started < C.tools.checkWaitMs) {
        await pause(1500);
        const a = (await fetch(j.resultUrl)
          .then((x) => (x.ok ? x.json() : null))
          .catch(() => null)) as { status?: string; error?: string } | null;
        if (a?.status === "ready") {
          onDone();
          return;
        }
        if (a?.status === "error") {
          setError(a.error ?? C.tools.checkNoAnswer);
          onDone();
          return;
        }
      }
      setError(C.tools.checkNoAnswer);
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="ui-btn-secondary min-h-11" onClick={check} disabled={busy}>
        {busy ? C.tools.checking : C.tools.checkNow}
      </button>
      {error ? (
        <span className="text-xs text-status-warning" role="status">
          {error}
        </span>
      ) : lastSeen ? (
        <span className="text-xs text-text-tertiary" role="status">
          {C.tools.readAt(clock(Date.parse(lastSeen)))}
        </span>
      ) : null}
    </>
  );
}

/** What runs on this machine now and what waits, oldest first. */
export function QueueView({
  queue,
  readAt,
}: {
  queue: NonNullable<MachineCard["queue"]>;
  readAt: string | null;
}) {
  const idle = !queue.running && queue.waiting.length === 0;
  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="ui-machine-engines-title">
          {C.queue.title} <WhereFrom of="machine-queue" readAt={readAt} />
        </h3>
        <p className="text-xs text-text-tertiary">{C.queue.why}</p>
      </div>
      {idle ? (
        <p className="text-sm text-text-secondary">{C.queue.idle}</p>
      ) : (
        <ol className="ui-machine-engines" aria-label={C.queue.title}>
          {queue.running && (
            <li className="ui-machine-engine">
              <span className="ui-machine-engine-name">{queue.running.what}</span>
              <span className="ui-machine-engine-status text-status-positive">
                {C.queue.running} · {ago(queue.running.since).replace(" ago", "")}
              </span>
            </li>
          )}
          {queue.waiting.map((w, i) => (
            <li key={`${w.what}-${w.since}`} className="ui-machine-engine">
              <span className="ui-machine-engine-name">{w.what}</span>
              <span className="ui-machine-engine-status">
                {C.queue.waiting} · {i + 1} in line · {ago(w.since).replace(" ago", "")}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function ToolRow({
  t,
  onChange,
  terminalHref,
  machineId,
  computer,
}: {
  t: MachineTool;
  onChange: () => void;
  /** Which machine the sign-in runs on. Without it the row offers none. */
  machineId?: "cloud" | "local";
  /** Which of the person's computers, when it is one of several. */
  computer?: string;
  /** Where this machine's terminal opens: the place a tool is installed or signed in. */
  terminalHref?: string;
}) {
  // Every state that is not "working" ends in something to press.
  const signIn = useToolSignIn(t.id, machineId, onChange, computer);
  const offersSignIn = Boolean(machineId && t.signIn);
  const needsTerminal =
    terminalHref &&
    !offersSignIn &&
    !t.switchable &&
    t.tone !== "positive" &&
    t.status !== "Not reported";
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      await postJson("/api/machines/ai-tools", { tool: t.id, on: !t.on });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="ui-machine-engine">
      {/* Name and state on one line, what it means under it, the one thing
          to press at the right. At 390 px the state used to be cut to
          "Signed…" between the name and the button. */}
      <span className="min-w-0 flex-1 py-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="ui-machine-engine-name">{t.label}</span>
          <span
            className={cn(
              "text-xs text-text-tertiary",
              t.tone === "positive" && "text-status-positive",
              t.tone === "warning" && "text-status-warning",
            )}
          >
            {t.status}
          </span>
          {t.use && <span className="text-xs text-text-secondary">{t.use}</span>}
        </span>
        {/* What pays for it and when it last really answered, or what to do
            about it, as this machine reported (redesign PRD 7.2). */}
        {(t.facts || t.note) && (
          <span className="block text-xs text-text-tertiary">
            {[t.facts, t.note && t.note.charAt(0).toUpperCase() + t.note.slice(1)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {[t.version, t.models, t.newModels, t.commands, ...(t.limits ?? [])].map(
          (line) =>
            line && (
              <span key={line} className="block text-xs text-text-tertiary">
                {line}
              </span>
            ),
        )}
        {/* The tool's own sign-in, started on the machine: only its code and
            its page come back. The person finishes it at the company's site. */}
        <ToolSignInSteps signIn={signIn} label={t.label} />
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {offersSignIn && !signIn.link && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11 px-3 text-xs"
            onClick={signIn.start}
            disabled={signIn.busy}
            aria-label={`${t.signIn} ${t.label}`}
          >
            {signIn.busy ? C.tools.signingIn : t.signIn}
          </button>
        )}
        {t.switchable && (
          <button
            type="button"
            className="ui-btn-ghost min-h-11 px-2 text-xs"
            onClick={flip}
            disabled={busy}
            aria-label={`${t.on ? C.tools.turnOff : C.tools.turnOn} ${t.label}`}
          >
            {t.on ? C.tools.turnOff : C.tools.turnOn}
          </button>
        )}
        {needsTerminal && (
          <Link
            href={terminalHref}
            className="ui-btn-ghost min-h-11 px-2 text-xs"
            aria-label={`${C.tools.openTerminal}: ${t.label}`}
          >
            {C.tools.openTerminal}
          </Link>
        )}
      </span>
    </li>
  );
}
