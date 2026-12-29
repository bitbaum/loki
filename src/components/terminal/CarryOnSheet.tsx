"use client";

import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { Modal } from "@/components/ui/modal";
import type { HandoffTarget } from "@/lib/handoff/plan";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { commandRefusal } from "./command-refusal";

/** Resuming cannot help this one now, or did not: the other way is offered
 *  without opening its details first. */
export function offersAnotherTool(
  s: Pick<SessionIndexRow, "ended" | "resuming" | "unreachableSince">,
): boolean {
  return (
    !s.resuming &&
    !s.ended?.resumedAt &&
    Boolean(s.unreachableSince || s.ended?.why === "quota" || s.ended?.notResumed)
  );
}

/**
 * "Use another AI tool or computer" on an ended session. Resume needs the tool
 * it ran on, on the machine it ran on; when that tool is out of its limit or
 * that computer is off, the work goes on here instead of waiting.
 */
export function CarryOnButton({
  tab,
  name,
  onChanged,
}: {
  tab: string;
  /** What the session is called, for the sheet's heading. */
  name: string;
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setOpen(true)}>
        Use another AI tool or computer
      </button>
      {open && (
        <CarryOnSheet
          tab={tab}
          name={name}
          onClose={() => setOpen(false)}
          onStarted={() => {
            setOpen(false);
            onChanged?.();
          }}
        />
      )}
    </>
  );
}

export function CarryOnSheet({
  tab,
  name,
  onClose,
  onStarted,
}: {
  tab: string;
  name: string;
  onClose: () => void;
  onStarted: (nextTab?: string, nextMachine?: "cloud" | "local") => void;
}) {
  const [options, setOptions] = useState<HandoffTarget[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let here = true;
    void fetch(`/api/control/carry-on?tab=${encodeURIComponent(tab)}`, { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as {
          options?: HandoffTarget[];
          error?: string;
        } | null;
        if (!here) return;
        setOptions(body?.options ?? []);
        if (!res.ok) setNote(body?.error ?? "Loki could not read what is ready.");
      })
      .catch(() => {
        if (!here) return;
        setOptions([]);
        setNote("Could not reach Loki. Check your connection and try again.");
      });
    return () => {
      here = false;
    };
  }, [tab]);

  async function start(target: HandoffTarget) {
    if (busy) return;
    setBusy(true);
    setNote(`Starting ${target.toolName} on ${target.machineName}…`);
    try {
      const res = await fetch("/api/control/carry-on", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tab, tool: target.tool, machine: target.machine }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        statusUrl?: string;
        tab?: string;
      } | null;
      if (!res.ok || !body?.statusUrl) {
        setNote(body?.error ?? "It could not be started. Try again.");
        return;
      }
      const refused = await commandRefusal(body.statusUrl);
      if (refused) setNote(refused);
      else onStarted(body.tab ?? tab, target.machine);
    } catch {
      setNote("Could not reach Loki. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      onClose={onClose}
      position="bottom-mobile"
      padded={false}
      className="ui-sheet"
      labelledBy="carry-on-title"
    >
      <div className="ui-sheet-grip" aria-hidden="true" />
      <div className="ui-sheet-body">
        <h2 id="carry-on-title" className="ui-sheet-title">
          Go on with {name}
        </h2>
        {options === null ? (
          <p className="text-sm text-text-secondary">Looking at what is ready…</p>
        ) : options.length === 0 ? (
          note ? null : (
            <p className="text-sm text-text-secondary">
              No other AI tool is ready on your computers. Connect one under Compute.
            </p>
          )
        ) : (
          <List aria-label="AI tools that can go on with it">
            {options.map((o) => (
              <ListRow
                key={`${o.machine}:${o.tool}`}
                icon={Bot}
                title={`${o.toolName} on ${o.machineName}`}
                secondary={
                  !o.moves
                    ? "Same folder, same files"
                    : o.sends
                      ? "All its files go along"
                      : "Only what was pushed goes along"
                }
                onClick={() => void start(o)}
              />
            ))}
          </List>
        )}
        {note && (
          <p className="text-sm text-text-secondary" role="status">
            {note}
          </p>
        )}
      </div>
      <div className="ui-sheet-foot">
        <button type="button" className="ui-btn-secondary w-full" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
