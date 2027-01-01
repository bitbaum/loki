# From merge to a live release

created_date: 2026-09-16
last_modified_date: 2027-01-01
last_modified_summary: Only a person starts a Loki Desktop release.

A pull request earns its verification in [CI](../../.github/workflows/ci.yml).
On a push to main, the tree check can reuse a verdict from the same tested
tree. [Deploy](../../.github/workflows/deploy.yml) starts with the merge and
waits until that commit's CI is green before it builds. The wait names the
repository, so `gh` does not have to infer it from the checkout.
Read those workflows for the current gates and fallback paths.

Confirm the shipped revision in the public
[release receipt](https://loki.orangecat.ch/.well-known/fleet-release.json)
and exercise the changed journey. Use the workflow runs for the same commit
to investigate any mismatch.

Loki Desktop publishes separately, and only when a person starts the release
workflow on a release tag: a merge, a version bump or a tag starts nothing. The [asset list](../../src/config/desktop-artifacts.json)
defines what the download page links to and what the publisher must serve.
The [desktop release workflow](../../.github/workflows/desktop-release.yml)
can reconcile the release matching main without another build. The
[scheduled check](../../.github/workflows/desktop-download-drift.yml) compares
the GitHub release with Loki's public download endpoints.
