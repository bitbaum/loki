# Every other project's unfinished work (2026-12-18)

The companion to [2026-12-18-open-work.md](2026-12-18-open-work.md), which
covers loki. Same cleanup, same method, for the other bitbaum repos that had
more than their default branch. Correct this file in place when a row is
settled. Don't start a second list.

## What was done on 2026-12-18

- **Local:** every uncommitted or unpushed change on the old laptop
  (`g-latitudee7470`) was pushed to `salvage/2026-12-18/*` in its own repo,
  after it was checked against GitHub. Then 87 worktrees whose work was on
  GitHub were removed. Kept on purpose: worktrees of live sessions, Loki
  Desktop's own `~/.loki/worktrees`, Codex's `~/.codex/worktrees`, and
  `~/dev/loki-scripts` (the `agent-projects-sync` timer runs from it).
- **GitHub:** 40 branches whose work was already on the default branch
  (at least 97% of their substantive added lines present there, with
  `git merge-tree` and a line comparison) were tagged
  `archive/2026-12-18/<branch with / as ->`. Each tag was checked against the
  branch tip, and then the branch was deleted. substrata #427 (100% on main)
  was closed with a note. To bring one back:
  `git push origin archive/2026-12-18/<name>:refs/heads/<branch>`.
- **Not on GitHub, on purpose or still to settle:** `forge-ops` lives only on
  Gitea (keys to the box stay off GitHub). `studio` exists only as a bundle on
  the box: `/home/ubuntu/backups/salvage-2026-12-18/studio-2026-12-18.bundle`,
  4 commits. It needs the owner's yes before a repository is created for it.
  `bitbaum/nerd` holds only `salvage/2026-12-18/nerd-main`.

## The 68 branches still open

"In main" is the share of the branch's substantive added lines already on
the default branch. Rule for each row:

- **`salvage/2026-12-18/*` (41):** work that existed only on a laptop until
  today. The project's next session reads it, then either finishes it into a
  pull request or archives it like the rest, with one line here saying which.
- **Open PR (4):** the project's session continues it. Two are Loki runs that
  stopped before committing (causius #215, solon #704), so read them before
  you trust them.
- **Everything else:** an older branch with no PR, or a closed one. It was
  closed for a reason; archive it unless reading it shows unfinished work
  someone still wants.

| Repo | Branch | In main | PR | Last commit | Last commit says |
| --- | --- | --- | --- | --- | --- |
| heidi | `salvage/heidi-55b6912a-2026-12-11` | 96% | noPR | 2026-12-07 | feat(stammtisch): purge decided table reports after the moderation ret |
| heidi | `salvage/2026-12-18/heidi-agent-afbef0b56d71dfb6a` | 96% | noPR | 2026-12-15 | fix(profile): one getDictionary import in the guided path section (bot |
| heidi | `salvage/2026-12-18/heidi-agent-a70bd174a5e691b28` | 96% | noPR | 2026-12-15 | feat(exchange): private partner calls, WebRTC with signalling through  |
| heidi | `salvage/2026-12-18/heidi-agent-a65a075070460f31e` | 96% | noPR | 2026-12-15 | fix(i18n): fr retention line without «assez» (the -ez pattern reads it |
| heidi | `claude/register-ladders-body-terms` | 96% | noPR | 2026-12-13 | feat(practice): polite-register questions, health ladders and path; B2 |
| heidi | `claude/r2-review` | 96% | noPR | 2026-12-17 | Mastery plans: keep only real subjects' plans in the memo |
| heidi | `claude/course-de-ch` | 96% | noPR | 2026-12-16 | Swiss Standard German: sixteen scenes, seven guided paths and a word l |
| heidi | `salvage/2026-12-18/heidi-agent-ada0ccfc39fafa7c5` | 95% | noPR | 2026-12-15 | feat(chat): the profile's correction style goes with every message int |
| heidi | `salvage/2026-12-18/heidi-agent-a574778ab6484cea1` | 95% | noPR | 2026-12-15 | fix(i18n): the dialogue game's strings address one reader, never a plu |
| heidi | `salvage/2026-12-18/heidi-agent-a41868818499c7a04` | 95% | noPR | 2026-12-15 | Merge claude/heidi-paths-and-checks into claude/heidi-prd-all |
| heidi | `claude/smart-practice` | 95% | noPR | 2026-12-16 | Work context in rounds: measured, and the personas note updated |
| heidi | `claude/r2-voice` | 95% | noPR | 2026-12-17 | A seam for pre-generated audio: «Listen» plays a server file first |
| heidi | `claude/heidi-paths-and-checks` | 95% | noPR | 2026-12-15 | feat(prepare): register /prepare as a private route and audit its layo |
| heidi | `claude/engine-2` | 95% | noPR | 2026-12-17 | Review voices: the scene is looked up in the request's course |
| heidi | `claude/multi-course` | 94% | noPR | 2026-12-16 | Swiss Italian and Swiss French name their own «municipality» scene |
| heidi | `claude/games` | 94% | noPR | 2026-12-16 | Play: all three ways to play on a phone's first screen |
| heidi | `claude/course-rm` | 94% | noPR | 2026-12-16 | Romansh: «ed» before a vowel, and the checklist a Romansh reviewer wor |
| heidi | `salvage/heidi-release-exec-2026-12-11` | 93% | noPR | 2026-12-06 | Merge pull request #497 from bitbaum/fc/ux-pass |
| heidi | `salvage/2026-12-18/heidi-interesting-wescoff-5d67c4` | 93% | noPR | 2026-12-18 | chore(salvage): uncommitted work in heidi-interesting-wescoff-5d67c4 o |
| heidi | `salvage/heidi-6a57b0b8-2026-12-11` | 92% | noPR | 2026-12-06 | feat(i18n): the new plans, difficulty, progress and menu words in seve |
| heidi | `salvage/2026-12-18/heidi-agent-abbf6cf505139ba48` | 92% | noPR | 2026-12-15 | feat(situations): a spoken turn loop inside the run's speak step (S08) |
| heidi | `salvage/2026-12-18/heidi-agent-aa4f0c132f765c8e6` | 92% | noPR | 2026-12-15 | fix: keep generic menu type, no unused param in pool fallback, safer t |
| heidi | `claude/simplicity` | 91% | noPR | 2026-12-16 | My space, from the owner's phone: eight faults |
| heidi | `claude/course-it-ch` | 91% | noPR | 2026-12-16 | Swiss Italian: «La» as the courtesy clitic in the office call |
| heidi | `salvage/heidi-release-5e66131-2026-12-11` | 90% | noPR | 2026-12-06 | hotfix(exchange): OR logic, a list hit is rude whatever the model says |
| heidi | `salvage/2026-12-18/heidi-agent-a1f55eb0c81784f9f` | 90% | noPR | 2026-12-15 | feat(home): one next action on Home and Practice, from one selector (L |
| heidi | `claude/course-fr-ch` | 90% | noPR | 2026-12-16 | Swiss French: a gloss that claims no recipe |
| heidi | `salvage/heidi-24ac4106-2026-12-11` | 89% | noPR | 2026-12-06 | feat(exchange): fix-my-text and suggest-a-reply ask Groq only, with no |
| heidi | `salvage/heidi-4f2b2825-2026-12-11` | 81% | noPR | 2026-12-11 | salvage: uncommitted work saved from Loki session copy heidi-4f2b2825  |
| heidi | `salvage/2026-12-18/heidi-agent-a1bcb69c7e86e5a3e` | 78% | noPR | 2026-12-15 | feat(variety): recognition lesson type for Bernese, shipped empty (A08 |
| heidi | `next` | 74% | #507 MERGED (tip newer) | 2026-12-09 | feat(heidi): Zürich appointment pilot (#515) |
| heidi | `claude/chat` | 69% | noPR | 2026-12-16 | Chat: Share a phrase as a public page, behind HEIDI_SHARE_PAGES (SH01, |
| heidi | `salvage/2026-12-18/heidi-simulated-learner-pilot` | 12% | noPR | 2026-12-18 | chore(salvage): uncommitted work in heidi-simulated-learner-pilot on t |
| causius | `feat/investors-and-settlement-eval` | 96% | #197 CLOSED | 2026-12-09 | feat: add Causius investor data room and multi-market settlement eval  |
| causius | `salvage/causius-c35f54ad-2026-12-11` | 95% | noPR | 2026-12-07 | fix(copy): Matter copy within budget |
| causius | `feat/profile-hub` | 95% | #198 CLOSED | 2026-12-09 | feat: upgrade signed-in profile page into a personal legal and privacy |
| causius | `batch/causius-dogfood-4` | 94% | #194 CLOSED | 2026-12-07 | Loki: the agent's changes for run 04a46565 (it stopped before committi |
| causius | `batch/causius-round5` | 0% | #215 OPEN | 2026-12-17 | Loki: the agent's changes for run 30b33573 (it stopped before committi |
| orangecat | `salvage/2026-12-18/orangecat-lint-staged-stash` | 93% | noPR | 2026-12-08 | WIP on feat/wall-multi-image-link-preview-studio: cf6bff013 fix(seo):  |
| orangecat | `salvage/orangecat-50c34b2f-2026-12-11` | 88% | noPR | 2026-12-02 | Merge branch 'fc/pr-triage-2026-12-02' into fc/integration-local |
| orangecat | `salvage/orangecat-041c6cf8-2026-12-11` | 76% | noPR | 2026-12-11 | salvage: uncommitted work saved from Loki session copy orangecat-041c6 |
| orangecat | `salvage/orangecat-8056ccc0-2026-12-11` | 74% | noPR | 2026-12-11 | salvage: uncommitted work saved from Loki session copy orangecat-8056c |
| orangecat | `salvage/orangecat-7232181a-2026-12-11` | 8% | noPR | 2026-12-02 | Merge branch 'docs/pr-triage-2026-12-02' into integ |
| orangecat | `salvage/orangecat-3bf58860-2026-12-11` | 2% | noPR | 2026-12-06 | Loki: the agent's changes for run 627ad0a0 (it stopped before committi |
| orangecat | `salvage/2026-12-18/orangecat-docs-loki-token-limits-article` | 0% | noPR | 2026-12-18 | chore(salvage): uncommitted work in orangecat-docs-loki-token-limits-a |
| orangecat | `docs/loki-token-limits-article` | 0% | noPR | 2026-12-09 | docs(blog): draft 'building without token limits in Loki' (unpublished |
| solon | `salvage/solon-b9291925-2026-12-11` | 93% | noPR | 2026-12-02 | fix(law): reliable ask with one retry, cited sources, no prompt wordin |
| solon | `salvage/solon-405498fd-2026-12-11` | 90% | noPR | 2026-12-02 | fix(i18n): activity sentences and law placeholder for zh, ja, ko |
| solon | `salvage/2026-12-18/solon-stats-explore` | 38% | noPR | 2026-11-21 | feat(statistics): ask the statistics — "which European country spends  |
| solon | `salvage/2026-12-18/solon-docs-causius-resolution` | 0% | noPR | 2026-12-18 | chore(salvage): uncommitted work in solon-docs-causius-resolution on t |
| solon | `fc/6ad24b7b-eba7-43b9-b5a0-6b9ab3cc8c85` | 0% | #704 OPEN | 2026-12-16 | Loki: the agent's changes for run 6ad24b7b (it stopped before committi |
| aoz-begleitung | `salvage/2026-12-18/aoz-begleitung-s1-board` | 95% | noPR | 2026-12-08 | feat(board): permit view, found listings, partner links, apply directl |
| aoz-begleitung | `salvage/2026-12-18/aoz-begleitung-s4-community` | 94% | noPR | 2026-12-08 | feat(community): directory, Freizeit filters, tandem, first-run tour ( |
| aoz-begleitung | `salvage/2026-12-18/aoz-begleitung-s3-housing` | 94% | noPR | 2026-12-08 | feat(housing): S3 housing operations — transfers that finish, inspecti |
| aoz-begleitung | `salvage/2026-12-18/aoz-begleitung-system-overhaul` | 9% | noPR | 2026-12-09 | feat(system): role-scoped nav, staff management, RBAC guards, truthful |
| substrata | `salvage/substrata-2ebd2a0f-2026-12-11` | 8% | noPR | 2026-12-11 | salvage: uncommitted work saved from Loki session copy substrata-2ebd2 |
| substrata | `salvage/substrata-23ed3b5a-2026-12-11` | 0% | noPR | 2026-12-07 | feat(health): report the served commit in /api/health |
| substrata | `feat/canonical-substrata-ch` | 0% | #133 OPEN | 2026-10-01 | feat(site): substrata.ch is the canonical address |
| kits | `salvage/2026-12-18/kits-geo-pick-position` | 4% | noPR | 2026-11-20 | Merge remote-tracking branch 'origin/main' into feat/geo-kit-pick-posi |
| kits | `salvage/2026-12-18/kits-bare-label` | 2% | noPR | 2026-11-21 | fix(chatkit): the replies fence's name written without the fence is ne |
| kits | `salvage/2026-12-18/kits-trust-fix` | 0% | noPR | 2026-11-21 | fix(release): publish packages without a build step; one tag per push |
| kits | `salvage/2026-12-18/kits-ci-publish-if-present` | 0% | noPR | 2026-11-21 | fix(release): wait for npm to have it, and say so when publishing fail |
| diplodoctor | `feat/d1-substance-pages` | 0% | #131 OPEN | 2026-12-13 | Substance pages: formatting, and expect no withheld-quote notice where |
| diplodoctor | `next` | 0% | #129 MERGED (tip newer) | 2026-12-13 | Medical card: private, on this device, QR and print (D3) (#130) |
| skif | `next` | 0% | noPR | 2026-12-13 | fix(safety): legal check on block-the-SIM, sound consent, police instr |
| skif | `batch/skif-safety-1` | 0% | noPR | 2026-12-13 | fix(safety): legal check on block-the-SIM, sound consent, police instr |
| biaslens | `next` | 0% | #281 MERGED (tip newer) | 2026-12-17 | Loki: the agent's changes for run 967eeeba (it stopped before committi |
| dotfiles | `salvage/2026-12-18/dotfiles-master` | 0% | noPR | 2026-12-18 | chore(salvage): uncommitted work in dotfiles-master on the old laptop, |
