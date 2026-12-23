"use client";

import { useState } from "react";
import { commandOfKind } from "@/config/agent-commands";
import { modelLabel } from "@/lib/claude-transcript";
import { menuDriver } from "@/lib/tool-menu-client";
import { switchModel } from "@/lib/tool-menu-drive";
import type { SessionBudget } from "@/lib/budget-advice";

/**
 * The limit will not last until it resets: said with its numbers, and changed
 * to the cheaper model with one tap (R86), picked from the tool's own list for
 * this session only.
 */
export function SessionBudgetAdvice({
  budget,
  agent,
  tab,
  channel,
  onKey,
}: {
  budget: SessionBudget;
  agent: string | null;
  tab: string;
  channel: "cloud" | "local";
  onKey: (bytes: string) => void | Promise<void>;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { model, effort } = budget;
  const command = commandOfKind(agent ?? "", "model")?.text.split(/\s+/)[0];

  async function change() {
    if (!model || !command) return;
    setBusy(true);
    try {
      const done = await switchModel(menuDriver({ tab, channel, onKey }), command, {
        model,
        effort,
      });
      setNote(
        {
          asked: "Asked, for this session only. The model above changes with its next answer.",
          "no-list": "It did not open its list. Try again when it waits for you.",
          "not-listed": `Its list did not show ${modelLabel(model)}. Nothing was changed.`,
          "every-session":
            "This version can only change it for every session. Nothing was changed.",
        }[done],
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "It was not changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="session-budget">
      <p>{budget.line}</p>
      {model && command && (
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={() => void change()}
        >
          {busy ? "Changing it…" : `Switch to ${modelLabel(model)}`}
        </button>
      )}
      {model && command && (
        <p className="text-xs text-text-tertiary">
          In the terminal: {command}, then {modelLabel(model)}
        </p>
      )}
      {note && <p role="status">{note}</p>}
    </div>
  );
}
