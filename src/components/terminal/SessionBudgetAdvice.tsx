"use client";

import { useState } from "react";
import { commandOfKind } from "@/config/agent-commands";
import { modelLabel } from "@/lib/claude-transcript";
import { typeCommand } from "@/lib/session-keystrokes";
import { menuEntry } from "@/lib/tool-menu";
import { chooseEntry, closeMenu, openMenu } from "@/lib/tool-menu-client";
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

  async function change() {
    if (!model || !command) return;
    setBusy(true);
    try {
      if (agent === "claude") {
        await typeCommand(onKey, `${command} ${model}`);
        setNote("Asked. The model shown above changes with its next answer.");
        return;
      }
      const session = { tab, channel, onKey };
      let menu = await openMenu(session, command);
      if (!menu) {
        setNote("It did not open its list. Try again when it waits for you.");
        return;
      }
      const entry = menuEntry(menu, model);
      if (entry < 0) {
        await closeMenu(session);
        setNote(`Its list did not show ${modelLabel(model)}. Nothing was changed.`);
        return;
      }
      // The second list is the effort: the one advised, else the tool's own.
      menu = await chooseEntry(session, menu, entry);
      if (menu) {
        const wanted = effort ? menuEntry(menu, effort) : -1;
        await chooseEntry(session, menu, wanted < 0 ? menu.marked : wanted);
      }
      setNote("Asked, for this session only. The model above changes with its next answer.");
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
