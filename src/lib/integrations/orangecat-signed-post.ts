/**
 * Loki → OrangeCat, signed: the reverse direction of the OrangeCat rail.
 *
 * OrangeCat signs its calls to Loki with ORANGECAT_WEBHOOK_SECRET as
 * `x-orangecat-signature: sha256=<hex>` over the raw body
 * (orangecat-webhook.ts verifies). Loki's calls to OrangeCat use the SAME
 * secret and algorithm (signOrangeCatRail), under `x-loki-signature`, and
 * every body carries `issuedAt`: OrangeCat refuses anything older than five
 * minutes (orangecat `src/services/loki/signed-inbound.ts`), so a captured
 * request does not replay forever.
 *
 * The body is serialised ONCE and both signed and sent as that string: a
 * signature over one serialisation and a request with another is the
 * "invalid signature" bug that cannot be found from either end.
 *
 * Never throws: the outcome says what happened, in words a person can read.
 */
import { ORANGECAT_API_ORIGIN } from "@/config/orangecat";
import { signOrangeCatRail } from "@/lib/integrations/orangecat-webhook";

export type SignedPostResult =
  | { ok: true; status: number; body: string }
  | { ok: false; status: number | null; error: string; body?: string };

export interface SignedPostOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  secret?: string;
  origin?: string;
}

export async function postSignedToOrangeCat(
  path: string,
  payload: Record<string, unknown>,
  opts: SignedPostOptions = {},
): Promise<SignedPostResult> {
  const secret = opts.secret ?? process.env.ORANGECAT_WEBHOOK_SECRET;
  if (!secret)
    return { ok: false, status: null, error: "the OrangeCat rail is not set up on Loki" };
  const body = JSON.stringify(payload);
  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const res = await doFetch(`${opts.origin ?? ORANGECAT_API_ORIGIN}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-loki-signature": `sha256=${signOrangeCatRail(body, secret)}`,
      },
      body,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    const text = await res.text().catch(() => "");
    return res.ok
      ? { ok: true, status: res.status, body: text }
      : { ok: false, status: res.status, error: `OrangeCat answered ${res.status}`, body: text };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return {
      ok: false,
      status: null,
      error:
        name === "TimeoutError" || name === "AbortError"
          ? "OrangeCat did not answer in time"
          : `OrangeCat could not be reached (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}
