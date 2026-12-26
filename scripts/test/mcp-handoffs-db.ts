/**
 * loki_handoff_read and loki_handoff_write against a real Postgres: what one
 * agent leaves the next one reads, and another account reads and writes
 * nothing.
 *
 * Same rules as sites-db: TEST_DATABASE_URL, or DATABASE_URL in CI.
 */
const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log("mcp-handoffs-db: SKIP — needs TEST_DATABASE_URL (or CI=true with DATABASE_URL).");
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main(): Promise<number> {
  const { randomUUID } = await import("node:crypto");
  const { inArray } = await import("drizzle-orm");
  const { db } = await import("@/db");
  const { entities, userProjects, users } = await import("@/db/schema");
  const { readPlan, writePlan } = await import("@/lib/mcp/plan");
  const { readHandoffs, writeHandoff } = await import("@/lib/mcp/handoffs");
  const { keepSessionHandoff } = await import("@/db/queries/session-handoffs");
  const { listAgentMessages } = await import("@/db/queries/agent-messages");
  const { pageWorkNotes } = await import("@/db/queries/work-notes");
  const { loadOpenDecisions } = await import("@/db/queries/prd-decisions");
  const { answerSuggestion } = await import("@/db/queries/prd-suggestion-answers");

  let failed = 0;
  const check = (name: string, ok: boolean) => {
    console.log(`  ${ok ? "✓" : "✗"} ${name}`);
    if (!ok) failed++;
  };

  const [me, other] = [randomUUID(), randomUUID()];
  await db.insert(users).values([
    { id: me, name: "Handoff owner" },
    { id: other, name: "Somebody else" },
  ]);
  try {
    await db.insert(userProjects).values([
      { userId: me, name: "handoff-shop" },
      { userId: other, name: "handoff-elsewhere" },
    ]);

    const report = {
      tab: "handoff-shop",
      done: "Built the cart.",
      next: "Test it on a phone.",
      at: new Date("2026-12-23T09:00:00Z"),
      activeAgents: ["codex"],
    };
    await keepSessionHandoff(me, report);
    await keepSessionHandoff(me, { ...report, at: new Date("2026-12-23T09:05:00Z") });
    await keepSessionHandoff(me, {
      ...report,
      tab: "handoff-shop~0a1b2c3d",
      done: "Fixed the header.",
      at: new Date("2026-12-23T10:00:00Z"),
      activeAgents: ["claude"],
    });

    const note = {
      project: "Handoff-Shop",
      kind: "update" as const,
      text: "The tests need a database.",
      agent: "Gemini",
      item: "R12",
    };
    const first = await writeHandoff(me, note);
    const retry = await writeHandoff(me, note);
    check(
      "a note is saved under the project's own name",
      first.ok && first.project === "handoff-shop",
    );
    check("the same note sent again is one note", retry.ok && retry.again);
    const secret = await writeHandoff(me, { ...note, text: "password: hunter22" });
    check("a note with a password is refused", !secret.ok && secret.reason === "refused");

    const read = await readHandoffs(me, "handoff-shop");
    check(
      "the next agent reads both sessions, newest first, each with its author",
      read?.handoffs.map((h) => `${h.agent}:${h.done}`).join("|") ===
        "claude:Fixed the header.|codex:Built the cart.",
    );
    check(
      "and the one note, with who left it",
      read?.notes.length === 1 && read.notes[0].speaker === "Gemini",
    );
    check(
      "a plan item narrows the notes",
      (await readHandoffs(me, "handoff-shop", "r12"))?.notes.length === 1 &&
        (await readHandoffs(me, "handoff-shop", "R1"))?.notes.length === 0,
    );
    check(
      "the note is the one the Loki pages show",
      (await pageWorkNotes(me, { project: "handoff-shop" })).entries.length === 1,
    );
    check(
      "neither appears in the agents' message feed",
      (await listAgentMessages(me)).length === 0,
    );

    const decided = await writeHandoff(me, {
      project: "handoff-shop",
      kind: "decision",
      text: "The shop opens on Sundays.",
    });
    const waiting = () => loadOpenDecisions(me, ["Handoff-Shop"]);
    const [one, ...more] = await waiting();
    check(
      "a decision waits for the plan, and only the decision",
      decided.ok && more.length === 0 && one?.title === "The shop opens on Sundays",
    );
    check("nobody else sees it", (await loadOpenDecisions(other, ["handoff-shop"])).length === 0);
    await answerSuggestion({
      userId: me,
      repoPath: "me/handoff-shop",
      slug: "plan",
      key: one?.key ?? "none",
      answer: "accepted",
    });
    check("once it is in the plan it waits no more", (await waiting()).length === 0);

    // ── The plan of a project with no repository, made and used by AI tools ──
    const [cafe] = await db
      .insert(entities)
      .values({ userId: me, name: "plan-cafe", type: "project" })
      .returning();
    await db
      .insert(userProjects)
      .values({ userId: me, name: "plan-cafe", entityProjectId: cafe!.id });
    const cafeIs = { project: "Plan-Cafe" };
    check(
      "a project without anything has no plan yet",
      (await readPlan(me, "plan-cafe", {}))?.state === "no-repository",
    );
    await writeHandoff(me, { ...cafeIs, kind: "decision", text: "Guests book online." });
    const open = (await readPlan(me, "plan-cafe", {}))?.decisions[0];
    const booked = await writePlan(me, {
      ...cafeIs,
      change: {
        op: "add",
        by: "Claude",
        title: "Guests book a table online",
        text: "They pick a time and get an answer.",
      },
      decision: open?.id,
    });
    check("the first item starts the plan", booked.ok && booked.item === "R1");
    const twice = await writePlan(me, {
      ...cafeIs,
      change: {
        op: "add",
        by: "Codex",
        title: "Guests book a table online",
        text: "They pick a time.",
      },
    });
    check("another tool cannot add the same thing twice", !twice.ok && twice.reason === "refused");
    await writePlan(me, {
      ...cafeIs,
      change: {
        op: "add",
        by: "Codex",
        title: "A menu in three languages",
        text: "German, French, English.",
        phase: "now",
      },
    });
    const plan = await readPlan(me, "plan-cafe", {});
    check(
      "the next tool reads both, what comes first, and no decision waiting",
      plan?.data?.slug === "in-loki" &&
        plan.data.counts.total === 2 &&
        plan.data.nextItemId === "R2" &&
        plan.decisions.length === 0,
    );
    const merged = await writePlan(me, {
      ...cafeIs,
      change: { op: "done", by: "Grok", item: "R2", pull: 12 },
    });
    check("without a repository no pull request is taken as proof", !merged.ok);
    const finished = await writePlan(me, {
      ...cafeIs,
      change: { op: "done", by: "Grok", item: "r2", text: "Read all three" },
    });
    const after = (await readPlan(me, "plan-cafe", {}))?.data;
    const menu = after?.phases.flatMap((p) => p.items).find((i) => i.id === "R2");
    check(
      "a finished item says whose word it is",
      finished.ok && menu?.status === "built" && menu.reason.includes("by Grok. Read all three"),
    );
    check("and the next one comes up", after?.nextItemId === "R1");
    check(
      "another account neither reads nor changes it",
      (await readPlan(other, "plan-cafe", {})) === null &&
        !(
          await writePlan(other, {
            ...cafeIs,
            change: { op: "remove", by: "x", item: "R1", text: "no" },
          })
        ).ok,
    );

    check(
      "another account's project is not found",
      (await readHandoffs(other, "handoff-shop")) === null,
    );
    const foreign = await writeHandoff(other, note);
    check("nor written to", !foreign.ok && foreign.reason === "no-project");
    const theirs = await readHandoffs(other, "handoff-elsewhere");
    check(
      "and nothing of mine is in theirs",
      theirs?.handoffs.length === 0 && theirs.notes.length === 0,
    );
  } finally {
    await db.delete(userProjects).where(inArray(userProjects.userId, [me, other]));
    await db.delete(entities).where(inArray(entities.userId, [me, other]));
    await db.delete(users).where(inArray(users.id, [me, other]));
  }
  return failed;
}

main().then(
  (failed) => {
    console.log(failed ? `mcp-handoffs-db: ${failed} failed` : "mcp-handoffs-db: all passed");
    process.exit(failed ? 1 : 0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
