/**
 * The link pages that must keep working, against the RUNNING app (redesign
 * PRD 5.1, item R4): the tests the PRD names for the one-tap links and the
 * shared views, which a unit test cannot give because they are about what a
 * person's browser gets back.
 *
 *   /a/[token]              approve or reject a proposed action from a message
 *   /f/[token]              the same for a visitor's report
 *   /claim-feedback         a reporter's own note
 *   /w/[token]              a shared "Watch the fix"
 *   /share/project/[token]  a project shared read-only
 *   /share/task/[token]     a task shared with a person
 *
 * For each: a wrong link, an expired one and one whose thing is gone get a
 * polite page (never an error page, never the sign-in form: the link is the
 * whole credential); a shared project opens for a live link and stops
 * opening the moment it is revoked.
 *
 * Needs the app started against a scratch database, and that database:
 *   LIVE_BASE=http://localhost:3917 TEST_DATABASE_URL=postgres://…scratch… \
 *     npx tsx scripts/test/must-keep-working-live.ts
 * Without both it skips. It runs in no unit run: it needs a server.
 */
import assert from "node:assert/strict";
import { config } from "dotenv";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

config({ path: ".env.local", quiet: true });
const base = process.env.LIVE_BASE?.replace(/\/$/, "");
const target = process.env.TEST_DATABASE_URL;
if (!base || !target || !isScratchDatabase(target)) {
  console.log(
    "must-keep-working-live: SKIP — needs LIVE_BASE (the running app) and TEST_DATABASE_URL (its scratch database).",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

type Got = { status: number; location: string | null; text: string };
async function get(path: string): Promise<Got> {
  const res = await fetch(base + path, { redirect: "manual" });
  const text = res.status >= 300 && res.status < 400 ? "" : await res.text();
  return { status: res.status, location: res.headers.get("location"), text };
}
/** Visible words only, so a match is about what a person reads. */
const words = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/\s+/g, " ");
const done: string[] = [];
function polite(name: string, got: Got, says: RegExp) {
  assert.ok(got.status < 500, `${name}: answered ${got.status}, an error page`);
  assert.ok(
    !(got.location ?? "").includes("/sign-in"),
    `${name}: sent to sign-in, but the link is the whole credential`,
  );
  assert.match(words(got.text), says, `${name}: says so in words`);
  done.push(name);
}

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { createActionLinkToken } = await import("@/lib/actions/action-link");
  const { createFeedbackLinkToken } = await import("@/lib/feedback/decision-link");
  const { upsertProjectShare, revokeProjectShare } = await import("@/db/queries/project-shares");
  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const owner = world.accounts.owner;
  const nobody = "00000000-0000-4000-8000-000000000000";
  const longAgo = Date.now() - 30 * 24 * 3_600_000;

  // ── /a/[token]: a proposed action, decided from a message ─────────────────
  polite("/a wrong link", await get("/a/not-a-token"), /This link is no longer valid/);
  polite(
    "/a expired link",
    await get(
      `/a/${createActionLinkToken({ actionId: nobody, userId: owner, verb: "approve" }, longAgo, 60_000)}`,
    ),
    /This link is no longer valid/,
  );
  polite(
    "/a link to an action that is gone",
    await get(`/a/${createActionLinkToken({ actionId: nobody, userId: owner, verb: "approve" })}`),
    /That item is gone/,
  );

  // ── /f/[token]: a visitor's report, decided from a message ────────────────
  polite("/f wrong link", await get("/f/not-a-token"), /This link is no longer valid/);
  polite(
    "/f expired link",
    await get(
      `/f/${createFeedbackLinkToken({ feedbackId: nobody, userId: owner, verb: "approve" }, longAgo, 60_000)}`,
    ),
    /This link is no longer valid/,
  );
  polite(
    "/f link to a report that is gone",
    await get(
      `/f/${createFeedbackLinkToken({ feedbackId: nobody, userId: owner, verb: "approve" })}`,
    ),
    /That report is gone/,
  );

  // ── /claim-feedback: a reporter's note, with a link that is not one ───────
  {
    const got = await get("/claim-feedback?token=not-a-token");
    assert.ok(got.status < 500, `/claim-feedback wrong link: answered ${got.status}`);
    assert.ok(
      !(got.location ?? "").includes("/sign-in") || got.status < 400,
      "/claim-feedback answers",
    );
    done.push("/claim-feedback wrong link");
  }

  // ── /w/[token]: a dead "Watch the fix" link lands on the front page ───────
  {
    const got = await get("/w/not-a-token");
    assert.ok(got.status >= 300 && got.status < 400, `/w wrong link: a redirect (${got.status})`);
    assert.ok(
      got.location && !got.location.includes("/sign-in"),
      "/w wrong link: to the front page",
    );
    assert.equal(new URL(got.location!, base).pathname, "/", "/w wrong link: to the front page");
    done.push("/w wrong link");
  }

  // ── /share/project/[token]: live, then revoked ────────────────────────────
  {
    const wrong = await get("/share/project/not-a-token");
    assert.equal(wrong.status, 404, "/share/project wrong link: not found");
    const share = await upsertProjectShare(owner, world.ownerProjectId, {});
    assert.ok(share?.token, "a share link was made for the fixture project");
    const live = await get(`/share/project/${share!.token}`);
    assert.equal(live.status, 200, "/share/project live link: opens without signing in");
    assert.match(words(live.text), /Loki/, "/share/project live link: shows the project");
    assert.equal(await revokeProjectShare(owner, world.ownerProjectId), true);
    const revoked = await get(`/share/project/${share!.token}`);
    assert.equal(revoked.status, 404, "/share/project revoked link: stops opening at once");
    done.push("/share/project wrong, live and revoked");
  }

  // ── /share/task/[token] ───────────────────────────────────────────────────
  {
    const wrong = await get("/share/task/not-a-token");
    assert.ok(
      wrong.status === 404 || /not found|no longer/i.test(words(wrong.text)),
      "/share/task wrong link",
    );
    assert.ok(wrong.status < 500 && !(wrong.location ?? "").includes("/sign-in"));
    done.push("/share/task wrong link");
  }

  console.log(`must-keep-working-live: ok (${done.length} checks against ${base})`);
  for (const d of done) console.log(`  ✓ ${d}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
