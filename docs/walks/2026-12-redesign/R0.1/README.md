# R0.1 — session-start gate

Read with `npx tsx scripts/prd-capacity-check.ts` on 2026-12-10 at 15:12 UTC,
from inside the build session's sandbox on Loki Cloud. Output:
`gate-2026-12-10.txt`.

| Gate | Result | What the reading is worth |
|---|---|---|
| Session start (swap under 60%) | pass, "0%" | **Not a host reading.** The session runs in a sandbox whose `/proc/meminfo` says `SwapTotal: 0 kB`. The host's swap (72% at 11:00 by the PRD) cannot be read from here. The session was started by Loki's own admission, which applies the swap gate on the host (`LANE_MAX_SWAP_USED = 0.6`, `src/lib/agent-execution/lane-admission.ts`). |
| Disk for a heavy step (under 95%) | pass, 94% full, 9.5 GB free of 150 GB | A host reading (`df` of the home mount). **One point under the limit.** |
| Disk for the fallback verify (under 90%) | **fail**, 94% | The full `verify` and the release do not have room here until R0.1a frees space. |
| Memory (3 GB) and load | pass | Sandbox figures, not the host's. |
| Heavy-step lock | free | Read by file presence; not touched. |

Nothing was cleaned, moved or deleted to get these readings.
