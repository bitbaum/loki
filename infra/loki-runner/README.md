# Runner limits

A runner reads `/etc/loki-runner/limits.json` (or the file named by
`LOKI_RUNNER_LIMITS_FILE`). Nothing installs it: copy `limits.example.json`
there and change it. It is read at each check, so no restart is needed.

| Key | Meaning | Without a file | Environment override |
|---|---|---|---|
| `max_lanes` | Sessions working at once | 2 | `LOKI_LANES_WORKING_MAX` |
| `max_swap_pct` | Swap share worth reporting (holds nothing) | 60 | `LOKI_LANE_MAX_SWAP_PERCENT` |
| `min_mem_avail_mb` | Free memory a new session needs | 3072 | `LOKI_LANE_MIN_MEMORY_MB` |
| `lane_mem_limit_mb` | Memory one session may hold | 4608 | `LOKI_BOX_MEMORY_MAX` |
| `opt_in` (optional) | Takes queued work | yes on a server, no on a person's computer | |
| `kind` (optional) | `server`, `laptop`, `tlonix`, `orbis` | from the runner | |

The four numbers are required together; an invalid file is ignored, said once in
the log, and reported as `limits_source: "default"`.

Precedence: environment (including what was set on Compute) > file > default.
