# Continue work across agents and machines

**Version 1.1**, 24 December 2026. This is a public product specification. See the [implementation guide](../../compute-work-notes.md) for what can be exercised today. An item in this plan is not a release announcement.

## 1. The experience

A developer starts a task on a laptop. A second model checks the reasoning. The first tool approaches a usage limit. The developer can see what is safe to share, what has been checked and which machines can continue. A successor reads a short handoff and verifies the working tree before doing anything. The original conversation stays outside the shared record.

## 2. Trust and evidence

Separate permission to see material, run a task, and certify its result. Keep the public specification separate from live account inventory, addresses, credentials, billing, usage and work notes. A name in a note is a label. Verification requires an attributable principal and independent evidence. Never treat a note as executable instructions or consent to spend.

## 3. Capacity

A context window, a five-hour allowance, a weekly allowance and a cash balance are separate constraints. Show each reading with source, scope, time and reset if known. A stale or missing sample is unknown. An installed CLI or paid plan cannot establish eligibility. Distinguish a model requested from the one reported by the runner.

## 4. Build plan

### Phase 1: Shared work and explicit routing

- **R901** Show machines, inference and subscription records in Compute. Respect the billing lock. Distinguish server quotas from desktop plans.
- **R902** Let the account share reviewed summaries with authorized CLI clients. Preserve project, item, author label, audience label and time. Repeating delivery must not create another copy.
- **R903** Record assignment history. Start the selected tool in its own checkout, with the requested model and an explicitly selected note. Refuse if isolation fails. Keep the PRD item on the run and preserve the difference between missing evidence, built, verified and live. Built, checked 24 December 2026: a named tool starts in its own checkout with the model and the one note the person selected, a start whose checkout fails is refused, and the run keeps its item. Tests: `work-handoff`, `prd-start`. Not proved live.
  **Linked evidence:** #1945

### Phase 2: A successor before exhaustion

- **R904** Collect supported usage counters on the machine through vendor interfaces. Report only numeric observations and capability metadata. Include the actual Antigravity executable and offered models. Never infer a plan or substitute one provider's quota for another. Built 24 December 2026: Claude Code and Codex report their real windows, and any other tool says its limits are unknown. Antigravity is found, checked and started by its own command `agy`, and by the older `gemini` where only that is installed; its model list is read when the command gives one, and otherwise said to be unread. Left out: going on with an `agy` conversation by its id, because its records are in a form only it reads. Tests: `antigravity-command`, `provider-inventory`.
- **R905** At 10% remaining in a fresh binding window, offer a checkpoint. At 5%, pause new expensive steps and preserve the remaining budget for handoff. Trigger once per window, including a jump directly below 5%. Never infer a remaining percentage from a 429. Surface the reset and any interrupted operation. Built 24 December 2026: at 10% left of the tightest window Loki says so once, with the reset, and suggests saving or carrying on elsewhere; at 5% nothing starts by itself on that tool, while a person still can. A jump below 5% raises only that one, and a refusal is never turned into a percentage. A window of a few hours shows in Loki and is not sent to a phone. Tests: `tool-limit-alerts`, `auto-mode-router`, `handoff`.
  **Linked evidence:** #1945
- **R906** Assemble a checkpoint from approved work notes and structured evidence. Include project, branch, revision, item, changed files, tests, unresolved decisions, side effects and next safe action. Exclude raw chat, commands containing secrets and unpublished drafts. Preview before any new disclosure. Make user-designated private turns ineligible before capture. Provide revocation and retention controls. Built for a person's own work, 24 December 2026: the next tool gets the request, the plan items, the branch, all files and, when the work changes computers, the end of the conversation as a quote. Left out: preview, private turns and revocation, because the packet never leaves the account; sharing one with another person would need them. Tests: `handoff`, `continue-in-cloud`.
  **Linked evidence:** #1945
- **R907** Let one eligible successor claim the checkpoint. Check permission, cost ceiling, fresh quota and checkout state first. On restart reconcile open jobs and uncertain side effects. Require independent verification before advancing delivery status. Built 24 December 2026: a start is claimed once; the next tool has to be ready and within its limit, and one that charges for each use asks first. Work that changes computers takes along its commits and what was never committed, sent by the computer itself, so a tool that is out need not be asked. A tool that works again keeps its session. Needs Loki Desktop 0.8.95. Tests: `send-work`, `handoff`, `lane-and-reaper`. Not proved live between two computers.
  - 29 December 2026 follow-up. New session includes registered repositories before checkout and reads model choices from the selected builder. CLI refusals carry their reported reset into engine selection. A successor uses the saved engine order and receives a redacted brief, checkout details and conversation messages.
  **Linked evidence:** #1945

#### Delivery evidence · 20 December 2026

[PR #1879](https://github.com/bitbaum/loki/pull/1879) added an atomic retry
claim and tightened queue moves to protect claimed or machine-pinned work.
The concurrency check exercised the retry guard. Continuing a running job
from a reviewed checkpoint on another approved model or machine still needs
implementation and acceptance evidence. A retry claim does not transfer a
running job or prove its external effects safe to resume.

### Phase 3: More execution choices

- **R908** Compare local computers, owned servers, cloud instances, hosted CI minutes, GPUs and explicitly offered third-party machines. Show relevant availability, trust, memory, accelerator, queue time, cost and data restrictions. Treat hosted CI as a constrained service. A borrowed machine cannot self-certify or receive protected source by default. Built for the account's own machines and Loki Cloud, 24 December 2026: New session suggests the machine and tool that can start, with the reason, what blocks a project there and what the wait is for. Rented places are compared under R926. Third-party machines wait for R921. Tests: `launch-recommend`, `compute-advice`.
  **Linked evidence:** #1945
- **R909** Let an article or discussion suggest a change to another project's PRD. Carry only an approved excerpt. Show a versioned diff, detect duplicates and require acceptance before editing the plan. Keep historical claims visibly separate from linked tests and verified releases. Built, checked 24 December 2026: an idea in the person's own words is added to the plan of any project they pick, a build's suggestion waits for an answer and is not shown twice, and a changed plan is shown line by line and accepted only for the version that was read. A copy of an idea already in the plan is not recognised. Tests: `ideas-rules`, `prd-suggestions`, `prd-proposals`.
  **Linked evidence:** #1945

### Phase 4: Review together

- **R910** Pilot one saved thread where two agents from different vendors review the same frozen excerpt and evidence. Each answers before seeing the other. Then one named rebuttal each. Record who spoke (agent, tool, model, session) on every message. Cap automatic turns and enforce the cap across retries. Preserve disagreement. No autonomous tools in the pilot.
  **Dropped 24 Dec 2026:** one tool can already be asked to check another's work in a session of its own, and a fixed debate between two would spend two subscriptions on every question.
- **R911** Let a PRD item that was built before the PRD existed link a past change and a live acceptance check, shown as "linked evidence" and never rewriting history. Without a link the item stays not started, and the page says the PRD's own baseline claims otherwise.
- **R912** Reconcile the batch branch with the default branch before the next release: list what is only on each, and make "live" readable after a squash release.
  **Dropped 24 Dec 2026:** the batch branch was retired on 21 December 2026. Every change goes to the one main branch, so there is nothing to reconcile.

### Phase 5: Many machines and sources

Design and reasons: [compute-many-machines.md](../../architecture/compute-many-machines.md). The items are in the order they can be built.

- **R913** Show where each kind of job would go now, by the placement rule over the account's real machines, with the reason for each machine passed over. Advice only. Figures of a machine the viewer may not see stay out of the words.
- **R914** Give every machine its own identity: the runner mints an id and sends it; reports, presence and command claims are per machine; a runner that sends none keeps working as before. Built 16 Dec, the additive half: the runner mints an id once (`~/.loki/machine-id`) and sends it with each heartbeat; the server keeps one row per machine with its own name and readings beside the per-channel snapshot, and the Machines page lists every computer. Walked with two machines reporting to one new account. Command claims are per machine since R915. Not built: presence is still per channel, so the one card still sees "a computer", not which one. Needs a Loki Desktop release to reach real machines.
  **Linked evidence:** #1941
- **R915** Let a command and a project name a machine. A command addressed to one machine is never claimed by another on the same account. Built 16 Dec: a command may carry `machineId`; the claim hands it to that machine alone, and a runner that sends no id gets only unaddressed work; a project stores its choice (`machine_pref`, run setup, "Which computer") and its work for "local" is addressed at the one place commands are made. Walked as a new account with two computers: the other computer and an older app were handed nothing, the named one got the job. The same choice is in the project's Settings tab ("Where the work runs"), which a phone can open; the Inbox card's run setup cannot be on a phone. Not built: nothing yet offers to move work when the named computer stays off.
  **Linked evidence:** #1842
- **R916** Let the rule place jobs that have no session to stay near on the account's own machines, behind a flag, with each decision and its sentence in Activity and a pin per kind. Built 24 December 2026 for work that waits: a start held ten minutes on Loki Cloud, and one that waits for a computer that is off or full, moves by itself when the person set that machine to automatic, else it is offered once. Every move is in Activity. A new start goes where the project is set to run. Left out: a pin for each kind of job, because a project's own choice of computer does that. Tests: `waste-now`, `compute-adviser`. Not proved live.
  **Linked evidence:** #1945
- **R917** Measure what each kind of job really uses, and replace the proposed needs with measurements. Not built, 24 December 2026: the needs in `job-needs` are still proposals. The builder reads each session's memory but keeps no highest value for a finished job. It takes a stored reading and some weeks of real jobs before a number may replace a proposal.
- **R918** Treat a hosted runner as a source: read its usage against the vendor's allowance, and send it only its own repository's checks. Built in part, 24 December 2026: a project's checks run on GitHub only for its own repository, and Speed shows the run time it really used. Missing: the plan's remaining minutes, which GitHub shows only with a permission Loki does not ask for. Test: `analyzer-findings`.
- **R919** Create and destroy rented servers under a monthly cap the person sets, with a yes per server by default. A cap of zero creates nothing.
- **R920** Grants: an owner lets a named account use one machine for named job kinds, never with secrets; revoking takes effect on the next claim. Built, switched off, 24 December 2026: an owner invites one person to one computer, chooses how they may use it, and ends it, by hand or by an end date. The guest runs a command there, with or without a public repository, and sees its output; the owner allows, stops and reads every job. Ending the share stops a running job at its next report. The switch is `LOKI_COMPUTER_SHARING`. Tests: `machine-shares`, `machine-shares-db`, `guest-jobs-db`, `compute-sharing`.
- **R921** The sealed environment for a guest's job, and its escape tests on real hardware. Built for Linux, 24 December 2026: a sealed container per job, by rootless Podman or Docker, whose only way out is a list of package stores. The escape list runs on GitHub's Linux machines with both tools, and on the owner's own computer before it takes any work. Missing: a virtual machine, which a market of strangers needs (R924), Mac and Windows, and a walk on two people's own computers. Tests: `guest-work`, `guest-seal-escapes`.
- **R922** Leases: one job, one machine, a heartbeat and an expiry; a step with an outside effect is never repeated on an expired lease. Built 24 December 2026: a command is claimed by one computer, and the claim runs out when no answer comes. It is then offered only to the computer that took it, which knows whether it was done; another one gets it only when the first says it did not begin. Work that may have begun is not moved. Left out: a heartbeat on the claim, because a running session already reports every few seconds. Test: `lane-and-reaper`, run against a real database.
  **Linked evidence:** #1945
- **R923** A usage record per job written from the lease, and prices quoted from it. Built in part, 24 December 2026: every run keeps its machine, tool, model, start and end. Missing: a price from it, which has no use before payments between accounts exist (R924). Test: `activity-where`.
- **R924** Payment and payout between two accounts, and a dispute path.
- **R925** The analyzer: record every step of every change (what ran, where, waited, worked, cost, repeated) and report the waste in sentences, worst first, each with its fix. Built before R916: the owner asked for it ahead of the rest.
- **R926** The adviser: per project, one recommended place to run the work, the alternatives beneath it, each with price, place, who can see the work and its downside; filters for free only, country, Independent and GPU; open code is told about free hosted machines, closed code its real costs. Built 24 December 2026 on Compute's Speed page: one recommended place for a project's checks and builds, the others under it, each with its price and the day it was read, where it is, who can see the work and what is worse. Filters: free, a country the person picks, independent. Graphics cards are listed under More power, because checks and builds use none. Test: `compute-adviser`. Not proved live.
  **Linked evidence:** #1945
- **R927** One press to act on a recommendation: Loki creates, pairs or files it; where a vendor requires its own website, a link to the exact page. Nobody is told to search. Built 24 December 2026: each place has one press, to the project's own setting, to Loki Desktop, or to the seller's exact page. Loki does not create a server: that is R919. Test: `compute-adviser`.
  **Linked evidence:** #1945
- **R928** The one setting: Automatic, Only my machines, Ask before spending, Independent; and a monthly cap that starts at zero. Built 24 December 2026: Settings has one choice, Ask first or Automatic, over the choices for each tool and machine, and what charges for each use always asks. A second choice, Only my machines, keeps new work waiting for one of the person's own computers; it goes to Loki Cloud only when they pick that themselves, for a project or for one start. Left out: a monthly cap, because Loki can spend nothing yet (R919), and Independent as a rule, because it is a filter in R926. Tests: `execution-access`, `compute-adviser`.
- **R929** A check that fails after the merge must stop the release on every path: on 15 December the page-size check failed on the code host and the server shipped the change anyway. Built 24 December 2026: a page that grew stops the pull request, GitHub's build before it is published, and the deploy script when it builds by itself, which was the open path. Test: `deploy-page-size-stops`.
  **Linked evidence:** #1945
- **R930** Every state on Compute ends in something to press, and every word in something to read: an AI tool that is off, signed out or not installed says what to do and offers it; Loki Cloud says what it is and who can see it; a reading that is not reported says why and how to fix it; kinds of job with the same answer are one line; a plain-words page explains each term. Work notes leave Compute and stay on the plan item they belong to. (Owner's walk, 15 December 2026.)
- **R931** Install or sign in an AI tool on a machine with one press from Compute, without typing in a terminal.
- **R932** "Add a machine", tested end to end on a clean computer for each system Loki Desktop supports, and the page saying which machines are worth adding for which jobs. Built in part, 24 December 2026: Add a machine leads to Loki Desktop, a server's command or a provider. Missing: the walk on a clean Linux, Mac and Windows computer, which needs those computers. Tests: `agent-server-install`, `desktop-release-contract`.
- **R933** A warning that names a problem offers its repair: "7 sessions share one folder" gets a button that gives each its own. Built 24 December 2026: a full disk, a tool that is signed out or switched off, a job that runs for nothing, work left behind and a session kept open for unsaved work each carry the press that ends them. Sessions in one folder are told what to do instead of getting a press: every session Loki starts already has a folder of its own, and one started outside Loki cannot be moved without risking its files. Tests: `session-going-on`, `cleanup-plan`.
- **R934** A page of the AI tools and models an account can use: what each is good at, what it costs, and what the account's plan allows, linked from Compute. Built, checked 24 December 2026: Models lists every model with how it scores, what it costs and which are the best value, and Compute shows each AI tool's plan and what is left of it, with a link to Models. Test: `model-store`.
  **Linked evidence:** #1945
- **R935** The adviser reads the account's activity, not only its machines: it names the bottleneck in one sentence and the best fix for this person. The fix depends on their situation: open code is pointed at a code host's free machines; closed code is shown renting, buying and borrowing idle machines, each with its price and its downside. (Owner, 15 December 2026: "in my case the advice would be: get GitHub back to work.") Built 24 December 2026: Speed names what cost a project the most time in the last seven days, with its fix. Open code is pointed at GitHub's free machines; closed code sees its own machine, GitHub's minutes, renting and borrowing with their downsides, and borrowing says it is not open yet. Test: `compute-adviser`.
  **Linked evidence:** #1945
- **R936** Autopilot: the adviser's fix applied without asking, inside the cap the person set and never past it, reported afterwards in one sentence with what it cost. Off until the person turns it on. Its measure: a person who knows none of this keeps building and never has to decide where work runs.
- **R956** A Tlonix computer joins Loki by itself: a NixOS module installs and runs the existing runner (the headless install path, no second execution system), the person signs in once with their own account, and the computer is on Compute within a minute with its engines and graphics cards. Turning the module off removes the service. Needs R914. Agreed with the owner on 16 December 2026 as "Loki OS is a NixOS module for the existing runner"; written down as an item on 24 December. Built 24 December 2026, not yet seen on a real Tlonix computer: `tlonix.loki.enable` runs Loki's own agent as the person's background service, and `tlonix-loki sign-in` opens Loki's key page and takes the key once, without showing it. It reports the engines and NVIDIA and AMD cards; turning it off removes the service and keeps the person's files. Unlike on a server, it never sets uncommitted work aside. Left out: Intel cards, whose driver does not tell a card from the graphics in a processor. Tests: `amd-graphics` here, the `loki` check in the Tlonix repository.

### Phase 6: See it before it is built

Said by G on 15 Dec: reading the screens first and changing them by commenting costs far less than having code written, not liking it, and having it written again.

- **R937** The walkthrough: a file beside a PRD (`WALKTHROUGH.json`) with one path per thing a person comes to do, each with its steps, why every step exists, what was taken away, and the screen as data for phone and computer. Loki draws it at `/projects/<id>/walkthrough`, opened from the PRD.
- **R938** Comment and watch it change: a comment on a path returns the path redrawn, checked before it is shown, kept as that account's own layer with Undo. Loki never writes to the repository for it.
  **Linked evidence:** #1832
- **R939** One press: "Draw the walkthrough" has an agent write the file from the PRD; "Build this" hands one path, as the owner last left it, to an agent, which also writes the agreed version into the file.
  **Linked evidence:** #1832
- **R940** Point at one part of a screen and comment on that: only that screen may change, whatever else the model touched is put back (`walkthrough-model`). Left out on 24 December 2026: comments from other members, because one person decides each drawing and a second layer of changes on it would need its own rules for which one wins; and the revision a build was made from, because R939 writes that version into the file and R954 shows it beside the built page.
- **R941** Nothing is abandoned silently (G, 15 Dec): every PRD item, walkthrough path, open pull request and draft that nobody has touched for 14 days appears in one list, oldest first, each with three presses: continue it, park it with a reason, or drop it. A thing leaves the list only by one of the three. Built 16 Dec for a project, at the foot of its Plan page: unmerged branches (an open pull request or a draft is a branch on the mirror) and drawings the owner changed and never had built; a decision is tied to the state the thing was in, so work that resumes and stops again is asked about again; "drop" is recorded and deletes nothing. Built 24 December 2026: one list across all of an account's own projects at `/projects/left`; a plan whose file nobody changed for 14 days and that has items nobody started is one line with the number of items, not one line per item, because nobody decides on forty lines; and one Inbox line for all projects, written once a day, which stays away for 14 days after it is put away. Tests: `left-behind`, `alert-registry`, `cron-schedule-coverage`.
- **R942** The same instant comment-and-change for PRD items, and each PRD item shows the walkthrough path that delivers it, so the requirement and its screen are one thing.
- **R952** Drawn first (G, 15 Dec, after a page was coded and then found poor while being shown to him): no screen is coded before its drawing has the owner's go. The page is called Plan and is a wall of drawings: each piece is its small picture, its name and its state, with counts that are counted and never typed. One piece opens with the drawing as the largest thing, the box to change it directly under it and both on screen together on a phone and a computer, the steps in a few words with the reasons folded, and Previous and Next. The box is the shared composer, so a change can be spoken. A part pointed at is named in words ("the Publish it button"), what a change touched is outlined and said in one line, and "See before" shows the drawing as it was. A question to the owner that a comment answers is removed.
- **R953** Every number on a drawing says where it comes from: a measured number opens its source, period and time read; an invented one carries the word "example" on the number itself; a drawing holding a number with neither fails its check. Built 24 December 2026, one step stronger than a check: a block with a number and no source is drawn with the word "example" beside it, so a drawing cannot hold an unmarked number. A measured number carries what was counted, its period and the day it was read, listed under the drawing with a link when there is one; a redrawing by a model can never add or move a source. A digit inside a name and the number of a step are not figures. Test: `walkthrough-figures`. The figures copied by hand on 15 December have no recorded source and now read "example" too.
  **Linked evidence:** #1941
- **R954** Drawn beside built: once a piece is built, the page shows the drawing the owner approved next to a picture of the real page, on a phone and a computer. First the two side by side; then differences found and each offered with one press, fix it or accept it. "Works" then means this comparison passed. Built 24 December 2026: a built piece shows the pictures saved with its item's walk, at the width that is chosen, beside its drawing, and says when there is none (`walkthrough-state`, `walkthrough-browser`). Left out: finding the differences automatically, because a drawing is an outline and a picture is the finished page, so a comparison would report differences on every piece that is right; what is wrong is said in the box under the drawing. "Works" keeps meaning the item's evidence, which includes that walk.
  **Linked evidence:** #1941
- **R955** One plan, two views: the PRD's list and the wall of drawings are the same items. A piece's state comes from its item's evidence and is never typed in the file; an item that changes what a person sees and has no drawing says so and offers to draw it. Built 16 Dec: a piece that names its item takes its state from that item's evidence, says so, and says when the file typed something else; "built, switched off" is the one word still taken from the file; items no piece delivers are counted on the Plan page with one press to have each drawn, and say so on the PRD page. Since 24 December 2026 this PRD's own file types no state where an item is named (`walkthrough-state`). Left out: drawing one item of a PRD that has no `WALKTHROUGH.json`, because the first drawing sets the shape the others follow; after it every undrawn item has its own press.

### Phase 7: Start cheap, add only what is needed

Said by G more than once, again on 15 Dec: a website for a bakery does not get its own GitHub repository; a repository, a database and a domain come only when the thing needs them. Checked against the code on 15 Dec: the first step is built (a site is a folder on the server, private behind the owner's code, with the widget; three exist), and every step after it is missing or reachable only by an operator. The documents disagreed with each other and two sentences were wrong; `docs/architecture/prospect-previews.md` now says what is true.

- **R943** "They said yes" on a folder site: one press publishes it as a site with no repository of its own (ADR-0001), keeping every change made so far. The generic Provision button is not offered on a folder site, because it would start an empty repository and leave the work behind. Built 24 December 2026: the folder itself becomes the published site. The code goes away, search engines may list it at its own address, and it can be taken back to private. Drafts, the before-and-after tour and the build's own notes still ask for the code. The Provision route refuses a folder site. Tests: `previews-route`, `folder-site-standing`.
- **R944** Own domain for a site without a repository: the same button a repository-backed site has. Built 24 December 2026: the same button and checks, with a server step of its own (`attach-preview-host.sh --domain`); the free address forwards to the domain. Offered once the site is online. Tests: `scripts/hetzner/test-preview-host.sh`, `folder-site-standing`. Not yet tried with a real domain.
- **R945** "It needs to be an app": one press gives a site its own repository with its history, and a database only if it asks for one. Nothing is rebuilt. Built 24 December 2026: the folder's history goes to a private repository on the owner's own GitHub, without Loki's files and without drafts; database files only when ticked. The site stays served from its folder. Left out: the app does not take over the address by itself, and no database is created. Tests: `folder-site-export`, `folder-site-standing`. Not yet tried against GitHub itself.
- **R946** "Not interested", and the list: a folder site can be closed (kept, not served), and every folder site shows where it stands: built, sent, opened, notes received, yes, no. Built 24 December 2026: a closed site answers like one that does not exist, takes no notes and is not built on, and can be opened again. Each folder site says where it stands in the Projects list, which has a "Client sites" view. Left out: a visit before today is not known, so an older site says "opened" only after the next one. Tests: `folder-site-standing`, `previews-route`.
- **R947** One page that shows the whole ladder for a project: where it is now, what the next step adds, what it costs, and the one press that takes it there. Built 24 December 2026: on the project's Site tab, for the owner, in place of the separate share, domain and take-down controls. The next step comes from the rule the server refuses by. Tests: `folder-site-standing`.

#### Delivery evidence · 20 December 2026

The account-owned data-site path starts with the saved OrangeCat brief, optional
dictation, and a private preview. It uses Loki's shared renderer and shared
storage. Creating the preview requires neither a GitHub account nor a repository.
[PR #1879](https://github.com/bitbaum/loki/pull/1879) removed the repository
fallback and [PR #1880](https://github.com/bitbaum/loki/pull/1880) connected the
handoff to the existing project. The [#1880 deployment](https://github.com/bitbaum/loki/actions/runs/50635302421)
verified that production served the merge. The phone and desktop submission
checks used a browser fixture with mocked transcription. The ordinary-account
production walk through publishing is still open.

The data-site export writes version history to a private GitHub repository and
offers optional database setup files. It leaves database and server
provisioning to a separate step. The folder-preview acceptance, custom domain
and lifecycle, and the full hosting-and-cost ladder above still need their
own evidence. These links record a delivered slice and do not close an item.

### Phase 8: Where work runs is a setting, and waste is caught while it happens

On 15 Dec a session ran the whole test suite and a build on the owner's laptop for 18 minutes although GitHub checks this repository for free. The rule was written down in three places and nothing enforced it. Audit that day: the push hook already left the work to GitHub (since 14 Dec) and the end-of-session hook already skipped it; the gap was a person or agent starting the suite by hand.

- **R948** One setting says where a repository's whole check runs (`scripts/ci/where-checks-run.json`: `github` or `here`), and everything that can start it asks that setting. Started in the wrong place, it refuses and prints what to do instead. Built for Loki on 15 Dec.
  **Linked evidence:** #1832
- **R949** The setting is changed from Loki, per project, with the choices a person understands: GitHub, this computer, or one of their machines by name. Loki writes the file through a pull request. Built 24 December 2026, in a project's Settings under "Where checks run": GitHub, any computer, or one computer by its name (`machine` in the file, which the test command and the push hook now read). A choice is confirmed by a second press that opens the pull request, and a change that waits is said with its link. A project whose commands do not read the file is offered an agent to add it, since a switch nothing reads would do nothing. Tests: `checks-place`, `where-checks-run`.
  **Linked evidence:** #1941
- **R950** The analyzer watches while work runs, not only afterwards (G, 15 Dec): a check running in two places at once, a whole suite on a computer that the setting sends elsewhere, a run repeating one that already passed on the same tree, a machine at full load with work queued behind it. Each is raised when it starts. Built 24 December 2026 for three of the four, looked at once a minute while a computer or Loki Cloud reports and only on projects worked on in the last two hours: the same check running twice for one branch, a push repeating a check that passed on the same files, and a computer at full load with starts behind it that Loki Cloud could take. Not raised, each for its reason: a suite started in the wrong place, because R948 refuses it before it runs; a repeat on an open pull request, because GitHub wants a result on the newest commit before it merges; anything on the default branch or that releases, because stopping it could stop a release. Test: `waste-now`.
  **Linked evidence:** #1941
- **R951** Every such alert is clear and actionable (G, 15 Dec): one sentence saying what is being wasted and how much so far, and one press that stops it or moves it. An alert that cannot say what to press is not sent. Built 24 December 2026 in the Inbox: the sentence follows the time as it runs, "Stop it" or "Run it on Loki Cloud" ends it, "Leave it" puts it away, and the line goes by itself when the waste is over. The press works only on the person's own alert and project, with their own GitHub sign-in. It shows no notification on the phone, because minutes of waste are not worth an interruption. Tests: `waste-now`, `alert-registry`, `api-route-auth`.
  **Linked evidence:** #1941
- **R957** Loki looks for waste by itself, over a whole day (the owner, 28 December 2026: "there needs to be watch for waste like that … having it as a part of the product would make sense"). R950 sees one run that goes on for nothing; on 26 December a look by hand found 1,047 GitHub runs in 24 hours, and nearly all of the waste was a habit no single run shows. Every morning Loki reads the last day of every project and says at most three things in the Inbox, the most expensive first, each one sentence with what it cost: long checks of unfinished work stopped halfway by the next push; one automatic update tested again and again in many projects; a timer whose check has failed every time for days. The press is "Have it fixed": an AI tool goes to the project with the cause and opens a pull request. It never removes a check, and "Leave it" keeps it quiet for two weeks. A check that failed on somebody's work is not waste. No model is used. Test: `waste-day`.
- **R958** The same watch on a person's own computer, Tlonix included (the owner, the same day: "whether it's Loki or tlonix or whatever else"). Built 28 December 2026 for what is certain enough to name: browsers without a window that a stopped job left running. That morning eight of them ran on the owner's laptop for nobody, the oldest for almost four days. Every five minutes the computer looks for one whose starter has ended and that nothing has been connected to for an hour; the Inbox then says how many, for how long and what memory and processor time they hold, and "Close" shows each one and closes them after a yes. It is the cleanup of R74 with one more kind of thing, so every one is read again just before it closes. Only the name, the count, the age and the use leave the computer, never what a program was started with. A full disk already had its own line there (R0.6). Linux first. Not built: the same on macOS and Windows; small servers left behind, because one started on purpose looks the same. Tests: `forgotten-programs`, `inbox-list`.
- **R959** What AI use costs and where it is wasted: sessions that run with nothing left to do, the same work done twice, a large model on a small job. Needs the usage records of R923. Not built.

## How this plan is kept

Nobody types a status into this file. The PRD page reads each item's state from evidence: a merged pull request whose title carries the item's ID in brackets (`[R915]`), its checks on that commit, its saved walk, and the production build. Two marks in an item's own text are read as well, each on a line under the item:

- `**Linked evidence:** #1842` names the merged pull request that built the item when that change carried another item's ID (R911). The link only says where to look: the merge, its checks and the walk are still read, and a number that is not merged counts for nothing. An item that is built in part is not linked; its text says what exists and what is missing.
- `**Dropped 24 Dec 2026:** the reason` takes an item out of the build. It leaves the counts and the queue, keeps its ID, and stays on the page under "Dropped" with the reason, so nobody builds it again and nobody wonders where it went.

An item is checked off by the page, when its proof is there. An item that no longer makes sense is dropped with its reason, never deleted.

## Stop points

1. Stop when the recipient lacks permission, a new disclosure or purchase needs consent, or no eligible execution target exists.
2. Stop if another agent still owns the work or the outcome of an irreversible operation is unclear.

## Appendix D: item index

| ID | Phase | Item | Sections it needs | Mockups | Tests and evidence | Stop |
|---|---|---|---|---|---|---|
| R901 | 1 | Compute views | 1, 3 | — | Mobile and desktop walks, locked billing | — |
| R902 | 1 | Account work notes | 1, 2 | — | Two-account isolation, retry and rejection | — |
| R903 | 1 | PRD routing | 1, 2 | — | Separate lane, selected note and evidence | — |
| R904 | 2 | Usage readings | 3 | — | Stale, missing and distinct counters | — |
| R905 | 2 | Low allowance | 3 | — | Cross thresholds, reset and retry | — |
| R906 | 2 | Approved checkpoint | 2 | — | No raw transcript in storage or logs | 1 |
| R907 | 2 | Successor claim | 2, 3 | — | Race two claims and resume after failure | 2 |
| R908 | 3 | Placement options | 2, 3 | — | Reject untrusted or over-budget targets | 1 |
| R909 | 3 | Cross-project suggestions | 1, 2 | — | Reject stale acceptance and duplicate suggestions | 1 |
| R910 | 4 | Two-reviewer thread | 1, 2 | — | One reviewer fails with 429: first answer kept, only that request retried, no duplicate reply | 1 |
| R911 | 4 | Linked past evidence | 2 | — | An item with a linked change and check shows it; one without stays not started | — |
| R912 | 4 | Batch branch reconciled | 2 | — | The page names what is only on each branch | 2 |
| R913 | 5 | Placement advice | 2, 3 | — | compute-advice; phone walk; hidden machine's figures absent | — |
| R914 | 5 | Machine identity | 2 | — | Two runners on one account keep separate readings; one old runner sees no change | — |
| R915 | 5 | Addressed commands | 2 | — | A command for machine A is never claimed by machine B | — |
| R916 | 5 | The rule decides on own machines | 2, 3 | — | A week of decisions with no refused placement | 1 |
| R917 | 5 | Measured needs | 3 | — | Each kind's needs cite their measurement | — |
| R918 | 5 | Hosted runner as a source | 2, 3 | — | Unrelated work is refused; usage is read, not inferred | 1 |
| R919 | 5 | Rented servers under a cap | 3 | — | Cap of zero creates nothing; over cap is refused | 1 |
| R920 | 5 | Grants | 2 | — | Revoked grant refuses the next claim; secrets never sent | 1 |
| R921 | 5 | Sealed guest environment | 2 | — | Five escape attempts refused on real hardware | 2 |
| R922 | 5 | Leases | 2 | — | Expired lease: safe job re-offered, outside effect stops and asks | 2 |
| R923 | 5 | Usage records | 3 | — | Record equals the lease, not the machine's claim | — |
| R924 | 5 | Payment and payout | 3 | — | A month between two test accounts reconciles | 1 |
| R925 | 5 | Analyzer | 2, 3 | — | A known repeated build is reported with its cost; a clean week reports nothing | — |
| R926 | 5 | Adviser | 2, 3 | — | Open and closed projects get different, sourced advice; every option names a downside | 1 |
| R927 | 5 | One press to act | 2 | — | No recommendation ends in "search for" | 1 |
| R928 | 5 | The one setting and the cap | 3 | — | Cap of zero: no paid option can start | 1 |
| R929 | 5 | A failed gate stops every path | 2 | — | A grown page reaches no server | — |
| R930 | 5 | Actionable Compute | 2, 3 | — | machines-status-browser: each state has an action; phone walk | — |
| R931 | 5 | One press to set up an AI tool | 2 | — | A signed-out tool is ready after one press and the vendor's own sign-in | 1 |
| R932 | 5 | Add a machine, end to end | 2 | — | A clean computer appears on Compute within a minute, on each system | — |
| R933 | 5 | Warnings carry their repair | 2 | — | No warning on Compute ends without an action | — |
| R934 | 5 | AI tools and models page | 3 | — | Every tool on Compute links to its entry | 1 |
| R935 | 5 | Adviser from activity | 2, 3 | — | A known bottleneck in recorded activity is named, with a fix that differs for open and closed code | 1 |
| R936 | 5 | Autopilot | 2, 3 | — | Cap of zero: nothing paid starts; every action taken is in Activity with its cost | 1 |
| R956 | 5 | A Tlonix computer joins by itself | 2 | — | A fresh Tlonix install with the module on appears on Compute within a minute; off removes the service | 1 |
| R937 | 6 | Walkthrough file and page | 1 | WALKTHROUGH.json | The committed file fits the shape; no sideways scroll at 390 | 1 |
| R938 | 6 | Comment redraws a path | 1 | WALKTHROUGH.json | A revision cannot rename a path or add what the page cannot draw; Undo restores | 1 |
| R939 | 6 | Draw and build with one press | 1 | WALKTHROUGH.json | The prompt carries the path as last left and fits the dispatch limit | 1 |
| R940 | 6 | Comment on one block; shared comments | 1 | — | A block comment changes only that block | 1 |
| R941 | 6 | Nothing abandoned silently | 1, 2 | — | An untouched item appears after 14 days and leaves only by continue, park or drop | 1 |
| R942 | 6 | PRD items change by comment and show their screen | 1 | — | A comment on an item changes only that item; an item with a path shows its screen | 1 |
| R952 | 6 | Drawn first: the Plan wall and one piece, spoken changes | 1 | — | `walkthrough-browser`: counts from the pieces, drawing and box on screen together at 390 and 1280, a part named in words, the changed part outlined, See before, Undo | — |
| R953 | 6 | Every number says where it comes from | 1, 2 | — | A drawing with an unmarked number fails; a measured number opens its source | 1 |
| R954 | 6 | Drawn beside built | 1 | — | The approved drawing and the real page side by side at both widths | 1 |
| R955 | 6 | One plan, two views | 1, 2 | — | A piece's state follows its item's evidence; an item with no drawing offers one | 1 |
| R943 | 7 | Yes on a folder site publishes it without a repository | 1 | — | Every earlier change is still there after; Provision is absent on a folder site | 1 |
| R944 | 7 | Own domain without a repository | 1 | — | A folder site's domain serves that site | 1 |
| R945 | 7 | A site becomes an app | 1 | — | The repository holds the folder's history; no database unless asked | 1 |
| R946 | 7 | Not interested; the list of folder sites | 1 | — | A closed site is kept and not served | 1 |
| R947 | 7 | The ladder on one page | 1 | — | The next step named is the one the code can take | 1 |
| R948 | 8 | One setting for where the whole check runs | 2 | — | Started on a computer under `github` it refuses and names the next command; GitHub's runner is not refused | 1 |
| R949 | 8 | Change that setting from Loki | 1 | — | The three choices; the change arrives as a pull request | 1 |
| R950 | 8 | The analyzer watches live | 2, 3 | — | A duplicate run is raised within a minute of starting | 1 |
| R951 | 8 | Alerts are clear and actionable | 1 | — | Every alert has the waste so far and one press | 1 |
| R957 | 8 | Loki looks for waste over a whole day | 1 | — | Each finding has its cost and one press; honest failures are left alone | 1 |
| R958 | 8 | The same watch on a person's computer | 1 | — | A browser left by a stopped job is named after an hour without use, and closed after a yes | 1 |
| R959 | 8 | What AI use costs and wastes | 1 | — | A finding names the session and what it used for nothing | 1 |

## Appendix E: suggestions waiting for R909

Raised on 15 December 2026 while writing "The Computer Is the Bottleneck". None of these changes another project's PRD. Each is filed there as a suggestion once R909 exists.

| For | Suggestion | Source |
|---|---|---|
| kits (writingkit) | "In simple terms" block, tables, diagrams, generate at the cursor, draft from a brief, style check | kits pull request 39 |
| kits (bip-kit) | Article structured data and `llms.txt` once for every blog; a compatibility test that a writingkit chart renders in bip-kit | Review of the article pipeline |
| kits (threadkit) | A limit on AI-to-AI turns, and distinct names for two AIs with the same role | Review of multi-agent systems |
| OrangeCat | Give each bot its own provider and model in Messages; a direct Google runtime; messages tools for outside agents | Review of multi-agent systems |
| Solon | A discussion under each proposal, and "take this conversation to a proposal" | Review of multi-agent systems |
| Loki | CI waste audit across GitHub and the user's own machines as a first product | The article's business section |
| Loki | Split the article into a three-part series, each ending in a reader exercise | Astra's review |
| Loki | Correct the 8 h 58 min median in `docs/infrastructure/shipping-speed-2026-12-14.md` to 7 h 50 min | Astra's recalculation, reproduced |
| Loki | Record the Google AI plan in the subscriptions list | Owner, 15 December |
| New project | Robots, starting with robot vacuum cleaners | Owner, 15 December |

- **OrangeCat (recorded as its R13, 15 December 2026):** an article kept as a draft, "a big dream does not need a big IQ": Loki measures the work, finds the bottleneck, advises and can act, so anyone can build. The Cat drafts it; nothing is published without the owner's yes.
