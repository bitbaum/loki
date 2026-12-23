/**
 * The session list and the header name the model a session uses now (R35):
 * read from the AI tool's own log, kept through a restart, and never taken
 * from another session's log.
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isSameModel, sessionSettingsOf } from "@/lib/session-settings";

const home = mkdtempSync(join(tmpdir(), "loki-settings-"));
process.env.HOME = home;
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const answer = (id: string, model: string, effort: string) =>
  line({
    type: "assistant",
    uuid: id,
    effort,
    message: { id, role: "assistant", model, content: [{ type: "text", text: "ok" }] },
  });
const turn = (model: string, effort: string) =>
  line({ type: "turn_context", payload: { cwd: "/w/a", model, effort } });

async function main(): Promise<void> {
  assert.equal(homedir(), home, "the test reads its own home");
  assert.deepEqual(
    sessionSettingsOf(
      "claude",
      answer("1", "claude-sonnet-5-6", "medium") + answer("2", "claude-opus-5-6", "high"),
    ),
    { model: "claude-opus-5-6", effort: "high" },
  );
  // The end of a working session is tool calls, a subagent's among them, and
  // lines Claude Code wrote itself.
  assert.deepEqual(
    sessionSettingsOf(
      "claude",
      line({
        type: "assistant",
        effort: "high",
        message: {
          model: "claude-opus-5-6",
          content: [{ type: "tool_use", id: "t", name: "Bash" }],
        },
      }) +
        line({ type: "assistant", isSidechain: true, message: { model: "claude-haiku-5-5" } }) +
        line({ type: "assistant", message: { model: "<synthetic>" } }) +
        line({ type: "user", message: { content: "x" } }),
    ),
    { model: "claude-opus-5-6", effort: "high" },
  );
  assert.deepEqual(
    sessionSettingsOf("codex", `cut off"}\n${turn("gpt-a", "high")}${turn("gpt-b", "low")}`),
    { model: "gpt-b", effort: "low" },
  );
  const policy = (approval_policy: string, type: string) =>
    sessionSettingsOf(
      "codex",
      line({
        type: "turn_context",
        payload: { model: "gpt-a", approval_policy, sandbox_policy: { type } },
      }),
    ).permission;
  assert.equal(policy("never", "danger-full-access"), "full");
  assert.equal(policy("never", "workspace-write"), "auto");
  assert.equal(policy("on-request", "workspace-write"), "auto");
  assert.equal(policy("on-request", "read-only"), "ask");
  const sent = (permissionMode: string) =>
    line({ type: "user", permissionMode, message: { content: "go" } });
  assert.deepEqual(
    sessionSettingsOf(
      "claude",
      sent("bypassPermissions") + sent("plan") + answer("3", "m-1", "low"),
    ),
    { model: "m-1", effort: "low", permission: "ask" },
    "the mode of the last message",
  );
  assert.equal(sessionSettingsOf("claude", sent("somethingNew")).permission, undefined);
  assert.deepEqual(sessionSettingsOf("codex", "not a log\n"), {});
  assert.deepEqual(sessionSettingsOf("gemini", turn("x", "low")), {});

  assert.equal(isSameModel("claude-opus-5-6", "opus"), true);
  assert.equal(isSameModel("claude-sonnet-5-6", "opus"), false);
  assert.equal(isSameModel("claude-opus-5-5", "claude-opus-5-6"), false);
  assert.equal(isSameModel(undefined, "opus"), false);

  const { readSessionSettings } = await import("../../desktop/src/main/session-settings-watch");
  const day = join(home, ".codex", "sessions", "2026", "12", "22");
  mkdirSync(day, { recursive: true });
  const log = join(day, "rollout-2026-12-22T10-00-00-abc.jsonl");
  writeFileSync(
    log,
    // As long as Codex really writes it: its instructions are in this line.
    line({ type: "session_meta", payload: { cwd: "/w/a", base: "é".repeat(70_000) } }) +
      turn("gpt-a", "high"),
  );
  const start = Date.now() - 60_000;
  const codex = { tab: "Loki", dir: "/w/a", agent: "codex", startedAt: start };
  const now = Date.now();
  assert.deepEqual(await readSessionSettings([codex], now, home), [
    { tab: "Loki", settings: { model: "gpt-a", effort: "high" } },
  ]);
  assert.deepEqual(await readSessionSettings([codex], now + 5_000, home), [], "said once");
  appendFileSync(log, turn("gpt-b", "low"));
  assert.deepEqual(await readSessionSettings([codex], now + 10_000, home), [
    { tab: "Loki", settings: { model: "gpt-b", effort: "low" } },
  ]);

  // A log from before the session began is an earlier conversation's.
  const later = { ...codex, tab: "Later", startedAt: Date.now() + 60_000 };
  assert.deepEqual(await readSessionSettings([later], now, home), []);
  // Two sessions in one folder: neither is given the other's model.
  const twins = [
    { ...codex, tab: "One" },
    { ...codex, tab: "Two" },
  ];
  assert.deepEqual(await readSessionSettings(twins, now, home), []);

  // The builder's memory of its open sessions follows, for a restart.
  const memory = await import("../../desktop/src/main/tab-memory");
  memory.enableTabMemory(join(home, "tabs.json"));
  memory.rememberTab({ tab: "Loki", dir: "/w/a", agent: "codex", model: "gpt-a", name: "Fix" });
  memory.updateRememberedTab("loki", { model: "gpt-b" });
  assert.deepEqual(memory.rememberedTabs(), [
    { tab: "Loki", dir: "/w/a", agent: "codex", model: "gpt-b", name: "Fix" },
  ]);
  console.log("session-settings: ok");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => rmSync(home, { recursive: true, force: true }));
