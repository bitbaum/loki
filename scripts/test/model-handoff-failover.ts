import assert from "node:assert/strict";
import {
  formatRecoveryCountdown,
  isCoolingDown,
  parseAgentCooldown,
} from "../../src/lib/agent-cooldown";
import { resolveNextReadyAgent } from "../../src/lib/provider-switch";
import { envelopeFromProject, formatContinuationBrief } from "../../src/lib/session-handoff";
import { parsePrdChecklist, summarizePrdChecklist } from "../../src/lib/prd-checklist";

const NOW = Date.UTC(2026, 11, 9, 10, 0, 0);

// 1. Cooldown parsing & countdown formatting
const parsedHm = parseAgentCooldown("codex", "Usage limit reached. Resets in 4h 12m.", NOW);
assert.ok(parsedHm, "should parse explicit hour/minute reset");
assert.equal(parsedHm.estimated, false);
assert.equal(isCoolingDown(parsedHm, NOW), true);
assert.equal(formatRecoveryCountdown(parsedHm, NOW), "Recovers in 4h 12m");
assert.equal(formatRecoveryCountdown(parsedHm, NOW + 5 * 60 * 60 * 1000), "Ready now");

const parsed5h = parseAgentCooldown("claude", "Hit your 5-hour limit on this plan.", NOW);
assert.ok(parsed5h, "should parse 5-hour window limit");
assert.equal(parsed5h.estimated, true);
assert.equal(formatRecoveryCountdown(parsed5h, NOW), "Recovers in ~5h");

assert.equal(parseAgentCooldown("claude", "Tests passing on main.", NOW), null);

// 2. Fallback selection skips cooling-down runners
const pickReady = resolveNextReadyAgent(
  "codex",
  ["codex", "claude", "gemini", "grok"],
  { claude: parsed5h },
  ["claude", "codex", "gemini", "grok"],
  NOW,
);
assert.deepEqual(pickReady, { agentId: "gemini", allCoolingDown: false });

// When all alternatives are cooling down, picks the one recovering soonest
const shortCd = parseAgentCooldown("grok", "Rate limit, try again in 25 minutes.", NOW)!;
const pickSoonest = resolveNextReadyAgent(
  "codex",
  ["codex", "claude", "grok"],
  { claude: parsed5h, grok: shortCd },
  ["claude", "codex", "grok"],
  NOW,
);
assert.deepEqual(pickSoonest, { agentId: "grok", allCoolingDown: true });

// 3. Structured continuation brief separates observed facts from agent claims
const brief = formatContinuationBrief(
  {
    next: ["Implement C05 search filter"],
    inProgress: ["Verifying C04 PR"],
    completed: ["Shipped C04 correspondence focus"],
    facts: ["Tests: 14 passing"],
  },
  envelopeFromProject(
    {
      tab: "heidi",
      builderChannel: "cloud",
      git: {
        branch: "fix/contextual-chat-learning-actions",
        lastMsg: "fix(chat): keep correspondence actions focused",
        lastWhen: "2m ago",
        dirty: true,
        dirtyCount: 2,
        todayCount: 3,
        behindRemote: 0,
        recentCommits: ["abc1234 2026-12-09: fix(chat): keep correspondence actions focused"],
      },
    },
    {
      fromAgent: "codex",
      toAgent: "gemini",
      reason: "capacity_limit",
      prdRef: "docs/product/heidi-product-requirements.md",
      activeItem: "C04",
    },
  ),
);

assert.match(brief, /Project: heidi/);
assert.match(brief, /Machine: Cloud builder/);
assert.match(brief, /Handoff: Codex -> Antigravity/);
assert.match(brief, /Reason: Usage or rate limit reached/);
assert.match(brief, /PRD: docs\/product\/heidi-product-requirements\.md/);
assert.match(brief, /Active item: C04/);
assert.match(brief, /## Observed repository state/);
assert.match(brief, /Uncommitted changes: 2 file\(s\)/);
assert.match(brief, /## Next step \(agent-reported\)/);

// 4. PRD checklist parser & summary with runner + machine attribution
const prdMarkdown = `
- [x] C04: Keep correspondence actions focused [agent:codex] [machine:cloud] [pr:#513]
- [~] C05: Filter saved vocabulary by topic [agent:gemini] [machine:cloud]
- [ ] C06: Export weekly practice summary
- [!] C07: Push notification permission flow [agent:claude] [machine:local]
`;

const items = parsePrdChecklist(prdMarkdown);
assert.equal(items.length, 4);
assert.deepEqual(items[0], {
  id: "C04",
  title: "Keep correspondence actions focused",
  status: "done",
  ownerAgent: "codex",
  machine: "cloud",
  evidence: "#513",
});
assert.equal(items[1]?.status, "in_progress");
assert.equal(items[1]?.ownerAgent, "gemini");
assert.equal(items[3]?.status, "blocked");
assert.equal(items[3]?.machine, "local");

const summary = summarizePrdChecklist(items);
assert.equal(summary.total, 4);
assert.equal(summary.done, 1);
assert.equal(summary.inProgress, 1);
assert.equal(summary.blocked, 1);
assert.equal(summary.pending, 1);
assert.equal(summary.percent, 25);
assert.equal(summary.activeItem?.id, "C05");
assert.equal(summary.nextItem?.id, "C06");

console.log("model-handoff-failover tests passed");
