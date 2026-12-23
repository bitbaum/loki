// Pins the page an AI agent follows to connect itself to Loki
// (public/agent-setup/, served at /agent-setup/prompt.md).
//
// Why it earns a test: nobody at Loki reads these files again after writing
// them, and the reader is a program that does exactly what they say. Rename a
// tool, move the MCP address or the plugin's folder, and every new install
// breaks with nothing red here. So each fact the files repeat is checked
// against the place that owns it. The live install is checked weekly by
// .github/workflows/agent-setup-check.yml.
// Run: npx tsx scripts/test/agent-setup.ts
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_DOMAIN } from "@/config/brand";
import {
  MCP_LINK_ACCOUNT_URL,
  MCP_RESOURCE,
  MCP_SCOPES_SUPPORTED,
  MCP_TOOL_SCOPES,
} from "@/config/mcp";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p: string[]) => readFileSync(join(REPO, ...p), "utf8");

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "✓" : "✗"} ${name}`);
  if (!ok) failed++;
};

const prompt = read("public/agent-setup/prompt.md");
const market = JSON.parse(read("public/agent-setup/marketplace.json"));
const entry = market.plugins[0];
const root = entry.source.path as string;
const plugin = JSON.parse(read(root, ".claude-plugin/plugin.json"));

check("the marketplace points at a folder that holds the plugin", existsSync(join(REPO, root)));
check("marketplace and plugin agree on the name", entry.name === plugin.name);
check("the plugin connects to Loki's MCP address", plugin.mcpServers.loki.url === MCP_RESOURCE);
check(
  "the page adds the marketplace from its own address",
  prompt.includes(`marketplace add https://${APP_DOMAIN}/agent-setup/marketplace.json`),
);
check(
  "the page installs the plugin by its real name",
  prompt.includes(`plugin install ${plugin.name}@${market.name}`),
);
const mcpUrls = prompt.match(/https:\/\/\S*?\/api\/mcp/g) ?? [];
check(
  "every MCP address on the page is Loki's",
  mcpUrls.length > 0 && mcpUrls.every((u) => u === MCP_RESOURCE),
);
check("the page names the account sign-in", prompt.includes(MCP_LINK_ACCOUNT_URL));
for (const s of MCP_SCOPES_SUPPORTED) check(`the page explains ${s}`, prompt.includes(`\`${s}\``));

const skills = readdirSync(join(REPO, root, "skills"));
const texts = skills.map((s) => read(root, "skills", s, "SKILL.md"));
check("there are skills", skills.length > 0);
skills.forEach((s, i) => {
  check(`${s}: its name is its folder's`, texts[i].includes(`\nname: ${s}\n`));
  // Every session of everyone who installs this pays for the description.
  const description = /^description: (.+)$/m.exec(texts[i])?.[1] ?? "";
  check(
    `${s}: a description of at most 300 characters`,
    !!description && description.length <= 300,
  );
});
const named = new Set(
  [prompt, ...texts].flatMap((t) => t.match(/`(?:ask_loki|loki_[a-z_]+)`/g) ?? []),
);
check("tools are named", named.size > 0);
for (const t of named) {
  check(`${t} is a tool Loki has`, t.slice(1, -1) in MCP_TOOL_SCOPES);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
