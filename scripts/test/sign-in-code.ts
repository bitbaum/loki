// The six-digit code of the sign-in link's email, typed on the page that asked
// for the link (create account and sign in). The field appears only when the
// link request says its email carries a code, signs in through the same
// email-otp call AccountKit's own sign-in uses, and goes where the link would.
// Pure — no database, no server: the real better-auth client over a fake fetch.
// Run: npx tsx scripts/test/sign-in-code.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAuthClient } from "better-auth/react";
import { authClientPlugins } from "@bitbaum/accountkit/auth/client";
import {
  DEFAULT_AUTH_LABELS,
  authErrorText,
  type AuthClientLike,
} from "@bitbaum/accountkit/auth/react";
import {
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_PATTERN,
  afterSignInCode,
  codeAnnouncingClient,
  isCompleteSignInCode,
  linkMailCarriesCode,
  signInCodeDigits,
  signInWithEmailCode,
  type SignInCodeClient,
} from "@/lib/auth/sign-in-code";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`✓ ${name}`);
};

/** The real client (a chain of proxies over functions), answering from `answer`. */
const seen: { url: string; method: string; body: unknown }[] = [];
function realClient(answer: unknown, status = 200) {
  seen.length = 0;
  return createAuthClient({
    baseURL: "https://loki.test",
    plugins: authClientPlugins(),
    fetchOptions: {
      customFetchImpl: async (input: unknown, init?: { method?: string; body?: unknown }) => {
        seen.push({ url: String(input), method: String(init?.method), body: init?.body });
        return new Response(JSON.stringify(answer), {
          status,
          headers: { "content-type": "application/json" },
        });
      },
    },
  });
}
const bodyOf = (i: number) => JSON.parse(String(seen[i]?.body)) as Record<string, unknown>;

async function main() {
  await t("the code is six digits; what is typed or pasted is reduced to them", () => {
    assert.equal(SIGN_IN_CODE_LENGTH, 6);
    assert.equal(signInCodeDigits("123 456"), "123456"); // as the mail prints it
    assert.equal(signInCodeDigits(" 12-34 56\n"), "123456");
    assert.equal(signInCodeDigits("1234567890"), "123456");
    assert.equal(signInCodeDigits("abc"), "");
    assert.ok(isCompleteSignInCode("123456"));
    assert.ok(!isCompleteSignInCode("12345"));
    assert.ok(!isCompleteSignInCode("12345a"));
    assert.ok(new RegExp(`^${SIGN_IN_CODE_PATTERN}$`).test("000000"));
  });

  await t("the length is AccountKit's own, and its link email is what carries the code", () => {
    const kit = "node_modules/@bitbaum/accountkit/dist/auth";
    assert.match(
      read(`${kit}/sign-in-code.js`),
      new RegExp(`SIGN_IN_CODE_LENGTH = ${SIGN_IN_CODE_LENGTH};`),
    );
    // The code is minted inside the sign-in link's mail and nowhere else…
    const server = read(`${kit}/server.js`);
    assert.match(
      server,
      /sendMagicLink: async \(\{ email, url \}\) => \{\s*const code = mail\.codes\s*\? await mintSignInCode\(auth\.api, email\)/,
    );
    // …the confirm-your-address mail of a password sign-up is a link only.
    assert.match(
      server,
      /sendVerificationEmail: async \(\{ user, url \}\) => mail\.send\("verify", user\.email, url\)/,
    );
    // Loki's mailer is the default one, which carries codes; and every
    // AccountKit path reaches the runtime, so /sign-in/email-otp is served.
    assert.match(read("src/lib/auth/shared/runtime.ts"), /createAuthMailer\(\{ site \}\)/);
    assert.match(
      read(`${kit}/mail.js`),
      /codes: options\.render \? options\.codes === true : options\.codes !== false/,
    );
    assert.match(read("src/lib/auth/shared/compat.ts"), /screens: "accountkit"/);
  });

  await t("a field only when the link request said the mail carries a code", () => {
    assert.equal(linkMailCarriesCode({ data: { status: true, code: true }, error: null }), true);
    assert.equal(linkMailCarriesCode({ data: { status: true }, error: null }), false);
    assert.equal(linkMailCarriesCode({ data: { code: "true" }, error: null }), false);
    assert.equal(linkMailCarriesCode({ data: { code: true }, error: { status: 429 } }), false);
    assert.equal(linkMailCarriesCode({ data: null, error: null }), false);
    assert.equal(linkMailCarriesCode(null), false);
  });

  await t(
    "on the real client: the link request passes through and announces the address",
    async () => {
      const real = realClient({ status: true, code: true });
      assert.equal(typeof (real as unknown as { signIn: unknown }).signIn, "function");
      const announced: string[] = [];
      const client = codeAnnouncingClient(real as unknown as AuthClientLike, (email) =>
        announced.push(email),
      );
      const result = await client.signIn.magicLink({
        email: "new@example.test",
        callbackURL: "/x",
      });
      assert.ok(!result.error);
      assert.equal(seen.length, 1);
      assert.match(seen[0].url, /\/api\/auth\/sign-in\/magic-link$/);
      assert.equal(seen[0].method, "POST");
      assert.equal(bodyOf(0).email, "new@example.test");
      assert.equal(bodyOf(0).callbackURL, "/x");
      assert.deepEqual(announced, ["new@example.test"]);
    },
  );

  await t(
    "on the real client: no code announced, no field; a refused request announces nothing",
    async () => {
      const announced: string[] = [];
      const plain = codeAnnouncingClient(
        realClient({ status: true }) as unknown as AuthClientLike,
        (email) => announced.push(email),
      );
      await plain.signIn.magicLink({ email: "a@example.test" });
      const refused = codeAnnouncingClient(
        realClient(
          { code: "RATE_LIMITED", message: "slow down" },
          429,
        ) as unknown as AuthClientLike,
        (email) => announced.push(email),
      );
      const result = await refused.signIn.magicLink({ email: "a@example.test" });
      assert.ok(result.error);
      assert.deepEqual(announced, []);
    },
  );

  await t(
    "on the real client: the other calls sign-up makes still reach their endpoints",
    async () => {
      const real = realClient({ ok: true });
      const client = codeAnnouncingClient(real as unknown as AuthClientLike, () => {});
      await client.signUp.email({ name: "", email: "a@example.test", password: "long-enough-pw" });
      await client.signIn.email({ email: "a@example.test", password: "long-enough-pw" });
      assert.match(seen[0].url, /\/api\/auth\/sign-up\/email$/);
      assert.match(seen[1].url, /\/api\/auth\/sign-in\/email$/);
    },
  );

  await t(
    "on the real client: the code signs in at /sign-in/email-otp, for that address",
    async () => {
      const real = realClient({ token: "t", user: { id: "u" } });
      const outcome = await signInWithEmailCode(
        real as unknown as SignInCodeClient,
        "new@example.test",
        "123 456",
      );
      assert.deepEqual(outcome, { kind: "signed-in" });
      assert.equal(seen.length, 1);
      assert.match(seen[0].url, /\/api\/auth\/sign-in\/email-otp$/);
      assert.deepEqual(bodyOf(0), { email: "new@example.test", otp: "123456" });
    },
  );

  await t("a wrong or expired code is a plain line, and nothing is thrown", async () => {
    for (const code of ["INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]) {
      const real = realClient({ code, message: code }, 400);
      const outcome = await signInWithEmailCode(
        real as unknown as SignInCodeClient,
        "new@example.test",
        "000000",
      );
      assert.equal(outcome.kind, "error");
      if (outcome.kind !== "error") return;
      assert.equal(
        authErrorText(DEFAULT_AUTH_LABELS, outcome.error as never),
        DEFAULT_AUTH_LABELS.errors.INVALID_CODE,
        code,
      );
    }
    assert.doesNotMatch(DEFAULT_AUTH_LABELS.errors.INVALID_CODE ?? "", /\b(tap|click)\b/i);
    // The network down reads as "unavailable", not as an exception.
    const down: SignInCodeClient = {
      signIn: { emailOtp: () => Promise.reject(new Error("Failed to fetch")) },
    };
    assert.deepEqual(await signInWithEmailCode(down, "a@example.test", "123456"), {
      kind: "error",
      error: { status: 503 },
    });
  });

  await t("an incomplete code is never sent", async () => {
    const real = realClient({});
    const outcome = await signInWithEmailCode(
      real as unknown as SignInCodeClient,
      "a@example.test",
      "123",
    );
    assert.equal(outcome.kind, "error");
    assert.equal(seen.length, 0);
  });

  await t("a second factor is answered on sign-in, and the destination is kept", async () => {
    const real = realClient({ twoFactorRedirect: true });
    const outcome = await signInWithEmailCode(
      real as unknown as SignInCodeClient,
      "a@example.test",
      "123456",
    );
    assert.deepEqual(outcome, { kind: "two-factor" });
    assert.equal(afterSignInCode("signed-in", "/onboarding", "/sign-in"), "/onboarding");
    assert.equal(
      afterSignInCode("two-factor", "/projects/x?tab=1", "/sign-in"),
      "/sign-in?twoFactor=1&callbackUrl=%2Fprojects%2Fx%3Ftab%3D1",
    );
    // The sign-in page reads that parameter name for where to go next.
    assert.match(read("src/components/auth/SignInForm.tsx"), /searchParams\.get\("callbackUrl"\)/);
  });

  await t("the field: numeric, one-time-code, six long, Continue, an alert line", () => {
    const field = read("src/components/auth/SignInCodeField.tsx");
    assert.match(field, /inputMode="numeric"/);
    assert.match(field, /autoComplete="one-time-code"/);
    assert.match(field, /pattern=\{SIGN_IN_CODE_PATTERN\}/);
    assert.match(field, /maxLength=\{SIGN_IN_CODE_LENGTH\}/);
    assert.match(field, /label="Continue"/);
    assert.match(field, /role="alert" className="ui-error"/);
    assert.match(field, /signInWithEmailCode\(/);
    assert.match(
      field,
      /window\.location\.assign\(afterSignInCode\(outcome\.kind, next, ROUTES\.SIGN_IN\)\)/,
    );
    assert.doesNotMatch(field, /new Proxy/);
    // Loki's link button sits inside the password form: the field must not be
    // a form of its own (a nested form submits the outer one), nor `required`
    // (it would block creating the account by password).
    assert.doesNotMatch(field, /<form/);
    assert.doesNotMatch(field, /\brequired\b/);
    assert.match(field, /e\.key !== "Enter"/);
  });

  await t(
    "both waiting states show it, only for an announced code, with the address that was sent",
    () => {
      const ways = read("src/components/auth/SharedWaysIn.tsx");
      const link = ways.slice(
        ways.indexOf("export function SignInLinkButton"),
        ways.indexOf("export function TwoFactorStep"),
      );
      assert.match(link, /setCodeFor\(linkMailCarriesCode\(result\) \? sentTo : null\)/);
      assert.match(
        link,
        /\{codeFor && <SignInCodeField email=\{codeFor\} next=\{callbackUrl\} \/>\}/,
      );
      assert.match(link, /email: sentTo,/);

      const kit = read("src/components/auth/AccountKitAuth.tsx");
      const up = kit.slice(
        kit.indexOf("export function LokiSignUp"),
        kit.indexOf("export function LokiRecovery"),
      );
      assert.match(up, /codeAnnouncingClient\(sharedAuthClient, setCodeFor\)/);
      assert.match(up, /\{codeFor && <SignInCodeField email=\{codeFor\} next=\{next\} \/>\}/);
      assert.ok(up.indexOf("<SignUpForm") < up.indexOf("<SignInCodeField"));
      assert.doesNotMatch(kit, /new Proxy/);
    },
  );

  console.log(`\n${n} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
