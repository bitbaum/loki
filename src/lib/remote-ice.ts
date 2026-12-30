/**
 * ICE servers for live view. STUN is always offered. A TURN relay is included
 * only when the operator set one. With LOKI_TURN_SECRET, the user name and
 * password are minted for a short time and are not the long-lived secret.
 */
import { createHmac } from "node:crypto";
import { iceServersFromEnv } from "@/lib/remote-session";

const TURN_TTL_SEC = 10 * 60;

export function iceServersForSession(
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now(),
): { urls: string; username?: string; credential?: string }[] {
  const servers = iceServersFromEnv(env);
  const secret = env.LOKI_TURN_SECRET?.trim();
  const turn = env.LOKI_TURN_URL?.trim();
  if (!secret || !turn) return servers;
  const expiry = Math.floor(now / 1000) + TURN_TTL_SEC;
  const username = `${expiry}:loki`;
  const credential = createHmac("sha1", secret).update(username).digest("base64");
  return servers.map((server) =>
    server.urls === turn ? { urls: turn, username, credential } : server,
  );
}
