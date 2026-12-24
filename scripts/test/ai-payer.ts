/**
 * Every model answer comes out of the free answers of the account that caused
 * it: asked before a vendor is called, booked after, never another account's.
 * Run: npx tsx scripts/test/ai-payer.ts
 */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
process.env.GROQ_API_KEY = "test-key";

const ANNA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";

async function main() {
  const { callGroqText } = await import("@/lib/groq");
  const { analyzeImages } = await import("@/lib/vision");
  const { payerBooks, AiShareSpentError, aiShareSpent, chargePayer } =
    await import("@/lib/ai-budget/payer");
  const { resolveCommand } = await import("@/lib/command-resolve");
  const { siteModelFor } = await import("@/lib/sites/first-site");
  const { voiceRefusal, voiceUseOf, LONG_RECORDING_BYTES, VOICE_PER_DAY } =
    await import("@/lib/voice/voice-allowance");

  const asked: string[] = [];
  const booked: Array<[string, number]> = [];
  const spent = new Set<string>();
  payerBooks.check = async (userId) => {
    asked.push(userId);
    return spent.has(userId)
      ? { allowed: false, message: "No free answers left. [Add your own key](/settings/model)." }
      : { allowed: true };
  };
  payerBooks.record = async (userId, tokens) => {
    booked.push([userId, tokens]);
  };
  const reset = () => {
    asked.length = 0;
    booked.length = 0;
    calls = 0;
  };

  let calls = 0;
  let usage: { total_tokens: number } | undefined = { total_tokens: 321 };
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (!String(url).includes("/chat/completions")) throw new Error(`unexpected fetch: ${url}`);
    calls++;
    return Response.json({ choices: [{ message: { content: "Hello." } }], usage });
  }) as typeof fetch;

  // The account that asked is asked for, and booked what the vendor counted.
  assert.equal(await callGroqText("hi", { feature: "test", payer: { userId: ANNA } }), "Hello.");
  assert.deepEqual(asked, [ANNA]);
  assert.deepEqual(booked, [[ANNA, 321]]);

  // One account's empty share stops that account, before any vendor is called…
  reset();
  spent.add(ANNA);
  await assert.rejects(
    callGroqText("hi", { feature: "test", payer: { userId: ANNA } }),
    (e: unknown) =>
      e instanceof AiShareSpentError &&
      aiShareSpent(e) === "No free answers left. Add your own key.",
  );
  assert.equal(calls, 0);
  assert.deepEqual(booked, []);
  // …and nobody else.
  await callGroqText("hi", { feature: "test", payer: { userId: BEN } });
  assert.deepEqual(booked, [[BEN, 321]]);

  // Work already let in is not asked again, and is still booked.
  reset();
  await callGroqText("hi", { feature: "test", payer: { userId: ANNA, admitted: true } });
  assert.deepEqual(asked, []);
  assert.deepEqual(booked, [[ANNA, 321]]);
  reset();
  await siteModelFor(BEN)("system", "prompt", { attempt: 0 });
  assert.deepEqual(booked, [[BEN, 321]], "a site is booked to the account it is written for");

  // A caller that books for itself is not booked twice.
  reset();
  await callGroqText("hi", { feature: "test", payer: "caller-books" });
  assert.deepEqual([asked, booked], [[], []]);

  // No count from the vendor: booked by its size, never as free.
  reset();
  usage = undefined;
  await callGroqText("x".repeat(300), {
    feature: "test",
    payer: { userId: BEN },
    maxTokens: 200,
  });
  assert.deepEqual(booked, [[BEN, 300]]);
  usage = { total_tokens: 321 };

  // A ledger that cannot be written never takes the answer away.
  payerBooks.record = async () => {
    throw new Error("down");
  };
  await chargePayer({ userId: BEN }, { tokens: 5, inputChars: 0, maxTokens: 0 });
  payerBooks.record = async (userId, tokens) => {
    booked.push([userId, tokens]);
  };

  // Pictures come out of the same share.
  reset();
  process.env.OPENROUTER_API_KEY = "test-key";
  const images = [{ mimeType: "image/png", dataBase64: "AA==" }];
  await assert.rejects(
    analyzeImages({ payer: { userId: ANNA }, prompt: "?", images }),
    AiShareSpentError,
  );
  assert.equal(calls, 0);
  await analyzeImages({ payer: { userId: BEN }, prompt: "?", images });
  assert.equal(booked.length, 1);
  assert.equal(booked[0][0], BEN);

  // Out of free answers, small talk stays small talk: it must not become a build.
  const said = await resolveCommand(
    { text: "hmm the weather today, nice", projects: ["bakery"], selectedProject: "bakery" },
    ANNA,
  );
  assert.equal(said.kind, "chat");

  // Speech has its own ceiling, per account; the counter failing never mutes anyone.
  const hits = new Map<string, number>();
  const hit = async (key: string, limit: number) => {
    hits.set(key, (hits.get(key) ?? 0) + 1);
    return hits.get(key)! <= limit;
  };
  assert.equal(voiceUseOf(LONG_RECORDING_BYTES), "take");
  assert.equal(voiceUseOf(LONG_RECORDING_BYTES + 1), "long");
  for (let i = 0; i < VOICE_PER_DAY.long; i++)
    assert.equal(await voiceRefusal(ANNA, "long", hit), null);
  assert.ok(await voiceRefusal(ANNA, "long", hit));
  assert.equal(await voiceRefusal(BEN, "long", hit), null);
  assert.equal(await voiceRefusal(ANNA, "take", hit), null);
  assert.equal(await voiceRefusal(ANNA, "take", () => Promise.reject(new Error("db"))), null);

  console.log("ai-payer: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
