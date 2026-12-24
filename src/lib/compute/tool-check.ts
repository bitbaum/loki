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

/** Why the check did not finish, as far as its own words say. */
function whyNotFinished(detail: string | null | undefined): string {
  const said = detail ?? "";
  if (/timeout|timed out|etimedout/i.test(said)) return "The tool did not answer in time.";
  if (/econn|enotfound|network/i.test(said))
    return "This machine could not reach the tool's service.";
  if (/enoent|spawn|not found/i.test(said))
    return "Its program could not be started on this machine.";
  return "The last check did not finish.";
}

export function failedCheckWords(detail: string | null | undefined): {
  status: "Could not check" | "Not working";
  note: string;
} {
  if (probeCouldNotRun(detail)) {
    return {
      status: "Could not check",
      note: `${whyNotFinished(detail)} Check again, or open the tool on this machine.`,
    };
  }
  return {
    status: "Not working",
    note: "The last check did not succeed. Open the tool on this machine to see why.",
  };
}
