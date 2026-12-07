/**
 * `/api/health` had no coverage at all before the AI health field was added.
 * This pins the one property that matters: `ai` is informational-only. A
 * dead AI chain (every vendor key exhausted) must never flip the 200/503 the
 * deploy's restart decision reads — a restart can't fix someone else's
 * outage, so gating it on AI status would bounce a healthy app pointlessly.
 *
 * Needs no database or network: `checkEnv`/`envHealthy` are pure env reads,
 * and the AI tracker is a local in-memory instance.
 *
 * Run: npx tsx scripts/test/health-route.ts
 */
import assert from "node:assert/strict";

async function main() {
  const { GET } = await import("../../src/app/api/health/route");
  const { NextRequest } = await import("next/server");
  const { getAIHealth, recordAIHealthFailure, resetAIHealth } =
    await import("../../src/lib/ai/health");

  // Subsystem detail is for the control bearer; a stranger gets ok/status/app/build/commit only.
  const SECRET = "test-cron-secret";
  process.env.CRON_SECRET = SECRET;
  function get(authed = true) {
    return GET(
      new NextRequest("http://localhost/api/health", {
        headers: authed ? { authorization: `Bearer ${SECRET}` } : {},
      }),
    );
  }

  // ── Signed out: ok/status/app, short build, full commit; no subsystem details ──────────
  {
    const res = await get(false);
    const body = await res.json();
    assert.deepEqual(
      Object.keys(body).sort(),
      ["app", "build", "commit", "ok", "status"],
      "the public health answer must be exactly ok, status, app, build and commit",
    );
    assert.ok(
      body.build === null || /^[0-9a-f]{12}$/.test(body.build),
      "build is the commit's first 12 characters, or null on a dev server",
    );
    assert.ok(
      body.commit === null || /^[0-9a-f]{40}$/.test(body.commit),
      "commit is the full 40-character SHA, or null when the build marker is absent",
    );
    if (typeof body.commit === "string") {
      assert.equal(body.build, body.commit.slice(0, 12));
    } else {
      assert.equal(body.build, null);
    }
    assert.equal(body.status, body.ok ? "ok" : "degraded");
    assert.equal(res.status, body.ok ? 200 : 503, "the status code still carries the verdict");
    const text = JSON.stringify(body);
    assert.ok(!text.includes("/"), "no filesystem path in the public answer");
    for (const key of ["runtime", "env", "ai", "pictures", "media", "version"]) {
      assert.equal(body[key], undefined, `${key} must stay behind the bearer`);
    }
    const wrong = await GET(
      new NextRequest("http://localhost/api/health", { headers: { authorization: "Bearer nope" } }),
    );
    assert.deepEqual(Object.keys(await wrong.json()).sort(), [
      "app",
      "build",
      "commit",
      "ok",
      "status",
    ]);
    console.log("  ✓ public health is ok/status/app/build/commit only");
  }

  resetAIHealth();
  const before = await get();
  const beforeBody = await before.json();
  assert.equal(beforeBody.ai.status, "unknown", "expected the AI field to start unknown");
  assert.ok("commit" in beforeBody, "authed health still exposes the full commit");
  for (const key of ["runtime", "env", "ai", "pictures", "media", "version"]) {
    assert.ok(key in beforeBody, `${key} belongs on the authed answer`);
  }

  // Drive the chain fully down (downAfter is 3) and confirm the status code
  // this deploy's restart decision reads is UNCHANGED by it.
  for (let i = 0; i < 5; i += 1) recordAIHealthFailure(new Error("all vendors exhausted"));
  assert.equal(getAIHealth().status, "down", "test setup: tracker did not go down");

  const after = await get();
  const afterBody = await after.json();
  assert.equal(afterBody.ai.status, "down", "route did not read the live tracker state");
  assert.equal(
    after.status,
    before.status,
    `AI going down changed the HTTP status (${before.status} -> ${after.status}) — it must be informational only`,
  );
  assert.equal(
    afterBody.ok,
    beforeBody.ok,
    "AI going down changed body.ok — it must not affect the health verdict",
  );

  resetAIHealth();
  console.log("  ✓ ai field is present and status-code-neutral (authed)");
  console.log(`\n2 passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
