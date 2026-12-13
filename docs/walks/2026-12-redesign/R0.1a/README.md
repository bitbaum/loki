# R0.1a — capacity cleanup (Platform)

**Not done by this session, by design.** The PRD gives this item to Platform:
it removes files on the laptop and on Falkenstein, outside this session's
sandbox. The build session cannot see either machine's home directory beyond
its own worktree and has no right to remove anything there.

What this session measured (2026-12-10 15:12 UTC, `df -kP ~` on Loki Cloud):
150 GB total, 9.5 GB free, 94% full. No `df` before-and-after exists because
nothing was removed.

Still needed before the per-phase verify and R20: disk under 90% on the
machine that runs the fallback verify.
