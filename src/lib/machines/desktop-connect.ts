/**
 * Signing Loki Desktop in with one yes in the browser, where its person is
 * signed in already (RFC 8252, with its proof key):
 *
 * 1. Loki Desktop listens on this computer only (127.0.0.1), keeps a secret,
 *    and opens /add-computer with that secret's hash.
 * 2. The person says "Yes, it's mine". Loki makes a grant that works once,
 *    for two minutes, and the browser carries it back to 127.0.0.1.
 * 3. Loki Desktop trades the grant and its secret for its own token and a
 *    code that signs its window in.
 *
 * A link somebody else sends gets them nothing: the grant only ever goes to
 * the computer the browser is on, and without the secret it opens nothing.
 */
import { createHash, randomBytes } from "node:crypto";
import type { ConnectAsk } from "./desktop-return";
import { pairingName } from "./pairing";

export const DESKTOP_GRANT_MS = 2 * 60_000;
/** How long Loki Desktop waits for the yes. */
export const DESKTOP_WAIT_MS = 15 * 60_000;

export const ADD_COMPUTER_PATH = "/add-computer";
/** The AccountKit endpoint that signs the window in, under /api/auth. */
export const DESKTOP_WINDOW_PATH = "/loki/desktop-window";
/** The same, as the window opens it. */
export const DESKTOP_WINDOW_URL = "/api/auth/loki/desktop-window";

const secret = (prefix: string) => `${prefix}_${randomBytes(32).toString("hex")}`;
export const newDesktopGrant = () => secret("desk");
export const newDesktopVerifier = () => secret("own");
export const newWindowCode = () => secret("win");
export const newConnectState = () => randomBytes(16).toString("hex");
export const DESKTOP_GRANT_RE = /^desk_[0-9a-f]{64}$/;
export const DESKTOP_VERIFIER_RE = /^own_[0-9a-f]{64}$/;
export const WINDOW_CODE_RE = /^win_[0-9a-f]{64}$/;
export const CHALLENGE_RE = /^[0-9a-f]{64}$/;

export const challengeOf = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("hex");

/** The page Loki Desktop opens in the browser. */
export function connectPage(base: string, ask: ConnectAsk): string {
  const url = new URL(ADD_COMPUTER_PATH, base);
  for (const [key, value] of Object.entries(ask)) url.searchParams.set(key, String(value));
  return url.toString();
}

/** The same, read back; null when Loki Desktop cannot have written it. */
export function readConnectAsk(
  params: Record<string, string | string[] | undefined>,
): ConnectAsk | null {
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const port = /^\d{4,5}$/.test(one("port")) ? Number(one("port")) : 0;
  if (port < 1024 || port > 65535) return null;
  if (!/^[0-9a-f]{32}$/.test(one("state")) || !CHALLENGE_RE.test(one("challenge"))) return null;
  return {
    port,
    state: one("state"),
    challenge: one("challenge"),
    name: pairingName(one("name")),
    ...(one("hearsNo") === "true" ? { hearsNo: true as const } : {}),
    ...(/^[A-Za-z0-9._:-]{1,120}$/.test(one("replaceMachineId"))
      ? { replaceMachineId: one("replaceMachineId") }
      : {}),
  };
}
