"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ListenBriefButton } from "@/components/today/ListenBriefButton";
import { AwayReturnCard } from "@/components/shell/AwayReturnCard";
import { useFetch } from "@/hooks/use-fetch";
import type { MorningBrief as Brief } from "@/lib/inbox/morning-brief-load";
import { cn } from "@/lib/utils";

const HIDDEN_KEY = "loki-brief-hidden-day";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};
const hiddenDay = () => {
  try {
    return window.localStorage.getItem(HIDDEN_KEY);
  } catch {
    return null;
  }
};

/**
 * The morning brief at the top of the Inbox (redesign PRD 6.3): what happened
 * overnight, the top thing that needs you, what is being built, and a machine
 * in trouble. Each line is one sentence and opens the place where you act. A
 * line with nothing to say is not there, and with no line at all there is no
 * brief. "Hide until tomorrow" keeps it away for the day, on this device.
 *
 * Somebody who said "back in 30 minutes" asked a nearer question, so what
 * happened since they left comes first, until they tap it away.
 */
export function MorningBrief() {
  return (
    <>
      <AwayReturnCard />
      <TodayBrief />
    </>
  );
}

function TodayBrief() {
  const { data, error, refetch } = useFetch<{ brief: Brief }>("/api/v1/brief");
  const hidden = useSyncExternalStore(subscribe, hiddenDay, () => null);
  const brief = data?.brief;
  if (error) {
    return (
      <div className="ui-callout-negative items-center justify-between">
        <span>The morning brief could not be read.</span>
        <button type="button" className="ui-btn-secondary min-h-11" onClick={() => refetch()}>
          Try again
        </button>
      </div>
    );
  }
  if (!brief || brief.lines.length === 0 || hidden === brief.day) return null;

  const hide = () => {
    try {
      window.localStorage.setItem(HIDDEN_KEY, brief.day);
    } catch {
      /* private mode: it stays for this visit */
    }
    for (const listener of listeners) listener();
  };

  return (
    <section className="ui-brief" aria-labelledby="brief-title">
      <header className="ui-brief-head">
        <h2 id="brief-title" className="ui-brief-title">
          {brief.greeting}
        </h2>
        <span className="ui-brief-date">{brief.date}</span>
      </header>
      <ul>
        {brief.lines.map((line) => (
          <li key={line.id}>
            <Link href={line.href} className="ui-brief-line">
              <span className="ui-brief-label">
                <span
                  className={cn(
                    "ui-dot",
                    line.tone === "bad"
                      ? "ui-dot-negative"
                      : line.tone === "ok"
                        ? "ui-dot-positive"
                        : "ui-dot-neutral",
                  )}
                  aria-hidden="true"
                />
                {line.label}
              </span>
              <span className="ui-brief-text">
                {line.text}
                {line.aside ? <span className="ui-brief-aside"> {line.aside}</span> : null}
              </span>
              <span className="ui-brief-where">
                {line.where}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <footer className="ui-brief-foot">
        <ListenBriefButton nightNote={brief.lines.find((l) => l.id === "overnight")?.text} />
        <button type="button" className="ui-btn-ghost min-h-11 px-2 text-xs" onClick={hide}>
          Hide until tomorrow
        </button>
      </footer>
    </section>
  );
}
