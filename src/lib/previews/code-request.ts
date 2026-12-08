/**
 * Getting a private site's code to the person who needs it, both ways round.
 *
 * Owner → friend: a share link that opens the site without typing anything.
 * The code rides in the URL fragment (`#code=…`), which browsers never send to
 * a server, so it stays out of every access log; the gate's script reads it,
 * posts it like a typed code and takes it out of the address bar.
 *
 * Friend → owner: "Ask for the code" on the gate. The owner is told on their
 * phone (push, Telegram, the bell) with one button, Send the code, that opens
 * a signed link. The token names one project and one email address, so the
 * tap can only send this site's code to the address that asked, and nothing
 * else. The page it opens still needs the owner signed in.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const CODE_REQUEST_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const CODE_REQUEST_FIELD_MAX = 200;

export type CodeRequestClaim = { projectId: string; email: string };

/** What the gate's "Ask for the code" form sends. */
export const CodeRequestBody = z.object({
  email: z.string().trim().toLowerCase().email().max(CODE_REQUEST_FIELD_MAX),
  name: z.string().trim().max(80).optional(),
});
export type CodeRequest = z.infer<typeof CodeRequestBody>;

function secret(): string {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is required for site code requests");
  return value;
}

function signature(payload: string): string {
  return createHmac("sha256", secret()).update(`site-code-request:${payload}`).digest("base64url");
}

export function createCodeRequestToken(
  claim: CodeRequestClaim,
  now = Date.now(),
  ttlMs = CODE_REQUEST_TTL_MS,
): string {
  const email = Buffer.from(claim.email, "utf8").toString("base64url");
  const payload = `${claim.projectId}.${email}.${now + ttlMs}`;
  return `${payload}.${signature(payload)}`;
}

/** Null for anything that is not a live, correctly signed request. */
export function verifyCodeRequestToken(token: string, now = Date.now()): CodeRequestClaim | null {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [projectId, emailRaw, expiresRaw, supplied] = parts;
  if (!projectId || !emailRaw || !supplied || !/^\d+$/.test(expiresRaw)) return null;
  if (Number(expiresRaw) < now) return null;
  const expected = signature(`${projectId}.${emailRaw}.${expiresRaw}`);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const email = Buffer.from(emailRaw, "base64url").toString("utf8");
  return CodeRequestBody.shape.email.safeParse(email).success ? { projectId, email } : null;
}

/** Where the owner's "Send the code" button goes (an app page: they sign in). */
export function sendCodePath(token: string, projectId: string): string {
  return `/projects/${projectId}/send-code?t=${encodeURIComponent(token)}`;
}

export { openWithCodeUrl, shareMessage } from "@/lib/previews/share-link";
