/**
 * An owner letting a guest use the owner's AI subscription through the
 * owner's terminal (redesign PRD 7.11, version 5.13; item R12.9).
 *
 * The owner of Loki decided to build this on 11 Dec 2026, 02:57, after being
 * told that the current terms of Anthropic and OpenAI do not allow it
 * (docs/walks/2026-12-redesign/R12.8). The terms risk is recorded as accepted
 * by the owner of Loki. What this file holds is the part of that decision
 * that protects the account's owner:
 *
 *   - it is off until the owner turns it on;
 *   - before that, the owner reads one plain sentence about the risk, once;
 *   - it is not offered at all until the guest's locked environment has
 *     passed its attack tests (GUEST_ENVIRONMENT_PROVEN), which it has not.
 *
 * Pure. Nothing here shares anything: it answers "may this be on, and what
 * does the owner read first".
 */

/**
 * False until the eight attack tests of R12.9 fail against the guest's
 * environment on a real machine. Only a change that adds those tests turns
 * this on.
 */
export const GUEST_ENVIRONMENT_PROVEN: boolean = false;

/** Whose terms were read for which AI tool, and when (R12.8, with the pages). */
const TERMS_READ: Record<string, { maker: string; read: string }> = {
  claude: { maker: "Anthropic", read: "11 Dec 2026" },
  codex: { maker: "OpenAI", read: "11 Dec 2026" },
};

/**
 * The one sentence the owner reads before turning sharing on. For a tool
 * whose terms this build did not read, it says that instead of guessing.
 */
export function sharingWarning(tool: { id: string; name: string }): string {
  const terms = TERMS_READ[tool.id];
  return terms
    ? `${terms.maker}'s terms do not allow sharing your ${tool.name} account with other people, and ${terms.maker} could limit or close the account if you do (terms read ${terms.read}).`
    : `Loki has not read the terms for ${tool.name}; its maker may not allow sharing your account with other people, and could limit or close it.`;
}

export type SharingConsent = {
  on: boolean;
  /** When the owner read the warning, epoch ms; null when never. */
  warnedAt: number | null;
};

export const NO_CONSENT: SharingConsent = { on: false, warnedAt: null };

/** The owner turns sharing on. Refused unless the warning was read and the environment is proven. */
export function turnSharingOn(
  consent: SharingConsent | null,
  input: { readWarning: boolean; now: number; environmentProven?: boolean },
): { consent: SharingConsent; ok: boolean; why: string | null } {
  const current = consent ?? NO_CONSENT;
  if (!(input.environmentProven ?? GUEST_ENVIRONMENT_PROVEN))
    return {
      consent: { ...current, on: false },
      ok: false,
      why: "Not offered yet: a guest's locked environment has not passed its attack tests.",
    };
  if (!input.readWarning && current.warnedAt === null)
    return { consent: { ...current, on: false }, ok: false, why: "Read the warning first." };
  return {
    consent: { on: true, warnedAt: current.warnedAt ?? input.now },
    ok: true,
    why: null,
  };
}

/** Turning it off always works, at once, and keeps the record that the warning was read. */
export function turnSharingOff(consent: SharingConsent | null): SharingConsent {
  return { on: false, warnedAt: consent?.warnedAt ?? null };
}

/** Whether a guest may be given the owner's subscription now. Off in every doubt. */
export function mayShareSubscription(
  consent: SharingConsent | null,
  environmentProven: boolean = GUEST_ENVIRONMENT_PROVEN,
): boolean {
  return Boolean(environmentProven && consent?.on && consent.warnedAt !== null);
}
