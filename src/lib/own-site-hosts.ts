/**
 * The names our own reverse proxy serves as public https sites, read from the
 * box's Caddy config: /etc/caddy/Caddyfile and every file it imports
 * (/etc/caddy/apps.d/*.caddy). This is the one place the public-fetch guard
 * learns which names that resolve to the box are ours to fetch
 * (lib/public-fetch.ts, judgePublicAnswers): a product that moves off
 * orangecat.ch to its own domain (heidi → fragheidi.ch, 2026-12-13) is served
 * by the same Caddy, so the guard must not refuse it.
 *
 * Read, never typed: there is no list of domains and no suffix rule here. A
 * vhost added to the config is allowed within CACHE_MS; one removed stops
 * being allowed the same way. A wildcard address (`*.hirnli.orangecat.ch`)
 * matches exactly one label in its place, as Caddy and a TLS certificate do.
 *
 * Only addresses that serve https on 443 by name count: an `http://` address,
 * any other port, an IP, a catch-all (`https://`, `:443`, `*`) and anything
 * built from a placeholder (`{$HOST}`) are left out.
 *
 * Fail closed: when the config cannot be read or parsed, the set is empty, so
 * the guard allows nothing extra, and one line is logged.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, basename } from "node:path";

export const DEFAULT_CADDYFILE = "/etc/caddy/Caddyfile";
/** How long a read of the config is trusted before it is read again. */
export const CACHE_MS = 60_000;
const MAX_FILES = 500;

const HOST_LABEL = "[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?";
const HOSTNAME = new RegExp(`^(${HOST_LABEL}\\.)+${HOST_LABEL}$`);
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;

/** One parsed file: the https site names it declares and the files it imports at top level. */
export interface CaddyFileParse {
  hosts: string[];
  imports: string[];
}

/** Split one line into Caddyfile tokens: whitespace-separated, quotes kept whole. */
function tokens(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i]!)) i++;
    if (i >= line.length) break;
    if (line[i] === "#") break; // a comment starts a token
    let tok = "";
    if (line[i] === '"' || line[i] === "`") {
      const q = line[i]!;
      i++;
      while (i < line.length && line[i] !== q) {
        if (q === '"' && line[i] === "\\" && i + 1 < line.length) i++;
        tok += line[i++];
      }
      i++;
      out.push(`"${tok}"`); // quoted: never a brace, never an address
      continue;
    }
    while (i < line.length && !/\s/.test(line[i]!)) tok += line[i++];
    out.push(tok);
  }
  return out;
}

/**
 * One Caddy site address → the hostname it serves over https on 443, or null.
 * `fragheidi.ch`, `https://fragheidi.ch`, `fragheidi.ch:443`,
 * `*.hirnli.orangecat.ch` count; `http://x`, `x:8443`, `:443`, `https://`,
 * `167.233.22.31`, `{$X}` do not.
 */
export function httpsHostOf(address: string): string | null {
  let a = address.trim().toLowerCase();
  if (!a || a.includes("{") || a.includes("$") || a.startsWith('"')) return null;
  let scheme: string | null = null;
  const m = /^([a-z][a-z0-9+.-]*):\/\//.exec(a);
  if (m) {
    scheme = m[1]!;
    a = a.slice(m[0].length);
  }
  if (scheme !== null && scheme !== "https") return null;
  const slash = a.indexOf("/");
  if (slash >= 0) a = a.slice(0, slash);
  if (a.startsWith("[")) return null; // IPv6 literal
  let host = a;
  const colon = a.lastIndexOf(":");
  if (colon >= 0) {
    host = a.slice(0, colon);
    const port = a.slice(colon + 1);
    if (port !== "443") return null;
  }
  host = host.replace(/\.$/, "");
  if (!host || host === "*" || IPV4.test(host) || host.includes(":")) return null;
  if (host === "localhost" || host.endsWith(".localhost")) return null;
  const rest = host.startsWith("*.") ? host.slice(2) : host;
  if (rest.includes("*") || !HOSTNAME.test(rest)) return null;
  return host;
}

/**
 * The site addresses and top-level imports of one Caddyfile's text. Pure.
 * Throws on unbalanced braces: a config that cannot be parsed allows nothing.
 */
export function parseCaddyfile(text: string): CaddyFileParse {
  const hosts: string[] = [];
  const imports: string[] = [];
  const snippets = new Set<string>();
  let depth = 0;
  let pending: string[] = [];
  let heredoc: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    if (heredoc !== null) {
      if (raw.trim() === heredoc) heredoc = null;
      continue;
    }
    const toks = tokens(raw);
    const doc = toks.find((t) => /^<<[A-Za-z0-9_]+$/.test(t));
    if (doc) heredoc = doc.slice(2);
    if (toks.length === 0) continue;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i]!;
      if (t === "{") {
        if (depth === 0) {
          const keys = [...pending, ...toks.slice(0, i)]
            .flatMap((k) => k.split(","))
            .filter(Boolean);
          pending = [];
          const first = keys[0];
          if (first && /^&?\(.+\)$/.test(first)) {
            snippets.add(first.replace(/^&?\(|\)$/g, ""));
          } else {
            for (const k of keys) {
              const h = httpsHostOf(k);
              if (h) hosts.push(h);
            }
          }
        }
        depth++;
      } else if (t === "}") {
        depth--;
        if (depth < 0) throw new Error("a closing brace without an opening one");
      }
    }
    if (depth !== 0 || toks.includes("{") || toks.includes("}")) continue;
    // Top level, outside any block.
    if (toks[0] === "import" && toks[1] && !pending.length) {
      const target = toks[1].replace(/^"|"$/g, "");
      if (!snippets.has(target)) imports.push(target);
      continue;
    }
    // An address list may run over several lines, each but the last ending in a comma.
    if (toks[toks.length - 1]!.endsWith(",")) pending.push(...toks);
    else pending = [];
  }
  if (depth !== 0) throw new Error("a block that is never closed");
  return { hosts, imports };
}

export interface CaddyReadDeps {
  readFile: (path: string) => string;
  listDir: (path: string) => string[];
}

const fsDeps: CaddyReadDeps = {
  readFile: (p) => readFileSync(p, "utf8"),
  listDir: (p) => readdirSync(p),
};

function globToRegExp(pattern: string): RegExp {
  const body = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`^${body}$`);
}

/** The files one import line names: a path, or a glob in its last segment. */
function expandImport(target: string, from: string, deps: CaddyReadDeps): string[] {
  const full = isAbsolute(target) ? target : join(dirname(from), target);
  const dir = dirname(full);
  const base = basename(full);
  if (dir.includes("*") || dir.includes("?")) throw new Error(`unsupported import ${target}`);
  if (!base.includes("*") && !base.includes("?")) return [full];
  const re = globToRegExp(base);
  return deps
    .listDir(dir)
    .filter((name) => re.test(name) && !name.startsWith("."))
    .sort()
    .map((name) => join(dir, name));
}

/**
 * Every https site name in the config rooted at `root`, following imports.
 * Throws when any file cannot be read or parsed.
 */
export function readServedHosts(root: string, deps: CaddyReadDeps = fsDeps): string[] {
  const seen = new Set<string>();
  const hosts = new Set<string>();
  const queue = [root];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (seen.size > MAX_FILES) throw new Error("too many imported files");
    let parsed: CaddyFileParse;
    try {
      parsed = parseCaddyfile(deps.readFile(file));
    } catch (error) {
      throw new Error(`${file}: ${(error as Error).message}`);
    }
    for (const h of parsed.hosts) hosts.add(h);
    for (const imp of parsed.imports) queue.push(...expandImport(imp, file, deps));
  }
  return [...hosts];
}

/** Does `host` match one served name (a wildcard covers exactly one label)? */
export function matchesServedHost(host: string, served: Iterable<string>): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h || !HOSTNAME.test(h)) return false;
  const dot = h.indexOf(".");
  const parentWildcard = dot > 0 ? `*.${h.slice(dot + 1)}` : null;
  for (const s of served) {
    if (s === h || (parentWildcard !== null && s === parentWildcard)) return true;
  }
  return false;
}

// ── The live set, cached ─────────────────────────────────────────────────────

let cache: { root: string; at: number; hosts: ReadonlySet<string> } | null = null;
let lastFailure: string | null = null;

function caddyfilePath(): string {
  return process.env.LOKI_CADDYFILE?.trim() || DEFAULT_CADDYFILE;
}

/** The served https names right now (empty when the config cannot be read). */
export function servedHttpsHosts(now: number = Date.now()): ReadonlySet<string> {
  const root = caddyfilePath();
  if (cache && cache.root === root && now - cache.at < CACHE_MS) return cache.hosts;
  let hosts: ReadonlySet<string>;
  try {
    hosts = new Set(readServedHosts(root));
    lastFailure = null;
  } catch (error) {
    hosts = new Set();
    const why = (error as Error).message;
    if (why !== lastFailure) {
      lastFailure = why;
      console.warn(
        `[own-site-hosts] Caddy config unreadable, no co-hosted site is allowed: ${why}`,
      );
    }
  }
  cache = { root, at: now, hosts };
  return hosts;
}

/** Is `host` a name our reverse proxy serves as a public https site? */
export function isServedHttpsHost(host: string): boolean {
  return matchesServedHost(host, servedHttpsHosts());
}

/** Tests: forget the cached read. */
export function resetServedHostsCache(): void {
  cache = null;
  lastFailure = null;
}
