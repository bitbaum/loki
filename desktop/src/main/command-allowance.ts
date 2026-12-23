/**
 * The builder's half of the command guard (lib/command-guard holds the rules
 * and the story of 23 Dec 2026): how much memory each sealed session may hold
 * right now, written where the guard inside it reads it, and what the guard
 * did, passed on to the session and its owner.
 *
 * The limits are read from the builder's cgroup and every one above it. The
 * limit that ended that session was not the builder's own but the group's.
 */
import fs from "fs";
import os from "os";
import path from "path";
import {
  commandGuardFiles,
  parseGuardEvent,
  parseHeld,
  sealedSessions,
  sessionAllowanceBytes,
} from "@/lib/command-guard";
import {
  boxMemoryCapBytes,
  machineUnderPressure,
  warnedLaneSentence,
  type WarnedLane,
} from "@/lib/agent-execution/box-watch";
import { isShellTab } from "@/lib/shell-session";
import { isHomeTab } from "@/lib/home-terminal";
import { withFileLimits } from "@/lib/capacity/limits-file";
import { readLimitLevels, readMachineMemory, recordWarn } from "./box-watch";
import { listPtyTabs, tellSession } from "./pty-runtime";

const EVERY_MS = 5_000;

const readText = (file: string): string => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** One round: an allowance per session, and the events not told before. */
export function allowancePass(input: {
  tabs: readonly string[];
  home: string;
  env: Record<string, string | undefined>;
  told: Map<string, number>;
  now: number;
  levels?: ReturnType<typeof readLimitLevels>;
  machine?: ReturnType<typeof readMachineMemory>;
}): WarnedLane[] {
  const { now } = input;
  const sessions = input.tabs.map((tab) => {
    const files = commandGuardFiles(input.home, tab);
    return { tab, files, held: parseHeld(readText(files.held), now) };
  });
  const measured = sessions.filter((s) => s.held !== null);
  if (measured.length > 0) {
    const machine = input.machine ?? readMachineMemory();
    const levels = input.levels ?? readLimitLevels();
    const tightest = levels.reduce<(typeof levels)[number] | null>(
      (least, l) =>
        !least || l.limitBytes - l.heldBytes < least.limitBytes - least.heldBytes ? l : least,
      null,
    );
    const rooms = [
      tightest ? tightest.limitBytes - tightest.heldBytes : null,
      machine.memAvailableBytes,
    ].filter((n): n is number => n !== null);
    for (const s of measured) {
      const limit = sessionAllowanceBytes({
        heldBytes: s.held!,
        roomBytes: rooms.length > 0 ? Math.min(...rooms) : null,
        capBytes: boxMemoryCapBytes(withFileLimits(input.env), machine),
        underPressure: machineUnderPressure(machine),
        limitBytes: tightest?.limitBytes ?? null,
        sessions: measured.length,
      });
      try {
        fs.writeFileSync(`${s.files.limit}.tmp`, `limit=${limit} at=${Math.floor(now / 1000)}\n`);
        fs.renameSync(`${s.files.limit}.tmp`, s.files.limit);
      } catch (e) {
        console.warn(`[command-guard] ${path.basename(s.files.limit)}: ${(e as Error).message}`);
      }
    }
  }
  const events: WarnedLane[] = [];
  for (const s of sessions) {
    const event = parseGuardEvent(readText(s.files.event), now);
    if (!event || (input.told.get(s.tab) ?? 0) >= event.at) continue;
    input.told.set(s.tab, event.at);
    events.push({
      tab: s.tab,
      why: event.kind === "stopped" ? "command-stopped" : "command-near-limit",
      heldBytes: event.heldBytes,
      capBytes: event.limitBytes,
      command: event.command,
      at: new Date(event.at * 1000).toISOString(),
    });
  }
  return events;
}

/** `onEvent` runs after a round that had something to tell (the heartbeat). */
export function startCommandAllowances(
  onEvent: () => void,
  env: Record<string, string | undefined> = process.env,
): void {
  if (!sealedSessions(env)) return;
  const told = new Map<string, number>();
  const pass = () => {
    try {
      const now = Date.now();
      const tabs = listPtyTabs().filter((tab) => !isShellTab(tab) && !isHomeTab(tab));
      const events = allowancePass({ tabs, home: os.homedir(), env, told, now });
      for (const e of events) {
        console.warn(`[command-guard] ${e.tab}: ${warnedLaneSentence(e)}`);
        recordWarn(e, now);
        // The one that was stopped; a warning is in the command's own output.
        if (e.why === "command-stopped")
          tellSession(
            e.tab,
            `Message from Loki, not from the person: ${warnedLaneSentence(e)} Do not run it again the same way: use one worker or fewer files, or push the branch and let the checks run it.`,
          );
      }
      if (events.length > 0) onEvent();
    } catch (e) {
      console.warn(`[command-guard] ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  setInterval(pass, EVERY_MS).unref?.();
}
