"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, SquareTerminal, type LucideIcon } from "lucide-react";
import type { MachineCard } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { cn } from "@/lib/utils";
import dynamic from "next/dynamic";

// The detail of a machine opens on a press: its code (the AI tool rows, the
// sign-in, the queue) loads then, not with the page (the page-size ratchet).
const MachineCardView = dynamic(() => import("./MachineCardView").then((m) => m.MachineCardView), {
  ssr: false,
});
import { MACHINE_NOT_CONNECTED } from "@/lib/status/model";

/** A reading and how full it is. A reading the machine did not send says so. */
function Meter({
  label,
  line,
  used,
  tone = "neutral",
}: {
  label: string;
  line: string | null;
  used: number | null;
  tone?: "neutral" | "warn" | "bad";
}) {
  // "6.7 GB free of 233 GB": the first part is what a person reads first.
  const [free, of] = line ? line.split(" of ") : [null, null];
  return (
    <span className="ui-mrow-meter">
      <span className="ui-mrow-meter-label">{label}</span>
      {free ? (
        <span className="ui-mrow-meter-value">
          <strong>{free}</strong>
          {of ? <span> of {of}</span> : null}
        </span>
      ) : (
        <span className="ui-mrow-meter-missing">{C.facts.readingMissing}</span>
      )}
      <span
        className={cn("ui-mrow-bar", used === null && "ui-mrow-bar-missing")}
        role={used === null ? undefined : "meter"}
        aria-label={used === null ? undefined : `${label} used`}
        aria-valuemin={used === null ? undefined : 0}
        aria-valuemax={used === null ? undefined : 100}
        aria-valuenow={used === null ? undefined : Math.round(used * 100)}
      >
        {used !== null && (
          <span
            className={cn(
              "ui-mrow-bar-fill",
              tone === "warn" && "ui-mrow-bar-warn",
              tone === "bad" && "ui-mrow-bar-bad",
            )}
            style={{ inlineSize: `${Math.min(100, Math.max(2, Math.round(used * 100)))}%` }}
          />
        )}
      </span>
    </span>
  );
}

/**
 * One machine as a row of the list (redesign PRD 7.1): its name and kind,
 * whether it is on, disk and memory as measured, one quiet line for its AI
 * tools, and each session on it. The detail (what needs care, every AI tool
 * with its switch, its terminal) opens in place: the first view answers "is
 * it fine and what is on it", the rest is one tap away.
 */
export function MachineRow({
  m,
  icon: Icon,
  onChange,
}: {
  m: MachineCard;
  icon: LucideIcon;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Working or idle, not only reachable (R110). A session that waits for the
  // person is neither the machine's work nor a free machine: its row says so.
  const working = m.sessionRows.filter((s) => s.state === "working").length;
  const state = m.online
    ? m.takesWork
      ? working
        ? "Working"
        : m.sessionRows.length === 0
          ? "Online · idle"
          : "Online"
      : MACHINE_NOT_CONNECTED
    : m.lastSeen
      ? "Off"
      : "Never connected";
  const where = m.id === "cloud" ? "cloud" : "machine";
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className="ui-mrow" aria-label={m.name}>
      <button
        type="button"
        className="ui-mrow-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="ui-mrow-icon" aria-hidden="true">
          <Icon className="h-5 w-5" />
        </span>
        <span className="ui-mrow-id">
          <span className="ui-mrow-name">{m.name}</span>
          <span className="ui-mrow-kind">{m.kind}</span>
          {/* On a phone the meters are words on one line under the name. */}
          <span className="ui-mrow-compact">{[state, m.disk].filter(Boolean).join(" · ")}</span>
        </span>
        <span className={cn("ui-mrow-state", m.online && "ui-mrow-state-on")}>
          <span
            className={cn("ui-dot", m.online ? "ui-dot-positive" : "ui-dot-neutral")}
            aria-hidden="true"
          />
          {state}
        </span>
        <Meter
          label={C.facts.disk}
          line={m.disk}
          used={m.diskUsed}
          tone={m.diskLevel === "bad" ? "bad" : m.diskLevel === "warn" ? "warn" : "neutral"}
        />
        <Meter label={C.facts.memory} line={m.memory} used={m.memoryUsed} />
        <Chevron className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
      </button>

      {m.toolsLine !== undefined && m.tools.length > 0 && (
        <p className="ui-mrow-line">
          <span className="ui-mrow-line-label">{C.tools.short}</span>
          <span className="min-w-0 truncate">
            {[m.toolsLine ?? C.facts.readingMissing, m.toolsChecked].filter(Boolean).join(" · ")}
          </span>
        </p>
      )}

      {/* "Not reported" alone gave nothing to do (G, 15 Dec 2026). A computer
          that sends no disk reading runs a Loki Desktop from before it was
          added; the fix is one download. */}
      {m.id === "local" && m.online && m.disk === null && (
        <p className="ui-mrow-line" data-update-desktop>
          <span className="min-w-0">
            {C.facts.diskMissingWhy}{" "}
            <Link href="/download" className="underline underline-offset-2">
              {C.facts.updateDesktop}
            </Link>
          </span>
        </p>
      )}

      {!open &&
        m.sessionRows.map((s) => (
          <Link
            key={s.tab}
            href={`/terminal?source=${where}&tab=${encodeURIComponent(s.tab)}`}
            className="ui-mrow-line ui-mrow-session"
            aria-label={`${s.name}: ${s.line}. Open in Terminal`}
          >
            <SquareTerminal className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
            <span className="ui-mrow-session-name">{s.name}</span>
            <span className="ui-mrow-session-facts">
              <span className="ui-mrow-session-tool">
                {s.aiTool ?? C.facts.aiToolMissing}
                {s.model && <span className="hidden sm:inline"> · {s.model}</span>}
              </span>
              <span className="ui-mrow-session-state">{s.line}</span>
            </span>
          </Link>
        ))}
      {!open &&
        m.unnamedSessions?.map((line) => (
          <p key={line} className="ui-mrow-line">
            {line}
          </p>
        ))}

      {open && (
        <div className="ui-mrow-detail">
          <MachineCardView m={m} icon={Icon} onChange={onChange} bare />
        </div>
      )}
    </section>
  );
}
