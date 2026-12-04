/**
 * The ONE typed answer to "why is this work not running yet?" for a refusal
 * or a queue state: a stable code, a line any person can read, and the
 * operator's detail kept apart. Surfaces show `line`; only the owner/admin
 * ever sees `ownerDetail` (behind a disclosure). Do not write a second copy
 * of these sentences — add a code here.
 */
export type ExecutionStatusCode = "queued-for-loki" | "cloud-builder-private";

export type ExecutionStatus = {
  code: ExecutionStatusCode;
  /** Plain words for the person who asked. No tooling names, no commands. */
  line: string;
  /** What the operator needs to know or do. Never sent to non-owners. */
  ownerDetail: string;
};

export const EXECUTION_STATUS: Record<ExecutionStatusCode, ExecutionStatus> = {
  "queued-for-loki": {
    code: "queued-for-loki",
    line: "Loki will start this for you. Your request is saved — you do not need to do anything.",
    ownerDetail:
      "This account has no builder of its own (users.private_builder is off and no Fleet Runner is connected), so nothing was started. Take it over or add the person as a co-developer from the project's People tab.",
  },
  "cloud-builder-private": {
    code: "cloud-builder-private",
    line: "Loki will start this for you. Your request is saved — you do not need to do anything.",
    ownerDetail:
      "A cloud builder was requested for an account without private_builder. Only the founder's unit runs there.",
  },
};

/** The status for a code, in the words this viewer may see. */
export function describeExecutionStatus(
  code: ExecutionStatusCode,
  viewer: { isOwner: boolean },
): { code: ExecutionStatusCode; line: string; detail?: string } {
  const s = EXECUTION_STATUS[code];
  return viewer.isOwner ? { code, line: s.line, detail: s.ownerDetail } : { code, line: s.line };
}
