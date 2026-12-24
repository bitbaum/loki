/**
 * Whether a test file stepped aside instead of testing. It exits 0 either way,
 * so its own words are the only sign: "name: SKIP …" for a missing database,
 * "↷ … skipped: …" or "name: … skipped" for a missing browser. Only a whole
 * line said by the runner's child counts; a check that mentions skipping in
 * its description ("ok: a paused run is skipped") does not.
 */
export function saidSkipped(output: string): string | null {
  for (const line of output.split("\n")) {
    const text = line.trim();
    if (/^[\w.-]+: (?:[\w ]+; )?SKIP\b/.test(text)) return text;
    if (/^↷ .*\bskipped\b/.test(text)) return text;
    if (/^[\w.-]+-browser: .*\bskipped\b/.test(text)) return text;
  }
  return null;
}

/**
 * The test writes to a scratch database: it asks the guard about the address it
 * was given (TEST_DATABASE_URL). The guard's own test names addresses instead.
 */
export function usesScratchDatabase(source: string): boolean {
  return /\bisScratchDatabase\(/.test(source) && /process\.env\.TEST_DATABASE_URL/.test(source);
}
