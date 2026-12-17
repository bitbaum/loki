/**
 * Git authentication through the environment, never through argv or a URL.
 *
 * Until 2026-12-13 the box runner passed `-c http.https://github.com/.extraheader=
 * AUTHORIZATION: basic <base64 of x-access-token:TOKEN>` on git's command
 * line, and the hosted runner cloned `https://x-access-token:TOKEN@github.com/…`.
 * Either way the credential was in `ps`, and in Node's "Command failed: git …"
 * message when the command failed, and from there in the journal, the run's
 * failure text, the UI and an alert. A URL credential is also written into
 * .git/config by `git clone`.
 *
 * The same header now travels in GIT_CONFIG_COUNT / GIT_CONFIG_KEY_<n> /
 * GIT_CONFIG_VALUE_<n> (git >= 2.31): command-line-level config that git and
 * its helpers (git-remote-https) read exactly like `-c`, but that is not part
 * of the command, so no error message or process list can show it. Entries
 * the caller's environment already carries are kept; this one is appended.
 */

/** The `http.<origin>/.extraheader` key for a remote, or GitHub's by default. */
export function extraheaderKey(remoteUrl?: string | null): string {
  let origin = "https://github.com";
  if (remoteUrl) {
    try {
      const u = new URL(remoteUrl);
      if (u.protocol === "https:" || u.protocol === "http:") origin = `${u.protocol}//${u.host}`;
    } catch {
      // Not a URL (scp form, a path): keep GitHub's key.
    }
  }
  return `http.${origin}/.extraheader`;
}

/**
 * `base` (default: this process's environment) plus the auth header for
 * `token` as one more GIT_CONFIG entry. No token: `base` unchanged.
 */
export function gitAuthEnv(
  token: string | null | undefined,
  opts: { remoteUrl?: string | null; base?: NodeJS.ProcessEnv } = {},
): NodeJS.ProcessEnv {
  const base = opts.base ?? process.env;
  if (!token) return { ...base };
  const parsed = Number.parseInt(base.GIT_CONFIG_COUNT ?? "", 10);
  const i = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    ...base,
    GIT_CONFIG_COUNT: String(i + 1),
    [`GIT_CONFIG_KEY_${i}`]: extraheaderKey(opts.remoteUrl),
    [`GIT_CONFIG_VALUE_${i}`]: `AUTHORIZATION: basic ${basic}`,
  };
}

/** A remote URL with any userinfo removed (`https://tok@host/x` -> `https://host/x`). */
export function stripUrlCredentials(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]+@/i, "$1");
}
