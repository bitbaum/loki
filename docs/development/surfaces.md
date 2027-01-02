# Surfaces: component map and views

created_date: 2026-04-05
last_modified_date: 2026-12-30
last_modified_summary: The machine page has View and Control. The Compute card stays inside a 390 px screen. Away access shows On or Off.

The map of where each surface's code lives and what each view is for. Moved
here from `CLAUDE.md` when that file became a pointer to `AGENTS.md`; the rules
these surfaces follow are in `AGENTS.md`. When a component or route moves,
update this file in the same change.

## Component map

```
src/
├── app/           → Pages + API routes (thin, delegate to queries/components)
├── components/
│   ├── ui/        → Shared primitives (Card, Modal, Drawer, Field, PageLayout)
│   ├── public/    → The signed-out site. PublicSurface = the shell every
│   │                 public and auth page renders in: the sticky header
│   │                 (PublicMasthead, with PublicHeaderActions), the page,
│   │                 PublicFooter. Header, phone menu and footer are
│   │                 @bitbaum/sitekit's; Loki hands them config/public-chrome.
│   │                 HeroComposer = the homepage's ONE action: the shared
│   │                 composer (never a second message box); what a signed-out
│   │                 visitor says is kept in the tab (lib/first-words), shown
│   │                 back on sign-up (auth/FirstWordsNote) and handed to the
│   │                 new-project form at the end of onboarding or sign-in.
│   │                 Its microphone is the browser's own recogniser
│   │                 (composer/voice.ts VISITOR_VOICE): the server leg needs
│   │                 a session. ProductPicture = the homepage's drawn picture
│   │                 of the product, hidden from assistive tech, with a caption.
│   │                 ProblemsSection = three rows on the homepage, all of
│   │                 them on /why. One label per destination: sign-up is
│   │                 "Start a project" wherever it is a button or a row link.
│   ├── shell/     → AppShell, Sidebar, AppTopBar + AccountMenu, MobileNav,
│   │                 AskLokiButton → /loki.
│   │                 The sidebar NAVIGATES; the account menu acts on the
│   │                 ACCOUNT. Nothing appears in both — that split is what
│   │                 stopped the sidebar footer becoming a second settings
│   │                 page. Sign out, Settings, appearance and the private-zone
│   │                 lock live in AccountMenu (top bar, every viewport).
│   │                 Sections are SSOT in config/navigation.ts: THREE WORDS
│   │                 bare at the top — Loki (the default screen, say it) ·
│   │                 Home (what now) · Projects (what am I building) — then
│   │                 folded groups that each say their question (Waiting
│   │                 for you · Your day · Other ways to talk · Across your
│   │                 projects · Under the hood) + PIN-gated Private; every line says what it is
│   │                 for on hover. They were Build / Loki / To review / The
│   │                 fleet, by kind of thing, until 2026-11-01 (AGENTS.md,
│   │                 "Why Loki exists"). The phone's bottom bar is the bare
│   │                 three + More (the folded groups as a sheet).
│   ├── control/   → ControlPanel = HOME (/control, labelled "Home" since
│   │                 2026-10-19), ProjectCard, ProjectProfile.
│   │                 There is no ProjectTile. HomeComposer = the top: what to
│   │                 build + a project chip, sent via /api/inject — the one
│   │                 place work starts (no "Start something" card).
│   │                 Under it, three sections of ListRows answer, in order:
│   │                 "Needs you" (AttentionBar + ControlInbox + the hero,
│   │                 heading hidden when all are quiet), "Being built"
│   │                 (ControlNow: one row per job, live step from the
│   │                 runner's beat via lib/run-step, opening the live
│   │                 session) and "Done" (ControlDone). ControlFoot = two
│   │                 rows: builder (opens settings) + New project.
│   │                 ControlFleetStatus = the hero, shown ONLY for alarms the
│   │                 rows do not already name: ONE question, one button.
│   │                 ControlInbox = one collapsed queue for every small task
│   │                 (feedback triage + widget coverage) — add a group, never a
│   │                 new full-width strip. ControlSettingsSheet = autopilot,
│   │                 refresh, builder detail (settings, not state).
│   │                 See docs/development/responsive-design.md.
│   ├── composer/  → Composer — THE composer (text, attach, voice, model,
│   │                 Send/Stop, optional modes). Loki chat (loki/Composer →
│   │                 LokiComposer), the terminal's Loki rail + Control's quick send
│   │                 (terminal/TerminalComposer) and the session box
│   │                 (terminal/SessionComposer) all render it. Never add a second message box — add a prop.
│   ├── loki/      → LokiWorkspace, Thread, LokiComposer (Composer.tsx), ThreadRail (conversation list) (chat assistant)
│   │                 StartToday on /loki: one next action, what runs now and where, what needs you, projects with PRD progress.
│   ├── redesign/app/ → loading and error shells for the signed-in work pages rebuilt 23 Dec 2026.
│   ├── redesign/compute/ → ComputePage (/compute): the machines first, each a card that opens its page, then what runs, AI tools and next job. Inside Loki Desktop, an unpaired computer offers Connect this computer. ComputeHealthPage (/compute/health) says disk, memory and swap in plain words. AddMachineDrawer waits for a new computer and asks its name. GpuMachineCard shows a connected GPU. MachineSharing (on a machine's page) and SharedWithMe hold guest work, drawn by GuestWork: docs/architecture/compute-many-machines.md.
│   ├── compute/remote/ → ShareThisScreen (/compute/share): view-only browser share. RemoteViewer (/compute/machines/[id]/control, /compute/watch/[id]): waiting, connecting, the live picture, or the matching failure. Compute cards show View, not a live thumbnail. docs/architecture/remote-session.md.
│   ├── compute/machine/ → MachineProfilePage (/compute/machines/[id]): name and note, how it is doing, what can be done with it from another device (MachineReach), what runs, AI tools, facts, sharing, remove. Control opens the live view. Away viewing asks for a fresh sign-in: a password when the account has one, a passkey when it has one, or Sign in again. MachineTile is its card on Compute. Names come from lib/machines/names. A rented server has a page at the same address (ServerProfilePage, its card ServerTile): read from Hetzner, with a name and note of one's own, or written down by hand for any other company (ServerForm; rules in lib/machines/own-servers, table own_servers). One that Loki works on opens as that machine.
│   ├── redesign/marketplace/ → MorePowerPage (/compute/more): with the marketplace open, Use, Offer, Cloud, Rent; closed, Rent elsewhere, From Loki Cloud, Offer your machine; plus perks. ListingPage (/compute/more/[id]): one computer on offer. Rules: /terms/marketplace. The site owner answers and pauses in /admin/marketplace.
│   ├── terminal/  → TerminalSurface (the ONE shell: tab strip + session bar +
│   │                 session + session box), TerminalTabStrip, TerminalModeBar,
│   │                 ProviderStatus (who is signed in: ONE chip in the
│   │                 header/toolbar, a banner only when this session's
│   │                 agent must sign in; lib/agents/provider-chip),
│   │                 TerminalComposer, ShellWorkspace (server-owned bash PTYs,
│   │                 local/sandbox only), TerminalView (the one xterm),
│   │                 terminal-transport (substrate seam).
│   │                 SessionComposer = THE box for the agent in a session,
│   │                 in the terminal view AND the conversation view, at
│   │                 every width: microphone, screenshots, prompt library
│   │                 ("/"), "What's going on?" + held-still next steps above
│   │                 it. It picks the path: a live session is typed into
│   │                 (bracketed paste + Enter), a screenshot goes via
│   │                 chat-send, nothing running → tab-inject (starts/queues).
│   │                 There is no Type / Prompt / Voice switch — never add one.
│   │                 The box's row is + · model · mic · send, nothing else.
│   │                 "+" (or "/") opens SessionPicker, a bottom SHEET (photo
│   │                 or screenshot, Keys on a phone, agent commands, Loki's
│   │                 records, the prompt library); chatkit's paperclip is
│   │                 hidden there but mounted — "Photo or screenshot" presses
│   │                 it, so paste and Camera/Photos/Files stay chatkit's. In
│   │                 the conversation view next steps are reply rows under
│   │                 the answer (ReplySteps → the box's sendRequest), never
│   │                 chips over the box. A panel pinned above the box ran off the
│   │                 screen once its search raised the keyboard. Nothing in
│   │                 it takes the keyboard on a touch screen. The agent
│   │                 cannot read Loki's database, so
│   │                 Loki's records reach it only as a VISIBLE file on the box
│   │                 (LokiFiles; feedback via /api/feedback/export, fenced as
│   │                 untrusted) — a library prompt that needs one declares
│   │                 `attach` and gets it; the box agents' contract
│   │                 (scripts/hetzner/box-agent-claude.md, re-applied on every
│   │                 deploy) tells them to ask for it in one line. SessionInfo
│   │                 (the model chip, in BOTH views: TerminalSessionInfo
│   │                 reads the log itself in the terminal view, and the box's
│   │                 row is identical in both) names the model, effort and mode
│   │                 READ from the session log, in words, and changes them
│   │                 in place: each row lists its choices and a tap sends
│   │                 the agent's own command with the choice named
│   │                 (`/model sonnet`, `/effort high`). Never type a bare
│   │                 `/model` from a sheet: the picker opens in the terminal
│   │                 behind it and nothing visible happens (2026-10-18).
│   │                 Models are FAMILIES by Claude Code's own aliases
│   │                 (fable/opus/sonnet/haiku, config/agent-commands.ts),
│   │                 never versions; the row settles on Claude Code's own
│   │                 "Set model to …" (a `setting` transcript item)
│   │                 or shows its refusal in its words.
│   │                 Modes are SSOT in config/terminal-modes.ts; never add a
│   │                 second terminal shell — add a transport.
│   │                 TerminalActions = what the screen needs TYPED (signed
│   │                 out → /login, a menu → Enter), one click from the
│   │                 session. The agent CLIs' own commands are SSOT in
│   │                 config/agent-commands.ts; they are typed as keys, never
│   │                 injected (inject wraps text in project context).
│   │                 A press on the read-only screen puts the cursor in the box.
│   │                 Below md the same state drives phone chrome:
│   │                 TerminalMobileHeader (a chat app's: back to Control ·
│   │                 the session's name, "Claude · 2 sessions · cloud
│   │                 builder" under it · ⋮, and the Chat | Terminal pill
│   │                 centred below; no row of tabs) + TerminalSessionSheet
│   │                 (the name: sessions, New session, where it runs, agent)
│   │                 + TerminalMoreSheet (⋮: What's going on?, full screen,
│   │                 text size, live keystrokes). An open session hides the
│   │                 app bars below md (useImmersiveChat), so back is the way
│   │                 out + TerminalMobileDock = TerminalKeyDeck
│   │                 (the arrows/Esc/Tab/Ctrl a soft keyboard lacks — bytes are
│   │                 SSOT in config/terminal-keys.ts), opened by the Keys
│   │                 button on the terminal's corner — never a second text
│   │                 box. While the phone keyboard is up, the app bar and the
│   │                 view switch step aside and next steps go to one row
│   │                 (`fc-keyboard-open` in globals.css). Keys open hides
│   │                 the next-step row. A command button anywhere TYPES its
│   │                 words, then Enter as its own keystroke (lib/session-
│   │                 keystrokes typeCommand) — in one write Claude Code reads
│   │                 "/model opus\r" as a paste and the CR as a newline.
│   │                 Three surfaces talk, on purpose, and only three: the
│   │                 session box (the agent), TerminalLokiRail (Loki about
│   │                 this session — beside it on a wide screen; on a phone
│   │                 "What's going on?" opens it as a SHEET showing the
│   │                 answer and its steps, with no composer and no model
│   │                 picker, `presentation="sheet"`), and /loki (Loki chat).
│   │                 Two "models" exist and are named apart: the agent's
│   │                 (the SessionInfo chip, named by model family) and the one answering
│   │                 Loki (loki/ModelPicker, "Loki answers with").
│   │                 See docs/development/responsive-design.md.
│   ├── workbench/ → WorkbenchView (/projects/[id]/workbench): one project on
│   │                 one screen, ONE box. Two windows of one desk, each a
│   │                 WorkbenchFrame (a title bar: dot · sentence · one link,
│   │                 over a body). Left, the site as Loki's browser sees it
│   │                 (WorkbenchSiteView: the bar is the address and what
│   │                 Loki is doing there, the body the review worker's frame
│   │                 — the robot's walk while it reviews; a tap opens the
│   │                 real site in its own window). Right, the robot: the bar
│   │                 is the build's state (hooks/use-run-state: the Watch
│   │                 track's sentence, lib/workbench/state-line) over
│   │                 TerminalSurface in its quiet shape (`quiet`: no
│   │                 builder picker, no tab strip, no shell rows, no agent
│   │                 switch) with its own box. A FOCUS screen: the sidebar,
│   │                 top bar and project strip leave while it is open
│   │                 (hooks/use-workbench-focus.ts). WorkbenchStrip = back, title, Open the site,
│   │                 and ONE "⋯" (the robot in its own window / on the other
│   │                 screen, the site on the other screen, full screen).
│   │                 Loki's chat is NOT here (a second box), Watch's card is
│   │                 NOT here (a second surface). A solo window
│   │                 (`?pane=session`) is the robot's frame with Close;
│   │                 WorkbenchNarrow = the phone's
│   │                 rows. Panes are SSOT in config/workbench.ts; whether the
│   │                 robot is in this window is the window's own
│   │                 (lib/workbench/layout.ts) and the project's windows on
│   │                 one machine talk over a BroadcastChannel
│   │                 (lib/workbench/bus.ts). The site is a PICTURE, not a
│   │                 frame: fleet sites forbid framing and sever
│   │                 window.opener (docs/architecture/workbench.md).
│   ├── inspection/ → InspectionWorkspace (/projects/[id]/review), ReviewBrowser,
│   │                 and RobotBrowser — Loki's browser WATCHED, the one view
│   │                 the workbench and Review share: the pointer glides to
│   │                 each press (ReviewFrame.target), the press lights up
│   │                 while live, the picture fills its box and slides to
│   │                 keep the press in sight (lib/inspection/robot-view
│   │                 viewOf). RobotEnding = the warm end of a walk watched.
│   ├── activity/  → ActivityView (scope menus, the answer as a sentence, NeedsYouCard
│   │                 and EventStream as ListRows), ActivityReport (the written
│   │                 report, the page's one action, in a sheet)
│   ├── today/     → Greeting, SummaryBar (the day in one sentence), StickyNoteCard (captures; Loki "add X to my list"), CalendarCard, WeatherCard (one line), CommitmentsCard, HabitsList — sections of rows, no cards
│   ├── people/    → PeopleList (ListRows + Show/Sort menus; import/merge in a
│   │                 sheet, PeopleBookPanel), PersonDetail (the person page)
│   ├── crew/      → CrewWorkspace (asks + roster as ListRows), AssignmentSheet,
│   │                 NewAssignmentButton, AddCrewButton, SharedTaskView.
│   │                 Work for HUMANS: an assignment is a draft until the
│   │                 operator hands it over, and the assignee answers through
│   │                 a share link with no account. Who may move a task is
│   │                 SSOT in config/crew.ts (OPERATOR_MOVES vs ASSIGNEE_MOVES)
│   │                 — never widen one to "fix" a stuck row.
│   ├── projects/  → ProjectsWorkspace + ProjectRow (list), ProjectWorkspaceView +
│   │                 ProjectWorkspaceHeader (detail). ProjectGrid/ProjectDetail
│   │                 survive only as TYPE names (project-grid-row.ts,
│   │                 project-detail-types.ts) — there are no such components
│   ├── goals/     → GoalsList (ListRows, progress ring), GoalDetail (/goals/[id]),
│   │                 NewGoalButton
│   ├── money/     → SubscriptionsList, SubscriptionSheet, NewSubscriptionButton
│   ├── habits/    → HabitsList (check off from the row; heatmap + settings in a
│   │                 sheet), HabitHeatmap, NewHabitButton
│   ├── events/    → EventsList (by date: deadline, else the day it happens),
│   │                 EventSheet, NewEventButton
│   ├── prompts/   → PromptLibraryClient (ListRows: yours, then Loki's by group),
│   │                 RunModal (THE Run sheet: one Run button — a project's
│   │                 agent for project work, Loki for personal prompts,
│   │                 lib/prompt-run), ScheduleModal, PromptForm, PromptPreview
│   ├── settings/  → SettingsTabs (a list of sections on a phone, a rail from lg),
│   │                 one component per section (TeamSettings = invite flow)
│   └── system/    → JobDetail, SystemStats, FleetDoctorCard, ScheduledJobsCard,
│   │                 RecentFailuresCard, HetznerCapacityCard (no AutopilotCard)
├── config/        → SSOT for navigation, channels, prompt-library, subscriptions,
│                    actors (who may be listed vs delegated to) and crew (who
│                    may move an assignment, and to where)
├── db/
│   ├── schema/    → Drizzle tables (SSOT for all types)
│   └── queries/   → Data access functions (one file per domain)
├── hooks/         → useFetch, useCreateMutation, useInlineEdit
└── lib/           → constants, dates, tools, utils, api/* wrappers

home/              → Agent orchestration library. Pure pieces that tail one
                     append-only JSONL event log: watcher.ts (Bridge — emits
                     worker.idle when ~/.loki/sessions/*.md changes),
                     plus decide/render/state/emit/log/projects/calendar-drain.
                     The worker (zellij consumer) was deleted 2026-09-11.
                     The standalone Brain (home/server.ts, port 3001) and its
                     scripts/home-start.sh launcher were RETIRED in a3f470d.
                     These pieces are a LIBRARY, not a process — three different
                     executors embed them via startWatcher():
                       • scripts/box-runner.ts — systemd on the box. The DEFAULT.
                         Exists precisely to delete the "laptop must be on"
                         dependency (b62e3aeb, 2026-06-26).
                       • desktop/ (Loki Desktop) — the user's own machine, for
                         work that must touch local files or a local checkout.
                       • scripts/hosted-runner.ts — ephemeral hosted runs.
                     Do NOT describe any one of them as the sole executor; which
                     one serves a given workflow is SSOT in
                     docs/development/cloud-local-workflows.md. Dispatch goes through /api/inject → pending_command → an authorized
                     runner. Project-owned sessions are the execution identity;
                     Tabs are owned PTYs keyed by project; there is no
                     multiplexer to guess. Which builder runs a project is a
                     STORED decision (locus lock → `builder_pref` → cloud
                     floor, src/lib/execution-access.ts), never presence. To
                     iterate on a single piece, run it directly (`pnpm exec tsx
                     home/watcher.ts --start`); test the whole library with
                     `pnpm run test:home`. Full docs: home/README.md.

widget/            → The embeddable feedback widget customer sites load as
                     <script src=".../widget.js">. Zero-dependency vanilla TS,
                     bundled by esbuild on `prebuild` into public/widget.js
                     (gitignored — built, never committed). widget/chat/ is the
                     one exception to zero-dependency: the conversation drawn
                     by @bitbaum/chatkit (on Preact), its own lazy chunk
                     public/widget-chat.js, opt-in by data-fc-chat="kit". main.ts is the UI
                     (Shadow DOM, so host CSS cannot reach it), voice.ts is
                     speak-your-feedback, report-payload.ts is the shared
                     budgeting the ingest route also relies on.
                     This is the ONLY surface strangers on other people's sites
                     touch, so it earns the same care as src/ — it is covered by
                     `pnpm run lint` and tsc. It cannot see globals.css or
                     Tailwind, so its colours travel differently: the boot
                     response ships PALETTE.widgetThemes — light AND dark,
                     GENERATED from Loki's own globals.css (:root / .dark) by
                     scripts/generate-widget-theme.ts, so the panel is Loki's
                     monochrome, never OrangeCat's orange
                     (scripts/test/widget-theme-from-tokens.ts fails on drift).
                     Every widget stylesheet reads var(--lk-…) and the host
                     says which mode (widget/theme-mode.ts): the owner's Loki
                     choice (user_preferences.theme, saved by ThemeSync),
                     everyone else their device's. Never type a colour into
                     widget/ or palette.ts — change the tokens and regenerate.

extension/         → Loki for Firefox (Android and desktop): fills a form Loki
                     hands it and stops at the final button — the phone half
                     of what Loki Desktop's browser window does on a computer.
                     A web page cannot type into another site, so on a phone
                     an extension is the only way. Recipes are SSOT in
                     src/config/browser-tasks.ts and the filler is the same
                     src/lib/browser-fill.ts Loki Desktop runs; the manifest is
                     GENERATED from the recipe hosts (scripts/build-extension.ts
                     → extension/dist, gitignored). Every hand-off starts at
                     /fill, which picks the filler this device has.
                     scripts/test/browser-extension.ts loads the built
                     extension in Chromium end to end. Shipped to AMO by
                     .github/workflows/extension-release.yml once the AMO key
                     secrets exist.
```

## Views

| View | Route | Status |
|------|-------|--------|
| Inbox | /inbox | `/control` and `/home` redirect here. The morning brief, every decision that waits, and the box to start work. The count of decisions has a control that says what was counted and when. Phone tabs wrap so no label is cut. On a phone a line opens a full-screen detail with Back; browser Back closes it too. On a computer the list stays wide enough to read, and the first line opens beside it. Opening a line shows the decision; it does not approve it. |
| Missions | /missions | RETIRED — redirects to /projects. |
| Agents | /agents | RETIRED — redirects to /inbox. |
| Loki | /loki | Default screen after sign-in. One next action, then projects with PRD progress (first on a phone, above the composer), then what is running and what needs you, then the chats and the composer. The Needs you count has a control that says what was counted, from where, and when. On a phone the start list pads past the composer fade so a heading is never left sitting on the box. Loading and error stay in the shell. |
| Suggestions | /inbox/suggestions (`/suggestions` redirects) | Every front Loki keeps records on — Build, Business, Goals, People, Money, Habits (SSOT `config/suggestion-avenues.ts`) — read into one board of things to do next, each naming the record it came from. "Do it" opens Loki with the ask written and the project set (or the page only the person can act on); "Not now" hides it for a month. Decisions are rows in `suggestion_decisions` and are the ONLY source of the page's numbers; the `/loki` and Control build rows honour them too. Rankers are pure (`lib/build-suggestions/rank.ts`, `lib/suggestions/life.ts`); `lib/suggestions/load.ts` gathers |
| Ideas | /inbox/ideas | What the person said was an idea, in their words: typed or spoken here, or "Idea: …" in any chat (`lib/ideas/rules.ts`, no model). A project it names is set by itself; type and project can be set by hand. Add to the plan goes through the plan's own way in, so a duplicate is offered as a report on the item it repeats. Nothing is deleted: dropped with a reason, or parked |
| My desk | /compute/desk | The devices Loki is open on and the session each one shows; open a session on another device, or speak into it from the phone (`lib/desk/rules.ts`) |
| Approvals | /inbox/approvals (`/approvals` redirects) | List of waiting decisions, the open one beside it on a computer. The Approval Queue as a destination — review/approve Loki's proposed actions; locked-zone state shows pending count + unlock CTA. Package updates a project's setting held (Update / Not now / Stay on this version) sit here too, shown behind the PIN as well — they name no private data. So do new accounts' build requests from /change (`config/build-requests`, operator only): the cloud builder runs only the operator's commands, so a stranger's "Make it real" is filed, approved here, and built as the operator's client work behind a code of that preview's own (`getProjectPreviewCode`); the visitor follows it on `/change/requests/<id>` |
| Feedback | /inbox/reports (`/feedback` redirects) | Every report across the fleet in one ironing-out loop: what phase each fix is in and the next action, without opening a project. Fed by the embeddable widget (`widget/`, served as `/widget.js`), AI review, and synthesized briefs. `ControlInbox` is the preview; this is the surface |
| My feedback | /inbox/sent (`/my-feedback` redirects) | The REPORTER's side of the same loop — the one feedback surface whose reader may be a stranger on someone else's site. Renders through the same pieces as `/feedback` (`FeedbackReportText`) on purpose: it kept its own row markup once, and the three-line clamp shipped to the operator inbox never reached it, so the person who asked for it watched their own report swallow the list. Status is DERIVED, never the DB word — `lib/feedback/reporter-view.ts` writes every reporter-facing sentence so builder asks, raw agent errors and run ids cannot travel. A seat on someone else's project (a Builder, a client, a viewer) asks; the owner decides — whoever asks pays, in their own builder (`docs/architecture/private-builders.md`), so no seat spends the owner's engine (the monthly client allowance that did was retired 2026-10-20). A change built FOR the person who asked (`site_feedback.on_allowance`, read as `previewFirst`) opens as a draft and waits here, and on their project page, as "Ready for you" with **Make it live** (`lib/feedback/go-live.ts`). On the site itself a member is known by their own member pass (`#loki-member=`, `lib/feedback/member-pass.ts`) — never the owner's link, which is the owner's console. A visitor with no account follows a note from its tracking link (`/claim-feedback`, mailed to the address they leave), which opens on the note's status; an account is optional, below it |
| Sessions | /terminal | (Was "Terminal".) Each agent's session, read as Chat or as its Terminal (the Chat | Terminal pill names views, never the agent; an agent with no chat view shows only the terminal). The terminal scrolls with a finger and, past the oldest kept line, points at Chat. The model chip's sheet: Model and Effort as `<Segmented>` rows, each choice explained. New session has Effort as its own field; a chosen level is given at spawn (`claude --effort`, Codex `model_reasoning_effort`). Mode as a list, switched by Shift+Tab until Claude Code's own footer names it (`use-live-mode`, `lib/claude-mode-footer`). Watch/drive the cloud builder or local Loki Desktop PTY per project tab. Nothing open: your projects, each with Resume (TerminalResume → `/api/agent/launch {resume:true}` → `claude --resume` of the folder's newest conversation; Codex: `codex resume --last`; other agents say Start), never a form. The box runner writes down its open sessions (`desktop/src/main/tab-memory.ts`, `~/.loki/open-tabs.json`) and reopens them when it starts, with the same model and effort, so a deploy's restart no longer ends them. When a session ends — including a close Loki asked for, and a runner restart — the runner writes the time and a plain-words reason (`desktop/src/main/session-ends.ts`, `terminatePty`). It stays under Earlier with a short title that ends on a complete phrase, the full task in a panel on hover, focus or tap, the branch or the state in plain words, never a folder path, today or yesterday in the viewer timezone, and Resume or Relaunch (`lib/session-list-display.ts`). A row with no task is named by project, folder and branch. At 1920 the left list is wide enough for one-line titles, including when the Home terminal is open. A legacy row with no end record says "Ended, reason not recorded" and shows its last-activity time. Opening `/terminal` with no session named shows the list and attaches to nothing until the person picks one. The pane says to pick a session; it does not pretend one is opening. The live terminal takes the keyboard only after a click into it, or when the person opens or starts a session on purpose. Each end that is not live again raises one Inbox alert within a minute of the heartbeat that carries the record. Browser tests inside a cloud box run one at a time with a memory ceiling (`scripts/browser-step.sh`). **Plain shell**: a row "Plain shell" (nothing open, and in the session sheet) opens a real bash login shell on the builder — no project, no agent — operator-only, behind the PIN with a 10-minute idle lock, audited without content (`docs/architecture/plain-shell.md`, `lib/shell-session.ts`); it takes raw keystrokes, never the agent box |
| Activity | /activity | Fleet activity timeline — digests, event stream, per-project status strip across windows (hour/day/week/month). `/digests`, `/decisions` and `/history` are redirect stubs onto this page |
| Atlas | /atlas | RETIRED — redirects to /projects. Live URL and down-state live on Projects |
| Duet | /duet | RETIRED — redirects to /inbox |
| Today | /today | Calendar, weather, commitments, bills, daily habit check-off, log conversation |
| People | /people | Private address book: All/Active/Fading/Stale/Unknown, search, list beside the open person on a computer (email, last contact, what Loki remembers, Ask Loki). Import and merge in a sheet. `/people/[id]`: note, ways to reach them, conversations, details, actions |
| Crew | /crew | Your crew first, then work waiting for a person. Draft → hand over (mints a share link) → they accept/decline/deliver → you accept. Paid assignments mirror to OrangeCat as a service; the roster is person entities flagged `crew:member`, never a parallel table |
| Money | /money | The month as one sentence (per currency — no exchange rate is invented), subscriptions as ListRows, each opening a sheet (mark paid, edit, verify, alternatives, cancel, delete) |
| Goals | /goals | Open goals as ListRows (progress ring, due · project), Work it out with Loki, Sort/Project menus. Empty: "What are you working toward?" `/goals/[id]`: progress, date, milestones, sub-goals (their own pages), habits that feed it, actions |
| Projects | /projects | ListRows: a search row, Show/Sort menus, one plain line per project (`lib/project-list-line.ts`: broken → busy → needs you → how it is) and the time since its last run; earlier `-refresh-` copies and archived projects fold under Archived. On a computer, with no project picked, the right side shows an overview: how many are working, need you, or live, what needs attention, and recent activity. The `+` asks "Build a site" or "Add an existing project" (`NewProjectChooser`). A project page: one title, a section menu on a phone (tabs from md), sections as plain headings, checks/stage/feedback counts in Story; per-project dossier + shareable public link (/share/project/[token], audience-scoped resource visibility). A new site's kickoff plans which fleet packages it is BUILT FROM (`lib/kit-plan`, trigger words SSOT `config/kit-plan.ts` keyed by catalogue name, validated against the live catalogue): the kickoff screen says it in plain words (`KitPlanPreview`, text only, never a gate), the first build's prompt carries it as a `BUILT FROM` block with install lines and "do not write your own", and client work is also told to swap `@bitbaum/design-tokens` for the client's tokens. The plan is stored on `user_projects.kit_plan` (a plan — never written into `project_packages`, which stays observations) and shown as a "Planned" line under Built from; the kickoff run's `payload.kitPlan` records planned vs observed after the first build (`lib/kit-plan/coverage.ts`) |
| Workbench | /projects/[id]/workbench | One project on one screen, one box: the site as Loki's browser sees it (the review worker's frame; a tap opens the real site in its own window, beside or on the other screen) and the robot (the Sessions surface, quiet, with its box) under one line of state (the Watch track's sentence). One "⋯" for windows, screens and full screen. `?pane=session` makes a window the robot alone. Below xl the robot alone; on a phone the same things as rows |
| The build | /projects/[id]/control | A project's build on one screen, sorted out of answers other pages show (`lib/live-check/control.ts`): being built, waiting for you, stuck or broken, next with the reason, done with its proof. An item is live only once it was seen working on the live site (`lib/live-check/rules.ts`): Loki's browser opens the pages its words name and looks for the quoted words, at two sizes, again each day; anything else a person tries. The session that built it never counts. Owner only |
| Packages | /packages | On a computer the list stays and the first package opens beside it until another is picked. What the fleet is built from: every shared package in bitbaum/fleet's register (read through the fleet brief's one fetch, `lib/packages/catalogue.ts`), its latest version, and which of your projects is on which version (`/packages/[slug]`, behind first). Rows in `project_packages` are OBSERVATIONS read from each repo's package.json + lockfile (`lib/packages/sync.ts`) — never decisions; a project's Story tab shows the same as "Built from". Each project's UPDATE SETTING (`user_projects.package_updates`: Automatic / Ask me / Stay on these versions, SSOT `config/package-updates.ts`) is applied to its open Dependabot PRs every 15 minutes (`lib/packages/updates.ts`, cron `sync-package-updates`): Loki adds its own `hold` label where the setting or a breaking bump says wait, removes only holds it added, and merges only a breaking update a person approved once green — Dependabot proposes, the fleet sweep merges. Held updates are cards on /approvals, read from `package_update_requests`. The package's OWNER (whoever owns the Loki project that is the package repo; with no such project, whoever's GitHub token can push — `lib/packages/release-access.ts`) releases from `/packages/[slug]` ("Unreleased": changes since the highest version tag, next version from conventional commits — under 1.0 breaking is a minor — `lib/packages/release.ts`): Loki dispatches the repo's own `release.yml` (bitbaum/fleet `templates/package`) with an exact version and stores nothing about it. "Rollout" per recent version is DERIVED (`lib/packages/rollout.ts`); "Pause vX.Y.Z everywhere" is the one stored decision (`package_release_pauses`, SSOT words `config/package-releases.ts`): the update sync holds every open update to that version in every project whatever its setting, and resume removes only holds nothing else wants. **npm** (the panel at the top): the owner pastes ONE npm key (made on npmjs.com from a phone; settings SSOT `config/npm-publishing.ts`), Loki keeps it sealed (`lib/secret-box.ts`, table `npm_publish_keys`, never sent to a browser), and for every package npm does not know yet writes it into the package repo as the Actions secret `NPM_BOOTSTRAP_TOKEN` and starts its `publish.yml`, which publishes the first version and links itself as trusted publisher — later releases need no key. The 15-minute package cron does the same for packages registered later (`lib/packages/npm-publish.ts`). Android Chrome/Brave run no extensions, so this needs no browser extension at all |
| Habits | /habits | "3 of 5 done today", daily streaks over the last 30 days as a strip on each row, check-off on the left; the row opens a sheet: heatmap, how often, linked goals, pause, rename, delete |
| Events | /events | Coming up / no date / past (deadline, else `date_start`), a Show menu for kinds, a sheet per event (edit, ask Loki, archive, delete) |
| Prompts | /prompts | Your prompts and Loki's library as rows; a row opens the Run sheet with ONE Run (the project's agent — started or queued through the inject core, also for a repo-only project — or Loki, streamed, for personal prompts); repeat on a schedule from the row's menu |
| System | /compute/health (`/system` redirects) | Machine health in plain words: memory, swap, disk and load from the last reading, including when the computer is off. A computer that has not sent a reading is still listed. Scheduled jobs; more records behind one tap. |
| Memory | /memory | Private connected workspace: ecosystem roles, project purposes and next actions; research articles and canonical roadmap; recorded relationships and reusable foundations, with technical dependencies secondary; search and portable agent handoffs (`docs/architecture/knowledge-map.md`). Activity and data controls remain together below the map |
| Thoughts | /thoughts | Published essays on architecture and execution systems |
| Settings | /settings | Twelve sections: a list of rows on a phone (each opens with a back row; the back gesture returns to the list), a rail from lg. You lists name, username, photo and sign-in as rows; Edit opens the form. Deep links `#ai`, `#agent` open a section. AI tools includes the switching policy: ask or automatic per tool and machine, Grok always ask |
