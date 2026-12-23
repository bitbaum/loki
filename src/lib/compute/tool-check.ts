/**
 * A failed AI-tool check, in words a person can act on. A raw probe line is
 * never shown. When the check itself could not run, the tool is not called
 * "Not working".
 */

const COULD_NOT_RUN =
  /timeout|timed out|etimedout|econn|enotfound|enoent|spawn|not found|network|unavailable|could not|cannot run|command failed/i;

export function probeCouldNotRun(detail: string | null | undefined): boolean {
  if (!detail || !detail.trim()) return true;
  return COULD_NOT_RUN.test(detail);
}

export function failedCheckWords(detail: string | null | undefined): {
  status: "Could not check" | "Not working";
  note: string;
} {
  if (probeCouldNotRun(detail)) {
    return {
      status: "Could not check",
      note: "The last check did not finish. Open the tool on this machine, or check again.",
    };
  }
  return {
    status: "Not working",
    note: "The last check did not succeed. Open the tool on this machine to see why.",
  };
}
