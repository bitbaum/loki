import type { SessionRecord } from "@/lib/session-index";

export type SessionActivity = {
  startedAt: number | null;
  lastActivityAt: number | null;
  lastAction: string | null;
  stalled: boolean;
};

const DEFAULT_STALL_MINUTES = 5;

/** A browser disconnect cannot change this reading. Only runner observations can. */
export function sessionActivity(
  session: Pick<
    SessionRecord,
    | "state"
    | "liveness"
    | "lastOutputAt"
    | "heavyLockSince"
    | "heavyLockWaitSince"
    | "waitingReason"
  >,
  run: {
    startedAt: Date;
    payload?: {
      deliveredAt?: string | null;
      lastLogAt?: string;
      lastStep?: { text: string; at: string };
    } | null;
  } | null,
  now: number,
  quietMinutes = Number(process.env.LOKI_SESSION_STALL_MINUTES),
): SessionActivity | null {
  if (session.state !== "working" || session.liveness !== "live_pty") return null;
  const startedAt = run
    ? Date.parse(run.payload?.deliveredAt ?? "") || run.startedAt.getTime()
    : null;
  const step = run?.payload?.lastStep;
  const latest = Math.max(
    startedAt ?? 0,
    Date.parse(session.lastOutputAt ?? "") || 0,
    Date.parse(run?.payload?.lastLogAt ?? "") || 0,
  );
  const threshold =
    Number.isFinite(quietMinutes) && quietMinutes > 0 ? quietMinutes : DEFAULT_STALL_MINUTES;
  const stalled = Boolean(
    latest &&
    now - latest >= threshold * 60_000 &&
    !session.heavyLockSince &&
    !session.heavyLockWaitSince &&
    !session.waitingReason,
  );
  return {
    startedAt,
    lastActivityAt: latest || null,
    lastAction: step?.text ?? null,
    stalled,
  };
}
