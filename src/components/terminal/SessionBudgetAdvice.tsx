"use client";

import { useState } from "react";
import { commandOfKind } from "@/config/agent-commands";
import { peekTabOnce } from "@/lib/peek-tab-client";
import { modelLabel } from "@/lib/claude-transcript";
import { ESC, typeCommand } from "@/lib/session-keystrokes";
import { menuChoice } from "@/lib/session-question";
import type { SessionBudget } from "@/lib/budget-advice";

/**
 * The limit will not last until it resets: said with its numbers, and changed
 * to the cheaper model with one tap (R86). Claude Code takes the model in the
 * command; Codex opens its own list, and the entry is picked from its screen.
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

  /** Waits for the tool's list, then presses the entry's number. */
  async function pick(wanted: string): Promise<boolean> {
    for (let look = 0; look < 3; look++) {
      const screen = await peekTabOnce(tab, undefined, channel);
      const entry = screen ? menuChoice(screen, wanted) : null;
      if (entry) {
        await onKey(entry.keys);
        return true;
      }
    }
    return false;
  }

  async function change() {
    if (!model || !command) return;
    setBusy(true);
    try {
      if (agent === "claude") {
        await typeCommand(onKey, `${command} ${model}`);
        setNote("Asked. The model shown above changes with its next answer.");
        return;
      }
      await typeCommand(onKey, command);
      if (!(await pick(model))) {
        await onKey(ESC);
        setNote(`Its list did not show ${modelLabel(model)}. Nothing was changed.`);
        return;
      }
      if (effort) await pick(effort);
      setNote("Asked. The model shown above changes with its next answer.");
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
          In the terminal:{" "}
          {agent === "claude" ? `${command} ${model}` : `${command}, then ${model}`}
        </p>
      )}
      {note && <p role="status">{note}</p>}
    </div>
  );
}
