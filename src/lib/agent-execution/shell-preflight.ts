const SHELL_FAILURES = {
  shell:
    "Cannot run a shell in this checkout. Check the builder shell and checkout permissions, then reopen the session.",
  git: "Git could not open this checkout. Check that Git is installed and that the checkout is available on this builder, then reopen the session.",
  pnpm: "This checkout needs Node.js and pnpm. Install them on this builder, then reopen the session.",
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
if [[ -f pnpm-lock.yaml ]] && { ! node --version >/dev/null || ! command -v pnpm >/dev/null; }; then
  printf '%s\\n' '${SHELL_FAILURES.pnpm}' >&2
  exit 126
fi
printf '%s\\n' 'Local shell check passed.'
`;
