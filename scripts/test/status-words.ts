// A refused request is told to a person in words, never as a number.
import assert from "node:assert/strict";
import { ApiStatusError, getJson, statusWords } from "../../src/lib/api/fetch";

async function main() {
  for (const status of [400, 401, 403, 404, 408, 409, 410, 413, 429, 500, 502, 503, 504]) {
    const words = statusWords(status);
    assert.doesNotMatch(words, /\d|HTTP|status/i, `${status}: ${words}`);
    assert.match(words, /\.$/, `${status} is a sentence`);
  }
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response("no", { status: 403 });
  try {
    await assert.rejects(
      getJson("/x"),
      (err: unknown) => err instanceof ApiStatusError && err.status === 403,
      "callers read the number from the error, not from its words",
    );
  } finally {
    globalThis.fetch = real;
  }
  console.log("status-words: ok");
}
void main();
