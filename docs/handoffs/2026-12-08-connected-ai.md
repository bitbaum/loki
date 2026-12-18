Last verified: 2026-12-08

# Connected AI and predictable plans

## User objective

Connect a provider account once in any participating app; other apps signed in
with the same OrangeCat identity offer that connection, name where it was added
and explain why it is available. No repeated key creation or pasting. Central
dashboard shows per-app/provider use, grants, remaining allowances and enforceable
caps. Plans, payment, subscription, BYOK and limit experiences are shared packages
across launch candidates, including Loki, Heidi, OrangeCat, Solon, Substrata and
BiasLens; inspect the AI package's registered adopters for further candidates.

## Decisions and acceptance

- Heidi is the active application; Loki is the initial central connection host: its
  encrypted user-model-key store and OrangeCat delegation already exist. Keep
  keys there, never in ID tokens, browser URLs, or downstream apps.
- Authentication does not grant spending. Per-app permission is revocable and
  bounded. Discovery explains provider, original app and connection date.
- Packages own behavior and UI: ai-kit for connection contracts, metering and
  requests; accountkit for identity/OAuth; chatkit for model connection controls;
  paykit for plans, checkout and billing state. No new repository.
- Common anatomy and terms, not identical product prices or entitlements.
  A personal provider connection and a product subscription are distinct.
- Reserve before calling a provider under an account-wide DB transaction;
  concurrent calls cannot overspend. Unknown cost/usage must not count as zero.
  Provider limits are an additional backstop, not a substitute for app caps.
- External sites require resource/audience-bound OAuth permissions. Never hand
  third parties the existing OrangeCat/Loki shared HMAC secret, accept arbitrary
  actor ids, or treat an ordinary login token as an inference grant.
- Dashboard shows requests, model, app, tokens, priced/unknown costs, limits,
  provider failures and last use; no prompt or response logging by default.

## Design brief

Who: a person connecting a provider or checking what their apps cost.
Feeling: calm.
Direction: house (existing semantic design tokens, monochrome actions).
Hero: remaining allowance and the app using it.
Leave out: decorative cards, unexplained token jargon, surprise annual billing,
duplicate key forms, and invented prices or provider balances.

## Queue (one active application)

1. Finish Heidi everyday tasks: automatic translation, complete email/message
   drafts, clarification before invented consent, context retention and appropriate
   language. Verify, forge merge, deployment and changed journey.
2. Complete shared package source reconciliation and release: ai-kit connection
   contracts/budgets, chatkit controls/dashboard, accountkit delegated permissions,
   paykit consistent plans/billing. Preserve newer published APIs.
3. Loki durable gateway/dashboard, then OrangeCat resource-bound consent and
   existing relay migration. Never expose raw keys to consumers.
4. Heidi central-key discovery/use, then Substrata, Solon, BiasLens and further
   launch candidates. One application at a time, canary rollout gate, verify,
   deployed SHA, health and feature checks for each.
5. Preserve product-specific prices/tiers. Monetization decisions are deferred;
   working plumbing, safety and user control take priority.

## Evidence and current work

2026-12-08: live Heidi/GitHub/Gitea revision 03c4c54. Saved chat audit covered
38 conversations / 231 messages. No private transcripts copied to this file.
Loki has encrypted xAI and Anthropic connections for the owner's linked account;
xAI is enabled for OrangeCat, Anthropic is not. No consent flags changed.
Loki already implements /api/orangecat/model with opt-in and a request-count cap,
but not general third-party grants or a per-app monetary ledger.

Source currency discrepancy verified via git fetch and npm on 2026-12-08:
ai-kit main 1.32.0 vs published 1.37.1; chatkit main 0.46.0 vs published 0.50.0;
paykit main 0.5.0 vs published 0.7.0. Published artifacts are newer than both
GitHub main and the Gitea mirror. Preserve their features before any release.
ai-kit published source is in its tarball; chatkit/paykit source requires
recovery or reconciliation rather than a version bump over old code.

## Current checkpoint (verified 2026-12-08)

- ai-kit: PR https://github.com/bitbaum/ai-kit/pull/121 merged by Forge to
  92bfc8e; immutable tag v1.38.0 pushed. Published 1.37.1 source preserved.
  New explicit grants, model allowlists and account/app reservations are
  checked (454 Node +31 Vitest tests), but require a durable serialized host
  adapter. Artifact ready at /tmp/connected-ai-ready/bitbaum-ai-kit-1.38.0.tgz.
  The official Publish dispatch returned HTTP 403. Registry still 1.37.1.
  Local publication without GitHub attestation requires the owner's pending
  explicit exception; do not infer approval. No consumer upgrade.
- ChatKit: PR https://github.com/bitbaum/chatkit/pull/120 merged by Forge to
  99e80c6, tag v0.51.0 pushed. Restored published 0.50 APIs before extension;
  source included in future artifacts. Discovery/review and usage/revoke UI,
  44px targets; full verify plus exact-tree record passed (281 unit tests,
  all seven browser drivers). Official Publish dispatch also returned 403;
  registry still 0.50.0. No application integration yet. Prepared immutable
  artifact: /tmp/connected-ai-ready/bitbaum-chatkit-0.51.0.tgz, SHA1
  c9296bfcb949e8ca2c7d7aa627773fb51d6d1816 (314 entries, source included).
- Heidi: feat/everyday-chat pushed at bb8060a5. Its detailed handoff is
  docs/handoffs/2026-12-08-everyday-chat.md in that branch. Automatic tasks,
  complete drafts/context retention, explicit sender roles, learner-language
  explanations, validated task metadata and local generic-reply clarification.
  First complete run: 3943/3946 passing. Three grounding/variety ownership
  checks fixed; all 43 affected tests and 669 chat/API/variety tests passed.
  Fresh exact-tree record-verify is running as tool session 52299, log
  /tmp/heidi-everyday-record-verify.log; underlying log
  /home/g/forge-verify-logs/record-heidi-fe697d223b8d.log. Do not open its PR
  or claim green until that finishes. It is not deployed.
- AccountKit: feat/connected-ai pushed at 63882d9, proposed 0.36.0.
  Restored all published 0.35 runtime features before extension (normalized
  runtime comparison identical), added JOSE-backed resource access-token
  verification. Stable locked JOSE 6.2.12 retained, no age-policy exception or
  unrelated dependency updates. 28 focused account/DB/security tests pass,
  build/types/lint/docs pass. Full record-verify queued behind Heidi, tool
  session 20188, /tmp/accountkit-connected-record-verify.log. No PR until green,
  no release or consumer adoption. Detailed checkpoint is in that branch.
- Loki: this checkpoint only on feat/connected-ai. No gateway, OAuth,
  migration or dashboard adapter. accountkit/paykit source recovery and
  delegated access remain outstanding. No other application implementation
  has started. No prices, keys, permission flags or migrations changed.

## Remaining acceptance

1. Complete Heidi record-verify, open non-draft PR and let Forge merge.
   Verify serving SHA, health and the changed chat journey after deploy.
2. Release shared packages through the verified publisher, or only with the
   explicit owner-approved exception. Consumer changes still require central
   canary/rollout gates; neither tag nor merged PR establishes adoption.
3. Reconcile accountkit 0.35 and paykit 0.7 published features before extending
   older remote main. Then durable Loki gateway/ledger, resource-bound consent,
   central dashboard and one-at-a-time app adoption as listed in the queue.
4. Respect existing design handoffs and BiasLens appearance; no unrelated
   Loki/Solon redesign under this task. Monetization decisions remain deferred.

Gateway migration constraints: do not invent legacy key provenance when an
original app was not recorded; distinguish vault storage from original entry.
App caps are not provider balances. Existing OrangeCat sharing flags do not
approve a new app. Separate accounts remain separate until explicitly linked
through the same OrangeCat identity; never join by email. Preserve current plan
entitlements; distinguish provider bills from product allowances. Review access
must identify provider/model, recipient app, scope and limits before enabling.
Pending calls may settle after revocation; retain their charges/reservations.

Use current forge-ops record-verify.sh on a committed clean tree through the
fair machine queue. Never fabricate a receipt from partial logs. The completed
ChatKit receipt is /home/g/forge-verify-receipts/chatkit/b4d884967c7a4bce034bc094a83e4a5e995403bf.

This Loki checkpoint remains an explicitly unfinished local file, not a shipped
feature. Preserve it as a patch if the session stops before Loki's own gate.

## Direct-use boundary (verified 2026-12-08 via source)

`src/db/queries/user-model-keys.ts:listBuildEngineKeys` opens opted-in keys
for a private builder's CLI environment. Calls made directly there (or elsewhere
with the same provider key) bypass a gateway ledger. Do not label gateway
limits as provider-account-wide spend protection. The dashboard must distinguish
managed connected-app usage from direct/unmetered use, show this existing
permission, and offer its revocation. Strict coverage requires routing the
execution path through metered inference or using the provider's own limits;
never claim such coverage from a local reservation alone. No builder permission
was changed.

npm publication recovery: local npm whoami returned 401. Two web-login attempts
were offered through the normal CLI; neither completed and both fell back to
username prompts (the first exited with an npm error, the second was cancelled).
The offered URLs are no longer pending valid login attempts. Do not ask for
passwords or paste credentials into chat. Restore normal npm authorization or
the official publisher before attempting publication.
