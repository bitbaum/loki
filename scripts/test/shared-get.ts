/** Run: npx tsx scripts/test/shared-get.ts */
import assert from "node:assert/strict";
import { sharedGet } from "@/lib/api/shared-get";

async function main() {
  const signals: AbortSignal[] = [];
  let answerAll: Array<() => void> = [];
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    const n = signals.push(init!.signal!);
    return new Promise<Response>((resolve, reject) => {
      answerAll.push(() => resolve(Response.json({ n })));
      init!.signal!.addEventListener("abort", () => reject(new Error("stopped")));
    });
  }) as typeof fetch;
  const answer = () => {
    answerAll.forEach((go) => go());
    answerAll = [];
  };

  const rows = Array.from({ length: 50 }, () => sharedGet<{ n: number }>("/api/providers"));
  assert.equal(signals.length, 1, "50 rows, one request");
  rows[0]!.leave();
  rows[0]!.leave();
  assert.equal(signals[0]!.aborted, false, "one row leaving stops nothing");

  const after = sharedGet<{ n: number }>("/api/providers", { alone: true });
  assert.equal(signals.length, 2, "a refresh asks again");
  answer();
  assert.equal((await rows[1]!.answer).n, 1);
  assert.equal((await after.answer).n, 2);

  const next = sharedGet("/api/providers");
  assert.equal(signals.length, 3, "an answered request is not kept");
  next.answer.catch(() => null);
  next.leave();
  assert.equal(signals[2]!.aborted, true, "the last to leave stops it");
  console.log("shared-get: ok");
}
void main();
