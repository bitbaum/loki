import { clientIp } from "limitkit";

/** A "no" in one word, which the page has a sentence for (messages: Problems). */
export const refuse = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** Who to count when nobody is signed in. */
export const addressKey = (request: Request): string => `ip:${clientIp(request.headers)}`;

/** A page on somebody else's site must not spend our models. */
export function foreign(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  return site && site !== "same-origin" ? refuse("forbidden", 403) : null;
}
