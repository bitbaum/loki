/** The Numbers screen's facts from the rows: how people came, and the owner set apart. */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";

async function main() {
  const { toUsageFacts } = await import("@/db/queries/usage-facts");
  const person = { name: null, email: null, joined: "2026-12-01T00:00:00Z" };
  const facts = toUsageFacts(
    [
      { id: "owner", way: "password", ...person },
      { id: "ada", way: "orangecat", ...person },
    ],
    [{ actor: "ada", day: "2026-12-20", what: "Wrote to Loki", times: "3" }],
    (id) => id === "owner",
  );
  assert.deepEqual(facts.team, ["owner"]);
  assert.deepEqual(
    facts.people.map((p) => p.via),
    ["Password", "OrangeCat"],
  );
  assert.equal(facts.people[0]!.joined.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(facts.use[0]!.times, 3);
  console.log("usage-facts: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
