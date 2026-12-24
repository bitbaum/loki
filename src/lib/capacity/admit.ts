/** `admit` in the capacity snapshot, from the runner's own admission verdict. Pure. */
import type { AdmissionVerdict } from "@/lib/agent-execution/lane-admission";
import type { LaneHold } from "@/lib/execution-status";
import type { AdmitReason, EngineState } from "./codes";

const HOLD_CODES: Record<LaneHold["reason"], AdmitReason> = {
  "working-full": "lanes_full",
  "live-full": "lanes_full",
  stuck: "lanes_full",
  "low-memory": "mem_low",
  "swap-full": "swap_high",
  // The container runtime did not answer: the machine cannot take a session,
  // and nothing is known about how full it is.
  "census-failed": "offline",
  // It takes nothing until there is room, and v1 has no word for a full disk.
  "low-disk": "offline",
};

/**
 * Consent first, then a machine with no AI tool it can start, then what
 * admission says. The heavy-step lock is not here: admission does not hold a
 * new session for it.
 */
export function computeAdmit(input: {
  optIn: boolean;
  verdict: AdmissionVerdict;
  /** Undefined: the tools have not been looked at, so none is called missing. */
  engines?: Record<string, { state: EngineState }>;
}): { ok: boolean; reason: AdmitReason | null } {
  if (!input.optIn) return { ok: false, reason: "opt_in_off" };
  const states = input.engines ? Object.values(input.engines).map((e) => e.state) : [];
  if (states.length > 0 && !states.some((s) => s === "ok" || s === "limited")) {
    return { ok: false, reason: "engine_missing" };
  }
  if (!input.verdict.admit) return { ok: false, reason: HOLD_CODES[input.verdict.reason] };
  return { ok: true, reason: null };
}
