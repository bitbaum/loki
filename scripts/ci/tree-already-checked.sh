#!/usr/bin/env bash
# Prints "true" when the files at <sha> are exactly the files GitHub already
# checked on the pull request that produced it, otherwise "false".
#
# A squash merge of a branch that was checked against the current main has the
# same tree as the test merge GitHub checked, so checking it again is the same
# run twice (10 min 11 s after loki#1813). If main moved in between, the trees
# differ and nothing has tested this combination: say "false" and check it.
# Any question that cannot be answered is "false".
#
#   tree-already-checked.sh <owner/repo> <sha>
set -uo pipefail
repo="${1:?repo}" sha="${2:?sha}" GH="${GH_BIN:-gh}"
no() { echo "$*" >&2; echo false; exit 0; }

head=$("$GH" api "repos/$repo/commits/$sha/pulls" --jq '.[0].head.sha' 2>/dev/null) || no "no pull request answer"
[ -n "$head" ] && [ "$head" != null ] || no "not from a pull request"
# The gate job's verdict names the test merge it passed: "GitHub check passed on merge <sha12>".
tested=$("$GH" api "repos/$repo/commits/$head/statuses" \
  --jq '[.[]|select(.context=="forge/verify")]|first|select(.state=="success")|.description' 2>/dev/null) || no "no verdict answer"
tested=$(grep -oE '^GitHub check passed on merge [0-9a-f]{12}' <<<"$tested" | grep -oE '[0-9a-f]{12}$') || no "GitHub did not check this pull request"
a=$("$GH" api "repos/$repo/commits/$tested" --jq .commit.tree.sha 2>/dev/null) || no "the tested merge is gone"
b=$("$GH" api "repos/$repo/commits/$sha" --jq .commit.tree.sha 2>/dev/null) || no "cannot read this commit"
[ -n "$a" ] && [ "$a" = "$b" ] || no "main moved since the check: these files were never tested together"
echo "the same tree as the checked merge $tested" >&2
echo true
