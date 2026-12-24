/**
 * The door a welcome build's agent goes through to a free model.
 *
 * The rule (owner, 23 Dec 2026): a person who does not pay costs CHF 0. A
 * builder is a machine the person's agent controls, so whatever key it holds
 * can be read out and used for anything. It therefore holds no vendor key at
 * all: it holds a pass that is good at this one address, and what this address
 * sends on is written here, not by the builder. The model is a free one, and
 * nothing that can cost money (another model, a paid tool, a plugin) is
 * passed along, because only the fields named below are.
 */
import { createHmac, timingSafeEqual } from "crypto";

const PASS_PREFIX = "loki-free";

function sign(userId: string): string | null {
  const key = process.env.AUTH_SECRET?.trim();
  if (!key) return null;
  return createHmac("sha256", key).update(`free-build:${userId}`).digest("base64url");
}

/** The pass one account's builder holds. Useless without a welcome build under way. */
export function freeBuildPass(userId: string): string | null {
  const sig = sign(userId);
  return sig ? `${PASS_PREFIX}.${userId}.${sig}` : null;
}

/** Whose pass this is; null for anything that is not one. */
export function passHolder(token: string | null | undefined): string | null {
  const [prefix, userId, sig, ...rest] = (token ?? "").split(".");
  if (prefix !== PASS_PREFIX || !userId || !sig || rest.length) return null;
  const expected = sign(userId);
  if (!expected) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? userId : null;
}

/** What a request may carry. Everything else is dropped, known or not. */
const PASSED_ON = [
  "messages",
  "system",
  "max_tokens",
  "stop_sequences",
  "stream",
  "temperature",
  "tool_choice",
  "top_k",
  "top_p",
] as const;

/** A tool the agent runs itself. A vendor-run one (web search) has another type and a price. */
const isOwnTool = (tool: unknown): boolean => {
  const type = (tool as { type?: unknown } | null)?.type;
  return !!tool && (type === undefined || type === null || type === "custom");
};

/** The request as it goes to the vendor, or null when it is not one. */
export function freeRequest(body: unknown, model: string): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const asked = body as Record<string, unknown>;
  if (!Array.isArray(asked.messages)) return null;
  const out: Record<string, unknown> = { model };
  for (const field of PASSED_ON) if (asked[field] !== undefined) out[field] = asked[field];
  if (Array.isArray(asked.tools)) out.tools = asked.tools.filter(isOwnTool);
  return out;
}
