/**
 * What it takes to open each door, read from the running server: the
 * operator's checklist on /admin (the same idea as Heidi's /owner/payments,
 * lib/pay/readiness.ts there).
 *
 * NAMES, NEVER VALUES. Each line says whether a variable is set and nothing
 * about what it is set to: the page is the operator's, and it is still a page.
 *
 * A step that is not a variable (a spending limit at a vendor, a pass created
 * on OrangeCat) is written as the thing to do, because it is done on someone
 * else's site and this server cannot see it.
 */

import { signupsOpen } from "@/lib/auth/signup-gate";

type Env = Record<string, string | undefined>;

export type ReadinessCheck = {
  name: string;
  set: boolean;
  optional?: boolean;
  note: string;
};

export type ReadinessRail = {
  id: "signups" | "free" | "own-keys" | "frontier" | "bitcoin" | "model" | "mail";
  title: string;
  /** Every required line is set. */
  ready: boolean;
  /** The door itself is open (its switch is on). Null when the rail has no switch. */
  on: boolean | null;
  /** One sentence: what a person gets, or what is missing. */
  summary: string;
  checks: ReadinessCheck[];
  /** Done somewhere this server cannot see. */
  steps: string[];
};

const has = (env: Env, name: string) => Boolean(env[name]?.trim());

/** Named once and read by that name, as the flags registry asks of a LOKI_ variable. */
const OPERATOR_VAR = "LOKI_OPERATOR_USER_ID";
const MODEL_VAR = "LOKI_BUSINESS_INPUTS_FILE";

function rail(
  env: Env,
  r: Omit<ReadinessRail, "ready" | "checks" | "summary"> & {
    checks: Array<Omit<ReadinessCheck, "set"> & { set?: boolean }>;
    summary: (ready: boolean, missing: string[]) => string;
  },
): ReadinessRail {
  const checks = r.checks.map((c) => ({ ...c, set: c.set ?? has(env, c.name) }));
  const missing = checks.filter((c) => !c.set && !c.optional).map((c) => c.name);
  const ready = missing.length === 0;
  return {
    id: r.id,
    title: r.title,
    on: r.on,
    steps: r.steps,
    checks,
    ready,
    summary: r.summary(ready, missing),
  };
}

const missingLine = (missing: string[]) => `Missing: ${missing.join(", ")}.`;

export function readiness(
  env: Env = process.env,
  /** What only the running server can say (mail-kit's own check). */
  facts: { mailConfigured: boolean } = { mailConfigured: false },
): ReadinessRail[] {
  const signupsOn = signupsOpen(env);
  const paymentsOn = env.LOKI_PAYMENTS_OPEN?.trim() === "1";
  return [
    rail(env, {
      id: "signups",
      title: "Sign-ups",
      on: signupsOn,
      checks: [
        {
          name: OPERATOR_VAR,
          set: Boolean(env[OPERATOR_VAR]?.trim()),
          note: "Who the operator is. Without it nobody is, you included.",
        },
        { name: "AUTH_SECRET", note: "Signs sessions." },
      ],
      steps: ["Open or pause sign-ups under People. Each change is written down there."],
      summary: (ready, missing) =>
        !ready
          ? missingLine(missing)
          : signupsOn
            ? "Anyone can make an account."
            : "Ready. The door is closed: a new person is offered the waitlist.",
    }),
    rail(env, {
      id: "free",
      title: "Free answers",
      on: null,
      checks: [
        { name: "GROQ_API_KEY", note: "The free chat models and dictation." },
        {
          name: "OPENROUTER_API_KEY",
          optional: true,
          note: "The second free chain, when Groq is out for the day.",
        },
      ],
      steps: ["Groq's free tier has a daily limit per model; Settings → AI shows what is left."],
      summary: (ready, missing) =>
        ready
          ? "A new account can ask Loki without paying or bringing a key."
          : missingLine(missing),
    }),
    rail(env, {
      id: "own-keys",
      title: "Bring your own key",
      on: null,
      checks: [
        {
          name: "BYOK_SEAL_SECRET",
          note: "Seals each person's key at rest. Without it no key can be saved.",
        },
      ],
      steps: [],
      summary: (ready, missing) =>
        ready
          ? "A person can save a key from any AI company and is billed there."
          : missingLine(missing),
    }),
    rail(env, {
      id: "frontier",
      title: "Frontier AI time in a plan",
      on: null,
      checks: [
        {
          name: "OPENROUTER_MANAGEMENT_KEY",
          note: "Makes each paid plan its own key, capped by OpenRouter at the plan's dollars.",
        },
      ],
      steps: [
        "Keep a prepaid balance at OpenRouter at least as large as the AI time sold; System → Capacity warns when it is not.",
      ],
      summary: (ready, missing) =>
        ready
          ? "A paid or hand-granted plan unlocks frontier models, capped at what the plan includes."
          : `${missingLine(missing)} Until then a plan gives the answer allowance and the project limit, and no frontier models.`,
    }),
    rail(env, {
      id: "bitcoin",
      title: "Paying for a plan (Bitcoin, on OrangeCat)",
      on: paymentsOn,
      checks: [
        {
          name: "ORANGECAT_WEBHOOK_SECRET",
          note: "Verifies OrangeCat's word that a pass was paid.",
        },
        {
          name: "ORANGECAT_PAY_URL_PERSONAL",
          note: "Where “Subscribe” sends a person for Personal.",
        },
        { name: "ORANGECAT_PAY_URL_PRO", note: "The same for Pro." },
        { name: "ORANGECAT_PAY_URL_TEAM", note: "The same for Team." },
      ],
      steps: [
        "Create the three passes on OrangeCat and paste their checkout addresses into the variables above.",
        "Point OrangeCat's entitlement webhook at /api/orangecat/entitlement with the same secret.",
        "Switch on with LOKI_PAYMENTS_OPEN=1 once the company can take money. Until then every plan button reserves and charges nothing.",
      ],
      summary: (ready, missing) =>
        !ready
          ? `${missingLine(missing)} Plan buttons reserve a plan and charge nothing.`
          : paymentsOn
            ? "Plan buttons lead to checkout; a paid pass is granted by itself."
            : "Ready to switch on. Plan buttons reserve a plan and charge nothing.",
    }),
    rail(env, {
      id: "model",
      title: "The financial model",
      on: null,
      checks: [
        {
          name: MODEL_VAR,
          set: Boolean(env[MODEL_VAR]?.trim()),
          note: "Where Finance's inputs are on this server, as JSON.",
        },
      ],
      steps: [],
      summary: (ready) =>
        ready
          ? "Money shows the costs, break-even and the checks."
          : "Money shows no cost and no break-even until Finance's inputs are on this server.",
    }),
    {
      id: "mail",
      title: "Mail",
      on: null,
      ready: facts.mailConfigured,
      checks: [],
      steps: ["Send yourself a sign-in link from the sign-in page to prove a mail arrives."],
      summary: facts.mailConfigured
        ? "Sign-in links, invitations and address checks are sent."
        : "No way to send mail is configured: sign-in links, invitations and address checks are skipped.",
    },
  ];
}
