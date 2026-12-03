# fix(security): widget boot takes its fcw_ token in a header, not the URL

Branch: `fix/widget-boot-bearer` (820ef163).

`/api/widget-boot` accepts `Authorization: Bearer fcw_*` or a POST body; the widget sends the header. The `?token=` query stays as a logged fallback for cached bundles, with a removal TODO for 2026-12-17. Header-borne verdicts are not shared-cacheable.

Test: `scripts/test/widget-boot-token.ts`.


🤖 Generated with [Claude Code](https://claude.com/claude-code)
