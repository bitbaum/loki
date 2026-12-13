/**
 * The containment check a handed-over PRD build passes before it starts
 * (redesign PRD 2.7, item R0.4).
 *
 * A build session is a coding agent with broad rights. The rule "never touch
 * production" holds only if the session cannot: so before it starts, Loki
 * reads the NAMES of the variables in the session's environment and refuses
 * to start when one of them is a secret of the app itself.
 *
 * Names only. A value never enters this module: the caller passes
 * `Object.keys(process.env)`, and what is recorded and shown is the name with
 * its value masked.
 */

/** The app's own secrets. Any one of them in reach fails the check. */
export const CONTAINMENT_FORBIDDEN_NAMES = [
  "DATABASE_URL",
  "AUTH_SECRET",
  "GITHUB_CLIENT_SECRET",
] as const;

/**
 * Names that would let a session deploy or reach a production host. They fail
 * the check too: a build session pushes branches and nothing else.
 */
export const CONTAINMENT_DEPLOY_NAMES = [
  "HETZNER_SSH_KEY",
  "DEPLOY_SSH_KEY",
  "DEPLOY_KEY",
  "SSH_PRIVATE_KEY",
  "CRON_SECRET",
  "OPENROUTER_MANAGEMENT_KEY",
] as const;

/**
 * Credentials a session is meant to hold: the token it pushes branches with,
 * and the channel its own tool talks to Loki on. Listed, never a failure.
 */
const EXPECTED_CREDENTIAL_NAMES = new Set([
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "GITEA_TOKEN",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
]);

/** A name that reads as a credential, whatever it belongs to. */
const SENSITIVE_NAME = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|_KEY$|_DSN$|_URL$)/i;

/** A `*_URL` that is an address and not a connection string. */
const PLAIN_URL_NAMES = /^(NEXT_PUBLIC_|PUBLIC_|APP_|SITE_|BASE_)/i;

export type ContainmentFacts = {
  /** Can the session read a folder of ssh keys? `null` when it was not checked. */
  sshKeysReadable: boolean | null;
  /** Can the session read the production install? `null` when it was not checked. */
  productionPathReadable: boolean | null;
};

export type ContainmentFinding = {
  /** Machine code, stable. */
  code:
    | "app-secret-in-env"
    | "deploy-credential-in-env"
    | "ssh-keys-readable"
    | "production-path-readable";
  /** One plain sentence for the person reading the result. */
  message: string;
};

export type ContainmentResult = {
  pass: boolean;
  findings: ContainmentFinding[];
  /** Every name in the environment, sorted, for the run record. No values. */
  names: string[];
  /** Names that read as credentials and are not expected ones. Not failures. */
  unexpectedSensitive: string[];
  /** Expected credentials that are present (the push token and the like). */
  expectedCredentials: string[];
  /** What this check could not establish. Shown as "not checked", never as a pass. */
  notChecked: string[];
};

export function checkContainment(
  envNames: readonly string[],
  facts: ContainmentFacts,
): ContainmentResult {
  const names = [...new Set(envNames)].sort();
  const present = new Set(names);
  const findings: ContainmentFinding[] = [];

  for (const name of CONTAINMENT_FORBIDDEN_NAMES) {
    if (present.has(name)) {
      findings.push({
        code: "app-secret-in-env",
        message: `${name} is in the session's environment. A build session must not hold the app's secrets.`,
      });
    }
  }
  for (const name of CONTAINMENT_DEPLOY_NAMES) {
    if (present.has(name)) {
      findings.push({
        code: "deploy-credential-in-env",
        message: `${name} is in the session's environment. A build session pushes branches; it does not deploy.`,
      });
    }
  }
  if (facts.sshKeysReadable === true) {
    findings.push({
      code: "ssh-keys-readable",
      message: "The session can read a folder of ssh keys.",
    });
  }
  if (facts.productionPathReadable === true) {
    findings.push({
      code: "production-path-readable",
      message: "The session can read the production install.",
    });
  }

  const failing = new Set<string>([...CONTAINMENT_FORBIDDEN_NAMES, ...CONTAINMENT_DEPLOY_NAMES]);
  const expectedCredentials = names.filter((n) => EXPECTED_CREDENTIAL_NAMES.has(n));
  const unexpectedSensitive = names.filter(
    (n) =>
      SENSITIVE_NAME.test(n) &&
      !failing.has(n) &&
      !EXPECTED_CREDENTIAL_NAMES.has(n) &&
      !(/_URL$/i.test(n) && PLAIN_URL_NAMES.test(n)),
  );

  const notChecked: string[] = [
    // A token's rights live on the forge, not in the environment.
    "Whether the push token may merge a pull request: read on the forge, not here.",
  ];
  if (facts.sshKeysReadable === null) notChecked.push("Whether ssh keys are readable.");
  if (facts.productionPathReadable === null) {
    notChecked.push("Whether the production install is readable.");
  }

  return {
    pass: findings.length === 0,
    findings,
    names,
    unexpectedSensitive,
    expectedCredentials,
    notChecked,
  };
}

/** The record of a check, as text. Names with masked values; never a value. */
export function renderContainmentRecord(result: ContainmentResult, when: Date): string {
  const lines: string[] = [];
  lines.push(`Containment check, ${when.toISOString()}`);
  lines.push(`Result: ${result.pass ? "passed" : "FAILED"}`);
  if (result.findings.length > 0) {
    lines.push("", "Findings:");
    for (const f of result.findings) lines.push(`- [${f.code}] ${f.message}`);
  }
  lines.push("", "Not checked:");
  for (const n of result.notChecked) lines.push(`- ${n}`);
  lines.push("", "Credentials a session is meant to hold, present:");
  if (result.expectedCredentials.length === 0) lines.push("- none");
  for (const n of result.expectedCredentials) lines.push(`- ${n}=***`);
  lines.push("", "Other names that read as credentials:");
  if (result.unexpectedSensitive.length === 0) lines.push("- none");
  for (const n of result.unexpectedSensitive) lines.push(`- ${n}=***`);
  lines.push("", `Every name in the environment (${result.names.length}, values masked):`);
  for (const n of result.names) lines.push(`${n}=***`);
  return lines.join("\n") + "\n";
}
