/** What the owner reads before and after inviting people from the waitlist. */

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
const mails = (n: number) => (n === 1 ? "1 mail" : `${n} mails`);

/** Who can be invited: a confirmed address, not invited yet. */
export function readyToInvite(counts: { confirmed: number; invited: number }): number {
  return Math.max(0, counts.confirmed - counts.invited);
}

/** The number to send for what was typed, or null when it is not one Loki can use. */
export function inviteCount(typed: string, ready: number, limit: number): number | null {
  if (!/^\d{1,4}$/.test(typed.trim())) return null;
  const n = Number(typed);
  return n >= 1 && n <= Math.min(ready, limit) ? n : null;
}

/** Said before anything is sent. */
export function inviteQuestion(n: number): { title: string; body: string } {
  return {
    title: `Send ${mails(n)}?`,
    body:
      n === 1
        ? "The person who has waited longest gets an invitation to make an account. A sent mail cannot be taken back."
        : `The ${n} people who have waited longest each get an invitation to make an account. Sent mails cannot be taken back.`,
  };
}

/** Said after: what went out, and what did not. */
export function inviteResult(r: { invited: number; notSent: number; stopped: boolean }): string {
  if (r.invited === 0 && r.notSent === 0) return "Nobody was left to invite. No mail was sent.";
  const sent = r.invited === 0 ? "No mail was sent." : `${people(r.invited)} invited.`;
  if (r.notSent === 0) return sent;
  const kept = `${people(r.notSent)} could not be mailed and ${r.notSent === 1 ? "keeps" : "keep"} their place`;
  return r.stopped
    ? `${sent} ${kept}: the limit for one hour is reached. Try again later.`
    : `${sent} ${kept}. Try again.`;
}
