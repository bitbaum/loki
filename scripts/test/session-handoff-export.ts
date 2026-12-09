import assert from "node:assert/strict";
import { formatSessionHandoff } from "@/components/control/SessionHandoff";

assert.equal(
  formatSessionHandoff({
    next: ["Verify the deployment"],
    inProgress: [],
    completed: ["Added the first exercise"],
    facts: ["Tests: six focused checks passed"],
  }),
  [
    "# Last saved handoff",
    "",
    "## Next",
    "",
    "- Verify the deployment",
    "",
    "## Completed",
    "",
    "- Added the first exercise",
    "",
    "## Agent-reported run facts",
    "",
    "- Tests: six focused checks passed",
  ].join("\n"),
);

assert.equal(
  formatSessionHandoff({ next: [], inProgress: ["Check the merge"], completed: [], facts: [] }),
  "# Last saved handoff\n\n## In progress\n\n- Check the merge",
);

const saved = formatSessionHandoff(
  { next: ["Check the merge"], inProgress: [], completed: [], facts: [] },
  {
    tab: "heidi",
    git: {
      branch: "feature/workplace-path",
      recentCommits: ["abc123 Added the first exercise"],
      lastMsg: "",
      lastWhen: "",
      dirty: false,
      dirtyCount: 0,
      todayCount: 1,
      behindRemote: 0,
    },
  },
);
assert.match(saved, /Project: heidi\nBranch: feature\/workplace-path\nLatest observed commit:/);
