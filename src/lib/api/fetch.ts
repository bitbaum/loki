const JSON_HEADERS = { "Content-Type": "application/json" };

/** What a refused request means for the person, when the answer said nothing. */
export function statusWords(status: number): string {
  if (status === 401) return "You are signed out. Sign in and try again.";
  if (status === 403) return "This account cannot do that.";
  if (status === 404 || status === 410) return "That is no longer there.";
  if (status === 408 || status === 504) return "That took too long. Try again.";
  if (status === 413) return "That is too large to send.";
  if (status === 429) return "Too many tries at once. Wait a minute and try again.";
  if (status >= 500) return "Loki could not do that just now. Try again in a minute.";
  return "That did not work. Try again.";
}

/** A refused request: its message can be shown as it is. */
export class ApiStatusError extends Error {
  constructor(readonly status: number) {
    super(statusWords(status));
    this.name = "ApiStatusError";
  }
}

/** GET a JSON endpoint and return the parsed response. Throws on non-2xx. */
export async function getJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) throw new ApiStatusError(res.status);
  return res.json() as Promise<T>;
}

/**
 * Thin wrappers around fetch() for the common JSON-body cases. Exists so
 * the `{ method, headers: { "Content-Type": "application/json" }, body:
 * JSON.stringify(...) }` boilerplate doesn't have to be repeated in every
 * component that calls a write endpoint.
 *
 *   await postJson("/api/people", { name, description });
 *   await patchJson(`/api/habits/${id}`, { done: true });
 *   await deleteJson(`/api/events/${id}`);
 */
export function postJson(url: string, body: unknown, init?: RequestInit) {
  return fetch(url, { ...init, method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) });
}

export function putJson(url: string, body: unknown) {
  return fetch(url, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(body) });
}

export function patchJson(url: string, body: unknown) {
  return fetch(url, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(body) });
}

export function deleteJson(url: string, body?: unknown) {
  if (body === undefined) return fetch(url, { method: "DELETE" });
  return fetch(url, { method: "DELETE", headers: JSON_HEADERS, body: JSON.stringify(body) });
}

/** Read `{ error?: string }` from a non-ok API response and throw. Call inside an `if (!res.ok)` guard. */
export async function throwApiError(res: Response, fallback: string): Promise<never> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(data.error ?? fallback);
}
