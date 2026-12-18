/**
 * The one secret redactor (src/lib/secret-redact.ts), the git auth that keeps
 * credentials off argv and out of URLs (src/lib/git-auth-env.ts), and the
 * runner's redacted console (src/lib/console-redact.ts).
 *
 * On 2026-12-10/13 Node's "Command failed: git -c http.https://github.com/.
 * extraheader=AUTHORIZATION: basic <b64> clone …" carried the git credential
 * into the journal, a run's failure text, the UI and an alert.
 * Every token here is an obvious fake.
 * Run: npx tsx scripts/test/secret-redact.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REDACTED,
  containsSecret,
  redactSecrets,
  redactSecretsDeep,
  redactedErrorText,
} from "../../src/lib/secret-redact";
import { extraheaderKey, gitAuthEnv, stripUrlCredentials } from "../../src/lib/git-auth-env";
import { installConsoleRedaction, redactConsoleArgs } from "../../src/lib/console-redact";
import { sanitizeActivityPreview } from "../../src/lib/activity-display";
import { commandFailure } from "../../src/lib/salvage-plan";
import {
  isTokenRefusal,
  saysTokenRefused,
  PUSH_TOKEN_REFUSED,
} from "../../src/lib/git-token-refused";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const FAKE = "gho_FAKE0000000000000000000000000000";
const b64 = (s: string) => Buffer.from(s).toString("base64");

console.log("secret-redact");

check("the exact Node message shape from the incident", () => {
  const msg =
    "Command failed: git -c http.https://github.com/.extraheader=AUTHORIZATION: basic eC1hY2Nlc3MtdG9rZW46Z2hvX0ZBS0U= clone --depth 50 https://github.com/x/y /tmp/z";
  const out = redactSecrets(msg);
  assert.equal(
    out,
    "Command failed: git -c http.https://github.com/.extraheader=AUTHORIZATION: basic [REDACTED] clone --depth 50 https://github.com/x/y /tmp/z",
  );
  assert.ok(!out.includes("eC1hY2Nlc3MtdG9rZW46Z2hvX0ZBS0U="));
});

check("git's own stderr is left as it is", () => {
  assert.equal(redactSecrets("fatal: Authentication failed"), "fatal: Authentication failed");
  const both = `Command failed: git clone x\nfatal: Authentication failed for 'https://github.com/x/y/'`;
  assert.equal(redactSecrets(both), both);
});

check("Authorization / Proxy-Authorization: basic, bearer, token, any case", () => {
  assert.equal(
    redactSecrets("Authorization: Bearer abc.def.ghi"),
    "Authorization: Bearer [REDACTED]",
  );
  assert.equal(
    redactSecrets("authorization: token 1234567890abcdef"),
    "authorization: token [REDACTED]",
  );
  assert.equal(
    redactSecrets("Proxy-Authorization: Basic dXNlcjpwYXNzd29yZA=="),
    "Proxy-Authorization: Basic [REDACTED]",
  );
  assert.equal(redactSecrets("AUTHORIZATION=bearer xyz"), "AUTHORIZATION=bearer [REDACTED]");
});

check("an extraheader value, in -c form and in GIT_CONFIG form", () => {
  const v = `AUTHORIZATION: basic ${b64(`x-access-token:${FAKE}`)}`;
  for (const s of [
    `-c http.https://github.com/.extraheader=${v}`,
    `GIT_CONFIG_KEY_0=http.https://github.com/.extraheader GIT_CONFIG_VALUE_0=${v}`,
    `http.extraheader=${v}`,
  ]) {
    const out = redactSecrets(s);
    assert.ok(!out.includes(FAKE) && !out.includes(b64(`x-access-token:${FAKE}`)), out);
    assert.ok(out.includes("AUTHORIZATION: basic [REDACTED]"), out);
  }
  assert.equal(
    redactSecrets("http.https://example.com/.extraheader=X-Api-Key: abcdef123456"),
    "http.https://example.com/.extraheader=X-Api-Key: [REDACTED]",
  );
});

check("bare base64 of x-access-token:… and of user:secret", () => {
  const a = b64(`x-access-token:${FAKE}`);
  assert.equal(redactSecrets(`header ${a} end`), `header ${REDACTED} end`);
  const c = b64("someone:hunter2hunter2");
  assert.equal(redactSecrets(`creds=${c}`), `creds=${REDACTED}`);
});

check("URL userinfo: user:pass@ and token@", () => {
  assert.equal(
    redactSecrets(`fatal: unable to access 'https://x-access-token:${FAKE}@github.com/x/y.git/'`),
    "fatal: unable to access 'https://x-access-token:[REDACTED]@github.com/x/y.git/'",
  );
  assert.equal(
    redactSecrets(`https://${FAKE}@github.com/x/y.git`),
    "https://[REDACTED]@github.com/x/y.git",
  );
  assert.equal(
    redactSecrets("https://abc123secret@gitea.local/x"),
    "https://[REDACTED]@gitea.local/x",
  );
});

check("token shapes: gho_ ghp_ ghs_ ghu_ ghr_ github_pat_ ck_ sk-ant- glpat-", () => {
  for (const t of [
    "gho_FAKE0000000000000000",
    "ghp_FAKE0000000000000000",
    "ghs_FAKE0000000000000000",
    "ghu_FAKE0000000000000000",
    "ghr_FAKE0000000000000000",
    "github_pat_FAKE0000_0000000000",
    "ck_FAKE0000000000000000",
    "sk-ant-FAKE-0000000000000000",
    "glpat-FAKE0000000000000000",
  ]) {
    assert.equal(redactSecrets(`token is ${t}.`), `token is ${REDACTED}.`, t);
  }
});

check("a Gitea 40-hex after 'token '", () => {
  const hex = "0123456789abcdef0123456789abcdef01234567";
  assert.equal(redactSecrets(`using token ${hex}`), `using token ${REDACTED}`);
  // A bare commit sha is not a token.
  assert.equal(redactSecrets(`commit ${hex}`), `commit ${hex}`);
});

check("idempotent", () => {
  const samples = [
    `git -c http.https://github.com/.extraheader=AUTHORIZATION: basic ${b64(`x-access-token:${FAKE}`)} clone`,
    `https://x-access-token:${FAKE}@github.com/x`,
    `https://${FAKE}@github.com/x`,
    `Authorization: Bearer ${FAKE}`,
    `using token 0123456789abcdef0123456789abcdef01234567`,
  ];
  for (const s of samples) {
    const once = redactSecrets(s);
    assert.equal(redactSecrets(once), once, s);
    assert.ok(!containsSecret(once), once);
  }
});

check("plain text, paths, shas, URLs, emails and JSON stay byte for byte", () => {
  for (const s of [
    "hello world",
    "fatal: repository 'https://github.com/x/y.git/' not found",
    "/home/ubuntu/dev/loki/src/lib/agent-execution/box-workspace.ts",
    "commit 31d326c7 [R] The redesign, a tested snapshot released to main",
    "ssh git@github.com:bitbaum/loki.git",
    "mail ops@example.com about it",
    '{"ok":false,"error":"no checkout of \\"nerd\\" on this builder"}',
    "AuthenticationRequiredHandlerForTheRunnerQueue",
    "the token was refused",
    "stack_trace_handler",
    "",
  ]) {
    assert.equal(redactSecrets(s), s, s);
  }
});

check("never throws; non-strings come back as they went in", () => {
  assert.equal(redactSecrets(null as unknown as string), null);
  assert.equal(redactSecrets(undefined as unknown as string), undefined);
  assert.equal(redactSecrets(42 as unknown as string), 42);
  assert.doesNotThrow(() => redactSecrets("x".repeat(200_000) + FAKE));
});

check("deep: every string in a payload, nothing else, opaque keys untouched", () => {
  const when = new Date();
  const fk = b64("k:abcdefgh-not-a-credential-but-sealed");
  const v = {
    error: `clone failed: https://x-access-token:${FAKE}@github.com/x`,
    nested: [{ said: `Authorization: Bearer ${FAKE}` }, 3, true],
    when,
    fk,
    attachments: [{ dataBase64: b64("a:bbbbbbbb") }],
  };
  const out = redactSecretsDeep(v);
  assert.ok(!JSON.stringify(out).includes(FAKE));
  assert.equal(out.when, when);
  assert.equal(out.fk, fk);
  assert.equal(out.attachments[0].dataBase64, v.attachments[0].dataBase64);
  const clean = { a: "hello", b: [1, 2] };
  assert.equal(redactSecretsDeep(clean), clean, "unchanged values keep their identity");
});

check("redactedErrorText: message plus stderr, redacted", () => {
  const e = Object.assign(
    new Error(`Command failed: git clone https://x-access-token:${FAKE}@github.com/x/y.git /tmp/z`),
    { stderr: "fatal: Authentication failed" },
  );
  const out = redactedErrorText(e);
  assert.ok(!out.includes(FAKE), out);
  assert.ok(out.includes("fatal: Authentication failed"), out);
  assert.equal(redactedErrorText("plain"), "plain");
  assert.equal(redactedErrorText(undefined, "fallback"), "fallback");
});

check("activity previews share the redactor", () => {
  const out = sanitizeActivityPreview(`pushed with https://x-access-token:${FAKE}@github.com/x`);
  assert.ok(!out.includes(FAKE), out);
});

console.log("git-auth-env");

check("the credential is in git's environment, not its argv or URL", () => {
  const env = gitAuthEnv(FAKE, { base: {} });
  assert.equal(env.GIT_CONFIG_COUNT, "1");
  assert.equal(env.GIT_CONFIG_KEY_0, "http.https://github.com/.extraheader");
  assert.equal(env.GIT_CONFIG_VALUE_0, `AUTHORIZATION: basic ${b64(`x-access-token:${FAKE}`)}`);
});

check("entries the environment already has are kept; this one is appended", () => {
  const env = gitAuthEnv(FAKE, {
    base: { GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "a.b", GIT_CONFIG_VALUE_0: "1", PATH: "/bin" },
  });
  assert.equal(env.GIT_CONFIG_COUNT, "3");
  assert.equal(env.GIT_CONFIG_KEY_0, "a.b");
  assert.equal(env.GIT_CONFIG_KEY_2, "http.https://github.com/.extraheader");
  assert.equal(env.PATH, "/bin");
});

check("no token: the environment unchanged; another host keys its own origin", () => {
  assert.deepEqual(gitAuthEnv(null, { base: { PATH: "/bin" } }), { PATH: "/bin" });
  assert.equal(
    extraheaderKey("https://gitea.example.com/o/r.git"),
    "http.https://gitea.example.com/.extraheader",
  );
  assert.equal(extraheaderKey("git@github.com:o/r.git"), "http.https://github.com/.extraheader");
  assert.equal(stripUrlCredentials(`https://x:${FAKE}@github.com/o/r`), "https://github.com/o/r");
});

check("no source file builds a git argv or URL with a credential", () => {
  const files = [
    "src/lib/agent-execution/box-workspace.ts",
    "src/lib/hosted-runner/run-hermes.ts",
    "src/lib/hosted-runner/analyze.ts",
  ];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /x-access-token:\$\{/, `${f} puts a token in a URL`);
    assert.doesNotMatch(src, /"-c",\s*`http/, `${f} puts an extraheader on argv`);
    assert.doesNotMatch(src, /\$\{token\}@/, `${f} puts a token in a URL`);
  }
  // The hosted runner clones and pushes with the env, and the URL as given.
  const hermes = readFileSync("src/lib/hosted-runner/run-hermes.ts", "utf8");
  assert.match(hermes, /"clone", "--depth", "1", "--no-tags", gitUrl, dir\]/);
  assert.match(
    hermes,
    /HEAD:refs\/heads\/\$\{branch\}`\], \{\s*timeout: EXEC_TIMEOUT_LONG_MS,\s*env: gitEnv/,
  );
  const analyze = readFileSync("src/lib/hosted-runner/analyze.ts", "utf8");
  assert.match(analyze, /"clone", "--depth", "1", "--no-tags", gitUrl, dir\]/);
  assert.match(analyze, /env: gitAuthEnv\(/);
});

console.log("console-redact");

check("one console call, formatted as console would, redacted", () => {
  assert.equal(redactConsoleArgs(["[x] %s done", "it"]), "[x] it done");
  const out = redactConsoleArgs(["[box-prepare] failed:", new Error(`https://${FAKE}@github.com`)]);
  assert.ok(!out.includes(FAKE), out);
});

check("installConsoleRedaction wraps every method once", () => {
  const lines: string[] = [];
  const fake = {
    log: (...a: unknown[]) => lines.push(a.join(" ")),
    info: (...a: unknown[]) => lines.push(a.join(" ")),
    warn: (...a: unknown[]) => lines.push(a.join(" ")),
    error: (...a: unknown[]) => lines.push(a.join(" ")),
    debug: (...a: unknown[]) => lines.push(a.join(" ")),
  } as unknown as Console;
  installConsoleRedaction(fake);
  installConsoleRedaction(fake);
  fake.warn(`[box-prepare] git sync failed: AUTHORIZATION: basic ${b64(`x-access-token:${FAKE}`)}`);
  fake.log("plain line", 3);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "[box-prepare] git sync failed: AUTHORIZATION: basic [REDACTED]");
  assert.equal(lines[1], "plain line 3");
});

console.log("token refused");

check("a refused token is named, not left as git's raw words", () => {
  assert.ok(
    isTokenRefusal("remote: Invalid username or token. Password authentication is not supported"),
  );
  assert.ok(!isTokenRefusal("remote: Permission to x/y.git denied to bot.\nerror: 403"));
  const e = Object.assign(new Error("Command failed: git push"), {
    stderr: `remote: Invalid username or token.\nfatal: Authentication failed for 'https://github.com/x/y.git/'`,
  });
  const out = commandFailure(e, "pushing loki/run-1");
  assert.ok(out.startsWith(PUSH_TOKEN_REFUSED), out);
  assert.ok(saysTokenRefused(out));
});

check("salvage failure text is redacted", () => {
  const e = Object.assign(new Error("Command failed"), {
    stderr: `error: could not push, header AUTHORIZATION: basic ${b64(`x-access-token:${FAKE}`)}`,
  });
  const out = commandFailure(e);
  assert.ok(!out.includes(FAKE) && !out.includes(b64(`x-access-token:${FAKE}`)), out);
});

// Dev Nerd's report (2026-12): a Loki error shown to a user carried a base64
// GitHub token header. The shapes below are the ones the first version of the
// redactor let through.
const OPAQUE = "opaqueSecretValue0123456789abcdef";
const PAIR = b64(`x-access-token:${OPAQUE}`);

check("the header as JSON, quoted name and value", () => {
  for (const [raw, want] of [
    [`{"Authorization":"Bearer ${OPAQUE}"}`, `{"Authorization":"Bearer [REDACTED]"}`],
    [`{"authorization": "Basic ${PAIR}"}`, `{"authorization": "Basic [REDACTED]"}`],
    [`'Authorization': 'token ${OPAQUE}'`, `'Authorization': 'token [REDACTED]'`],
  ]) {
    assert.equal(redactSecrets(raw), want);
  }
});

check("Authorization with no scheme word, and other schemes", () => {
  assert.equal(redactSecrets(`authorization: ${OPAQUE}`), "authorization: [REDACTED]");
  assert.equal(
    redactSecrets(`Authorization: Negotiate ${OPAQUE}`),
    "Authorization: Negotiate [REDACTED]",
  );
  assert.equal(
    redactSecrets(`Authorization: Digest ${OPAQUE}`),
    "Authorization: Digest [REDACTED]",
  );
});

check("URL-encoded and escaped-newline headers", () => {
  assert.equal(
    redactSecrets(`Authorization%3A%20Basic%20${PAIR}`),
    "Authorization%3A%20Basic%20[REDACTED]",
  );
  assert.equal(redactSecrets(`authorization=basic%20${PAIR}`), "authorization=basic%20[REDACTED]");
  assert.equal(
    redactSecrets(`"AUTHORIZATION: basic\\n${PAIR}"`),
    `"AUTHORIZATION: basic\\n[REDACTED]"`,
  );
});

check("a header value wrapped onto the next line loses both halves", () => {
  const out = redactSecrets(`Authorization: Basic ${PAIR.slice(0, 20)}\n${PAIR.slice(20)}\nnext`);
  assert.equal(out, "Authorization: Basic [REDACTED]\n[REDACTED]\nnext");
});

check("GitLab and API-key headers", () => {
  assert.equal(redactSecrets(`PRIVATE-TOKEN: ${OPAQUE}`), "PRIVATE-TOKEN: [REDACTED]");
  assert.equal(redactSecrets(`-H 'X-Api-Key: ${OPAQUE}'`), "-H 'X-Api-Key: [REDACTED]'");
  assert.equal(
    redactSecrets(`.extraheader=PRIVATE-TOKEN: ${OPAQUE}`),
    ".extraheader=PRIVATE-TOKEN: [REDACTED]",
  );
});

check("every new shape is idempotent and leaves prose alone", () => {
  for (const raw of [
    `{"Authorization":"Bearer ${OPAQUE}"}`,
    `authorization: ${OPAQUE}`,
    `Authorization%3A%20Basic%20${PAIR}`,
    `PRIVATE-TOKEN: ${OPAQUE}`,
  ]) {
    const once = redactSecrets(raw);
    assert.equal(redactSecrets(once), once);
    assert.ok(!once.includes(OPAQUE) && !once.includes(PAIR), once);
  }
  for (const prose of [
    "fatal: Authorization failed",
    "authorization: denied",
    "missing x-api-key",
    "remote: Repository not found.",
  ]) {
    assert.equal(redactSecrets(prose), prose);
  }
});

console.log(`\n${n} checks passed`);
