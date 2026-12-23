/**
 * The one redactor for secrets in free text: errors, logs, run failures,
 * alerts, chat lines. Every place that formats a child-process error or
 * stores text that may carry one runs it through `redactSecrets`.
 *
 * Why it exists: on 2026-12-10/13 a failing `git clone` on the cloud builder
 * put Node's "Command failed: git -c http.https://github.com/.extraheader=
 * AUTHORIZATION: basic <base64 of x-access-token:TOKEN> clone …" into the
 * runner journal, then into orchestration_runs.payload, pending_commands.result,
 * run_events.detail, the UI and an alert. The git calls no longer put the
 * credential on argv (src/lib/git-auth-env.ts); this is the net under that.
 *
 * What goes: Authorization / Proxy-Authorization header values (the scheme
 * label stays: "AUTHORIZATION: basic [REDACTED]"), a git extraheader's value,
 * base64 that decodes to "<user>:<secret>", URL userinfo, and token-shaped
 * strings (GitHub, GitLab, Anthropic, Loki connector keys, a Gitea 40-hex
 * after "token "), plus invite-link tokens (auth/invite-token-redact).
 *
 * Pure and dependency-free apart from that sibling, so the browser, the edge
 * and the runner can all load it. Idempotent, never throws, and leaves text
 * with no secret in it byte for byte the same.
 */
import { redactInviteTokens } from "@/lib/auth/invite-token-redact";

export const REDACTED = "[REDACTED]";

/**
 * Token prefixes with a fixed shape. Shared with activity-display so the
 * feed preview and the redactor cannot disagree about what a token looks like.
 */
export const SECRET_TOKEN_SOURCE =
  "(?:gh[opsur]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}|ck_[A-Za-z0-9_-]{8,})";

const TOKEN = new RegExp(`(?<![A-Za-z0-9])${SECRET_TOKEN_SOURCE}(?![A-Za-z0-9])`, "g");

/**
 * `Authorization: basic X`, `proxy-authorization=Bearer X`, `AUTHORIZATION: token X`,
 * and the same header as JSON (`"Authorization":"Bearer X"`), URL-encoded
 * (`Authorization%3A%20Basic%20X`) or with an escaped newline before the value.
 */
const AUTH_SCHEMES = "basic|bearer|token|digest|negotiate|ntlm|oauth|apikey|aws4-hmac-sha256";
const AUTH_NAME = `\\b((?:proxy-)?authorization["']?(?:\\s*[:=]|%3A)(?:\\s|%20)*["']?)`;
const AUTH_HEADER = new RegExp(
  `${AUTH_NAME}(${AUTH_SCHEMES})((?:\\s|\\\\[nrt]|%20|\\+)+)([^\\s"'\`\\\\,;)&]+)`,
  "gi",
);

/** The rest of a header value that was wrapped onto the next line (a log column, a pager). */
const AUTH_WRAPPED = new RegExp(
  `${AUTH_NAME}((?:${AUTH_SCHEMES})(?:\\s|%20|\\+)+\\[REDACTED\\]["']?)(\\r?\\n|\\\\n)([A-Za-z0-9+/]{4,}={0,2})(?=\\r?\\n|\\\\n|$|["'])`,
  "gi",
);

/** `Authorization: <credential>` with no scheme word: a token-shaped value goes. */
const AUTH_BARE = new RegExp(
  `${AUTH_NAME}(?!(?:${AUTH_SCHEMES})\\b|\\[REDACTED\\])([A-Za-z0-9._~+/=-]{16,})`,
  "gi",
);

/** Other credential headers git hosts and APIs take (GitLab's PRIVATE-TOKEN, API keys). */
const CRED_HEADER =
  /\b((?:private-token|job-token|deploy-token|x-api-key|x-auth-token|x-goog-api-key)["']?\s*[:=]\s*["']?)(?!\[REDACTED\])([^\s"'`\\,;)&]{8,})/gi;

/** An extraheader whose header is not an Authorization one: keep the name, drop the value. */
const EXTRAHEADER =
  /(\.extraheader\s*[=:]\s*["']?)(?!(?:proxy-)?authorization\b)([\w-]+:\s*)([^\s"'`\\]+)/gi;

/** `https://user:pass@host`: keep the user, drop the password. Any scheme. */
const URL_USER_PASS = /\b([a-z][a-z0-9+.-]*:\/\/)([^\s/@:"'`<>]+):([^\s/@"'`<>]+)@/gi;

/** `https://TOKEN@host`: a bare userinfo on http(s) is a credential. */
const URL_USER_ONLY = /\b(https?:\/\/)([^\s/@:"'`<>]+)@/gi;

/** A Gitea / Forgejo personal token: 40 hex after the word "token". */
const HEX_TOKEN = /\b(token\s+)([0-9a-f]{40})\b/gi;

/** Base64 runs long enough to hold "user:secret". */
const BASE64 = /(?<![A-Za-z0-9+/_-])([A-Za-z0-9+/]{12,}={0,2})(?![A-Za-z0-9+/=_-])/g;

function decodeBase64(s: string): string | null {
  try {
    if (s.replace(/=+$/, "").length % 4 === 1) return null;
    const bin =
      typeof atob === "function"
        ? atob(s)
        : // Older runtimes without a global atob.
          (
            globalThis as unknown as {
              Buffer?: { from(s: string, e: string): { toString(e: string): string } };
            }
          ).Buffer?.from(s, "base64").toString("latin1");
    return bin ?? null;
  } catch {
    return null;
  }
}

/** Does this base64 carry a credential pair ("x-access-token:…", "user:secret")? */
function isCredentialBase64(s: string): boolean {
  // "x-access-token:" plus any real token is well under this; an image is not.
  if (s.length > 512) return false;
  const text = decodeBase64(s);
  if (!text) return false;
  // Printable ASCII only: a SHA, a random id or a camelCase word decodes to bytes.
  if (!/^[\x21-\x7e]+$/.test(text)) return false;
  if (/^x-access-token:/i.test(text)) return true;
  const m = /^([^:]{1,64}):(.{6,})$/.exec(text);
  return Boolean(m);
}

function redactOnce(text: string): string {
  let out = text;
  out = out.replace(AUTH_HEADER, (_m, label: string, scheme: string, space: string) => {
    return `${label}${scheme}${space}${REDACTED}`;
  });
  out = out.replace(AUTH_WRAPPED, (_m, label: string, value: string, nl: string) => {
    return `${label}${value}${nl}${REDACTED}`;
  });
  out = out.replace(AUTH_BARE, (_m, label: string) => `${label}${REDACTED}`);
  out = out.replace(CRED_HEADER, (_m, label: string) => `${label}${REDACTED}`);
  out = out.replace(EXTRAHEADER, (_m, key: string, name: string) => `${key}${name}${REDACTED}`);
  out = out.replace(URL_USER_PASS, (_m, scheme: string, user: string) => {
    return `${scheme}${user}:${REDACTED}@`;
  });
  out = out.replace(URL_USER_ONLY, (_m, scheme: string) => `${scheme}${REDACTED}@`);
  out = out.replace(HEX_TOKEN, (_m, label: string) => `${label}${REDACTED}`);
  out = out.replace(TOKEN, REDACTED);
  out = out.replace(BASE64, (m: string) => (isCredentialBase64(m) ? REDACTED : m));
  out = redactInviteTokens(out);
  return out;
}

/**
 * The text with every secret it carries replaced by [REDACTED]. Not a string
 * (null, undefined, a number): returned as it came. Never throws; if the
 * redaction itself fails the whole text is withheld rather than passed on raw.
 */
export function redactSecrets(text: string): string;
export function redactSecrets<T>(text: T): T;
export function redactSecrets(text: unknown): unknown {
  if (typeof text !== "string" || text.length === 0) return text;
  try {
    return redactOnce(text);
  } catch {
    return REDACTED;
  }
}

/**
 * An error as one line of text, safe to log, store or show: the message plus
 * what the child process said on stderr (execFile errors carry it), redacted.
 */
export function redactedErrorText(e: unknown, fallback = "unknown error"): string {
  try {
    if (e instanceof Error) {
      const stderr = (e as { stderr?: unknown }).stderr;
      const said =
        typeof stderr === "string"
          ? stderr.trim()
          : stderr && typeof (stderr as Buffer).toString === "function"
            ? String(stderr).trim()
            : "";
      const msg = e.message || fallback;
      return redactSecrets(said && !msg.includes(said) ? `${msg}\n${said}` : msg);
    }
    if (typeof e === "string") return redactSecrets(e || fallback);
    return redactSecrets(e === undefined || e === null ? fallback : String(e));
  } catch {
    return REDACTED;
  }
}

/**
 * Every string inside a JSON-shaped value (row, payload, detail, meta),
 * redacted. Objects and arrays are copied, never mutated; Dates, Buffers and
 * other class instances pass through untouched. Depth-capped so a cycle
 * cannot hang a write.
 */
/**
 * Keys whose values are machine bytes or a sealed key handed to a runner on
 * purpose, never text a person or a process wrote: an attachment's bytes, the
 * open_shell key (pending_commands.payload.fk). Left exactly as they are.
 */
const OPAQUE_KEYS = new Set(["dataBase64", "fk"]);

export function redactSecretsDeep<T>(value: T, depth = 0): T {
  try {
    if (typeof value === "string") return redactSecrets(value as string) as unknown as T;
    if (value === null || typeof value !== "object" || depth > 12) return value;
    if (Array.isArray(value)) {
      let changed = false;
      const out = value.map((v) => {
        const r = redactSecretsDeep(v, depth + 1);
        if (r !== v) changed = true;
        return r;
      });
      return (changed ? out : value) as unknown as T;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const r = OPAQUE_KEYS.has(k) ? v : redactSecretsDeep(v, depth + 1);
      if (r !== v) changed = true;
      out[k] = r;
    }
    return (changed ? out : value) as unknown as T;
  } catch {
    return value;
  }
}

/**
 * A row about to be written, with the named fields redacted (strings and
 * JSON values alike). The DB-write guard for every table that stores free
 * text a runner or agent produced; fields absent from the row stay absent.
 */
export function redactFields<T extends Record<string, unknown>>(
  row: T,
  fields: readonly string[],
): T {
  let out: Record<string, unknown> | null = null;
  for (const f of fields) {
    if (!(f in row)) continue;
    const v = row[f];
    const r = redactSecretsDeep(v);
    if (r !== v) {
      out ??= { ...row };
      out[f] = r;
    }
  }
  return (out ?? row) as T;
}

/**
 * The DB-write guard: for every table that stores text a runner, an agent or
 * a model produced, the columns (by their Drizzle names) redacted before a
 * write. The write helpers in src/db/queries call `guardSinkRow`; the
 * per-sink tests (scripts/test/secret-redact-sinks.ts) pin each one.
 */
export const SECRET_SINK_FIELDS = {
  orchestration_runs: ["payload", "summary"],
  run_events: ["detail"],
  pending_commands: ["payload", "result"],
  alerts: ["title", "description", "metadata"],
  conversation_messages: ["content", "meta"],
  prompt_history: ["customPrompt", "resolvedPrompt"],
  work_commits: ["subject"],
  run_escalations: ["lastError"],
  user_projects: ["devLog"],
  orchestration_events: ["detail"],
  knowledge_embeddings: ["chunk", "sourceId", "metadata"],
} as const;

export type SecretSink = keyof typeof SECRET_SINK_FIELDS;

/** `row` with the sink's text columns redacted (see SECRET_SINK_FIELDS). */
export function guardSinkRow<T extends object>(sink: SecretSink, row: T): T {
  return redactFields(
    row as unknown as Record<string, unknown>,
    SECRET_SINK_FIELDS[sink] as readonly string[],
  ) as unknown as T;
}

/** Does this text still carry something the redactor would take out? */
export function containsSecret(text: string): boolean {
  return typeof text === "string" && redactSecrets(text) !== text;
}
