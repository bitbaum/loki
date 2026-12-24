// Run again opens a session for the work again: the failed one closed its own
// session, so a retry that only typed a message would reach nobody.
import assert from "node:assert/strict";

async function main() {
  // The module reads the database when it runs, never to build a request.
  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
  const { retryRequest } = await import("../../src/lib/project-retry");
  const { closesWithRun, oneOffTabToClose } =
    await import("../../src/lib/orchestration/one-off-close");

  const payload = { oneOff: true, sessionTab: "shop~ab12", model: "opus", effort: "high" };
  assert.ok(closesWithRun("error") && oneOffTabToClose(payload), "the failed session is closed");
  const again = retryRequest({ adapter: "claude", payload }, "Fix the menu", "claude");
  assert.equal(again.session, "fresh", "so the retry opens one");
  assert.equal(again.customPrompt, "Fix the menu", "with the same request");
  assert.deepEqual(again.failedOn, { model: "opus", effort: "high" });

  const other = retryRequest({ adapter: "claude", payload }, "Fix the menu", "codex");
  assert.equal(other.session, "fresh", "on another AI tool too");
  assert.equal(other.failedOn, undefined, "that tool has not failed at it");

  const shared = retryRequest({ adapter: "claude", payload: {} }, "Hi", "claude");
  assert.equal(shared.session, undefined, "work of the project's own session goes back there");
  assert.equal(
    retryRequest({ adapter: "claude", payload: null }, "Hi", "claude").session,
    undefined,
  );
  console.log("project-retry-session: ok");
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
