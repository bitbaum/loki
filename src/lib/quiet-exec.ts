/**
 * Ask a program something, and never fail for it.
 *
 * Node gives most start failures to the callback, but throws the rest from
 * `execFile` itself, ETXTBSY among them. On 23 Dec 2026 Claude Code's file was
 * busy: listing the sessions threw, the heartbeat lost everything it says
 * about the machine, and a session that crashed at 08:04 was in no list,
 * although the runner had written its end down (R137.7, R137.9).
 */
import { execFile, type ExecFileOptions } from "node:child_process";
import { cannotStart } from "@/lib/agents/start-failure";

export type QuietAnswer = {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** Why the program did not start, in words; null when it did. */
  cannotStart: string | null;
};

export function quietExec(
  bin: string,
  args: readonly string[],
  opts: ExecFileOptions = {},
): Promise<QuietAnswer> {
  return new Promise((resolve) => {
    const settle = (error: unknown, stdout: unknown = "", stderr: unknown = "") =>
      resolve({
        ok: !error,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        cannotStart: error ? cannotStart(error) : null,
      });
    try {
      // stdin closed: an open pipe made Claude wait, warn and fail its probe.
      execFile(bin, [...args], opts, settle).stdin?.end();
    } catch (error) {
      settle(error);
    }
  });
}
