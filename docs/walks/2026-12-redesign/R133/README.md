# R133 — Live gaps after #1899

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Watch-only disk copy says Loki cannot clean; Claude launch passes --effort; CI gate job fails when a needed job fails.

The live check of #1899 found Compute, Earlier, New session and Settings gaps.
This change closes those gaps. Screenshots at 390 and 1920 sit beside this file
when the walk is saved.

## What changed

- Compute lists recent GitHub Actions jobs, or says GitHub could not be read.
- Tool state uses one label, and a reset without a year is not 2001.
- Swap by product is always named, even when the runner has not reported it.
- What is going on is a summary. A PRD that cannot be read says where Loki looked.
- Earlier rows keep a real folder. A title click opens details and sends nothing.
- New session has its own Effort field, and project names keep capitals and hyphens. A chosen effort reaches Claude as `--effort` and Codex as `model_reasoning_effort`.
- Settings dates follow the viewer's locale.
- A nearly full disk names leftover worktrees when Loki can clean. A machine Loki cannot clean says so. Nothing is deleted from this change.
- The CI `gate` job fails when check, unit or budget fails, after it writes `forge/verify`.
