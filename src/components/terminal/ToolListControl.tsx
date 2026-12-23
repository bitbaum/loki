"use client";

import { useEffect, useRef, useState } from "react";
import { LAUNCH_PERMISSION_CHOICES } from "@/lib/permission-level";
import { profileLevel, type ToolMenu } from "@/lib/tool-menu";
import { menuDriver, type MenuSession } from "@/lib/tool-menu-client";
import { chooseEntry, closeMenu, openMenu } from "@/lib/tool-menu-drive";
import { OptionRow } from "./sheet-rows";

/**
 * One setting of a running session, changed from the AI tool's own list
 * (R57, R58, R86). Loki opens the list in the session, shows its entries here
 * and presses the one that is tapped, so it offers what this account really
 * has. Where the tool can, a choice holds for this session only.
 */
export function ToolListControl({
  session,
  command,
  verb,
  agentName,
}: {
  session: MenuSession;
  /** The tool's command that opens the list: "/model", "/permissions". */
  command: string;
  verb: string;
  agentName: string;
}) {
  const [menu, setMenu] = useState<ToolMenu | null>(null);
  const [busy, setBusy] = useState<number | "open" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // A list left open would swallow the next message: leaving closes it.
  const left = useRef<() => void>(() => {});
  useEffect(() => {
    left.current = () => {
      if (menu) void Promise.resolve(closeMenu(menuDriver(session))).catch(() => {});
    };
  });
  useEffect(() => () => left.current(), []);

  const run = async (mark: number | "open", work: () => Promise<void>) => {
    setBusy(mark);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "It was not changed.");
    } finally {
      setBusy(null);
    }
  };

  const open = () =>
    run("open", async () => {
      const list = await openMenu(menuDriver(session), command);
      setMenu(list);
      if (!list)
        setNote(
          `${agentName} did not open its list. It may be in the middle of a turn: try again when it waits.`,
        );
    });

  const choose = (index: number) =>
    run(index, async () => {
      const chosen = menu!.entries[index]!.title;
      const next = await chooseEntry(menuDriver(session), menu!, index);
      setMenu(next);
      if (!next) setNote(`Asked for ${chosen}. The session shows it with its next answer.`);
    });

  const cancel = () =>
    run("open", async () => {
      await closeMenu(menuDriver(session));
      setMenu(null);
    });

  return (
    <div className="mt-1 flex flex-col gap-1">
      {menu ? (
        <>
          {menu.title && <p className="ui-sheet-hint">{menu.title}</p>}
          <div className="flex flex-col gap-1" role="group" aria-label={menu.title ?? verb}>
            {menu.entries.map((entry, i) => {
              const level = command === "/permissions" ? profileLevel(entry.title) : null;
              const words = level ? LAUNCH_PERMISSION_CHOICES[level].label : null;
              return (
                <OptionRow
                  key={entry.title}
                  title={words ? `${entry.title} · ${words}` : entry.title}
                  detail={entry.detail ?? undefined}
                  active={entry.current}
                  busy={busy === i}
                  disabled={busy !== null}
                  onSelect={() => void choose(i)}
                />
              );
            })}
          </div>
          {menu.more && <p className="ui-sheet-hint">Older ones are further down in its list.</p>}
          <button
            type="button"
            className="ui-btn-ghost min-h-11 self-start"
            disabled={busy !== null}
            onClick={() => void cancel()}
          >
            Leave it as it is
          </button>
        </>
      ) : (
        <button
          type="button"
          className="ui-btn-secondary min-h-11 self-start"
          disabled={busy !== null}
          onClick={() => void open()}
        >
          {busy === "open" ? "Reading its list…" : verb}
        </button>
      )}
      <p className="ui-sheet-hint">In the terminal: {command}</p>
      {note && (
        <p className="ui-sheet-hint" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
