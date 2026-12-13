/**
 * The commit this build was made from, stamped into the artifact by
 * `scripts/record-build-ref.sh` at build time so it rides every deploy path.
 *
 * Read once: the file cannot change without a restart, since a deploy copies
 * the build then restarts. Absent (a dev server, a build made another way) is
 * null, never a guess. The health endpoint and the PRD page's "is it live"
 * both read it here.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

let cached: string | null | undefined;

export function buildCommit(): string | null {
  if (cached !== undefined) return cached;
  cached = null;
  for (const p of [".build-ref", ".next/standalone/.build-ref"]) {
    try {
      const sha = readFileSync(join(process.cwd(), p), "utf8").trim();
      if (sha) {
        cached = sha;
        break;
      }
    } catch {
      // Next candidate; a missing marker is a known state, not an error.
    }
  }
  return cached;
}
