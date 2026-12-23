/**
 * The failed tests a CI job's log names (R94). Every runner writes its
 * failures its own way; these are the ones a person would search for. Pure.
 */
const MOST = 12;

const FORMS: RegExp[] = [
  // This repository's runner, Mocha-likes and Playwright's list: "✗ name".
  /^[✗✘×]\s+(?!failed:)(.+)$/,
  // Jest: "● suite › test".
  /^\s*●\s+(.+ › .+)$/,
  // Vitest and Jest files: "FAIL  src/a.test.ts > suite > test".
  /^\s*FAIL\s+(\S+(?:\s+>\s+.+)?)$/,
  // Node's own runner and TAP: "not ok 3 - name".
  /^\s*not ok \d+\s+-\s+(.+)$/,
  // Go: "--- FAIL: TestName (0.00s)".
  /^\s*--- FAIL: (\S+)/,
  // pytest: "FAILED tests/a.py::test_b - AssertionError".
  /^FAILED\s+(\S+::\S+)/,
  // Cargo: "test a::b ... FAILED".
  /^test (\S+) \.\.\. FAILED$/,
];

export function failedTestsIn(log: string): string[] {
  const names = new Set<string>();
  for (const raw of log.split("\n")) {
    // Each line opens with GitHub's time; colours are for a terminal.
    const line = raw
      .replace(/\x1b\[[0-9;]*m/g, "")
      .replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z /, "")
      .trimEnd();
    for (const form of FORMS) {
      const name = form.exec(line)?.[1]?.trim();
      if (!name) continue;
      names.add(name.replace(/\s+\(?\d+(?:\.\d+)?\s?m?s\)?$/, "").slice(0, 120));
      break;
    }
    if (names.size >= MOST) break;
  }
  return [...names];
}

/** "Failed: unit (1/3): launch-options-route, flags-registry". */
export function failedWords(part: string, tests: readonly string[] | undefined): string {
  if (!tests?.length) return part;
  const more = tests.length - 4;
  return `${part}: ${tests.slice(0, 4).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}
