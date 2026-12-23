const SHELL_FAILURES = {
  shell:
    "Cannot run a shell in this checkout. Check the builder shell and checkout permissions, then reopen the session.",
  git: "Git could not open this checkout. Check that Git is installed and that the checkout is available on this builder, then reopen the session.",
  pnpm: "This checkout needs Node.js and pnpm. Install them on this builder, then reopen the session.",
};

const PASSED = "Local shell check passed:";
const TESTS = {
  ready: "Tests can run.",
  packages: "Tests need the project packages installed first.",
};

export function shellPreflightFailure(screen: string): string | null {
  return Object.values(SHELL_FAILURES).find((failure) => screen.includes(failure)) ?? null;
}

export const AGENT_SHELL_PREFLIGHT = `
if [[ ! -x "$SHELL" ]]; then export SHELL="$BASH"; fi
# Browser tests inside a cloud box run one at a time, with a memory ceiling.
if [[ -d "$HOME/.loki/bin" ]]; then export PATH="$HOME/.loki/bin:$PATH"; fi
if ! "$SHELL" -c 'test -r . && test -x .'; then
  printf '%s\\n' '${SHELL_FAILURES.shell}' >&2
  exit 126
fi
if ! git --version >/dev/null || { [[ -e .git ]] && ! git rev-parse --git-dir >/dev/null; }; then
  printf '%s\\n' '${SHELL_FAILURES.git}' >&2
  exit 126
fi
checked="shell, git"
if [[ -f pnpm-lock.yaml ]]; then
  if ! node --version >/dev/null || ! command -v pnpm >/dev/null; then
    printf '%s\\n' '${SHELL_FAILURES.pnpm}' >&2
    exit 126
  fi
  checked="$checked, pnpm"
elif [[ -f package.json ]] && command -v npm >/dev/null; then checked="$checked, npm"
fi
# The tests: only what can be known without running them.
tests=""
if [[ -f package.json ]] && grep -Eq '"(test|verify)[a-z:_-]*"[[:space:]]*:' package.json; then
  if [[ -d node_modules ]]; then tests=" ${TESTS.ready}"; else tests=" ${TESTS.packages}"; fi
fi
printf '%s\\n' "${PASSED} $checked.$tests"
`;

/** What the check at the start found, read off the session's first lines;
 *  null when they are not there (any more). */
export function shellCheckLine(screen: string): string | null {
  const failed = shellPreflightFailure(screen);
  if (failed) return failed;
  const found = screen.match(new RegExp(`${PASSED} ([a-z, ]+)\\.`))?.[1];
  if (!found) return null;
  const tests = Object.values(TESTS).find((line) => screen.includes(line));
  return [`Works: ${found}.`, tests].filter(Boolean).join(" ");
}
