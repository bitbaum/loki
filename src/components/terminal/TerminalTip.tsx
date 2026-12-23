"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { GraduationCap } from "lucide-react";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import type { LaunchPermission } from "@/lib/permission-level";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { COMMAND_WINDOW_ROWS } from "@/lib/terminal-commands";
import {
  TIP_MEMORY_KEY,
  TIP_MEMORY_START,
  approvalOn,
  countEdit,
  putAway,
  readTipMemory,
  terminalTip,
  type Approval,
} from "@/lib/terminal-tips";

const POLL_MS = 3_000;

export const useTipMemory = () =>
  useLocalStorageState(TIP_MEMORY_KEY, TIP_MEMORY_START, JSON.stringify, readTipMemory);

/** What the screen means, in a line or two, until the person puts it away (R61). */
export function TerminalTip({
  readScreenRef,
  agent,
  permission,
}: {
  readScreenRef: MutableRefObject<((rows: number) => string[]) | null>;
  agent: string | null;
  permission: LaunchPermission | null;
}) {
  const [memory, setMemory] = useTipMemory();
  const [screen, setScreen] = useState<string[]>([]);
  const asked = useRef<Approval | null>(null);
  useEffect(() => {
    if (memory.off || !agent) return;
    const read = () => {
      const lines = readScreenRef.current?.(COMMAND_WINDOW_ROWS) ?? [];
      const approval = approvalOn(lines);
      // A question about an edit that is gone was answered.
      if (asked.current === "edit" && !approval) setMemory((m) => countEdit(m, agent));
      asked.current = approval;
      setScreen((prev) => (prev.join("\n") === lines.join("\n") ? prev : lines));
    };
    const t = window.setInterval(read, POLL_MS);
    return () => window.clearInterval(t);
  }, [readScreenRef, agent, memory.off, setMemory]);

  if (memory.off || !agent) return null;
  const tip = terminalTip({
    screen,
    agent,
    agentName: aiToolName(agent) ?? agent,
    permission,
    edits: memory.edits[agent] ?? 0,
  });
  if (!tip || memory.seen.includes(tip.id)) return null;
  return (
    <aside className="ui-term-actions" aria-label="Tip" aria-live="polite">
      <p className="ui-term-actions-why">
        <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          <strong className="font-medium">{tip.title}.</strong> {tip.body}
        </span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className="ui-term-action"
          onClick={() => setMemory((m) => putAway(m, tip, agent))}
        >
          Got it
        </button>
        <button
          type="button"
          className="ui-term-action"
          onClick={() => setMemory((m) => ({ ...m, off: true }))}
        >
          Turn tips off
        </button>
      </div>
    </aside>
  );
}

/** Where tips are turned back on: under the list of commands. */
export function TipsSwitch() {
  const [memory, setMemory] = useTipMemory();
  return (
    <button
      type="button"
      className="ui-btn-ghost min-h-11 self-start text-xs"
      onClick={() => setMemory((m) => ({ ...m, off: !m.off, seen: m.off ? [] : m.seen }))}
    >
      {memory.off ? "Turn terminal tips on" : "Turn terminal tips off"}
    </button>
  );
}
