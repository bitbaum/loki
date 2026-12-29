"use client";

import { useState } from "react";
import Link from "next/link";
import { SquareTerminal } from "lucide-react";
import type { MachineCard, MachineSession } from "@/app/api/machines/route";
import { CheckAiToolsButton, QueueView, ToolRow } from "@/components/machines/MachineCardView";
import { MissingAiTools } from "@/components/redesign/compute/MissingAiTools";
import { Section } from "@/components/ui/section-heading";
import { WhereFrom } from "@/components/ui/where-from";
import { MACHINES_COPY } from "@/config/machines";
import { cn } from "@/lib/utils";

const C = MACHINES_COPY.profile;
const T = MACHINES_COPY.tools;

/** More than this and what stands below is lost on a phone. */
const SESSIONS_SHOWN = 6;

function SessionLine({
  session,
  source,
  computer,
}: {
  session: MachineSession;
  source: string;
  computer?: string;
}) {
  const machineQuery = computer ? `&machine=${encodeURIComponent(computer)}` : "";
  return (
    <Link
      href={`/terminal?source=${source}${machineQuery}&tab=${encodeURIComponent(session.tab)}`}
      className="ui-mrow-line ui-mrow-session"
    >
      <SquareTerminal className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
      <span className="ui-mrow-session-name">{session.name}</span>
      <span className="ui-mrow-session-facts">
        <span className="ui-mrow-session-tool">{session.aiTool ?? "AI tool not reported"}</span>
        {session.memory && (
          <span className={cn("shrink-0", session.memory.tone !== "ok" && "text-status-warning")}>
            {session.memory.tone === "ok"
              ? "Memory"
              : session.memory.tone === "warn"
                ? "Near its limit:"
                : "Over its limit:"}{" "}
            {session.memory.words}
          </span>
        )}
        <span className="ui-mrow-session-state">{session.line}</span>
      </span>
    </Link>
  );
}

/** The sessions open there. Another computer's are not in Loki's reading: it
 *  says how many work there, and that they are not listed. */
export function MachineRuns({ machine }: { machine: MachineCard }) {
  const [all, setAll] = useState(false);
  if (!machine.online) return null;
  const source = machine.id === "cloud" ? "cloud" : "machine";
  const rows = all ? machine.sessionRows : machine.sessionRows.slice(0, SESSIONS_SHOWN);
  const outside = machine.unnamedSessions ?? [];
  return (
    <Section
      title={C.runs}
      right={<WhereFrom of="machine-sessions" readAt={machine.lastSeen} />}
      className="flex flex-col gap-3"
    >
      {machine.sessionsUnread ? (
        <p className="text-sm text-text-secondary">
          {machine.placesTaken ? `${machine.placesTaken} working. ` : ""}
          {MACHINES_COPY.known.sessionsUnread}
        </p>
      ) : rows.length > 0 ? (
        <div className="ui-mrow">
          {rows.map((s) => (
            <SessionLine key={s.tab} session={s} source={source} computer={machine.computer} />
          ))}
          {machine.sessionRows.length > SESSIONS_SHOWN && (
            <button
              type="button"
              className="ui-mrow-line min-h-11 w-full text-left text-sm"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? "Show fewer sessions" : `Show all ${machine.sessionRows.length} sessions`}
            </button>
          )}
        </div>
      ) : (
        <p className="text-sm text-text-secondary">{C.nothingRuns}</p>
      )}
      {outside.length > 0 && (
        <p className="text-sm text-text-tertiary">
          {outside.join(". ")}. {C.outsideWhy}
        </p>
      )}
      {machine.queue && <QueueView queue={machine.queue} readAt={machine.lastSeen} />}
    </Section>
  );
}

/** Each AI tool there, its version, and the one thing to do about it. */
export function MachineTools({
  machine,
  onChange,
}: {
  machine: MachineCard;
  onChange: () => void;
}) {
  const terminalHref =
    machine.id === "cloud"
      ? "/terminal?source=cloud"
      : machine.computer
        ? `/terminal?source=machine&machine=${encodeURIComponent(machine.computer)}`
        : "/terminal?source=machine";
  return (
    <Section
      title={C.tools}
      right={<WhereFrom of="machine-tools" readAt={machine.lastSeen} />}
      className="flex flex-col gap-3"
    >
      {machine.toolsChecked && (
        <p className="text-sm text-text-secondary">Last {machine.toolsChecked}</p>
      )}
      <ul className="ui-machine-engines" aria-label={T.title}>
        {machine.tools.map((tool) => (
          <ToolRow
            key={tool.id}
            t={tool}
            onChange={onChange}
            terminalHref={terminalHref}
            machineId={machine.online ? machine.id : undefined}
            computer={machine.computer}
          />
        ))}
      </ul>
      {machine.id === "local" && !machine.sessionsUnread && <MissingAiTools />}
      <p className="text-sm text-text-tertiary">{T.paidBy}</p>
      <div className="flex flex-wrap items-center gap-2">
        {machine.online && (
          <CheckAiToolsButton
            machineId={machine.id}
            computer={machine.computer}
            lastSeen={machine.lastSeen}
            onDone={onChange}
          />
        )}
        <Link href="/models" className="ui-btn-secondary min-h-11">
          {T.modelsLink}
        </Link>
        {machine.online && (
          <Link href={terminalHref} className="ui-btn-secondary min-h-11">
            Open its terminal
          </Link>
        )}
        {machine.offload && (
          <Link
            href={
              machine.offload.target.machineId
                ? `/terminal?source=machine&machine=${encodeURIComponent(machine.offload.target.machineId)}`
                : "/terminal?source=cloud"
            }
            className="ui-btn-primary min-h-11"
          >
            Move work to {machine.offload.target.name}
          </Link>
        )}
      </div>
    </Section>
  );
}
