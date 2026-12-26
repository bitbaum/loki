/** What an API route refused with, in the word it used ("busy"). */
export class Refused extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Ask one of our own routes. Throws `Refused` for any "no". */
export async function call(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch(path, {
    method,
    signal,
    ...(body !== undefined &&
      (body instanceof FormData
        ? { body }
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })),
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    throw new Refused("offline");
  });
  if (response.ok) return response;
  const said = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new Refused(said?.error ?? "unknown");
}

/** The refusals a page has words for (messages: Problems). */
const KNOWN = ["rate_limited", "too_long", "busy", "offline", "not_configured"] as const;
export type Problem = (typeof KNOWN)[number] | "unknown";

export const problemOf = (error: unknown): Problem =>
  KNOWN.find((known) => error instanceof Refused && known === error.reason) ?? "unknown";
