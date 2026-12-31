# Agents

<!-- fleet:rules:begin — generated from bitbaum/fleet templates/agent-rules.md; edit it there, not here -->

## Org rules

Read `bitbaum/fleet` `AGENTS.md`, `SHARED.md` and the registers it names before
inventing a host, a name, a page or a shared behaviour. Do not copy their facts
into this file.

- **Packages first.** If a `@bitbaum/*` package (or `bip-kit`, `limitkit`,
  `threadkit`, `ai-forms`) already does it, use it and fix a defect in the
  package, not in this app. Every chat is `@bitbaum/chatkit`, every search box
  `@bitbaum/searchkit`, every chart `@bitbaum/chartkit`, accounts
  `@bitbaum/accountkit`, model calls `@bitbaum/ai-kit`. Review this product's
  `package-plan.json` before building anything. When a second product needs
  what one product built (a map, a globe, a calculator), extract it into a
  package before writing the second copy.
- **The experience belongs to the package.** Anywhere a person types words
  there is a microphone (`@bitbaum/chatkit`: `Composer`, `DictationField`);
  articles are `@bitbaum/writingkit/react`, comments are chatkit's
  `CommentThread`, header, menu, tab bar and footer are `@bitbaum/sitekit`,
  every walkthrough or tour is `@bitbaum/sitekit/guide`.
  Apps own brand, words and backend, not the behaviour or the layout. If a
  component cannot do what the product needs, extend the package in the same
  session (fleet `AGENTS.md`, "The experience belongs to the package").
- **A gap is a task, not an answer.** Never end the work, or a reply, at "not
  supported" or "not available". When a source cannot be read or a case does
  not fit the model, find another way (another format or publisher, the
  official tool measured, the model extended) and do it. What truly cannot be
  done yet is tracked with its plan, never presented as a limit of the product.
- **Work from the plan, and keep it true** (the owner, 2026-12-26). The plan is
  `docs/prd/<name>/PRD.md` where there is one, else `ROADMAP.md`. Read it
  before you start; with Loki's tools connected, `loki_plan_read` shows it with
  the owner's newest changes. In the same pull request, tick what you finished
  and write in what was decided or added. End a commit message with
  `PRD: <item ID>` where the item has one, or `PRD: none, <why>`. Loki lists
  what was built and is in no plan.
- **We improve as we work.** Every session leaves the system better at the
  next one. When something fails, fix the cause where it lives (package,
  template, check, prompt, these rules) and add the check that would have
  caught it. Before building what a lab already ships (Claude, ChatGPT, Grok,
  Gemini, Cursor), study how theirs works and take the good parts. Write what
  the next agent needs where it will read it, dated (fleet `AGENTS.md`, "We
  improve as we work").
- **We only pay when somebody pays us** (the owner, 2026-12-23). A person's own
  AI key pays for itself: we are the plumbing. A subscriber's models are paid
  out of what they paid, never more. Everybody else gets free models and a
  clear offer to subscribe or bring a key. No spending on free users, tools or
  ads until the owner sets a loss budget in the back office
  (`@bitbaum/adminkit/spend`, `AiMoney`); do not propose any. Never write a
  second set of these limits in an app (fleet `AGENTS.md`, "Money").
- **Every page leads to an action.** What a reader learns, they can act on
  from the same screen: file, pay, apply, compare, ask, contact.
- **One shape per kind.** Things of the same kind look the same and sit in the
  same place (fleet `AGENTS.md`, "One shape per kind").
- **Designed, not generated.** Before building or restyling a screen, follow
  the `bitbaum-design` skill in `@bitbaum/design-tokens` (from 1.8.0:
  `.claude/skills/bitbaum-design` after `pnpm exec design-tokens-skill`, or
  `node_modules/@bitbaum/design-tokens/skills/bitbaum-design/SKILL.md`): one
  art direction, built on the tokens, then screenshotted with its `look.mjs`
  and fixed until it holds up. A visual pull request carries its screenshots.
- **GitHub Actions is CI and deploy** (decided 2026-12-23). Checks and deploys
  run on GitHub Actions. Gitea is an optional mirror.
- **One big PR per deployable unit.** Batch related work. Merge only when
  checks are green and the PR has no hold label. No duplicate CI runs. Open a
  non-draft pull request and leave it. Never merge by hand, through the merge
  API, with `--auto` or with an admin bypass. Never force-push a shared
  branch. Never use `--no-verify`.
- **Open source by default.** Existing public repos stay public. Private data
  (legal case, finances, other people's details, secrets) never goes in a repo.
- **Nothing made up.** A fact on a page or in a doc needs a source that was
  opened; where there is none, the line is removed or softened. A gap is
  filled with sourced data, never with a guess.
- **Bitcoin orange is for Bitcoin and top-of-funnel actions only.**
- **No model identifier** in anything pushed to a repository.
- Before you finish, run `node <fleet>/scripts/ci/docs-truth-audit.mjs --dir .`:
  the same check the sweep runs on every pull request.

<!-- fleet:rules:end -->

Repo-only notes live below this line.

- This product was created from `bitbaum/fleet` `templates/app`. Improvements
  that every product needs go there first, then here.
- Run: `pnpm install`, `pnpm dev`. Done means `pnpm run verify` is green
  (format, lint, typecheck, unit tests, build — the list lives in
  `package.json` and nowhere else); CI runs it verbatim, plus
  `pnpm run test:integration` against a real Postgres.
- **Security and privacy are not negotiable.** The CSP in `lib/security.ts`
  stays nonce-based with `strict-dynamic` and `connect-src 'self'`; secrets at
  rest are sealed (`lib/secrets.ts`); no API returns a secret; nothing logs a
  person's data (ESLint refuses `console.log`). Loosening any of these needs a
  reason written next to the change.
- Accounts are this app's own (better-auth, `lib/auth/`). Every method is
  shown only when its env is set — `lib/auth/methods.ts` decides, and its test
  pins it. A role is never chosen by the person it describes; `pnpm run
role:grant` changes it. People may be pseudonymous: never require a real name.
- Rate limits are limitkit, keyed on the proxy's hop (`lib/limits.ts`). Never
  key on the first `X-Forwarded-For` entry.
- Every string a reader sees is in `messages/en.json`, `de.json`, `fr.json`;
  `pnpm run check:messages` (`langkit check`, part of `verify`) fails on a
  missing, extra or empty key, a dropped `{argument}` or `<tag>`, a plural
  without a form the language needs, or a ß in German. German uses Swiss spelling (ss,
  never ß). Link with `@/i18n/navigation`, never `next/link`.
- Schema changes: edit `lib/db/schema.ts`, `pnpm run db:generate`, review the
  SQL in the PR. The box applies new migrations forward-only and refuses
  destructive ones.
- The model call is `@bitbaum/ai-kit` `complete()` (`lib/ai.ts`). No vendor
  SDK, no hand-rolled fetch to a model, no pinned model id.
- `ROADMAP.md` and `CHANGELOG.md` are the public record; they ship with the
  build and `/roadmap` and `/changelog` render them. A user-facing
  change adds a changelog line in the same pull request.
- Installed is not used: `lib/wired.test.ts` fails when a component is on no
  page, and `/api/health` lists under `off` what is built but not switched on.
- The header, the phone's tab bar and the account corner are sitekit's and
  accountkit's (`components/Masthead.tsx`); a product changes the destinations
  and the tokens, not the structure (fleet `SHARED.md`, "What every product
  starts with").
- Every secret the app reads is named in `.env.example`.

For shared authentication behavior, fix the source in `@bitbaum/accountkit`,
test and release it there, then update consumers. Apps retain roles, tenant
policy, identity migration and domain authorization. Shared chat behavior is
fixed in `@bitbaum/chatkit`; shared model/provider behavior is fixed in
`@bitbaum/ai-kit`. Do not copy a shared implementation into an app to work
around a package defect.
