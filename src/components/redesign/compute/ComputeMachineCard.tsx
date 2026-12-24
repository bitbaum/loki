"use client";

import { useState } from "react";
import Link from "next/link";
import { Cloud, Laptop, Server, SquareTerminal } from "lucide-react";
import type { MachineCard, MachineServer } from "@/app/api/machines/route";
import { ComputeMeter } from "./ComputeMeter";
import { MissingAiTools } from "./MissingAiTools";
import { WhereFrom } from "@/components/ui/where-from";
import { healCheckWords } from "@/lib/heal-check";
import { MACHINE_NOT_CONNECTED } from "@/lib/status/model";
import { timeAgo } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** More than this and the machines below it are lost on a phone. */
const SESSIONS_SHOWN = 5;

export function ComputeMachineCard({
  machine,
  restartWaiting,
  onOpen,
}: {
  machine: MachineCard;
  /** The sessions this machine's own update waits for. */
  restartWaiting?: string[] | null;
  onOpen: () => void;
}) {
  const [all, setAll] = useState(false);
  const Icon = machine.id === "cloud" ? Cloud : machine.server ? Server : Laptop;
  const working = machine.sessionsUnread
    ? (machine.placesTaken ?? 0) > 0
    : machine.sessionRows.some((s) => s.state === "working");
  // Reporting with its connection down takes no work: never a green light.
  const waits = machine.online && !machine.takesWork;
  const state = !machine.online
    ? machine.lastSeen
      ? `Off · ${timeAgo(Date.parse(machine.lastSeen))}`
      : "Never connected"
    : waits
      ? MACHINE_NOT_CONNECTED
      : working
        ? "Working"
        : "Online";
  const rows = all ? machine.sessionRows : machine.sessionRows.slice(0, SESSIONS_SHOWN);
  const diskWarn = (machine.diskUsed ?? 0) >= 0.8;
  const action = !machine.online
    ? { label: "Open", onClick: onOpen }
    : diskWarn
      ? { label: "Free disk", onClick: onOpen }
      : { label: "Open", onClick: onOpen };

  return (
    <section className="ui-mrow" aria-label={machine.name}>
      <button type="button" className="ui-mrow-head flex-wrap lg:flex-nowrap" onClick={onOpen}>
        <span className="ui-mrow-icon" aria-hidden="true">
          <Icon className="h-5 w-5" />
        </span>
        <span className="ui-mrow-id">
          <span className="ui-mrow-name">{machine.name}</span>
          <span className="ui-mrow-kind">{machine.kind}</span>
        </span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 text-sm",
            machine.online && !waits ? "text-status-positive" : "text-text-secondary",
          )}
        >
          <span
            className={cn(
              "ui-dot",
              waits ? "ui-dot-warning" : machine.online ? "ui-dot-positive" : "ui-dot-neutral",
            )}
            aria-hidden="true"
          />
          {machine.online ? machine.stateLine : machine.lastSeen ? "Off" : "Never connected"}
        </span>
      </button>
      <div className="flex flex-col gap-3 border-t border-border-subtle px-4 py-3 sm:flex-row">
        <ComputeMeter
          label="Disk"
          line={machine.disk}
          used={machine.diskUsed}
          of="machine-disk"
          readAt={machine.lastSeen}
        />
        <ComputeMeter
          label="Memory"
          line={machine.memory}
          used={machine.memoryUsed}
          of="machine-memory"
          readAt={machine.lastSeen}
        />
        <ComputeMeter
          label="Swap"
          line={machine.swapMeter ?? machine.swap}
          used={machine.swapUsed ?? null}
          of="machine-memory"
          readAt={machine.lastSeen}
        />
      </div>
      <p className="ui-mrow-line">
        <span className="ui-mrow-line-label">AI tools</span>
        <span className="min-w-0 flex-1 truncate">
          {!machine.online
            ? "Not checked while the computer is offline"
            : [machine.toolsLine ?? "Not reported", machine.toolsChecked]
                .filter(Boolean)
                .join(" · ")}
        </span>
        <button
          type="button"
          className="ui-btn-ghost min-h-11 shrink-0 px-2 text-sm"
          onClick={onOpen}
        >
          {action.label}
        </button>
      </p>
      {machine.id === "local" && <MissingAiTools />}
      {machine.healCheck && (
        <div className="ui-mrow-line py-2">
          <span className="ui-mrow-line-label">Self-check</span>
          <span className={cn("min-w-0 flex-1", !machine.healCheck.ok && "text-status-warning")}>
            {healCheckWords(machine.healCheck)}
          </span>
          <WhereFrom of="machine-heal-check" readAt={machine.healCheck.at} />
        </div>
      )}
      {machine.online && restartWaiting && restartWaiting.length > 0 && (
        <p className="ui-mrow-line py-2">
          <span className="ui-mrow-line-label">Update</span>
          <span className="min-w-0 flex-1 break-words">
            Waiting to restart because of {restartWaiting.join(", ")}. {machine.name} updates itself
            when {restartWaiting.length === 1 ? "it finishes" : "they finish"}. Nothing is stopped
            for it.
          </span>
        </p>
      )}
      {machine.online &&
        rows.map((session) => (
          <Link
            key={session.tab}
            href={`/terminal?source=${machine.id === "cloud" ? "cloud" : "machine"}&tab=${encodeURIComponent(session.tab)}`}
            className="ui-mrow-line ui-mrow-session"
          >
            <SquareTerminal className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
            <span className="ui-mrow-session-name">{session.name}</span>
            <span className="ui-mrow-session-facts">
              <span className="ui-mrow-session-tool">
                {session.aiTool ?? "AI tool not reported"}
              </span>
              {session.memory && (
                <span
                  className={cn("shrink-0", session.memory.tone !== "ok" && "text-status-warning")}
                >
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
        ))}
      {machine.online && machine.sessionRows.length > SESSIONS_SHOWN && (
        <button
          type="button"
          className="ui-mrow-line min-h-11 w-full text-left text-sm"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer sessions" : `Show all ${machine.sessionRows.length} sessions`}
        </button>
      )}
      {(machine.unnamedSessions?.length ?? 0) > 0 && (
        <p className="ui-mrow-line">
          {machine.unnamedSessions!.join(" · ")}. These are not sessions you can open here.
        </p>
      )}
    </section>
  );
}

export function ComputeWatchServer({ server }: { server: MachineServer }) {
  const on = server.state === "running";
  return (
    <section className="ui-mrow" aria-label={server.name}>
      <div className="ui-mrow-head">
        <span className="ui-mrow-icon" aria-hidden="true">
          <Server className="h-5 w-5" />
        </span>
        <span className="ui-mrow-id">
          <span className="ui-mrow-name">{server.name}</span>
          <span className="ui-mrow-kind">
            {[
              server.place,
              server.size,
              server.price,
              server.usedByLoki ? "Loki works here" : "Watch only",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-sm text-text-secondary">
          <span
            className={cn("ui-dot", on ? "ui-dot-positive" : "ui-dot-neutral")}
            aria-hidden="true"
          />
          {on ? "On" : server.state === "busy" ? "Changing" : "Off"}
        </span>
      </div>
      <p className="ui-mrow-line">
        <span className="ui-mrow-line-label">AI tools</span>
        <span>Not used here</span>
      </p>
    </section>
  );
}
