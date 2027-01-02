"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useMachineNames } from "@/hooks/use-machine-names";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { memoryWarningWords } from "@/lib/agent-execution/box-watch";
import { modelLabel } from "@/lib/claude-transcript";
import { formatViewerDateTime } from "@/lib/dates";
import { machineNameFor } from "@/lib/machine-name";
import { LAUNCH_PERMISSION_CHOICES } from "@/lib/permission-level";
import { memoryGauge } from "@/lib/session-memory";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sessionPlace } from "@/lib/session-place";
import { sourceOfMachine } from "@/config/terminal-modes";
import { OpenOnDevice } from "@/components/desk/OpenOnDevice";
import { SessionBudgetAdvice } from "./SessionBudgetAdvice";
import { SessionGoingOn } from "./SessionGoingOn";
import { SessionNowLine } from "./SessionNowLine";
import { SessionPark } from "./SessionPark";
import { sessionStatusOf, sessionStatusWords } from "@/lib/session-status";
import { SESSION_STATUS_DOT } from "./session-status-dot";
import { sessionHref } from "./use-session-link";

/** This session's own address, to reopen it or send it to another device. */
function CopyLink({ href }: { href: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(new URL(href, window.location.origin).toString()).then(
      () => setSaid("Copied"),
      () => setSaid("Could not copy it"),
    );
  return (
    <button type="button" className="ui-btn-secondary w-full" onClick={() => void copy()}>
      <span aria-live="polite">{said ?? "Copy its link"}</span>
    </button>
  );
}

/**
 * What the open session is, beside it: its AI tool, computer, folder, branch
 * and what it may do. Only what is recorded has a line; nothing reads
 * "unknown". On a phone the same list is in the header's "⋮".
 */
export function SessionDetails({
  session,
  tool,
  projectId = null,
  onKey,
}: {
  session: SessionIndexRow;
  tool: string | null;
  projectId?: string | null;
  /** Types into the session. */
  onKey: (bytes: string) => void | Promise<void>;
}) {
  const names = useMachineNames();
  const timeZone = useSessionTimeZone();
  const when = (iso: string | null | undefined) =>
    iso ? formatViewerDateTime(iso, timeZone) : null;
  const access = session.permission ? LAUNCH_PERMISSION_CHOICES[session.permission] : null;
  const memory = session.memoryWarning ? memoryWarningWords(session.memoryWarning) : null;
  const gauge = memoryGauge(session.memory);
  const facts: [string, ReactNode, string?][] = [
    ["Stopped", session.healed],
    [
      "Model",
      session.model && modelLabel(session.model),
      session.routeReason ??
        // Only these two write down the model of every answer (R35).
        (session.provider === "claude" || session.provider === "codex"
          ? undefined
          : "What it was started with. This AI tool does not tell Loki when it changes."),
    ],
    ["Effort", session.effort],
    ["Paid by", session.paidBy],
    [
      "Builds",
      session.prdItem ? (
        projectId ? (
          <Link key="prd" href={`/projects/${projectId}#prd`} className="underline">
            {session.prdItem} in the project&apos;s plan
          </Link>
        ) : (
          `${session.prdItem} in the project's plan`
        )
      ) : null,
    ],
    ["Memory", gauge?.words, gauge?.note ?? undefined],
    [
      gauge ? "Memory warning" : "Memory",
      memory && `${memory.held}, ${when(session.memoryWarning?.at)}`,
      memory?.rule,
    ],
    ["Computer", machineNameFor(names, sourceOfMachine(session.machine) ?? "cloud")],
    [
      "Folder",
      sessionPlace(session.folder),
      session.temporaryFolder
        ? "A temporary folder: what is not pushed can be gone after a restart. Commit and push early."
        : undefined,
    ],
    ["Local commands", session.shellCheck],
    ["Branch", session.branch],
    ["Started from", session.baseBranch],
    ["Access", access?.label, access ? `${access.means} ${access.risk}` : undefined],
    [
      "Connectors",
      session.connectors ?? (session.provider === "codex" ? "Not set or not reported" : null),
      "When Codex asks before a connected app acts for you, in Codex's own word, from its settings file when this session started.",
    ],
    [
      "Access changed",
      session.levelChanges
        ?.map(
          (c) =>
            `${LAUNCH_PERMISSION_CHOICES[c.from].label} to ${LAUNCH_PERMISSION_CHOICES[c.to].label}, ${when(c.at)}`,
        )
        .join("; "),
    ],
    ["Started", when(session.startedAt)],
    ["Last output", when(session.lastOutputAt)],
  ];
  return (
    <section className="ui-session-details" aria-label="This session">
      <header className="ui-session-details-head">
        <h2 className="ui-dpanel-title">{tool ?? session.providerName ?? "Session"}</h2>
        <span className="ui-session-details-state">
          <span className={SESSION_STATUS_DOT[sessionStatusOf(session)]} aria-hidden="true" />
          {sessionStatusWords(session)}
        </span>
      </header>
      <SessionNowLine session={session} />
      {session.tab && (
        <SessionGoingOn key={session.id} machine={session.machine} tab={session.tab} />
      )}
      <SessionPark session={session} />
      <dl className="ui-pane-facts">
        {facts
          .filter(([, value]) => value)
          .map(([name, value, means]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                {value}
                {means && <span className="ui-session-details-means">{means}</span>}
              </dd>
            </div>
          ))}
      </dl>
      {session.routeNotes && (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-2">Why this model</summary>
          <p>Loki read the job as: {session.routeNotes.job}.</p>
          <ul className="mt-1 flex flex-col gap-1 text-text-secondary">
            {session.routeNotes.others.map((o) => (
              <li key={o.model}>
                {modelLabel(o.model)}: {o.why}.
              </li>
            ))}
          </ul>
        </details>
      )}
      {session.tab && session.budget && (
        <SessionBudgetAdvice
          budget={session.budget}
          agent={session.provider}
          tab={session.tab}
          channel={session.machine === "local" ? "local" : "cloud"}
          onKey={onKey}
        />
      )}
      {session.tab && (
        <footer className="ui-session-details-foot">
          <OpenOnDevice
            showing={{
              tab: session.tab,
              source: session.machine === "local" ? "machine" : "cloud",
              view: null,
              title: session.title?.slice(0, 200) || session.tab,
            }}
          />
          {session.liveness === "live_pty" && (
            <Link
              href={`/voice?${new URLSearchParams({ tab: session.tab, source: sourceOfMachine(session.machine) ?? "cloud" })}`}
              className="ui-btn-secondary w-full"
            >
              Talk with it
            </Link>
          )}
          <CopyLink href={sessionHref(session.tab, sourceOfMachine(session.machine) ?? "cloud")} />
        </footer>
      )}
      {projectId && (
        <footer className="ui-session-details-foot">
          <Link href={`/projects/${projectId}/review`} className="ui-btn-secondary w-full">
            Walk through it
          </Link>
          <p>You use the site, and Loki lists what it finds.</p>
        </footer>
      )}
    </section>
  );
}
