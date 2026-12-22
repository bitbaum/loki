"use client";

import { useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import type { ActivityEvent } from "@/lib/activity-events";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ActivityRetryButton, type RetryNote } from "./ActivityRetryButton";

/** One line of the table, written on the server in the page's own zone. */
export type ActivityLine = {
  id: string;
  time: string;
  project: string;
  /** How it went and what came of it. */
  what: string;
  /** "Claude · Loki Cloud", or that the machine was not recorded. */
  where: string;
  tone: "positive" | "warning" | "negative" | "neutral";
  repeats: number;
  href: string;
  /** What the pane adds when the line is opened. */
  day: string;
  kind: string;
  asked: string | null;
  done: string | null;
  next: string | null;
  took: string | null;
  /** Only for a line that can be run again. */
  retry: ActivityEvent | null;
};

/**
 * What happened, as a table on a computer (sheet `u-activity-desktop-r4`):
 * time, project, what happened, the AI tool and the machine. A line opens in
 * the panel beside; a second click, or one with a modifier, opens the run.
 * With no line picked the panel holds what needs a person and what runs now.
 */
export function ActivityTable({
  groups,
  side,
}: {
  groups: { day: string; lines: ActivityLine[] }[];
  side?: React.ReactNode;
}) {
  const wide = useMediaQuery("(min-width: 64rem)");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = wide ? groups.flatMap((g) => g.lines).find((l) => l.id === pickedId) : undefined;
  return (
    <div className="ui-atable-split" data-alone={!side && !picked ? "" : undefined}>
      <div className="ui-atable">
        <div className="ui-atable-head" aria-hidden="true">
          <span>Time</span>
          <span>Project</span>
          <span>What happened</span>
          <span>AI tool · machine</span>
        </div>
        {groups.map((group) => (
          <section key={group.day} aria-label={group.day}>
            <h3 className="ui-atable-day">{group.day}</h3>
            <ul>
              {group.lines.map((line) => (
                <li key={line.id}>
                  <Link
                    href={line.href}
                    className="ui-atable-row"
                    aria-current={picked?.id === line.id ? "true" : undefined}
                    onClick={(e) => {
                      if (!wide || picked?.id === line.id) return;
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      setPickedId(line.id);
                    }}
                  >
                    <span className="ui-atable-time">{line.time}</span>
                    <span className="ui-atable-project">{line.project}</span>
                    <span className="ui-atable-what">
                      <span className={`ui-dot ui-dot-${line.tone}`} aria-hidden="true" />
                      <span>
                        {line.what}
                        {line.repeats > 1 && (
                          <span className="ui-atable-times"> ×{line.repeats}</span>
                        )}
                      </span>
                    </span>
                    <span className="ui-atable-where">{line.where}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {(picked || side) && (
        <div className="ui-atable-side">
          {picked ? (
            <ActivityPane key={picked.id} line={picked} onClose={() => setPickedId(null)} />
          ) : (
            side
          )}
        </div>
      )}
    </div>
  );
}

function ActivityPane({ line, onClose }: { line: ActivityLine; onClose: () => void }) {
  const [note, setNote] = useState<RetryNote | null>(null);
  const parts = [
    ["What was asked", line.asked],
    ["What was done", line.done],
    ["What it says comes next", line.next],
  ].filter((p): p is [string, string] => Boolean(p[1]));
  return (
    <aside className="ui-dpanel" aria-label={`${line.project}: ${line.what}`}>
      <div className="ui-dpanel-head">
        <div className="min-w-0">
          <p className="ui-dpanel-kind">
            {line.kind}
            {line.repeats > 1 ? ` · ${line.repeats} runs` : ""}
          </p>
          <h2 className="ui-dpanel-title">{line.project}</h2>
          <p className="ui-pane-state">
            {line.day} {line.time}
            {line.took ? ` · took ${line.took}` : ""}
          </p>
        </div>
        <button
          type="button"
          className="ui-icon-btn min-h-11 min-w-11"
          aria-label="Close"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="ui-dpanel-part">
        <p className="ui-dpanel-text">{line.what}</p>
        <p className="mt-2 text-sm text-text-tertiary">{line.where}</p>
      </div>
      {parts.map(([label, text]) => (
        <div key={label} className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">{label}</h3>
          <p className="ui-dpanel-text line-clamp-6">{text}</p>
        </div>
      ))}
      <div className="ui-dpanel-actions">
        <Link href={line.href} className="ui-dpanel-yes">
          Open the run
        </Link>
        {line.retry && <ActivityRetryButton event={line.retry} onNote={setNote} />}
      </div>
      {note && (
        <p className="text-sm text-text-secondary" role="status">
          {note.text}
        </p>
      )}
    </aside>
  );
}
