/** The builder's refusal of a queued start, in its words; null while it may
 *  still work. Read for about twenty seconds: a refusal comes at once. */
export async function commandRefusal(statusUrl: string, tries = 10): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const body = (await fetch(statusUrl)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as {
      executed?: boolean;
      rejected?: boolean;
      rejectedReason?: string;
      held?: { line?: string };
    } | null;
    if (body?.rejected) {
      return `It was not reopened: ${(body.rejectedReason ?? "the computer refused it").replace(/^session-ended:\s*/, "")}`;
    }
    if (body?.held?.line) return `It is waiting to be reopened. ${body.held.line}`;
    if (body?.executed) return null;
  }
  return null;
}
