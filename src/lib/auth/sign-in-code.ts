/**
 * The six-digit code that rides in the sign-in link's email, typed on the page
 * that asked for the link (create account → "email me a link", and the same
 * request on sign-in).
 *
 * AccountKit mints the code only together with a sign-in link and puts it in
 * that one email; the link request then answers `{ code: true }`
 * (@bitbaum/accountkit auth/sign-in-code). Its `SignInForm` shows a field for
 * it, but its `SignUpForm` drops the answer and shows only "we sent a link",
 * and so did Loki's own link button: someone who opened the mail on a phone
 * had a code and nowhere to type it. These are the rules Loki's field
 * (components/auth/SignInCodeField) follows until the package's sign-up shows
 * one itself; then this file and the field go.
 *
 * The confirm-your-address email of a password sign-up, and the Auth.js
 * /verify-email flow, carry a link only. No field is offered there: there is
 * no code to type.
 */
import type { AuthClientLike } from "@bitbaum/accountkit/auth/react";

/** AccountKit's SIGN_IN_CODE_LENGTH; its module is server-only, so the number is restated. */
export const SIGN_IN_CODE_LENGTH = 6;
export const SIGN_IN_CODE_PATTERN = `[0-9]{${SIGN_IN_CODE_LENGTH}}`;

/** The digits of what was typed or pasted: the mail prints the code as "123 456". */
export function signInCodeDigits(raw: string): string {
  return raw.replace(/\D+/g, "").slice(0, SIGN_IN_CODE_LENGTH);
}

export function isCompleteSignInCode(code: string): boolean {
  return new RegExp(`^${SIGN_IN_CODE_PATTERN}$`).test(code);
}

type AuthError = { status?: number; code?: string; message?: string };
type Answer = { data?: unknown; error?: AuthError | null } | null | undefined;

/** Whether the link request said its email carries a code. Only then is there a field. */
export function linkMailCarriesCode(answer: Answer): boolean {
  if (!answer || answer.error) return false;
  const data = answer.data;
  return typeof data === "object" && data !== null && (data as { code?: unknown }).code === true;
}

/** The slice of the auth client the field needs; the real one satisfies it. */
export type SignInCodeClient = {
  signIn: { emailOtp?: (input: { email: string; otp: string }) => Promise<Answer> };
};

export type SignInCodeOutcome =
  | { kind: "signed-in" }
  /** The account has a second factor: it is answered on the sign-in screen. */
  | { kind: "two-factor" }
  | { kind: "error"; error: AuthError };

/**
 * Sign in with the code, for the address the link was sent to (the same
 * string: the code is stored under it). A wrong or expired code comes back as
 * an error to show; a network failure reads as "unavailable", never a throw.
 */
export async function signInWithEmailCode(
  client: SignInCodeClient,
  email: string,
  code: string,
): Promise<SignInCodeOutcome> {
  const otp = signInCodeDigits(code);
  if (!client.signIn.emailOtp || !isCompleteSignInCode(otp))
    return { kind: "error", error: { code: "INVALID_CODE" } };
  const answer = await client.signIn
    .emailOtp({ email, otp })
    .catch((): Answer => ({ error: { status: 503 } }));
  if (!answer || answer.error) return { kind: "error", error: answer?.error ?? { status: 503 } };
  const data = answer.data as { twoFactorRedirect?: unknown } | null | undefined;
  return data && typeof data === "object" && data.twoFactorRedirect
    ? { kind: "two-factor" }
    : { kind: "signed-in" };
}

/**
 * Where a code that worked leads: where the link would have gone, or the
 * sign-in screen's second-factor step with that destination kept.
 */
export function afterSignInCode(
  outcome: "signed-in" | "two-factor",
  next: string,
  signInPath: string,
): string {
  if (outcome === "signed-in") return next;
  const join = signInPath.includes("?") ? "&" : "?";
  return `${signInPath}${join}twoFactor=1&callbackUrl=${encodeURIComponent(next)}`;
}

type SignIn = AuthClientLike["signIn"];

/**
 * What AccountKit's `SignUpForm` is handed: the calls it makes, each reaching
 * the real client when it is called, plus one thing — a link request that
 * answers `{ code: true }` tells `onCode` which address the code went to.
 *
 * A plain object, on purpose. better-auth's client is a chain of proxies over
 * functions; a `Proxy` of our own around it sent `fetch` a path proxy as its
 * method in a sibling product, and "Email me a link" failed live. Nothing here
 * wraps, binds or `.call`s a member of the client.
 */
export function codeAnnouncingClient(
  client: AuthClientLike,
  onCode: (email: string) => void,
): AuthClientLike {
  return {
    signIn: {
      email: (input: Parameters<SignIn["email"]>[0]) => client.signIn.email(input),
      social: (input: Parameters<SignIn["social"]>[0]) => client.signIn.social(input),
      magicLink: async (input: Parameters<SignIn["magicLink"]>[0]) => {
        const answer = await client.signIn.magicLink(input);
        if (linkMailCarriesCode(answer as Answer)) onCode(input.email);
        return answer;
      },
    },
    signUp: {
      email: (input: Parameters<AuthClientLike["signUp"]["email"]>[0]) =>
        client.signUp.email(input),
    },
    lightning: client.lightning,
  } as unknown as AuthClientLike;
}
