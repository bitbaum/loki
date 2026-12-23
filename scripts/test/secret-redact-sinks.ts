/**
 * Every table that stores runner, agent or model text is written redacted:
 * the DB-write guard (SECRET_SINK_FIELDS / guardSinkRow in
 * src/lib/secret-redact.ts) in each insert/update helper.
 *
 * 2026-12-13: a failing clone's "Command failed: git -c http…extraheader=
 * AUTHORIZATION: basic <b64> …" was stored in orchestration_runs.payload,
 * pending_commands.result and run_events.detail, then shown in the UI and an
 * alert. Each sink below is written through its real helper against a fake
 * `db` that records every value it is handed (no database), with text that
 * carries a fake token, a fake base64 extraheader and a fake x-access-token
 * URL; nothing recorded may carry any of the three.
 * Run: npx tsx scripts/test/secret-redact-sinks.ts
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";

const FAKE = "gho_FAKE0000000000000000000000000000";
const B64 = Buffer.from(`x-access-token:${FAKE}`).toString("base64");
const LEAK =
  `git clone failed: Command failed: git -c http.https://github.com/.extraheader=AUTHORIZATION: basic ${B64} ` +
  `clone https://x-access-token:${FAKE}@github.com/x/y.git; token ${FAKE}`;

// ── A fake db: every call chains, every await yields [], every argument is kept.
const recorded: unknown[] = [];
const chain = (): unknown =>
  new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (resolve: (v: unknown) => void) => resolve([]);
      // A property is another link (db.query.userProjects.findFirst(...)).
      return chain();
    },
    apply(_t, _this, args) {
      recorded.push(args);
      return chain();
    },
  });
const fakeDb = chain();

/** Every string inside what the fake db was handed (SQL params included). */
function recordedStrings(): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 12 || v === null || v === undefined) return;
    if (typeof v === "string") return void out.push(v);
    if (typeof v !== "object" && typeof v !== "function") return;
    if (seen.has(v)) return;
    seen.add(v);
    if (typeof v === "function") return;
    for (const k of Object.keys(v as object)) {
      // Drizzle table objects hold every column definition: not values.
      if (k === "table" || k === "_" || k === "config") continue;
      try {
        walk((v as Record<string, unknown>)[k], depth + 1);
      } catch {
        /* getter */
      }
    }
  };
  walk(recorded, 0);
  return out;
}

// Stand the fake in for "@/db" before any helper loads it.
const dbPath = path.resolve(__dirname, "../../src/db/index.ts");
const fakeModule = new Module(dbPath);
fakeModule.filename = dbPath;
fakeModule.loaded = true;
fakeModule.exports = { db: fakeDb };
(Module as unknown as { _cache: Record<string, Module> })._cache[dbPath] = fakeModule;
process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";

const USER = "00000000-0000-0000-0000-000000000001";
const RUN = "7c27782b-0000-0000-0000-000000000000";

async function main() {
  const { SECRET_SINK_FIELDS, guardSinkRow } = await import("../../src/lib/secret-redact");
  let n = 0;
  const sinks = new Set<string>();
  const check = async (
    sink: keyof typeof SECRET_SINK_FIELDS,
    name: string,
    write: () => Promise<unknown>,
  ) => {
    recorded.length = 0;
    // A helper may stumble on the fake's empty answers after its write
    // (`row.id` of nothing): the write is what is checked.
    await write().catch(() => undefined);
    const strings = recordedStrings();
    const all = strings.join("\n");
    assert.ok(strings.length > 0, `${name}: the helper wrote nothing the fake db saw`);
    assert.ok(!all.includes(FAKE), `${name}: the fake token reached ${sink}`);
    assert.ok(!all.includes(B64), `${name}: the fake base64 extraheader reached ${sink}`);
    assert.ok(all.includes("[REDACTED]"), `${name}: the redacted text was not written at all`);
    sinks.add(sink);
    n++;
    console.log(`  ✓ ${sink}: ${name}`);
  };

  console.log("secret-redact-sinks");

  const runEvents = await import("../../src/db/queries/run-events");
  await check("run_events", "emitRunEvent detail", () =>
    runEvents.emitRunEvent(RUN, USER, "blocked", { reason: LEAK }),
  );

  const runs = await import("../../src/db/queries/orchestration-runs");
  await check("orchestration_runs", "createOrchestrationRun payload", () =>
    runs.createOrchestrationRun({
      userId: USER,
      adapter: "claude",
      intent: "custom",
      state: "queued",
      projectKey: "nerd",
      projectPath: "/x",
      payload: { error: LEAK },
    } as never),
  );
  await check("orchestration_runs", "updateOrchestrationRun payload", () =>
    runs.updateOrchestrationRun(RUN, { payload: { error: LEAK } } as never, USER),
  );
  await check("orchestration_runs", "closeRunUndelivered reason", () =>
    runs.closeRunUndelivered(RUN, USER, LEAK),
  );
  await check("orchestration_runs", "closeRunAgentExited reason", () =>
    runs.closeRunAgentExited(RUN, USER, LEAK),
  );
  await check("orchestration_runs", "mergeRunPayload patch", () =>
    runs.mergeRunPayload(RUN, { note: LEAK } as never),
  );

  const commands = await import("../../src/db/queries/pending-commands");
  await check("pending_commands", "markCommandExecuted result", () =>
    commands.markCommandExecuted(RUN, USER, { ok: false, error: LEAK, text: LEAK }),
  );
  await check("pending_commands", "enqueuePendingCommand payload", () =>
    commands.enqueuePendingCommand({
      userId: USER,
      type: "dispatch",
      payload: { tab: "nerd", prompt: LEAK },
    } as never),
  );

  const alerts = await import("../../src/db/queries/alerts");
  await check("alerts", "insertActiveAlertOnce description", () =>
    alerts.insertActiveAlertOnce({
      userId: USER,
      type: "run_escalation",
      severity: "urgent",
      title: LEAK,
      description: LEAK,
      metadata: { error: LEAK },
    }),
  );
  await check("alerts", "refreshOrInsertActiveAlert description", () =>
    alerts.refreshOrInsertActiveAlert({
      userId: USER,
      type: "run_escalation",
      severity: "urgent",
      title: "t",
      description: LEAK,
    }),
  );
  const notices = await import("../../src/db/queries/notices");
  await check("alerts", "insertNotice / updateNotice", async () => {
    await notices.insertNotice({
      userId: USER,
      type: "notice",
      severity: "info",
      title: "t",
      description: LEAK,
    });
    await notices.updateNotice(RUN, { description: LEAK });
  });

  const conversations = await import("../../src/db/queries/conversations");
  await check("conversation_messages", "addMessage content and meta", () =>
    conversations.addMessage(RUN, { role: "assistant", content: LEAK, meta: { error: LEAK } }),
  );

  const prompts = await import("../../src/db/queries/prompt-history");
  await check("prompt_history", "insertPromptHistory resolved prompt", () =>
    prompts.insertPromptHistory(USER, {
      projectKey: "nerd",
      projectPath: "/x",
      adapter: "claude",
      intent: "custom",
      customPrompt: LEAK,
      resolvedPrompt: LEAK,
    } as never),
  );

  const trace = await import("../../src/db/queries/prompt-trace");
  const nerd = { id: null, name: "nerd", dirPath: "/x" };
  const at = "2026-12-23T03:00:00.000Z";
  await check("prompt_history", "recordPrompt text", () =>
    trace.recordPrompt(USER, nerd, "box", {
      key: "claude:s:1",
      ref: "aaaaaaaa",
      at,
      text: LEAK,
      sender: "person",
      how: "typed",
      tool: "claude",
      sessionId: "s",
      folder: "/x",
      branch: null,
      items: [],
    }),
  );
  await check("work_commits", "recordCommit subject", () =>
    trace.recordCommit(USER, nerd, {
      sha: "a".repeat(40),
      at,
      subject: LEAK,
      folder: "/x",
      branch: null,
      prd: "",
      prompt: "",
    }),
  );

  const escalations = await import("../../src/db/queries/run-escalations");
  await check("run_escalations", "advanceEscalation last_error", () =>
    escalations.advanceEscalation({
      userId: USER,
      projectKey: "nerd",
      runId: RUN,
      outcome: "error",
      error: LEAK,
    }),
  );

  const projects = await import("../../src/db/queries/user-projects");
  // findFirst on the fake yields [] (truthy), so the dev log is written.
  await check("user_projects", "appendProjectDevLog dev_log", () =>
    projects.appendProjectDevLog(USER, "nerd", {
      at: new Date().toISOString(),
      text: LEAK,
    } as never),
  );

  const events = await import("../../src/db/queries/orchestration-events");
  await check("orchestration_events", "createOrchestrationEvent detail", () =>
    events.createOrchestrationEvent({
      userId: USER,
      projectKey: "nerd",
      eventType: "dispatch",
      source: "test",
      detail: LEAK,
    } as never),
  );
  await check("orchestration_events", "createOrchestrationEventOnce detail", () =>
    events.createOrchestrationEventOnce(
      {
        userId: USER,
        projectKey: "nerd",
        eventType: "dispatch",
        source: "test",
        detail: LEAK,
      } as never,
      "k",
    ),
  );

  // Knowledge: the chunk is redacted before it is embedded or stored.
  process.env.EMBEDDINGS_BASE_URL = "http://embeddings.test";
  const sentToEmbedder: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentToEmbedder.push(String(init?.body ?? ""));
    const input = (JSON.parse(String(init?.body)) as { input: string[] }).input;
    return new Response(
      JSON.stringify({ data: input.map((_, index) => ({ index, embedding: [0.1, 0.2] })) }),
    );
  }) as typeof fetch;
  const knowledge = await import("../../src/db/queries/knowledge-embeddings");
  await check(
    "knowledge_embeddings",
    "upsertKnowledgeBatch chunk, source and metadata",
    async () => {
      await knowledge.upsertKnowledgeBatch(USER, [
        { sourceType: "dev_log", sourceId: "nerd", chunk: LEAK, metadata: { title: LEAK } },
      ]);
      const sent = sentToEmbedder.join("\n");
      assert.ok(
        sent.length > 0 && !sent.includes(FAKE) && !sent.includes(B64),
        "the embedder saw the token",
      );
    },
  );

  // Every sink of the field map has a test above.
  for (const sink of Object.keys(SECRET_SINK_FIELDS))
    assert.ok(sinks.has(sink), `no test for ${sink}`);
  // And the choke point itself, per sink, over each field it guards.
  for (const [sink, fields] of Object.entries(SECRET_SINK_FIELDS)) {
    const row = Object.fromEntries(
      fields.map((f) => [f, f.endsWith("Log") ? [{ text: LEAK }] : LEAK]),
    );
    const guarded = JSON.stringify(guardSinkRow(sink as keyof typeof SECRET_SINK_FIELDS, row));
    assert.ok(!guarded.includes(FAKE) && !guarded.includes(B64), `${sink}: guardSinkRow`);
  }
  n++;
  console.log("  ✓ guardSinkRow redacts every guarded field of every sink");

  console.log(`\n${n} checks passed`);
}

main().catch((e) => {
  console.error(
    String(e instanceof Error ? e.stack : e)
      .split(FAKE)
      .join("[fake]")
      .split(B64)
      .join("[b64]"),
  );
  process.exitCode = 1;
});
