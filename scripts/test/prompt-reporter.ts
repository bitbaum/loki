/**
 * The machine's side of the prompt record (R138.1, R138.3): each prompt and
 * commit is sent once, a failed send is tried again, and nothing said outside
 * the account's projects leaves the machine.
 *
 * Run: npx tsx scripts/test/prompt-reporter.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  lastAskedIn,
  PromptReporter,
  type SendPrompts,
} from "../../desktop/src/main/prompt-reporter";
import { claudeSessionSettings } from "@/lib/agents/claude-prompt-id";
import { commitItems, commitPromptRef } from "@/lib/prompts/commit-items";

async function main() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "prompt-reporter-"));
  const repo = path.join(home, "dev", "loki");
  fs.mkdirSync(repo, { recursive: true });
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "work");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.com");
  git("config", "commit.gpgsign", "false");
  git(
    "commit",
    "-q",
    "--allow-empty",
    "--no-verify",
    "-m",
    "feat: one\n\nPRD: R74\nPrompt: aaaaaaaa",
  );

  const claude = path.join(home, ".claude", "projects");
  const log = (name: string, folder: string, texts: string[]) => {
    fs.mkdirSync(path.join(claude, name), { recursive: true });
    const file = path.join(claude, name, "s.jsonl");
    for (const text of texts)
      fs.appendFileSync(
        file,
        `${JSON.stringify({
          type: "user",
          uuid: `${name}-${text}`,
          promptId: "aaaaaaaa-0000",
          sessionId: name,
          cwd: folder,
          timestamp: "2026-12-01T03:00:00.000Z",
          origin: { kind: "human" },
          message: { role: "user", content: text },
        })}\n`,
      );
    return file;
  };
  const mine = log("loki", repo, ["Finish R74"]);
  log("diary", path.join(home, "diary"), ["Dear diary"]);

  const sent: Parameters<SendPrompts>[0][] = [];
  let up = true;
  let diaryToo = false;
  const post: SendPrompts = async (body) => {
    if (!up) return null;
    sent.push(body);
    return {
      known: (body.folders ?? []).filter((f) => f === repo || (diaryToo && f.endsWith("diary"))),
    };
  };
  const state = path.join(home, "state.json");
  const texts = () => sent.flatMap((b) => b.prompts ?? []).map((p) => p.text);
  const shas = () => sent.flatMap((b) => b.commits ?? []) as { subject: string; prd: string }[];
  const now = Date.parse("2026-12-23T03:00:00Z");

  up = false;
  await new PromptReporter(home, state, post).look(now);
  up = true;
  const reporter = new PromptReporter(home, state, post);
  await reporter.look(now);
  assert.deepEqual(texts(), ["Finish R74"], "sent once Loki answers, and only the project's");
  assert.ok(!JSON.stringify(sent).includes("Dear diary"), "the rest stays on the machine");
  assert.deepEqual(
    shas().map((c) => [c.subject, c.prd]),
    [["feat: one", "R74"]],
  );

  await reporter.look(now + 120_000);
  assert.equal(texts().length, 1);
  assert.equal(shas().length, 1, "nothing is sent twice");

  // A line half written is read when it is whole; a restart goes on from there.
  fs.appendFileSync(mine, '{"type":"user","uuid":"half"');
  log("loki", repo, []);
  await new PromptReporter(home, state, post).look(now + 180_000);
  assert.equal(texts().length, 1);
  fs.appendFileSync(mine, "}\n");
  log("loki", repo, ["And R61"]);
  git("commit", "-q", "--allow-empty", "--no-verify", "-m", "fix(r61): two");
  await new PromptReporter(home, state, post).look(now + 300_000);
  assert.deepEqual(texts(), ["Finish R74", "And R61"]);
  assert.deepEqual(
    shas().map((c) => c.subject),
    ["feat: one", "fix(r61): two"],
  );

  // A folder that becomes a project later: its history comes too.
  diaryToo = true;
  await new PromptReporter(home, state, post).look(now + 2 * 3_600_000);
  assert.deepEqual(texts().slice(2), ["Dear diary"]);

  // What a session brought back goes on from: never Loki's own note.
  log("loki", repo, ["Loki resumed this session by itself. Continue."]);
  const claudeFolder = path.join(claude, repo.replace(/[^a-zA-Z0-9]/g, "-"));
  fs.renameSync(path.join(claude, "loki"), claudeFolder);
  const asked = await lastAskedIn(repo, home);
  assert.equal(asked?.text, "And R61");
  assert.ok(asked!.since.includes("fix(r61): two"));
  assert.equal(await lastAskedIn(path.join(home, "nowhere"), home), null);

  // What a commit says it was for.
  assert.deepEqual(commitItems("R74, R137.3", "feat: x"), ["R74", "R137.3"]);
  assert.deepEqual(commitItems("", "feat(r137,r92): a memory stop"), ["R137", "R92"]);
  assert.deepEqual(commitItems(null, "[R85] Read models"), ["R85"]);
  assert.deepEqual(commitItems(null, "Merge main"), []);
  assert.equal(commitPromptRef(" 1A2b3c4d "), "1a2b3c4d");
  assert.equal(commitPromptRef("c8fc4a90 build R138 after R137"), "c8fc4a90");
  assert.equal(commitPromptRef("keep building every open item"), null);

  // The hook says the id the log has, and says nothing it was not given.
  const hook = (
    JSON.parse(claudeSessionSettings(null)) as {
      hooks: { UserPromptSubmit: { hooks: { command: string }[] }[] };
    }
  ).hooks.UserPromptSubmit[0]!.hooks[0]!.command;
  const run = (input: object) =>
    execFileSync("sh", ["-c", hook], { input: JSON.stringify(input), encoding: "utf8" });
  assert.match(
    run({ session_id: "s", prompt_id: "fde7043c-927e-4956", prompt: 'say "prompt_id":"00000000"' }),
    /Prompt: fde7043c$/m,
  );
  assert.equal(run({ session_id: "s", prompt: "hello" }), "");
  assert.ok("statusLine" in JSON.parse(claudeSessionSettings('{"statusLine":{}}')));

  fs.rmSync(home, { recursive: true, force: true });
  console.log("prompt-reporter: ok");
}
void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
