/**
 * Who sees what, checked as the four fixture people (redesign PRD 5.3, item
 * R4.1): the owner, a member who builds, a client the project is for, and a
 * first-time person who is on nothing.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/prd-fixture-access.ts
 * Anywhere else it skips, loudly. It writes rows.
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "prd-fixture-access: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { getProjectAccess, listSharedProjects, listProjectMembers } =
    await import("@/db/queries/project-access");
  const world = await ensureFixtureWorld("fixture-password-for-tests");
  // Twice: running it again changes nothing.
  const again = await ensureFixtureWorld("fixture-password-for-tests");
  assert.deepEqual(again, world);

  const { owner, member, client } = world.accounts;
  const firstTime = world.accounts["first-time"];
  const project = world.ownerProjectId;

  const asOwner = await getProjectAccess(owner, project);
  assert.equal(asOwner?.role, "owner");
  assert.equal(asOwner?.canManageMembers, true);

  const asMember = await getProjectAccess(member, project);
  assert.equal(asMember?.role, "editor");
  assert.equal(asMember?.canEdit, true);
  assert.equal(asMember?.canManageMembers, false, "a member does not manage who is on it");
  assert.equal(asMember?.ownerUserId, owner);

  const asClient = await getProjectAccess(client, project);
  assert.equal(asClient?.role, "client");
  assert.equal(asClient?.canEdit, false, "a client follows; it does not build");

  // A first-time person is on nothing: the project does not exist for them.
  assert.equal(await getProjectAccess(firstTime, project), null);
  assert.deepEqual(await listSharedProjects(firstTime), []);

  // The member and the client see it as shared with them, once each.
  for (const who of [member, client]) {
    const shared = await listSharedProjects(who);
    assert.equal(shared.length, 1);
  }
  // The owner's own project is not "shared with" the owner.
  assert.deepEqual(await listSharedProjects(owner), []);

  const roster = await listProjectMembers(project);
  assert.deepEqual(roster.map((m) => m.role).sort(), ["client", "editor"]);

  // An id that is no project is nobody's.
  assert.equal(await getProjectAccess(owner, "00000000-0000-4000-8000-000000000000"), null);
  console.log("prd-fixture-access: ok (owner, member, client, first-time)");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
