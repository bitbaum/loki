/**
 * Tells Claude Code, with each prompt, the id Loki records it under, so the
 * commits made for it can name it (R138.3). Claude Code gives a hook the
 * prompt's id and shows the session what the hook prints; the same id is in
 * its log, where the machine reads the prompt (lib/prompts/read).
 */
const TELL_ID =
  `id=$(sed -n 's/.*"prompt_id":"\\([0-9a-f]\\{8\\}\\).*/\\1/p' | head -n 1); ` +
  `[ -n "$id" ] && echo "Commits you make for this prompt end with the trailer lines ` +
  `PRD: <the PRD item ids it is for, when it names any> and Prompt: $id"; exit 0`;

export const CLAUDE_PROMPT_HOOKS = {
  UserPromptSubmit: [{ hooks: [{ type: "command", command: TELL_ID, timeout: 5 }] }],
};

/** One settings argument for the launch: the limits' status line, when there is one, and the hook. */
export function claudeSessionSettings(limits: string | null): string {
  return JSON.stringify({
    ...(limits ? (JSON.parse(limits) as object) : {}),
    hooks: CLAUDE_PROMPT_HOOKS,
  });
}
