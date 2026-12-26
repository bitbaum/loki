// Claude Code's session log read as a conversation (src/lib/claude-transcript.ts).
// Run: npx tsx scripts/test/claude-transcript.ts
import {
  CYCLE_MODE_KEY,
  sessionMode,
  sessionModel,
  sessionEffort,
  lastSetting,
  lastConversationItem,
  readSettingOutput,
  modelLabel,
  describeToolStep,
  turnElapsedLabel,
  describeToolRun,
  groupTranscript,
  isCompactionSummary,
  mergeTranscriptItems,
  newTranscriptState,
  reduceTranscriptLine,
  summariseToolInput,
  type TranscriptItem,
} from "@/lib/claude-transcript";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

const L = (o: unknown) => JSON.stringify(o);
const s = newTranscriptState();
let items: TranscriptItem[] = [];
const feed = (raw: string) => {
  const out = reduceTranscriptLine(s, raw);
  items = mergeTranscriptItems(items, out);
  return out;
};

// A typed prompt (string content) becomes a user message.
feed(
  L({
    type: "user",
    uuid: "u1",
    timestamp: "t1",
    message: { role: "user", content: "Fix the header" },
  }),
);
ok(
  items.length === 1 && items[0].kind === "user" && items[0].text === "Fix the header",
  "user prompt",
);

// Assistant text + a tool call in one line → two items, tool running.
feed(
  L({
    type: "assistant",
    uuid: "a1",
    timestamp: "t2",
    message: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: "Looking at it." },
        { type: "tool_use", id: "tu1", name: "Bash", input: { command: "git   status\n--short" } },
      ],
    },
  }),
);
ok(items.length === 3, "thinking dropped, text + tool kept");
ok(items[1].kind === "assistant" && items[1].text === "Looking at it.", "assistant text");
const tool = items[2];
ok(
  tool.kind === "tool" && tool.status === "running" && tool.summary === "git status --short",
  "tool call summarised, whitespace folded",
);

// Its result arrives on a later user line → the SAME item updates in place.
feed(
  L({
    type: "user",
    uuid: "u2",
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "tu1",
          content: [{ type: "text", text: "M src/a.ts" }],
        },
      ],
    },
  }),
);
ok(items.length === 3, "result does not add a row");
const done = items[2];
ok(
  done.kind === "tool" && done.status === "done" && done.result === "M src/a.ts",
  "tool row updated with result",
);

// Errors are marked.
feed(
  L({
    type: "assistant",
    uuid: "a2",
    message: {
      content: [{ type: "tool_use", id: "tu2", name: "Edit", input: { file_path: "/x/y.ts" } }],
    },
  }),
);
feed(
  L({
    type: "user",
    uuid: "u3",
    message: {
      content: [{ type: "tool_result", tool_use_id: "tu2", is_error: true, content: "boom" }],
    },
  }),
);
const err = items.find((i) => i.id === "tu2");
ok(
  err?.kind === "tool" && err.status === "error" && err.summary === "/x/y.ts",
  "error result + path summary",
);

// Noise yields nothing: harness text, sidechains, meta, summaries, junk.
const before = items.length;
feed(L({ type: "user", uuid: "n1", message: { content: "<command-name>/clear</command-name>" } }));
feed(
  L({
    type: "user",
    uuid: "n1b",
    message: { content: "<task-notification>\n<summary>Agent finished</summary>" },
  }),
);
feed(
  L({
    type: "assistant",
    uuid: "n2",
    isSidechain: true,
    message: { content: [{ type: "text", text: "sub" }] },
  }),
);
feed(L({ type: "user", uuid: "n3", isMeta: true, message: { content: "meta" } }));
feed(L({ type: "summary", summary: "x", leafUuid: "a1" }));
feed("{not json");
feed(
  L({
    type: "user",
    uuid: "n4",
    message: { content: [{ type: "tool_result", tool_use_id: "unknown", content: "x" }] },
  }),
);
ok(items.length === before, "noise and orphan results ignored");

// Results are previews, never whole files.
feed(
  L({
    type: "assistant",
    uuid: "a3",
    message: {
      content: [{ type: "tool_use", id: "tu3", name: "Read", input: { file_path: "/big" } }],
    },
  }),
);
feed(
  L({
    type: "user",
    uuid: "u4",
    message: {
      content: [{ type: "tool_result", tool_use_id: "tu3", content: "x".repeat(50_000) }],
    },
  }),
);
const big = items.find((i) => i.id === "tu3");
ok(big?.kind === "tool" && (big.result?.length ?? 0) <= 1200, "result clipped to a preview");

ok(summariseToolInput("Grep", { pattern: "foo" }) === "foo", "grep summary");
ok(
  summariseToolInput("Task", { description: "Map it", prompt: "long" }) === "Map it",
  "task summary prefers description",
);

// Grouping: consecutive tools fold into one block between messages.
const blocks = groupTranscript(items);
ok(blocks[0].type === "message" && blocks[1].type === "message", "user + assistant are messages");
ok(blocks[2].type === "tools" && blocks[2].items.length === 3, "tu1..tu3 fold into one run");
ok(
  describeToolRun([
    { id: "1", at: null, kind: "tool", name: "Bash", summary: "", status: "done", result: null },
    { id: "2", at: null, kind: "tool", name: "Bash", summary: "", status: "done", result: null },
    { id: "3", at: null, kind: "tool", name: "Edit", summary: "", status: "done", result: null },
  ]) === "Ran 2 commands, edited a file",
  "run described in words",
);

ok(
  describeToolRun([
    { id: "1", at: null, kind: "tool", name: "Bash", summary: "ls", status: "done", result: null },
    {
      id: "2",
      at: null,
      kind: "tool",
      name: "Bash",
      summary: "git push",
      status: "running",
      result: null,
    },
  ]) === "Pushing the branch",
  "a live run says what is happening now, in words",
);

// A single call names itself, the way the Claude app writes a step.
const lone = {
  id: "3",
  at: null,
  kind: "tool" as const,
  name: "Bash",
  summary: "cd /home/user/loki && git status",
  status: "done" as const,
  result: null,
};
ok(
  describeToolStep(lone).verb === "Ran" && describeToolStep(lone).target === lone.summary,
  "a finished command reads Ran + the command",
);
ok(
  describeToolStep({ ...lone, status: "running" }).verb === "Running",
  "a running command reads Running",
);
ok(
  describeToolStep({ ...lone, name: "Mystery" }).verb === "Mystery",
  "an unknown tool keeps its name",
);

// The turn clock.
const t0 = "2026-10-05T13:00:00.000Z";
ok(turnElapsedLabel(t0, Date.parse(t0) + 13_000) === "13 s", "13 s");
ok(turnElapsedLabel(t0, Date.parse(t0) + 125_000) === "2 min 5 s", "2 min 5 s");
ok(turnElapsedLabel(t0, Date.parse(t0) + 120_000) === "2 min", "2 min");
ok(
  turnElapsedLabel(null, 0) === null && turnElapsedLabel("nope", 0) === null,
  "no start, no clock",
);

// The permission mode rides on what you send (operator, 2026-10-05: the
// Claude app's Auto / Accept edits / Plan, in Loki's conversation view).
{
  const st = newTranscriptState();
  const sent = (uuid: string, mode: string | undefined, text: string) =>
    reduceTranscriptLine(
      st,
      JSON.stringify({
        type: "user",
        uuid,
        timestamp: "2026-10-05T13:00:00Z",
        ...(mode ? { permissionMode: mode } : {}),
        message: { role: "user", content: text },
      }),
    );
  const first = sent("u1", "acceptEdits", "fix it");
  ok(first[0]?.kind === "user" && first[0].mode === "acceptEdits", "a message carries its mode");
  const listItems = [...first, ...sent("u2", "plan", [{ type: "text", text: "plan it" }] as never)];
  ok(sessionMode(listItems)?.label === "Plan only", "the newest message's mode wins");
  ok(sessionMode(sent("u3", "auto", "go"))?.label === "Auto", "auto reads Auto");
  ok(sessionMode(sent("u4", "default", "go"))?.label === "Ask first", "default is named");
  ok(
    sessionMode(sent("u5", "someNewMode", "go"))?.label === "someNewMode",
    "an unknown mode keeps its name",
  );
  ok(sessionMode(sent("u6", undefined, "go")) === null, "an older log says nothing");
  const asst = reduceTranscriptLine(
    st,
    JSON.stringify({
      type: "assistant",
      uuid: "a1",
      permissionMode: "plan",
      message: { role: "assistant", content: "hi" },
    }),
  );
  ok(asst[0] && !("mode" in asst[0]), "only your messages carry a mode");
  ok(CYCLE_MODE_KEY === "\x1b[Z", "the switch key is Shift+Tab");
}

{
  // Which model answered is read off the log, and named in words
  // (2026-10-15: "I have no idea what model is being used").
  const st = newTranscriptState();
  const answer = (uuid: string, model: string) =>
    reduceTranscriptLine(
      st,
      JSON.stringify({
        type: "assistant",
        uuid,
        message: { role: "assistant", model, content: "done" },
      }),
    );
  const items = [...answer("m1", "claude-sonnet-4-5-20250929"), ...answer("m2", "claude-opus-5-5")];
  ok(sessionModel(items) === "claude-opus-5-5", "the newest answer's model wins");
  ok(
    !("model" in (answer("m3", "<synthetic>")[0] ?? {})),
    "Claude Code's own synthetic lines name no model",
  );
  ok(modelLabel("claude-opus-5-5") === "Opus 5.5", "an id reads as a name");
  ok(modelLabel("claude-sonnet-4-5-20250929") === "Sonnet 4.5", "a dated id drops the date");
  ok(modelLabel("claude-3-5-haiku-20241022") === "Haiku 3.5", "the old id order still reads");
  ok(modelLabel("gpt-5") === "gpt-5", "an unknown id is shown as given, not guessed");
}

{
  // How hard it thinks is on the same answer line (Claude Code 2.1+: `effort`).
  const st = newTranscriptState();
  const answer = (uuid: string, extra: Record<string, unknown>, model = "claude-opus-5-5") =>
    reduceTranscriptLine(
      st,
      JSON.stringify({
        type: "assistant",
        uuid,
        ...extra,
        message: { role: "assistant", model, content: "done" },
      }),
    );
  const items = [...answer("e1", { effort: "medium" }), ...answer("e2", { effort: "high" })];
  ok(sessionEffort(items)?.id === "high", "the newest answer's effort wins");
  ok(sessionEffort(items)?.label === "High effort", "an effort reads in words");
  ok(sessionEffort(answer("e3", { effort: "xhigh" }))?.label === "Extra-high effort", "xhigh");
  ok(
    sessionEffort(answer("e4", { effort: "turbo" }))?.label === "turbo",
    "an unknown level keeps its name",
  );
  ok(sessionEffort(answer("e5", {})) === null, "an older log says nothing about effort");
  ok(
    !("effort" in (answer("e6", { effort: "high" }, "<synthetic>")[0] ?? {})),
    "a synthetic line carries no effort",
  );
  ok(
    !("effort" in (answer("e7", { effort: "<script>" })[0] ?? {})),
    "only a plain word is taken as an effort",
  );
}

// Claude Code's own answer to /model and /effort settles the sheet at once
// (owner, 2026-10-18: switching Fable → Opus from a phone, with nothing
// saying whether it had happened).
{
  const out = (text: string) => `<local-command-stdout>${text}</local-command-stdout>`;
  const read = (text: string) => readSettingOutput(out(text));
  ok(
    read("Set model to \x1b[1mOpus 5.5\x1b[22m for this session only")?.value === "Opus 5.5",
    "a bold model name reads plainly",
  );
  ok(read("Set model to `claude-opus-5-5`")?.value === "Opus 5.5", "a model id reads as its name");
  ok(
    read("Set model to Fable 5.1 and saved as your default for new sessions")?.text ===
      "Model set to Fable 5.1",
    "a saved default reads as the model in force",
  );
  ok(read("Set model to Sonnet 5.5 with high effort")?.value === "Sonnet 5.5", "with an effort");
  ok(read("Kept model as Haiku 5.5")?.value === "Haiku 5.5", "kept is in force too");
  const effort = read("Set effort level to high: Comprehensive implementation");
  ok(effort?.setting === "effort" && effort.value === "high", "an effort level is read");
  ok(effort?.text === "Effort set to high", "and said in words");
  const refused = read("Model 'fable' not found. Try 'opus' instead");
  ok(refused?.setting === "model" && refused.value === null, "a refusal changes nothing");
  ok(refused?.text === "Model 'fable' not found. Try 'opus' instead", "in Claude Code's words");
  ok(
    read("Model 'fable' isn't available for your account")?.value === null,
    "an account without it is a refusal",
  );
  ok(read("Bye!") === null, "other command output is still noise");
  ok(readSettingOutput("Set model to Opus 5.5") === null, "only Claude Code's own output counts");

  const line = (uuid: string, content: unknown) =>
    L({
      type: "user",
      uuid,
      timestamp: "2026-10-18T17:00:00Z",
      message: { role: "user", content },
    });
  const st = newTranscriptState();
  const items: TranscriptItem[] = [
    ...reduceTranscriptLine(
      st,
      L({
        type: "assistant",
        uuid: "a1",
        timestamp: "t",
        message: {
          role: "assistant",
          model: "claude-fable-5-1",
          content: [{ type: "text", text: "Done." }],
        },
      }),
    ),
    ...reduceTranscriptLine(st, line("c1", "<command-name>/model</command-name>")),
    ...reduceTranscriptLine(st, line("s1", out("Set model to Opus 5.5 for this session only"))),
  ];
  ok(items.length === 2, "the command line stays hidden, its answer shows");
  ok(items[1]?.kind === "setting", "as a setting line");
  ok(sessionModel(items) === "Opus 5.5", "the newer setting outranks the older answer");
  ok(lastConversationItem(items)?.id === "a1:0", "a setting line is not a turn");
  ok(lastSetting(items, "model")?.id === "s1", "the newest model reply is found");
  ok(lastSetting(items, "effort") === null, "and no effort reply where none was given");
  const blocks = groupTranscript(items);
  ok(blocks[1]?.type === "setting", "it draws as its own line");
  const after = [
    ...items,
    ...reduceTranscriptLine(st, line("s2", [{ type: "text", text: out("Model 'x' not found") }])),
  ];
  ok(after.at(-1)?.kind === "setting", "a block-form reply is read too");
  ok(sessionModel(after) === "Opus 5.5", "a refusal leaves the model in force");
  const effortItems = [
    ...after,
    ...reduceTranscriptLine(st, line("s3", out("Set effort level to max: deepest"))),
  ];
  ok(sessionEffort(effortItems)?.label === "Max effort", "the effort reply sets the effort");
}

{
  // A plan limit is Claude Code's own line, with no model on it; it names
  // the model that hit it, so the chip does not fall back to "Model".
  const limited: TranscriptItem[] = [
    { id: "u", at: null, kind: "user", text: "Search ~/dev" },
    {
      id: "a",
      at: null,
      kind: "assistant",
      text: "You've reached your Fable limit. Run /usage-credits to continue or switch models with /model.",
    },
  ];
  ok(sessionModel(limited) === "Fable", "a limit names the model in force");
}

{
  // Claude Code compacts a long conversation and writes its summary as a USER
  // line. Live on 2026-12-01 it filled the chat as the person's own bubble and,
  // as the newest "user" line, made an idle session read "No recent update
  // from the agent". It is a folded marker, and nobody's turn.
  const cs = newTranscriptState();
  const summary =
    "This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion.";
  const flagged = reduceTranscriptLine(
    cs,
    L({
      type: "user",
      uuid: "c1",
      isCompactSummary: true,
      message: { role: "user", content: summary },
    }),
  );
  ok(
    flagged.length === 1 && flagged[0]!.kind === "user" && flagged[0]!.compacted === true,
    "the log's compaction flag is kept on the item",
  );
  ok(isCompactionSummary(flagged[0]!), "a flagged summary is a compaction");
  ok(
    isCompactionSummary({ id: "x", at: null, kind: "user", text: summary }),
    "an older runner's item (no flag) is recognised by its words",
  );
  ok(
    !isCompactionSummary({ id: "y", at: null, kind: "user", text: "Continue the session please" }),
    "a person's message is never a compaction",
  );
  const convo: TranscriptItem[] = [
    { id: "a", at: null, kind: "assistant", text: "Done — pushed the fix." },
    { id: "c", at: null, kind: "user", text: summary },
  ];
  ok(lastConversationItem(convo)?.id === "a", "the summary is nobody's turn");
  const blocks = groupTranscript(convo);
  ok(
    blocks.length === 2 && blocks[1]!.type === "compaction",
    "the summary draws as its own folded block, not a message",
  );
}

console.log(`${pass}/${pass + fail} claude-transcript cases passed`);
if (fail > 0) process.exit(1);
