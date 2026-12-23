/**
 * A runner that restarts reopens its agent sessions and never a plain shell:
 * a shell's key for the sealed key lane lives in memory only, so a shell
 * brought back after a restart would be one without its key.
 *
 * Runs the real tab memory (desktop/src/main/tab-memory.ts) on a file in a
 * temporary folder, with a fake launcher. Names and folders are made up.
 * Run: npx tsx scripts/test/shell-tab-restore.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as tabMemory from "../../desktop/src/main/tab-memory";

const SHELL_A = "loki-shell-0000abcd";
const SHELL_B = "LOKI-SHELL-0000FFFF";
const AGENT_TAB = "fake-project";

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "shell-restore-"));
  tabMemory.enableTabMemory(join(dir, "open-tabs.json"));
  tabMemory.rememberTab({ tab: SHELL_A, dir, agent: "shell" });
  tabMemory.rememberTab({ tab: AGENT_TAB, dir, agent: "codex" });
  tabMemory.rememberTab({ tab: SHELL_B, dir, agent: "shell" });

  await check("a restart reopens the agent session and no shell", async () => {
    const launched: string[] = [];
    const restored = await tabMemory.restoreTabs({
      isLive: () => false,
      launch: async (tab, _dir, agent) => void launched.push(`${tab}:${agent}`),
      sessionFor: async () => null,
    });
    assert.deepEqual(launched, [`${AGENT_TAB}:codex`]);
    assert.deepEqual(restored, [AGENT_TAB]);
  });

  await check("the shells are crossed off, so a later restart does not see them", () => {
    assert.deepEqual(
      tabMemory.rememberedTabs().map((t) => t.tab),
      [AGENT_TAB],
    );
  });

  await check("which remembered tabs are restored: by name and by kind", () => {
    const entry = (tab: string, agent: tabMemory.RememberedAgent) => ({ tab, dir, agent });
    assert.deepEqual(
      tabMemory
        .restorableTabs([
          entry(SHELL_A, "shell"),
          entry(AGENT_TAB, "claude"),
          // A shell-named tab is never restored, whatever it says it runs…
          entry(SHELL_B, "claude"),
          // …and neither is a shell under any other name.
          entry("not-a-shell-name", "shell"),
          entry("loki-shell-notes", "codex"),
        ])
        .map((t) => t.tab),
      [AGENT_TAB, "loki-shell-notes"],
    );
    assert.deepEqual(tabMemory.restorableTabs([]), []);
  });

  console.log(`\nshell tab restore: ${passed} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
