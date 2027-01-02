/**
 * Runner side of the provider sign-in: spawn the CLI's own login as the
 * runner's user, read ONLY the user code and approval link off its output,
 * hand those back, and let the CLI finish on its own (the credential file it
 * writes is what flips the panel to signed in on the next heartbeat).
 *
 * Never forwarded: any other output, any token, any file. API-key env vars are
 * removed from the child so a key cannot stand in for the login. Gemini signs
 * in on its own screen, never through here.
 */
import os from "os";
import { execFile, spawn, type ChildProcess } from "child_process";
import {
  GEMINI_API_KEY_REFUSAL,
  GEMINI_SIGN_IN,
  loginPlan,
  parseLoginOutput,
} from "@/lib/agents/provider-auth";
import { PROVIDERS, findBin, readGeminiAuthMode } from "@/lib/agents/provider-inventory";

export const LOGIN_WAIT_FOR_LINK_MS = 30_000;
export const LOGIN_LIFETIME_MS = 15 * 60_000;

export type LoginStart =
  { ok: true; code: string | null; url: string } | { ok: false; error: string };

export type SpawnLike = (
  bin: string,
  args: string[],
  opts: { env: NodeJS.ProcessEnv },
) => Pick<ChildProcess, "stdout" | "stderr" | "kill" | "on">;

/** `npm i -g <pkg> --prefix ~/.local`: the runner user's own prefix, no PATH edit. */
function defaultInstall(argv: string[]): Promise<boolean> {
  const args = argv.slice(1).map((a) => (a === "~/.local" ? `${os.homedir()}/.local` : a));
  return new Promise((resolve) => {
    execFile(argv[0], args, { timeout: 240_000 }, (err) => resolve(!err));
  });
}

const live = new Map<string, Pick<ChildProcess, "kill">>();

export async function startProviderLogin(
  id: string,
  deps: {
    spawnFn?: SpawnLike;
    resolveBin?: (id: string) => string | null;
    /** Runs the plan's install step (user-local). Tests pass a fake. */
    installFn?: (argv: string[]) => Promise<boolean>;
    geminiAuthMode?: () => string | null;
    env?: NodeJS.ProcessEnv;
    waitMs?: number;
    lifetimeMs?: number;
  } = {},
): Promise<LoginStart> {
  // Gemini: the Google sign-in only, in its own screen. API-key mode is refused.
  if (id === "gemini") {
    const keyed = /api-?key/i.test((deps.geminiAuthMode ?? readGeminiAuthMode)() ?? "");
    return { ok: false, error: keyed ? GEMINI_API_KEY_REFUSAL : GEMINI_SIGN_IN };
  }
  const plan = loginPlan(id);
  if (!plan) return { ok: false, error: "This AI tool's sign-in is locked." };
  const spec = PROVIDERS.find((p) => p.id === id);
  const resolveBin = deps.resolveBin ?? (() => (spec ? findBin(spec.bins) : null));
  let bin = resolveBin(id);
  if (!bin && plan.install) {
    const install = deps.installFn ?? defaultInstall;
    if (!(await install(plan.install))) return { ok: false, error: "The install did not finish." };
    bin = resolveBin(id);
  }
  if (!bin) return { ok: false, error: "Not installed on this runner." };

  const env: NodeJS.ProcessEnv = {
    ...(deps.env ?? process.env),
    NO_BROWSER: "true",
    BROWSER: "echo",
    NO_OPEN_BROWSER: "1", // cursor-agent's own name for it
  };
  for (const k of plan.unsetEnv) delete env[k];

  live.get(id)?.kill();
  const spawnFn: SpawnLike =
    deps.spawnFn ?? ((b, a, o) => spawn(b, a, { env: o.env, stdio: ["ignore", "pipe", "pipe"] }));
  const child = spawnFn(bin, plan.argv.slice(1), { env });
  live.set(id, child);

  return new Promise<LoginStart>((resolve) => {
    let buf = "";
    let settled = false;
    let grace: ReturnType<typeof setTimeout> | null = null;
    const finish = (r: LoginStart) => {
      if (settled) return;
      settled = true;
      clearTimeout(wait);
      if (grace) clearTimeout(grace);
      // Output after this point is dropped, not kept.
      buf = "";
      resolve(r);
    };
    const wait = setTimeout(() => {
      finish({ ok: false, error: "The sign-in link did not appear in time." });
      child.kill();
    }, deps.waitMs ?? LOGIN_WAIT_FOR_LINK_MS);
    const life = setTimeout(() => child.kill(), deps.lifetimeMs ?? LOGIN_LIFETIME_MS);
    life.unref?.();
    const onData = (d: Buffer | string) => {
      if (settled) return;
      buf = (buf + d.toString()).slice(-8192);
      const { code, url } = parseLoginOutput(buf);
      if (!url) return;
      // Codex prints the link first and the code a line later: give it a beat.
      if (id === "codex" && !code) {
        grace ??= setTimeout(() => finish({ ok: true, code, url }), 1500);
        return;
      }
      finish({ ok: true, code, url });
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("exit", () => {
      clearTimeout(life);
      if (live.get(id) === child) live.delete(id);
      finish({ ok: false, error: "The sign-in ended before showing a link." });
    });
    child.on("error", () => finish({ ok: false, error: "The sign-in could not start." }));
  });
}
