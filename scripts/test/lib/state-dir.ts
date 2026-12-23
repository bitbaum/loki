/**
 * A folder of the test's own for what the runner writes down (~/.loki in
 * production). Import this first in every test that starts or ends a session:
 * on 22 Dec 2026 a test run put crashes that never happened into the live
 * list of the builder it ran on (R137.3). scripts/test/state-dir.ts checks
 * that they do.
 */
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

process.env.LOKI_STATE_DIR ||= mkdtempSync(join(tmpdir(), "loki-test-state-"));
export const testStateDir = process.env.LOKI_STATE_DIR;
