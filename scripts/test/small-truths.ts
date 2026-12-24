/**
 * Small untrue lines of the live walks of 22 Dec 2026: rows named by a process
 * number (R121), a site called down since one look weeks ago (R123), and a
 * sign-in file replaced because it could not be read (R106).
 *
 * Run: npx tsx scripts/test/small-truths.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sitesDue } from "@/lib/atlas/sites-due";
import { HOME_INNER_SCRIPT } from "@/lib/home-terminal";
import { splitUnnamed } from "@/lib/machines/session-rows";

const claude = (tab: string, label: string | null = null) => ({
  tab,
  label,
  aiTool: "Claude Code",
});
const rows = splitUnnamed([
  claude("pid:1"),
  claude("Loki"),
  claude("pid:2"),
  claude("pid:3", "drills"),
  { tab: "pid:4", label: null, aiTool: "Codex" },
]);
assert.deepEqual(
  rows.named.map((r) => r.tab),
  ["Loki", "pid:3"],
);
assert.deepEqual(rows.unnamed, [
  "Claude Code is also open 2 times outside Loki",
  "Codex is also open once outside Loki",
]);

const now = Date.parse("2026-12-23T09:00:00Z");
const site = (
  projectId: string,
  ok: boolean | null,
  minutes: number,
  liveUrl: string | null = "x",
) => ({
  projectId,
  liveUrl,
  snapshot: ok === null ? null : { ok, checkedAt: new Date(now - minutes * 60_000) },
});
assert.deepEqual(
  sitesDue(
    [
      site("up, just seen", true, 30),
      site("up, long ago", true, 7 * 60),
      site("down, just seen", false, 2),
      site("down", false, 10),
      site("never", null, 0),
      site("no site", null, 0, null),
    ],
    now,
  ).map((s) => s.projectId),
  ["down", "never", "up, long ago"],
);

const home = fs.mkdtempSync(path.join(os.tmpdir(), "loki-home-inner-"));
const file = path.join(home, ".claude.json");
const inner = () =>
  spawnSync("/bin/sh", ["-c", HOME_INNER_SCRIPT], {
    env: { PATH: process.env.PATH, HOME: home, SHELL: "/bin/true" } as unknown as NodeJS.ProcessEnv,
    timeout: 20_000,
  });
inner();
assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).projects[home].hasTrustDialogAccepted, true);
fs.writeFileSync(file, '{"oauthAccount": {"half": ');
inner();
assert.equal(fs.readFileSync(file, "utf8"), '{"oauthAccount": {"half": ', "left as it was");
fs.rmSync(home, { recursive: true, force: true });
console.log("small-truths: ok");
process.exit(0);
