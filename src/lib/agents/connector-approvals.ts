/**
 * When Codex asks before a connector (an app such as GitHub or Gmail) acts for
 * the account (R58), from its own settings file. OpenAI's reference names the
 * values and does not define them, so they are shown as Codex writes them:
 * https://developers.openai.com/codex/config-reference.md (read 23 Dec 2026).
 */
const MODES = ["auto", "prompt", "writes", "approve"];

/** "approve; github: prompt", or null when the file says nothing. Pure. */
export function connectorApprovals(toml: string): string | null {
  const found: string[] = [];
  let section = "";
  for (const line of toml.split(/\r?\n/)) {
    const header = /^\s*\[([^[\]]+)\]\s*(?:#.*)?$/.exec(line);
    if (header) section = header[1]!.replace(/["'\s]/g, "");
    const app = /^apps\.([\w-]+)$/.exec(section)?.[1];
    const mode = /^\s*default_tools_approval_mode\s*=\s*["'](\w+)["']/.exec(line)?.[1];
    if (!app || !mode || !MODES.includes(mode)) continue;
    if (app === "_default") found.unshift(mode);
    else found.push(`${app}: ${mode}`);
  }
  return found.length ? found.slice(0, 6).join("; ") : null;
}
