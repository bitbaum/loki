# From merge to a live release

A pull request earns its verification in [CI](../../.github/workflows/ci.yml).
On a push to main, the tree check can reuse a verdict from the same tested
tree. [Deploy](../../.github/workflows/deploy.yml) can start alongside CI.
Read those workflows for the current gates and fallback paths.

Confirm the shipped revision in the public
[release receipt](https://loki.orangecat.ch/.well-known/fleet-release.json)
and exercise the changed journey. Use the workflow runs for the same commit
to investigate any mismatch.

Loki Desktop publishes separately. The [asset list](../../src/config/desktop-artifacts.json)
defines what the download page links to and what the publisher must serve.
The [desktop release workflow](../../.github/workflows/desktop-release.yml)
can reconcile the release matching main without another build. The
[scheduled check](../../.github/workflows/desktop-download-drift.yml) compares
the GitHub release with Loki's public download endpoints.
