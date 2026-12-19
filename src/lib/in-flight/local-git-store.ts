/**
 * The latest LocalGitState per (user, machine), held in memory — on purpose.
 *
 * It is a heartbeat report, like powerSource: true only while the runner keeps
 * saying it. Persisting it would let a laptop that went to sleep three days
 * ago keep vouching for "3 unpushed commits" — the stale answer is worse than
 * none, and the page says "computer offline" instead. A runner re-sends it on
 * its next heartbeat (≤ 5 min), so a server restart costs one heartbeat of
 * blindness and no migration. Bounded: at most MAX_USERS users (least
 * recently reporting evicted first) × MAX_MACHINES each, every entry already
 * bounded by sanitizeLocalGitState. Lookup is per user, never a scan.
 *
 * If Loki ever runs more than one web process, this moves to a table; the
 * shape (local-git.ts) is already the wire contract, so only this file changes.
 */
import type { LocalGitState } from "./local-git";

const TTL_MS = 20 * 60_000; // four missed heartbeats
const MAX_USERS = 50_000;
const MAX_MACHINES = 8;

type Entry = { at: number; state: LocalGitState };
const byUser = new Map<string, Map<string, Entry>>();

export function rememberLocalGitState(
  userId: string,
  state: LocalGitState,
  now = Date.now(),
  machineId = state.machine,
): void {
  const machines = byUser.get(userId) ?? new Map<string, Entry>();
  byUser.delete(userId); // re-insert = most recent last, so eviction drops the oldest
  machines.delete(machineId);
  machines.set(machineId, { at: now, state });
  while (machines.size > MAX_MACHINES) machines.delete(machines.keys().next().value as string);
  byUser.set(userId, machines);
  while (byUser.size > MAX_USERS) byUser.delete(byUser.keys().next().value as string);
}

/** Every fresh report for this user, one per machine. */
export function localGitStatesFor(
  userId: string,
  now = Date.now(),
): (LocalGitState & { machineId: string })[] {
  const machines = byUser.get(userId);
  if (!machines) return [];
  const out: (LocalGitState & { machineId: string })[] = [];
  for (const [machineId, e] of machines) {
    if (now - e.at > TTL_MS) machines.delete(machineId);
    else out.push({ ...e.state, machineId });
  }
  return out;
}
