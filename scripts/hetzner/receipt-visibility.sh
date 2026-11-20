#!/usr/bin/env bash
# Resolve whether a reusable self-host deploy should publish its package receipt.
# Public deployments fail closed if GitHub cannot establish visibility: a green
# deploy without the evidence needed for package promotion would be misleading.
set -euo pipefail

requested=${1:-auto}
repository=${2:-${GITHUB_REPOSITORY:-}}

case "$requested" in
  public) visibility=false ;;
  private) visibility=true ;;
  auto)
    if [[ -z "$repository" ]]; then
      echo "::error::GITHUB_REPOSITORY is required when receipt visibility is auto"
      exit 1
    fi
    # GitHub supplies this event for the workflow's own repository. Read its
    # typed visibility first: a metadata API quota must not block a built release.
    # A different repo, malformed payload or missing boolean is not evidence.
    visibility=$(node - "$repository" <<'JS'
const fs = require("node:fs");
try {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"));
  const repo = event.repository;
  if (typeof repo?.full_name === "string" &&
      repo.full_name.toLowerCase() === process.argv[2].toLowerCase() &&
      typeof repo.private === "boolean") {
    process.stdout.write(String(repo.private));
  }
} catch { /* Fall back to the authenticated repository lookup. */ }
JS
    )
    if [[ "$visibility" != true && "$visibility" != false ]]; then
      visibility=$(gh api "repos/$repository" --jq '.private' 2>/dev/null || true)
    fi
    ;;
  *)
    echo "::error::receipt-visibility must be auto, public, or private"
    exit 1
    ;;
esac

if [[ "$visibility" == true ]]; then
  echo 'public=false' >> "${GITHUB_OUTPUT:?GITHUB_OUTPUT must be set}"
  echo 'Public receipt omitted: repository is private.'
elif [[ "$visibility" == false ]]; then
  echo 'public=true' >> "${GITHUB_OUTPUT:?GITHUB_OUTPUT must be set}"
else
  echo '::error::Could not establish repository visibility; refusing a deploy without its required receipt. Set receipt-visibility explicitly in the app workflow.'
  exit 1
fi
