/**
 * Web side of the plain shell's sealed key lane (lib/shell-fastlane.ts): what
 * the key route does with keys typed into a shell tab.
 *
 * Keys leave the web app sealed, and only for a tab whose runner said it holds
 * the key (`sealed: true` in its answer to `open_shell`). A runner from before
 * the lane cannot read sealed keys, and it is never sent unsealed ones: the
 * route answers 409 `runner-outdated` and the screen says to update Fleet
 * Runner. It fails closed, on purpose.
 *
 * Request-free: the lookup and the publisher are handed in, so the rule runs
 * in a test without a database or a bus.
 */
import type { RawKeyEvent } from "@/lib/event-stream-types";
import { deriveShellFastKey, sealShellKeys, type ShellFastChannel } from "@/lib/shell-fastlane";
import { stripTerminalReports } from "@/lib/terminal-reports";

export type ShellSealState = "sealed" | "unsealed" | "pending";

/** Pure: the seal state from the `open_shell` command's stored answer. */
export function openShellSealState(
  row: { executedAt: Date | null; result: unknown } | null,
): ShellSealState {
  if (!row || !row.executedAt) return "pending";
  const result = row.result as { ok?: unknown; sealed?: unknown } | null;
  return result?.ok === true && result.sealed === true ? "sealed" : "unsealed";
}

/**
 * "Is this tab's runner sealed?", remembered per tab. A runner's answer to
 * `open_shell` is final (the first answer is the one kept), so `sealed` and
 * `unsealed` are remembered; `pending` is asked again. Bounded: the oldest
 * entry goes when it is full.
 */
export function createShellSealCache(
  lookup: (userId: string, tab: string) => Promise<ShellSealState>,
  maxEntries = 500,
): (userId: string, tab: string) => Promise<boolean> {
  const known = new Map<string, boolean>();
  return async (userId, tab) => {
    const id = `${userId}:${tab}`;
    const remembered = known.get(id);
    if (remembered !== undefined) return remembered;
    const state = await lookup(userId, tab);
    if (state === "pending") return false;
    if (known.size >= maxEntries) {
      const oldest = known.keys().next().value;
      if (oldest !== undefined) known.delete(oldest);
    }
    known.set(id, state === "sealed");
    return state === "sealed";
  };
}

export type ShellKeysDeps = {
  isSealed: (userId: string, tab: string) => Promise<boolean>;
  publish: (event: RawKeyEvent) => Promise<void>;
  now?: () => number;
  /** The secret the tab's key is derived from; AUTH_SECRET when omitted. */
  secret?: string;
};

export type ShellKeysResult = { status: 200 } | { status: 409; code: "runner-outdated" };

/** Keys typed into a shell tab: sealed and published, or refused. */
export async function handleShellKeys(args: {
  userId: string;
  tab: string;
  channel: ShellFastChannel;
  data: string;
  deps: ShellKeysDeps;
}): Promise<ShellKeysResult> {
  const { userId, tab, channel, data, deps } = args;
  if (!(await deps.isSealed(userId, tab))) return { status: 409, code: "runner-outdated" };
  // A viewer's answer to a terminal query is not a key (terminal-reports.ts).
  const bytes = stripTerminalReports(data);
  if (!bytes) return { status: 200 };
  const key = deriveShellFastKey(userId, tab, deps.secret ?? process.env.AUTH_SECRET);
  const { s, ts } = sealShellKeys({
    key,
    userId,
    tab,
    ch: channel,
    bytes,
    now: (deps.now ?? Date.now)(),
  });
  await deps.publish({ kind: "rawkey", u: userId, tab, ch: channel, s, ts });
  return { status: 200 };
}
