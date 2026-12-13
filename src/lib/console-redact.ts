/**
 * The runner's console, redacted: the last line of defense for the journal.
 *
 * Every console line the box runner writes lands in journald, and on
 * 2026-12-10 those lines carried the git credential ("[box-prepare] git sync
 * failed for …: Command failed: git -c http…extraheader=AUTHORIZATION: basic
 * <b64> …"). The call sites now redact what they format (lib/secret-redact);
 * this makes sure a line nobody thought of cannot carry one either. Each call
 * is formatted the way console itself would (util.format), redacted, and
 * written as one string, so a line with no secret reads exactly as before.
 */
import { format } from "node:util";
import { redactSecrets } from "@/lib/secret-redact";

const METHODS = ["log", "info", "warn", "error", "debug"] as const;
const INSTALLED = Symbol.for("loki.consoleRedaction");

/** Pure: the text one console call writes, redacted. Exported for the test. */
export function redactConsoleArgs(args: unknown[]): string {
  try {
    return redactSecrets(format(...args));
  } catch {
    return "[REDACTED]";
  }
}

/** Wrap console.log/info/warn/error/debug once for this process. */
export function installConsoleRedaction(target: Console = console): void {
  const marked = target as Console & { [INSTALLED]?: boolean };
  if (marked[INSTALLED]) return;
  for (const name of METHODS) {
    const original = target[name].bind(target);
    target[name] = (...args: unknown[]) => original(redactConsoleArgs(args));
  }
  marked[INSTALLED] = true;
}
