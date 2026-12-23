/**
 * Where the runner writes down what happened to its sessions: ~/.loki, or
 * LOKI_STATE_DIR. The tests set the latter (scripts/test/lib/test-env.ts and
 * lib/state-dir.ts): on 22 Dec 2026 a test run wrote made-up crashes into the
 * list of the machine it ran on (R137.3).
 */
import os from "node:os";
import path from "node:path";

export const lokiStateFile = (name: string): string =>
  path.join(process.env.LOKI_STATE_DIR || path.join(os.homedir(), ".loki"), name);
