/**
 * A task for a project with no folder, no repository and no live session is
 * refused before a run is opened, in one sentence that names what works
 * instead. Left to run, it opened a run nothing could ever pick up.
 *
 * Run: npx tsx scripts/test/no-place-for-code.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  hasPlaceForCode,
  NO_PLACE_FOR_CODE,
  noPlaceForCodeLine,
  noPlaceForCodeRefusal,
} from "../../src/lib/no-place-for-code";

async function main() {
  assert.equal(hasPlaceForCode({ dirPath: null, gitUrl: null }), false);
  assert.equal(hasPlaceForCode({ dirPath: "/home/x/dev/shop", gitUrl: null }), true);
  assert.equal(hasPlaceForCode({ gitUrl: "https://github.com/x/shop" }), true);
  // Not one a runner can clone by itself: the same rule the runner uses.
  assert.equal(hasPlaceForCode({ gitUrl: "https://example.com/x/shop" }), false);

  const refusal = noPlaceForCodeRefusal("Bakery", "p-1");
  assert.equal(refusal.status, 422);
  assert.equal(
    refusal.body.error,
    "Bakery has no code yet, so there is nowhere for an agent to work. Start with a website preview, or connect a repository.",
  );
  assert.match(refusal.body.nextUrl, /^https:\/\/[^/]+\/projects\/p-1$/);
  assert.match(noPlaceForCodeRefusal("Bakery", null).body.nextUrl, /\/projects$/);

  // A repository is connected: "has no code yet" would be untrue.
  const elsewhere = noPlaceForCodeRefusal("Bakery", "p-1", "https://example.com/x/shop");
  assert.match(elsewhere.body.error, /^The repository of Bakery is not on GitHub/);
  assert.doesNotMatch(elsewhere.body.error, /no code/);

  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
  const { sessionLastSeen } = await import("../../src/lib/no-place-check");
  const now = Date.now();
  const seen = (minutes: number) => [
    { openTabs: null, observedAt: new Date(now) },
    { openTabs: ["Bakery"], observedAt: new Date(now - minutes * 60_000) },
  ];
  // A builder that restarts is quiet for some minutes; its session is still a place.
  assert.equal(sessionLastSeen("bakery", seen(12), now), true);
  assert.equal(sessionLastSeen("bakery", seen(60 * 24), now), false);
  assert.equal(sessionLastSeen("garage", seen(1), now), false);

  assert.equal(noPlaceForCodeLine(0), null);
  assert.equal(noPlaceForCodeLine(1), "1 project has no place for code yet");
  assert.equal(noPlaceForCodeLine(4), "4 projects have no place for code yet");

  // Refused before anything is spent: no tool choice, no engine, no run.
  const core = readFileSync("src/lib/inject-core.ts", "utf8");
  const once = core.slice(core.indexOf("async function injectPromptOnce"));
  const at = once.indexOf("refuseWithoutPlace(");
  assert.ok(at > 0, "the dispatcher does not ask whether there is a place for code");
  for (const later of ["agentAvoidingSpent(", "reserveLokiKeyRun(", "openTrackedRun("])
    assert.ok(at < once.indexOf(later), `${later} runs before the refusal`);
  assert.match(
    readFileSync("src/lib/feedback/implement.ts", "utf8"),
    /if \(!row\.hasWorkspace\) \{\s*return noPlaceForCodeRefusal\(/,
    "Implement has a sentence of its own again",
  );

  // Through MCP: the sentence as it is, one full stop, and the link.
  const { MCP_TOOLS } = await import("../../src/lib/mcp/tools");
  const answer = await MCP_TOOLS.loki_dispatch.run({ project: "Bakery", task: "add a menu" }, {
    userId: "u-1",
    services: { dispatch: async () => refusal },
  } as never);
  assert.equal(answer.isError, true);
  assert.equal(answer.structuredContent, undefined);
  assert.equal(
    (answer.content[0] as { text: string }).text,
    `${refusal.body.error} ${refusal.body.nextUrl}`,
  );
  assert.equal(refusal.body.code, NO_PLACE_FOR_CODE);
  console.log("no place for code: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
