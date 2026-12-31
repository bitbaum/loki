/**
 * Loki Desktop release history — SSOT for /releases page + footer version pill.
 *
 * Append a new entry to FLEET_RUNNER_RELEASES per release. The first entry
 * (newest) is treated as "current"; the rest render as a vertical timeline.
 *
 * Editing rules:
 *  - One entry per desktop release tag pushed to loki-releases.
 *  - `date` is the GitHub release publishedAt (UTC, ISO 8601).
 *  - `highlights` is 1–6 short user-facing bullets, written as plain English
 *    sentences ending with a period. No commit-message slang ("refactor:",
 *    "fix:"); the audience here is "person who installed Loki Desktop and
 *    wants to know what changed."
 *  - `breaking` is for genuine compat breaks (config rename, removed flag).
 *    Empty array when none.
 *  - `notes` is an optional one-paragraph hand-written explanation of WHY
 *    the release matters. Empty string is fine for routine releases.
 */

export interface ReleaseEntry {
  version: string; // e.g. "0.7.4"
  tag: string; // e.g. "loki-desktop-v0.8.110" (matches GitHub release tag)
  date: string; // ISO 8601 UTC, e.g. "2026-06-07T14:35:53Z"
  highlights: string[]; // user-facing bullets
  breaking: string[]; // compat-breaks, empty if none
  notes: string; // optional hand-written paragraph; "" if nothing extra to say
}

/** Newest first. */
export const FLEET_RUNNER_RELEASES: ReleaseEntry[] = [
  {
    version: "0.8.112",
    tag: "loki-desktop-v0.8.112",
    date: "2026-12-31T17:00:00Z",
    highlights: [
      "On Linux, the picture of a shared screen is now made by Loki Desktop itself. When a part is missing, Loki names it and shows the command that installs it.",
      "A request to see a screen or to open a terminal is picked up within seconds, also when an answer is lost on a poor connection.",
      "A question waiting at the computer no longer holds up other requests. Neither does a cleanup or an update.",
      "The home terminal lets go of your terminal session when nobody is looking, so a phone no longer decides its size. It is there again when you look.",
      "Stop sharing in the tray also ends a request that is still on its way.",
      "With several computers, a terminal or a screen opens on the one you asked for.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.111",
    tag: "loki-desktop-v0.8.111",
    date: "2026-12-30T14:32:00Z",
    highlights: [
      "Remote viewing now waits for a real picture. If the computer cannot capture its screen, Loki tells you.",
      "The sharing indicator shows whether the viewer can use your keyboard and mouse.",
      "Locking a Linux computer ends remote viewing and control. If Loki cannot check the lock, it asks for approval at the computer.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.110",
    tag: "loki-desktop-v0.8.110",
    date: "2026-12-30T12:00:00Z",
    highlights: [
      "Loki reads reset times from AI tool refusals and can continue a stopped session with the next available AI tool.",
      "The Linux package is named loki-desktop, and an upgrade replaces the earlier Loki Desktop package automatically.",
      "Watching a computer shows whether it is connecting, waiting for someone there, locked, or has no picture yet. A blank screen is not left up without a reason.",
    ],
    breaking: [],
    notes:
      "Installing the .deb shows loki-desktop. A machine that already has the earlier package name is upgraded in place.",
  },
  {
    version: "0.8.109",
    tag: "fleet-runner-v0.8.109",
    date: "2026-12-29T12:30:00Z",
    highlights: [
      "Compute can watch this computer live and, after you say yes in the tray, use its keyboard and mouse.",
      "Linux install is one line, including NixOS.",
    ],
    breaking: [],
    notes:
      "On the computer, turn on “Show this screen in Loki” and, for control, “Let Loki take over”. A banner with Stop stays visible while someone is connected.",
  },
  {
    version: "0.8.108",
    tag: "fleet-runner-v0.8.108",
    date: "2026-12-29T08:36:00Z",
    highlights: ["Terminal can join a running Zellij session started in your terminal emulator."],
    breaking: [],
    notes:
      "Set LOKI_HOME_ZELLIJ_SESSION on your unsealed builder to the session’s name. Keep your terminal emulator open and use Terminal in Loki to join the same session.",
  },
  {
    version: "0.8.107",
    tag: "fleet-runner-v0.8.107",
    date: "2026-12-28T14:00:00Z",
    highlights: [
      "Loki sees which plan Claude Code and Codex are signed in with on your computer, and shows it under Compute.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.106",
    tag: "fleet-runner-v0.8.106",
    date: "2026-12-28T13:00:00Z",
    highlights: [
      "On Linux, Loki finds hidden browsers that a finished job left running on your computer, says what they use, and closes them when you say yes.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.104",
    tag: "fleet-runner-v0.8.104",
    date: "2026-12-26T23:00:00Z",
    highlights: [
      "Work that waits starts sooner: a session that finished and only has files left to save no longer takes a place.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.103",
    tag: "fleet-runner-v0.8.103",
    date: "2026-12-26T22:00:00Z",
    highlights: [
      "Loki also says whether the processor, the disk and the battery of your computer are enough, and what to do when one is not.",
      "Macs and Windows computers show which programs use their memory and how often it ran short.",
      "One tap turns the advice into a request to Evig. You read it there before you send it.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.102",
    tag: "fleet-runner-v0.8.102",
    date: "2026-12-26T20:00:00Z",
    highlights: [
      "On Linux, Loki sees which programs use your computer's memory and how often it ran short, and says the best way to improve it: which memory to add, or when a different computer is the better buy.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.101",
    tag: "fleet-runner-v0.8.101",
    date: "2026-12-26T00:30:00Z",
    highlights: ["On Linux, terminals and AI tools start again on every supported system."],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.100",
    tag: "fleet-runner-v0.8.100",
    date: "2026-12-25T23:00:00Z",
    highlights: [
      "Start something new on your own computer: say what you want, and your AI tool builds it in a new folder there.",
      "Say no in the browser and Loki Desktop hears it at once, instead of waiting for a yes.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.99",
    tag: "fleet-runner-v0.8.99",
    date: "2026-12-25T12:00:00Z",
    highlights: [
      "Adding a computer takes one yes: Loki Desktop opens your browser, where you are signed in, and you say the computer is yours.",
      "Update Loki Desktop on any of your computers from its page in Loki, also from your phone. On Ubuntu and Debian that computer asks for its password; no terminal.",
      "Free up space on your own computer: package caches and old trash can go once you have seen the list, and Loki shows which of your folders take the most room.",
      "A computer you add opens Loki Desktop by itself when it starts. The menu of its icon switches that off, or on for a computer you added before.",
    ],
    breaking: [],
    notes: "A Mac still needs a new version installed by hand.",
  },
  {
    version: "0.8.98",
    tag: "fleet-runner-v0.8.98",
    date: "2026-12-24T18:00:00Z",
    highlights: [
      "Loki Desktop looks for a new version every few hours, also when it stays open for days. Before, it looked only when it started.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.97",
    tag: "fleet-runner-v0.8.97",
    date: "2026-12-24T14:00:00Z",
    highlights: [
      "A guest you invited can run work on your Linux computer, sealed off from your files, your programs and your home network.",
      "Before a computer takes guest work, Loki Desktop tries every known way out of the sealed room there and says which tool to install when it cannot seal.",
      "Ending a share or pressing Stop ends a guest's running job within seconds.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.96",
    tag: "fleet-runner-v0.8.96",
    date: "2026-12-24T10:00:00Z",
    highlights: [
      "Antigravity is started by its own command, agy, where it is installed.",
      "AMD graphics cards on Linux are shown with their memory, as NVIDIA cards already were.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.95",
    tag: "fleet-runner-v0.8.95",
    date: "2026-12-24T07:00:00Z",
    highlights: [
      "A conversation started outside Loki can now be read in Loki, by its own id.",
      "A new session shows in the Terminal within seconds, not minutes. So does a session that waits for your answer, and you are told when nobody answers it.",
      "Nothing new starts on a disk that is nearly full, and the wait says that is why.",
      "A session that goes on on another computer takes all its files along, also what it never committed.",
      "A session that stays open only for unsaved work can put that work on a branch and close, in one press.",
      "A session closes by itself once its change is live. What it did stays under Earlier.",
      "Work that waits for a free place says which of your sessions have the places.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.94",
    tag: "fleet-runner-v0.8.94",
    date: "2026-12-24T05:00:00Z",
    highlights: [
      "An idle session no longer holds a place, so waiting work starts as soon as the machine is free.",
      "A session that crashes on your own computer comes back by itself, up to three times an hour.",
      "Work that was interrupted by a restart goes on by itself.",
      "Sessions open when Loki Desktop closes are listed under Earlier, with the reason.",
      "A new session starts from its branch as it is on GitHub now, and a branch that does not exist is refused instead of replaced.",
      "Closing a session never removes a folder another open session works in.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.93",
    tag: "fleet-runner-v0.8.93",
    date: "2026-12-22T18:00:00Z",
    highlights: [
      "The app is Loki Desktop everywhere: the installer files are Loki-Desktop-…, and the program is loki-desktop. Your sign-in and settings stay where they are.",
      "A site review starts its own browser on the machine, without an AI session.",
      "A new session starts at the permission level you pick, and can continue in a worktree an ended session left behind.",
      "Starting a session never replaces one that is already open.",
      "A launch waits only when the machine is short of memory, not when old pages sit in swap.",
      "A session that crashes or is stopped for memory is resumed by itself in its own folder and conversation, up to three times an hour.",
      "Resume on an ended session returns to the folder it ran in, not the main checkout.",
      "Existing worktree lists the project copies on the machine, with their branch.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.92",
    tag: "fleet-runner-v0.8.92",
    date: "2026-12-22T17:00:00Z",
    highlights: [
      "A healthy cloud session is no longer stopped because its memory was counted several times.",
      "A memory reading larger than the machine or the builder can hold is ignored.",
      "A session Loki stopped says why, with the memory it used and the memory it may use.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.91",
    tag: "fleet-runner-v0.8.91",
    date: "2026-12-21T19:00:00Z",
    highlights: [
      "A session is no longer stopped for memory the machine still has free.",
      "Memory is read from the container, then from each process's share, so shared pages are not counted twice.",
      "Activity warns when a session is near its memory cap, and Resume reopens a stopped session in the same folder.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.90",
    tag: "fleet-runner-v0.8.90",
    date: "2026-12-21T18:00:00Z",
    highlights: [
      "Check AI tools now re-reads each tool on the machine, including sign-in.",
      "A failed AI tool check is tried again within minutes.",
      "If a tool's command now runs a different program, Compute says so.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.89",
    tag: "fleet-runner-v0.8.89",
    date: "2026-12-21T16:32:23Z",
    highlights: [
      "See available models and limits reported by each builder.",
      "See when an AI tool is unavailable or has reached its quota.",
      "See verified AI tool status on Compute.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.88",
    tag: "fleet-runner-v0.8.88",
    date: "2026-12-21T09:26:51Z",
    highlights: [
      "Start sessions when the cloud builder has room, even with the home terminal and long-idle sessions open.",
      "Open Codex sessions with a Codex model even after switching from a different agent.",
      "The terminal catches up on its own when a connection drops.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.87",
    tag: "fleet-runner-v0.8.87",
    date: "2026-12-20T11:15:00Z",
    highlights: [
      "Review local git diffs and browse repository files in right-pane tabs right inside Loki Desktop, with one-click Send diff and Ask about file actions.",
      "Live structured chat transcripts now stream for Codex and Gemini sessions in addition to Claude Code.",
      "Approve or change per-domain browser permissions directly inside Loki chat turns without leaving your conversation.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.86",
    tag: "fleet-runner-v0.8.86",
    date: "2026-12-20T09:50:00Z",
    highlights: [
      "Open real multi-tab browser views right inside Loki Desktop beside your chat and agents, with persistent logins and per-domain agent permissions.",
      "Pick any element on a page with Pick & Fix to send its selector and console errors straight to your agent.",
      "Loki Desktop now auto-detects local dev servers on Linux and hides the default menu bar until Alt is pressed.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.85",
    tag: "fleet-runner-v0.8.85",
    date: "2026-12-19T17:45:00Z",
    highlights: ["See local commits that still need to be pushed in Loki’s In flight view."],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.84",
    tag: "fleet-runner-v0.8.84",
    date: "2026-12-18T17:00:00Z",
    highlights: [
      "Errors from a failed download of a project's code no longer carry any sign-in details, in any form.",
      'A project whose repository does not exist says so and how to fix it, instead of "no checkout".',
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.83",
    tag: "fleet-runner-v0.8.83",
    date: "2026-12-18T16:00:00Z",
    highlights: [
      "The desktop runner's log no longer shows the start of the computer's sign-in token.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.82",
    tag: "fleet-runner-v0.8.82",
    date: "2026-12-17T10:30:00Z",
    highlights: [
      "Each computer now tells Loki which computer it is. Two computers signed in to one account no longer appear as one.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.81",
    tag: "fleet-runner-v0.8.81",
    date: "2026-12-16T16:59:45Z",
    highlights: ["Errors reported by the desktop runner no longer carry git credentials."],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.80",
    tag: "fleet-runner-v0.8.80",
    date: "2026-12-14T23:30:00Z",
    highlights: [
      "Third-party components with published security advisories are updated. Nothing you use behaves differently.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.79",
    tag: "fleet-runner-v0.8.79",
    date: "2026-12-13T08:40:00Z",
    highlights: [
      "Its live connection to Loki comes back by itself after any failure. Before, one refused sign-in ended it until Loki Desktop was restarted, and what was typed in the browser did not arrive.",
      "Opening a session in a second window no longer clears the screen and the scrollback of the first.",
      "It reports every AI tool session on this machine, started in Loki or not, with the folder each works in.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.78",
    tag: "fleet-runner-v0.8.78",
    date: "2026-12-11T04:30:00Z",
    highlights: [
      "On Loki Cloud, a session that stops answering or uses more memory than a session may have is stopped, and the Terminal says why with Resume beside it.",
      "One frozen session no longer keeps other sessions from starting.",
      "It reports which of the tools a job can need are installed on this machine (git, Node, pnpm, Python, Docker, Podman, a headless browser, Ollama), with the time it looked. The Machines page shows it.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.77",
    tag: "fleet-runner-v0.8.77",
    date: "2026-12-08T10:30:00Z",
    highlights: [
      "Claude Code starts in this computer's terminal on the Terminal page. Where Claude Code was installed with nvm, it said “claude: not found”.",
      "No Zellij tip pop-up over Claude when that terminal opens.",
      "The connect dialog and the update notice say Loki Desktop too, and its settings stay where they were.",
      "It reports this computer's check queue (what runs, what waits) to the Machines page, within seconds of a change.",
      "Loki Desktop opens its window when you open it (on Wayland it ran with none), waits in the tray at login, and keeps running when you close the window; Quit in the tray quits.",
      "Updates come from loki.orangecat.ch, and only ever to a newer version. GitHub had hidden the old download page from anyone not signed in, so no machine could update.",
      "Its window belongs to the Loki Desktop launcher, so your panel shows its name and icon.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.76",
    tag: "fleet-runner-v0.8.76",
    date: "2026-12-08T02:00:00Z",
    highlights: [
      "Watch this computer's screen in Loki from your phone, and take over with a tap or the keyboard.",
      "Nothing is shown until you turn on “Show this screen in Loki” in the tray menu, and nothing is pressed until you turn on “Let Loki take over”.",
      "Taking over works on Linux desktops with xdotool; watching works everywhere the screen can be captured.",
      "The tray menu, windows, notifications and About say Loki Desktop too. Your sign-in and settings stay where they are.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.75",
    tag: "fleet-runner-v0.8.75",
    date: "2026-12-07T18:00:00Z",
    highlights: [
      "The desktop app is now called Loki Desktop.",
      "A session you start shows up in Loki within seconds. Before, one started right after another could take minutes to appear.",
      "Agents no longer inherit another Claude Code session's markers, so their conversations are saved and show in Loki's chat view.",
      "Claude Code's own terminal opens on this computer from the Terminal page.",
    ],
    breaking: [],
    notes:
      "Release 0.8.71 was the last one any machine received: releases were cut by a job that stopped running on 15 November. This one carries everything since.",
  },
  {
    version: "0.8.74",
    tag: "fleet-runner-v0.8.74",
    date: "2026-12-06T10:04:11Z",
    highlights: ["Plain-shell key delivery and restart handling tightened."],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.73",
    tag: "fleet-runner-v0.8.73",
    date: "2026-12-05T20:00:00Z",
    highlights: [
      "A session starts on the model it was asked for and under its own title, and a model change is applied at the session's next idle point. Nothing types a model command into a running session.",
      "A session that ended can be resumed in its own work folder, and its conversation can still be read after its terminal is gone.",
      "A full cloud builder parks the session that has been idle longest and starts the new work; it no longer asks you to close a session.",
      "Each session reports when it last printed, what it is still running, and whether it is asking you something.",
      "The builder never closes, by itself, a session that is waiting for or running a heavy step, or that has uncommitted or unpushed work in its own folder. It closes it later, once it is free and quiet.",
      "A session that is running a command it started, such as a test run in the background, is not closed as idle either.",
      "A named session is started as one of Claude Code's own background sessions, so it is in Claude Code's session list (Left arrow) under its name, and its tab attaches to it.",
      "On a sealed builder the Terminal opens Claude Code inside the seal instead of refusing.",
      "When a session ends with work left, the builder pushes it to the branch the session ships as, and says in the run's reason where the work is when the push fails.",
    ],
    breaking: [],
    notes:
      "On 5 December a session with unsaved work was closed while it waited its turn for a test run. A waiting session prints nothing, which looked idle. The builder now knows the difference.",
  },
  {
    version: "0.8.72",
    tag: "fleet-runner-v0.8.72",
    date: "2026-12-04T12:00:00Z",
    highlights: [
      "The builder can start a coding tool's own sign-in when the owner asks from Loki, and sends back only the sign-in link and code.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.71",
    tag: "fleet-runner-v0.8.71",
    date: "2026-11-12T10:00:00Z",
    highlights: [
      "The cloud builder closes an agent session nobody has touched for six hours, so its memory comes back. Resume picks the conversation up where it stopped.",
      "Commits and pull requests a Loki-launched Claude makes are signed without a model name, unless you set your own attribution.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.70",
    tag: "fleet-runner-v0.8.70",
    date: "2026-11-12T07:40:00Z",
    highlights: [
      "The builder also reports the branch a task pushes to, and the branch it is on when it stops, so a task's own pull request is found even when the agent named its branch itself.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.69",
    tag: "fleet-runner-v0.8.69",
    date: "2026-11-12T07:35:00Z",
    highlights: [
      "A task that runs beside a busy project's own session starts from the project's main branch, in a new conversation, and no longer pulls changes into the folder the busy session is working in.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.68",
    tag: "fleet-runner-v0.8.68",
    date: "2026-11-12T07:30:00Z",
    highlights: [
      "A task counts as delivered only once Claude Code's own conversation shows your request. If the agent is busy with something else, the task says so instead of reading as delivered.",
      "The builder reports the moment a task reached the agent, so a quick task's report is matched to it.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.67",
    tag: "fleet-runner-v0.8.67",
    date: "2026-11-12T05:30:00Z",
    highlights: [
      'A new session is no longer failed as "not signed in" because an older session in the same folder once was. Only what this run\'s agent says counts.',
      "Grok, Antigravity and other agents are checked from their own output, and a sign-in error names that agent and its own fix instead of Claude's token.",
      "A brief that talks about rate limits no longer marks Claude out of quota: only Claude's own usage-limit error counts, and an AI tool that finished a task since its last limit is offered again.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.66",
    tag: "fleet-runner-v0.8.66",
    date: "2026-11-12T04:45:00Z",
    highlights: [
      "The builder reports which branch the agent is working on, so a task only shows a pull request that is really its own.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.65",
    tag: "fleet-runner-v0.8.65",
    date: "2026-11-12T04:30:00Z",
    highlights: [
      "A second task for a busy project starts in the builder's own copy of that project. On the cloud builder it used to fail before the agent saw the task, because it was given a folder that only exists on another computer.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.64",
    tag: "fleet-runner-v0.8.64",
    date: "2026-11-11T14:00:00Z",
    highlights: [
      "The cloud builder keeps at most eight agent sessions open at once and says so when you ask for a ninth. Your own computer is not limited.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.63",
    tag: "fleet-runner-v0.8.63",
    date: "2026-11-01T20:00:00Z",
    highlights: [
      "The workbench opens windows where you ask: a project's site or a pane of Loki's own, beside this window or on the other display, from the real list of displays.",
      "A window already open is brought forward instead of opened twice.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.62",
    tag: "fleet-runner-v0.8.62",
    date: "2026-11-01T18:00:00Z",
    highlights: [
      "On Linux, Loki Desktop now runs with the Chromium sandbox on wherever the system allows it. Earlier Linux builds always turned it off.",
      "Where the system blocks the sandbox, Loki Desktop still starts, and now says so and explains how to turn the sandbox back on.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.61",
    tag: "fleet-runner-v0.8.61",
    date: "2026-10-30T18:00:00Z",
    highlights: [
      "Security update: Loki Desktop now runs on Electron 43.8.4, which fixes several published Electron advisories.",
      "The main window now loads the Loki page with Electron's renderer sandbox on, so the page has no Node access.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.60",
    tag: "fleet-runner-v0.8.60",
    date: "2026-10-30T12:00:00Z",
    highlights: [
      "New app and tray icon: Loki's mark is now a disc with an off-centre spiral cut into it.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.59",
    tag: "fleet-runner-v0.8.59",
    date: "2026-10-27T18:30:00Z",
    highlights: [
      "Sessions can open a plain shell on this builder: a real bash command line with no project and no agent, for the account's owner, behind the PIN.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.58",
    tag: "fleet-runner-v0.8.58",
    date: "2026-10-21T23:35:00Z",
    highlights: [
      "A run whose pull request was already merged automatically also closes as Done with that link once the agent goes quiet.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.57",
    tag: "fleet-runner-v0.8.57",
    date: "2026-10-21T22:45:00Z",
    highlights: [
      "When the agent has opened its pull request and sits idle with nothing left uncommitted, the run closes as Done with that PR link and the agent is stopped, instead of staying Working.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.56",
    tag: "fleet-runner-v0.8.56",
    date: "2026-10-21T22:30:00Z",
    highlights: [
      "Control counts a sealed run as working or awaiting you from the run's own progress, the same reading every other page uses.",
      'A sealed container that never starts now says "container failed to start" with the reason, instead of blaming the AI tool for not accepting the prompt.',
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.55",
    tag: "fleet-runner-v0.8.55",
    date: "2026-10-21T20:00:00Z",
    highlights: [
      'Sealed Antigravity runs stay unattended: Loki answers Gemini\'s own "Allow once" safety prompt inside the sandbox (logged), sealed agents count as working everywhere, a dead agent fails the run with its cause, and work it left behind is pushed as a draft PR.',
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.54",
    tag: "fleet-runner-v0.8.54",
    date: "2026-10-21T19:30:00Z",
    highlights: [
      "Antigravity runs unattended (auto-approve), and when any agent stops at a permission question the run shows Needs you with that question instead of Working.",
      "Sealed builds can commit and push (git identity + the run's GitHub token), a builder restart waits for sealed agents instead of killing them, and an agent whose process dies shows Agent stopped at once.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.53",
    tag: "fleet-runner-v0.8.53",
    date: "2026-10-21T18:30:00Z",
    highlights: [
      'Antigravity works in sealed builds again: the sealed container now gives the agent a real terminal and its sign-in key, and the runner recognises Gemini CLI 0.65\'s working screen, so runs no longer fail as "never accepted the prompt".',
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.52",
    tag: "fleet-runner-v0.8.52",
    date: "2026-10-21T17:30:00Z",
    highlights: [
      "Loki Desktop now measures which AI tools it can actually build with — installed, signed in or keyed, and a real one-line prompt answered — and reports it, so Settings → Agent shows each AI tool's status and the exact next step, and failover only picks agents that can run.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.51",
    tag: "fleet-runner-v0.8.51",
    date: "2026-10-21T17:00:00Z",
    highlights: [
      "A terminal watching an agent no longer types its own replies to the agent's terminal questions into the agent's input, which kept Antigravity from ever receiving its task.",
      "A run only shows as working once the agent has visibly started on the prompt; otherwise it fails with the reason and moves to the next AI tool.",
      "Every cloud run starts on its own fresh branch off the main branch, instead of whatever branch the last run left behind.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.50",
    tag: "fleet-runner-v0.8.50",
    date: "2026-10-20T10:00:00Z",
    highlights: [
      "On the cloud, each agent is born with only its own environment: a shell, the AI tool key its account holds, and a token for the one repository it works on — never the builder's database password or the studio's GitHub token.",
      "The cloud builder asks Loki what to clone with its own token instead of reading the database itself, so a builder can run with no database password at all — the ground for one private builder per account.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.49",
    tag: "fleet-runner-v0.8.49",
    date: "2026-10-19T17:00:00Z",
    highlights: [
      "Resume works for Codex too: it continues the newest Codex conversation in that project, and a Codex session comes back as the same conversation after the builder updates.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.48",
    tag: "fleet-runner-v0.8.48",
    date: "2026-10-19T16:00:00Z",
    highlights: [
      "Resume on the terminal opens a project and continues its last Claude conversation, instead of starting a blank one.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.47",
    tag: "fleet-runner-v0.8.47",
    date: "2026-10-19T14:00:00Z",
    highlights: [
      "Your sessions on the cloud builder survive its updates: the ones you had open come back on their own, and a Claude session comes back as the same conversation.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.46",
    tag: "fleet-runner-v0.8.46",
    date: "2026-10-18T18:30:00Z",
    highlights: [
      "Switching a session's model or effort from your phone shows Claude Code's own confirmation, such as \"Model set to Opus 5.5\", the moment it takes effect, or its reason when it refuses.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.45",
    tag: "fleet-runner-v0.8.45",
    date: "2026-10-17T21:00:00Z",
    highlights: [
      'Control shows what each job is doing right now — "Editing Header.tsx", "Adding the contact form" — read from the agent\'s own session log, with nobody watching the terminal.',
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.44",
    tag: "fleet-runner-v0.8.44",
    date: "2026-10-17T19:00:00Z",
    highlights: [
      "A second session on a project you already have open now works in its own copy of the project, so two agents never trip over each other's changes.",
      "If that copy cannot be made, nothing is started and the first session is left alone.",
    ],
    breaking: [],
    notes:
      "The Terminal's new + can start another session on a busy project. The runner used to launch such a session straight into the project's one checkout; it now gives it a git worktree, the same isolation parallel runs already had.",
  },
  {
    version: "0.8.43",
    tag: "fleet-runner-v0.8.43",
    date: "2026-10-17T18:00:00Z",
    highlights: [
      "A project set to an agent this computer does not have is no longer started on a terminal that cannot run it. Loki says which agent is missing and that nothing was started.",
      "A Claude conversation names the model and effort it is using, read from Claude Code's own log.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.42",
    tag: "fleet-runner-v0.8.42",
    date: "2026-10-12T12:00:00Z",
    highlights: [
      "The cloud builder runs again. Since 0.8.41 it stopped on start-up every time, so work sent to the cloud waited in the queue; nothing changes on this computer.",
    ],
    breaking: [],
    notes:
      "0.8.41 taught the runner to open web forms in a browser window. That window is part of the desktop app, and the cloud builder — the same runner, without a screen — tried to load it at start-up and could not. It now loads only when a form actually arrives, which only ever happens on a computer.",
  },
  {
    version: "0.8.41",
    tag: "fleet-runner-v0.8.41",
    date: "2026-10-11T22:00:00Z",
    highlights: [
      "Loki can fill a web form for you: it opens the page in its own browser window on this computer, fills every field, and stops at the final button for you to press.",
      "The first form is npm's trusted publisher setup. If the site asks you to sign in, sign in once and Loki carries on — the window remembers the sign-in next time.",
    ],
    breaking: [],
    notes:
      "Some steps need you on purpose — a passkey, a final Submit. Everything before them shouldn't: Loki now does the finding, typing and ticking, outlines the button that is yours, and never presses it.",
  },
  {
    version: "0.8.40",
    tag: "fleet-runner-v0.8.40",
    date: "2026-10-05T16:00:00Z",
    highlights: [
      "The phone conversation view shows which mode Claude Code is in (Auto, Accept edits, Plan …), and one tap switches to the next one.",
    ],
    breaking: [],
    notes:
      "Claude Code records its permission mode on every message you send. The runner now passes it along with the conversation, so Loki can show it beside the message box, the way the Claude app does.",
  },
  {
    version: "0.8.39",
    tag: "fleet-runner-v0.8.39",
    date: "2026-10-05T14:00:00Z",
    highlights: [
      "A screenshot you attach in the Terminal or the phone conversation view now reaches the agent as the picture itself: the runner saves it on your machine and Claude opens it.",
    ],
    breaking: [],
    notes:
      "Screenshots used to be described in words by a free vision model before the agent saw them; when that model was busy, the agent got an error instead of the image. The runner now writes each screenshot to ~/.loki/attachments and gives the agent its path.",
  },
  {
    version: "0.8.38",
    tag: "fleet-runner-v0.8.38",
    date: "2026-10-03T12:00:00Z",
    highlights: [
      "The phone conversation view finds Claude's session log for projects whose folder name contains an underscore or another symbol, and for very long worktree paths.",
      "When Claude has not written anything yet, Loki now says so instead of waiting as if the runner never answered.",
    ],
    breaking: [],
    notes:
      "Claude Code names its log folders by turning every character that is not a letter or digit into a dash. The runner only did that for slashes and dots, so some projects showed an empty conversation forever. Token accounting used the same rule and is fixed with it.",
  },
  {
    version: "0.8.37",
    tag: "fleet-runner-v0.8.37",
    date: "2026-10-03T00:00:00Z",
    highlights: [
      "While you watch a Claude session in Loki, the runner also sends the conversation itself, so the terminal page can show it as a chat on your phone.",
      "Only what Claude has written since the last check is read, and nothing is sent when nobody is watching.",
    ],
    breaking: [],
    notes:
      "Claude Code keeps every session in a log file. The runner follows the newest log for the folder the agent runs in and posts messages and tool calls to Loki, which renders them as a conversation beside the raw terminal.",
  },
  {
    version: "0.8.36",
    tag: "fleet-runner-v0.8.36",
    date: "2026-09-28T00:00:00Z",
    highlights: [
      "A Claude that is working is no longer reported as having produced no response when the project folder is reached through a symlink or written with a trailing slash.",
      "A freshly launched Claude has any opening dialog closed before the prompt goes in, so the prompt reaches the agent instead of answering the dialog.",
      "When a dispatch fails for no known reason, the error now quotes the last lines the agent's screen showed.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.8.35",
    tag: "fleet-runner-v0.8.35",
    date: "2026-09-26T00:00:00Z",
    highlights: [
      "A Claude session showing a dialog is cleared before work is sent into it, so the prompt reaches the agent instead of answering the dialog.",
      "If the dialog will not close, the runner starts a fresh session rather than failing the run.",
    ],
    breaking: [],
    notes:
      "Claude Code reports an open dialog itself (status waiting, 'dialog open'); the runner reads that instead of guessing from the screen. On the cloud builder the runner also now looks up Claude's session by the folder the agent really runs in, so its check that the agent started working is no longer a guess.",
  },
  {
    version: "0.8.34",
    tag: "fleet-runner-v0.8.34",
    date: "2026-09-25T00:00:00Z",
    highlights: [
      "When the runner restarts, runs whose agent was already working are now closed straight away with the reason, instead of showing as still waiting for up to an hour.",
      "Runs that were only queued are left alone, so the restarted runner still picks them up.",
    ],
    breaking: [],
    notes:
      "The runner now tells Loki when it started. Every agent session lives inside the runner process, so a session last heard from before that moment has ended. If such a run had already pushed work to the repo, it is recorded as partial rather than failed.",
  },
  {
    version: "0.8.33",
    tag: "fleet-runner-v0.8.33",
    date: "2026-09-25T00:00:00Z",
    highlights: [
      "The cloud builder no longer reports offline while the Loki Cloud runner is connected and shipping work. Bridge presence now uses the same cloud/local channel as the heartbeat, so /terminal and the journal agree.",
    ],
    breaking: [],
    notes:
      "A box-* runner that registered bridge presence as local made applyHeartbeatExpiry clear both channels. Presence channel is inferred from the runner version (or LOKI_RUNNER_PRESENCE_CHANNEL) so it matches the runtime-state heartbeat.",
  },
  {
    version: "0.8.32",
    tag: "fleet-runner-v0.8.32",
    date: "2026-09-25T00:00:00Z",
    highlights: [
      "A task that mentions rate limits, credits or context windows is no longer mistaken for the agent running out of quota. The runner used to read those words in the prompt it had just typed and close a working run as failed.",
      "Claude keeps its run while it is still generating, even if its screen shows a usage warning such as \u201capproaching usage limit\u201d.",
    ],
    breaking: [],
    notes:
      "Quota detection now reads only what the agent printed after the prompt was submitted, ignores lines that are just the prompt echoed back, and defers to Claude's own session status. A run is still closed when the agent really hits a usage wall.",
  },
  {
    version: "0.8.31",
    tag: "fleet-runner-v0.8.31",
    date: "2026-09-25T00:00:00Z",
    highlights: [
      "Updated five bundled libraries to their security-patched versions. Nothing in the runner behaves differently \u2014 earlier builds simply carried known-vulnerable copies of code they depend on.",
    ],
    breaking: [],
    notes:
      "These are transitive dependencies, libraries pulled in by other libraries rather than chosen directly, which is why no automatic update ever proposed a fix for them. They ship inside the runner, so the patched versions only reach a machine through a release like this one.",
  },
  {
    version: "0.8.30",
    tag: "fleet-runner-v0.8.30",
    date: "2026-09-22T00:00:00Z",
    highlights: [
      "Crash reporting and the build toolchain move up a version (@sentry/electron 7.19.0, vite 8.3.0), and the YAML parser bundled with the runner is updated to 4.3.2.",
    ],
    breaking: [],
    notes:
      "Dependency maintenance only — nothing about how the runner behaves changes. These updates sat in three separate pull requests for up to fifteen days: the auto-merge sweep had deadlocked, and each was additionally red on the release-drift gate, which asks any change reaching a machine to bump this version and add the entry you are reading. Shipped as one release rather than three so operators get one update, not three identical-looking ones.",
  },
  {
    version: "0.8.29",
    tag: "fleet-runner-v0.8.29",
    date: "2026-09-20T00:00:00Z",
    highlights: [
      "The About dialog and the installer's copyright metadata now read \u00a9 2026 Cato. Every build since the rename had shipped a name that was retired months ago \u2014 it was in the desktop app rather than the website, so no audit of the site ever looked there.",
    ],
    breaking: [],
    notes:
      "Cosmetic, but it shipped in every installer: the only place the retired identity was still compiled into a binary rather than rendered from content.",
  },
  {
    version: "0.8.28",
    tag: "fleet-runner-v0.8.28",
    date: "2026-09-17T09:00:00Z",
    highlights: [
      "An AI tool's quota screen is now reported as an exhausted usage limit with an action to switch AI tool, instead of being mistaken for model generation.",
      "Grok weekly-limit screens and other zero-capacity messages stop the run honestly even when the terminal redraws after prompt delivery.",
      "Retry now replaces a live terminal when the project's AI tool changed, so choosing Cursor cannot silently inject into an old Grok session.",
      "The command that switches AI tool now follows where the project is set to run instead of silently defaulting to the cloud.",
    ],
    breaking: [],
    notes:
      "Prompt delivery and model generation are separate facts. Loki Desktop now checks the AI tool's screen before it tells Loki that generation began.",
  },
  {
    version: "0.8.27",
    tag: "fleet-runner-v0.8.27",
    date: "2026-09-17T08:00:00Z",
    highlights: [
      "Every Terminal viewer now receives the current agent screen immediately, including when the agent is quiet and another viewer was already connected.",
      "Reopening or switching into a cloud session no longer leaves a connected black terminal that later claims the builder is not responding.",
    ],
    breaking: [],
    notes:
      "The runner still keeps one efficient PTY subscription per session; it now replays that retained screen for each new viewer.",
  },
  {
    version: "0.8.26",
    tag: "fleet-runner-v0.8.26",
    date: "2026-09-16T19:00:00Z",
    highlights: [
      "Feedback Implement now prepares Grok and Cursor for unattended work, so a first-run trust or approval screen cannot consume the implementation brief.",
      "Run verification watches the whole post-submit output window. Short quiet moments no longer turn an actively working Grok or Cursor session into a false Failed row.",
      "When an agent still cannot start, Loki names the observed blocker and the action to take in Terminal instead of showing a generic Retry message.",
    ],
    breaking: [],
    notes:
      "Proven through the production feedback loop: Grok was visibly reading and editing in Loki Terminal while the old verifier had already marked the run Failed.",
  },
  {
    version: "0.8.24",
    tag: "fleet-runner-v0.8.24",
    date: "2026-09-14T00:00:00Z",
    highlights: [
      "The product is now called Loki, and the runner says so everywhere it used to say the old name: the app it connects to, the config folder it reads, and the environment keys it accepts (LOKI_*).",
      "Existing installs keep working: the old host redirects to loki.orangecat.ch and the old config folder is still read.",
    ],
    breaking: [
      "Environment keys were renamed from the old prefix to LOKI_*; a launcher that set the old keys must set the new ones.",
    ],
    notes:
      "A rename, not a behaviour change. It ships as its own version so the tag, the /releases page and the machines that auto-update agree on what they run.",
  },
  {
    version: "0.8.23",
    tag: "fleet-runner-v0.8.23",
    date: "2026-09-12T18:00:00Z",
    highlights: [
      'The runner now says WHY a quiet agent is quiet. After 90 seconds of no output from a dispatched run it asks the same question the dispatch path already asks — is this agent signed in? — and puts the answer on the next progress beat. Loki\'s feedback row then reads "Needs you to sign in" with a link straight to that terminal, instead of "the agent never reported any output".',
      "A blocked agent prints nothing, so a beat is now allowed through on silence that carries a reason; silence alone still stays quiet, and the rate stays one beat per window.",
    ],
    breaking: [],
    notes:
      "Fixes a real thirteen-minute wait on 2026-09-12: a dispatched fix sat at a Claude sign-in prompt and the only way to discover it was to open a terminal by hand. The authentication check already existed but ran once, in an 8-second window at inject time.",
  },
  {
    version: "0.8.22",
    tag: "fleet-runner-v0.8.22",
    date: "2026-09-11T15:00:00Z",
    highlights: [
      "A dispatch for a project whose folder is not on this computer is refused instead of attempted. The runner used to launch the agent in a directory that does not exist and report that the prompt 'did not stick'; now the run says which workspace is missing and that the project lives on another builder.",
    ],
    breaking: [],
    notes:
      "Projects Loki set up on the cloud builder are already routed there, so this is the belt to that braces: if such a dispatch reaches a laptop anyway, the failure names its real cause in one line instead of looking like a broken agent.",
  },
  {
    version: "0.8.21",
    tag: "fleet-runner-v0.8.21",
    date: "2026-09-11T13:00:00Z",
    highlights: [
      'The runner reports progress while an agent works: once a dispatched prompt has landed, it watches that agent\'s terminal and beats PATCH /api/control/runs/:id/progress at most every 45 seconds, only while the terminal keeps printing. Feedback and Control now read "Working · 47 min" with a Watch link into the terminal instead of guessing "Not running" from the clock at minute ten.',
      "Silence is honest: no output means no beat, so a run that goes quiet turns Stalled with how long it worked and how long it has been silent.",
    ],
    breaking: [],
    notes:
      "Server side ships in the same Loki deploy (the Loki Cloud runner restarts once idle). Loki Desktop on 0.8.20 keeps working; its runs simply show the pre-heartbeat phases until it updates.",
  },
  {
    version: "0.8.20",
    tag: "fleet-runner-v0.8.20",
    date: "2026-09-11T10:00:00Z",
    highlights: [
      "The retired focus_tab command is now refused at the door: it no longer exists in the command contract, so nothing can enqueue it and the runner has no case for it.",
      "Runner and desktop descriptions say what the app is now: the Loki desktop agent runtime that owns the agent terminals on this computer.",
    ],
    breaking: [],
    notes:
      "Follow-up to 0.8.19. No behaviour change for a running fleet; this release exists because the desktop tree changed and the changelog is the single source of truth for what shipped.",
  },
  {
    version: "0.8.19",
    tag: "fleet-runner-v0.8.19",
    date: "2026-09-11T09:21:39Z",
    highlights: [
      'Loki Desktop no longer tries to bring up a zellij session on boot, so the "Could not bring zellij up" notification is gone for good.',
      "Every agent runs in a terminal Loki Desktop owns. A prompt for a project with no running agent is refused with a clear reason instead of being typed into a guessed terminal tab; the cloud starts the agent for you.",
      "Agent installers run in an owned terminal too, so you can watch them from the web terminal.",
      "The Restoration section of Settings → Agent is gone with the cold-start it configured.",
    ],
    breaking: [
      "LOKI_RUNNER_PTY is ignored: there is no zellij mode to force any more. Agents that were driven in your own zellij tabs are not seen by Loki Desktop; dispatch them once to move them into an owned terminal.",
      "The focus_tab command is retired. Watch the agent in the web terminal instead.",
    ],
    notes:
      "One substrate. Since 0.8.3 the owned terminal was the default with zellij kept as a fallback for tabs it could not find, and the fallback is where every stuck dispatch ended up: a keystroke typed into a tab named 'Tab #9', a cold-start that spawned a session no terminal could show, a desired-state restore that reproduced Loki Cloud's fleet on a laptop. This release deletes the fallback rather than hardening it again.",
  },
  {
    version: "0.8.18",
    tag: "fleet-runner-v0.8.18",
    date: "2026-09-09T15:35:00Z",
    highlights: [
      "Feedback implementation now resumes Claude's durable native session instead of treating a terminal tab name as the identity of the work.",
      "Watch links follow the project to whichever runner owns its live session, without forcing Cloud or exposing a tab name in the URL.",
      "A runner restart no longer makes Loki kill a live terminal merely because an in-memory session map was lost.",
    ],
    breaking: [],
    notes:
      "This closes the identity gap between Implement and Watch: the database session id drives resume, while a tab remains only the transport used to display and type into that session.",
  },
  {
    version: "0.8.17",
    tag: "fleet-runner-v0.8.17",
    date: "2026-09-04T12:55:00Z",
    highlights: [
      "Dependency refresh — no behaviour change; this release exists so the updated lockfile actually reaches installed runners.",
    ],
    breaking: [],
    notes:
      "Dependabot bumped @types/node (#411), which edits desktop/package-lock.json — a file that determines what gets built into the runner. Nothing bumped the version alongside it, so main went red on the release-drift gate and the merge queue stopped: the sweep only merges onto a green base. The gate was right. A lockfile change with no release is a change that lives on the server and on no machine, which is the failure the gate was written for after six commits went missing at v0.8.12. Worth noting the shape: a dependency bot can trip a release gate, and its PR will never carry the bump itself.",
  },
  {
    version: "0.8.16",
    tag: "fleet-runner-v0.8.16",
    date: "2026-09-04T12:10:00Z",
    highlights: [
      "When a prompt reaches an agent but the agent never starts generating, the advice now names the agent you are actually running instead of always saying “grok”.",
    ],
    breaking: [],
    notes:
      "Seen on a real dispatch: “launched claude (pty) + injected … Retry, or switch the project agent away from grok if this repeats.” One sentence naming the agent that ran and, as advice, one that did not — a literal left over from when grok was the default, in a message that already had the right agent in scope. Small, but it is the sentence you read when something has gone wrong, and advice about an agent you are not using undermines the diagnosis around it. A gate now requires any failure message that names an agent to interpolate the real one.",
  },
  {
    version: "0.8.15",
    tag: "fleet-runner-v0.8.15",
    date: "2026-08-28T07:30:00Z",
    highlights: [
      "Loki Desktop now points at the bitbaum organisation, where the studio's repositories live as of today.",
    ],
    breaking: [],
    notes:
      "The 41-repo fleet moved from the personal catomean account into the bitbaum GitHub org, and desktop carried two literal owner references (the issue-report link, the auto-updater's feed owner) that the sweep updates alongside every other repo. Same shape as 0.8.14 four commits ago: an owner literal in desktop/ changes, the release-drift gate catches it, a release ships. This one is the last time it should be an account name at all — the org is the stable home going forward.",
  },
  {
    version: "0.8.14",
    tag: "fleet-runner-v0.8.14",
    date: "2026-08-27T19:40:00Z",
    highlights: [
      "Loki Desktop now points at the renamed GitHub account, so updates and release downloads resolve again.",
    ],
    breaking: [],
    notes:
      "The GitHub account this project lives under was renamed, and two files in desktop/ carried the old name — an update URL and a package reference. GitHub redirects repository URLs, but only until somebody else claims the freed name, so a redirect is not something an auto-updater should depend on. Cut as its own release because the check that fails when desktop code changes without a version bump is exactly the check that caught it, four commits after it was written to prevent this.",
  },
  {
    version: "0.8.13",
    tag: "fleet-runner-v0.8.13",
    date: "2026-08-26T09:20:00Z",
    highlights: [
      "Your machine now tells the fleet whether it is on wall power or on battery, and dispatches stop being routed to a laptop that will sleep when the lid shuts.",
      "A run that touches the same directory twice is metered once. Long sessions were being billed for the same tokens repeatedly, which inflated the cost shown against a project.",
      'Dispatched work reports the phase it is actually in instead of sitting on a bare "dispatched" chip until it finishes.',
      "The agent count on Control now counts agents that are genuinely working, not every process that happens to be alive.",
    ],
    breaking: [],
    notes:
      "Everything here was merged between 14 and 26 August and had been sitting on the server, unreachable by any machine, because a release was never cut. Loki Desktop ships only when a release tag exists, that tag was minted by hand, and nothing checked that anyone had done it — so seven changed files reported no problem at all while going nowhere. CI now fails when desktop code changes without a version bump, and mints and publishes the tag itself once main is green. This release is the backlog that gap accumulated.",
  },
  {
    version: "0.8.12",
    tag: "fleet-runner-v0.8.12",
    date: "2026-08-14T11:00:00Z",
    highlights: [
      'The terminal tab strip now names the agent running in each tab, including tabs you never renamed. A machine with Claude in one tab and Grok in another reads "Tab #3 GROK" and "Tab #4 CLAUDE" instead of five identical labels.',
      "Tabs also show the project they belong to, read from the live agent process rather than from a config file.",
      "When the tab cannot be identified, no badge is shown at all — a wrong badge would aim a dispatched prompt at the wrong agent.",
    ],
    breaking: [],
    notes:
      'Local counterpart to the web-side tab-truth work. The join reads the ZELLIJ_PANE_ID that zellij exports into each pane and the agent CLI inherits (via /proc/<pid>/environ), then resolves it against the session\'s own metadata — pane id to tab position to tab name. This replaces name-matching, which cannot work for a default-named tab: "Tab #3" shares no text with the project directory, so every match fell through silently and the runner published an empty pane list. Resolution order is pane id, then config entry, then directory basename, and any parse failure yields an empty map. Needed a release because the web deploy updates the cloud builder but cannot update a desktop app.',
  },
  {
    version: "0.8.11",
    tag: "fleet-runner-v0.8.11",
    date: "2026-08-04T14:15:31Z",
    highlights: [
      "macOS and Windows installers are published again, alongside Linux.",
      "The Linux build ships a usable application icon.",
      "Per-run cost metering now measures the directory the agent actually runs in, so worktree-isolated dispatches are attributed to the right project.",
    ],
    breaking: [],
    notes:
      "Recorded here after the fact: this release shipped on 2026-08-04 but was never added to the timeline, so /releases and the footer version pill both kept claiming 0.8.9 while operators were running 0.8.11. The release itself restored the full three-platform matrix (#157) after a period when only Linux was being produced.",
  },
  {
    version: "0.8.9",
    tag: "fleet-runner-v0.8.9",
    date: "2026-06-18T17:09:04Z",
    highlights: [
      'The "My machine" terminal is now fully interactive — char-level keystrokes, Ctrl-C / Tab / arrows, and live resize — at parity with the server terminal.',
    ],
    breaking: [],
    notes:
      "P3 terminal interactive parity. A non-durable rawkey/resize event rides the existing bridge NOTIFY → SSE channel (no per-keystroke DB rows, no command-claim); the runner dispatches it to writeRawKey/resizePty, writing bytes verbatim into the agent's owned PTY. Strictly additive and independent of the autopilot command-drain path. Verified end-to-end: typed in the browser terminal, echoed from a runner-owned PTY with no zellij dependency; killing an agent leaves the runner green (PTY isolation confirmed). Linux (AppImage + .deb).",
  },
  {
    version: "0.8.8",
    tag: "fleet-runner-v0.8.8",
    date: "2026-06-18T09:00:00Z",
    highlights: [
      "The runner no longer goes silently offline after the dashboard restarts (e.g. during a deploy). The command poll now has a hard timeout, so a half-open connection can't wedge the loop with the app still running.",
    ],
    breaking: [],
    notes:
      "Reliability: the wait=0 command poll had no request timeout, so a connection left half-open by a backend restart could hang the poll forever — the poller went silent, the process stayed alive (so nothing restarted it), and the autopilot loop stalled. Bounded the poll with AbortSignal.timeout(20s); on timeout it backs off and retries instead of hanging. Pairs with the supervised systemd service (Restart=always) for end-to-end 'never silently offline'.",
  },
  {
    version: "0.8.7",
    tag: "fleet-runner-v0.8.7",
    date: "2026-06-18T07:00:00Z",
    highlights: [
      "Dispatched and next-best prompts now actually submit. Large multi-line prompts were being pasted into the agent's input but never sent (stuck as “[Pasted text +N lines]”), so the agent looked launched but never started working.",
    ],
    breaking: [],
    notes:
      "Injection fix. Claude's TUI treats a big multi-line write as a bracketed paste and absorbs a trailing carriage return into the paste buffer instead of submitting — so the prompt sat in the input unsent and every dispatch reported “the agent didn't pick up the prompt within the window.” Fixed by sending the submit Enter as a separate keystroke after the paste settles (two nudged CRs at 250ms/800ms). Found by driving kivvi end-to-end and reading the live PTY.",
  },
  {
    version: "0.8.6",
    tag: "fleet-runner-v0.8.6",
    date: "2026-06-18T00:00:00Z",
    highlights: [
      "Autopilot is reliable now: the runner no longer freezes after a terminal peek, so dispatched and next-best prompts keep flowing instead of silently queueing forever.",
      "Newly launched agents appear in the dashboard and the live terminal within a second, instead of after a 5-minute heartbeat.",
      "The status heartbeat can no longer get stuck on a slow request, so the dashboard stops showing stale state.",
    ],
    breaking: [],
    notes:
      "Reliability release for the autopilot loop. Three root causes of the 'nothing works' freeze: (1) the live-terminal peek ran a synchronous zellij dump-screen that blocked the runner's single event loop and starved command acks → every command was re-served forever; fixed by streaming only owned PTYs (async, in-memory). (2) the status push had no request timeout → one hung request killed the heartbeat. (3) runtime state was only pushed every 5 min → launched agents took minutes to appear; now pushed immediately after each command.",
  },
  {
    version: "0.8.3",
    tag: "fleet-runner-v0.8.3",
    date: "2026-06-17T21:30:00Z",
    highlights: [
      'Agents now run in a terminal Loki Desktop owns by default — no more dispatch/launch timeouts when your Zellij session isn\'t attached (the recurring "spawnSync /bin/sh ETIMEDOUT").',
      "If an owned-terminal launch ever fails, it falls back to Zellij automatically, so launching can't dead-end.",
      "Watch any agent live from the web app in full color with scrollback.",
    ],
    breaking: [],
    notes:
      "Makes the owned-PTY execution from 0.8.2 the default (set LOKI_RUNNER_PTY=false to force Zellij). This removes the structural cause of the launch timeouts: launching no longer depends on an attached Zellij client.",
  },
  {
    version: "0.8.2",
    tag: "fleet-runner-v0.8.2",
    date: "2026-06-17T20:45:00Z",
    highlights: [
      "Loki Desktop can now run each agent in a terminal it owns directly, instead of driving your Zellij by name — which is what made dispatch into some projects time out when the session wasn't attached.",
      "Watch any owned-terminal agent live from the web app, in full color with scrollback (a true byte stream, not a once-a-second screenshot).",
      "Opt-in for now: set LOKI_RUNNER_PTY=true to switch a project's agents to owned terminals; everything else keeps using Zellij until you flip it.",
    ],
    breaking: [],
    notes:
      "First step of moving agent execution off Zellij name-puppeting onto Loki-owned PTYs (docs/architecture/agent-execution-platform.md). Ships node-pty in the runner (load-verified in the packaged build) but stays behind a flag so this release behaves exactly like 0.8.1 until you opt a project in.",
  },
  {
    version: "0.8.1",
    tag: "fleet-runner-v0.8.1",
    date: "2026-06-17T18:00:00Z",
    highlights: [
      "Reliable dispatch: a single verified command ensures the project's Zellij tab, launches the agent if none is running, injects the prompt, and confirms the agent picked it up — instead of silently typing into a closed or wrong tab.",
      'Fuzzy tab matching: project keys now resolve to the tab names you actually use, so "revampit" finds your "revamp-it" tab (case + hyphens + spaces no longer matter).',
      'Detached-session launches now fail with a clear "zellij attach <session>" instruction instead of a cryptic spawn timeout; stale commands queued while the runner was offline are purged instead of failing noisily on reconnect.',
      'Self-healing bridge connection so the runner stops getting stuck "offline", and an honest offline state when a dispatch can\'t reach your machine.',
      "Auto-update enabled: future Loki Desktop fixes download in place — no more manual reinstalls.",
    ],
    breaking: [],
    notes:
      "The reliability release for the dispatch loop (Control → your local Zellij). Pairs with the web app's new Terminal tab, real Activity timeline, sidebar Light/Dark/Auto switch, and the dark-first Geist redesign deployed on loki.orangecat.ch.",
  },
  {
    version: "0.8.0",
    tag: "fleet-runner-v0.8.0",
    date: "2026-06-08T00:00:00Z",
    highlights: [
      "One-click agent switching from the project card chip or Cmd+K — quits the live CLI and launches the new agent without typing /quit in the terminal.",
      'Rate-limit and quota banners on project cards offer a single "Switch to …" button with automatic fallback order (Claude → Cursor → Codex → Gemini → Grok).',
      'Agent label mismatch warnings when the UI preference disagrees with the live process scan, so "Claude" no longer silently shows while Codex is running.',
      "Switch-agent commands now scan /proc and quit every running agent in the project directory before launching the replacement.",
    ],
    breaking: [],
    notes:
      "Mostly a web UI + API release — deploys immediately on loki.orangecat.ch. Loki Desktop v0.8.0 picks up the improved remote switch_agent poller when you next update the desktop app; until then, cloud-queued switches still work on the existing runner.",
  },
  {
    version: "0.7.9",
    tag: "fleet-runner-v0.7.9",
    date: "2026-06-08T00:00:00Z",
    highlights: [
      "Remote focus-tab commands now use the same Zellij adapter path as Peek/injection, including focus confirmation.",
      "Desktop command handling now logs handled/rejected command IDs, making remote-control failures debuggable from systemd logs.",
    ],
    breaking: [],
    notes:
      "Closes the last dogfood gap found while testing production Control against the local Zellij workspace: queued focus commands were claimed but could appear to land on the wrong tab without useful logs.",
  },
  {
    version: "0.7.8",
    tag: "fleet-runner-v0.7.8",
    date: "2026-06-08T00:00:00Z",
    highlights: [
      "Agent availability detection now searches common user CLI install locations, including nvm Node bins and `~/.local/bin`, instead of trusting Electron's reduced PATH.",
      "Fixes false 'Missing local tools' banners when Claude, Gemini, Codex, Cursor, or Grok are installed and work in the terminal.",
    ],
    breaking: [],
    notes:
      "Completes the v0.7.7 Control-state fix by making the desktop app report the same installed tools the user's terminal can actually run.",
  },
  {
    version: "0.7.7",
    tag: "fleet-runner-v0.7.7",
    date: "2026-06-08T00:00:00Z",
    highlights: [
      "Runtime heartbeats now push per-project session and process state, not just the list of open Zellij tabs.",
      "The Control UI can show last done, next step, session health, current prompt, and active agent state after a refresh even if no new handoff event fired.",
      "Project-to-tab matching now tolerates punctuation and case differences such as `revampit` versus `revamp-it`.",
    ],
    breaking: [],
    notes:
      "Fixes the UI drift where Loki Desktop showed open workspaces but each project still said 'No live observation'. The pusher now sends the same rich runtime snapshot the server route already knew how to store.",
  },
  {
    version: "0.7.6",
    tag: "fleet-runner-v0.7.6",
    date: "2026-06-08T00:00:00Z",
    highlights: [
      "Loki Desktop now drains the full remote-control command set from the hosted web app: launch agent, focus tab, close tab, switch agent, install CLI, auto-continue, and prompt injection.",
      "Local project import now writes and repairs the canonical `dirPath`, so imported repositories actually appear in /control and can launch agents.",
      "The desktop command boundary has regression coverage for every supported queued command type.",
    ],
    breaking: [],
    notes:
      "Fixes the dogfood gap where the cloud UI looked connected but only `truthseeker` appeared and most remote actions were rejected by the desktop poller. This release makes the web app and phone UI a real controller for the local Zellij workspace.",
  },
  {
    version: "0.7.5",
    tag: "fleet-runner-v0.7.5",
    // The GitHub release's publishedAt, as this file's own editing rule
    // requires. It was `new Date()`, computed at render time, so /releases
    // re-dated a June 2026 release to "today" on every single deploy — a
    // timeline that silently rewrote its own history.
    date: "2026-06-08T05:31:25Z",
    highlights: [
      "In-app update banner — when a newer version is detected, /control shows the exact upgrade path with a one-click Copy button.",
      "On .deb installs (Linux), the banner shows the `sudo dpkg -i <path>` command since electron-updater can't escalate sudo. No more silent update failures.",
      "On AppImage/dmg/exe, the banner has a 'Restart to install' button that triggers electron-updater's quitAndInstall directly.",
      "Banner is dismissable per-version (sessionStorage) so it doesn't nag, but re-appears on the next release.",
    ],
    breaking: [],
    notes:
      "Permanent fix for the .deb auto-update problem the user surfaced on 2026-06-07: they installed v0.7.0, received zero update notifications across 4 shipped releases (v0.7.1-v0.7.4), and didn't know they were stale. The auto-updater was downloading the new .debs but couldn't apply them — Linux dpkg requires sudo and Electron can't escalate. Now even when auto-apply fails, the user always sees what to do.",
  },
  {
    version: "0.7.4",
    tag: "fleet-runner-v0.7.4",
    date: "2026-06-07T14:35:53Z",
    highlights: [
      "Removed the bundled local renderer entirely — Loki Desktop is now a clean Electron wrapper around the cloud /control UI.",
      "Fixes the v0.7.0 boot disaster where users saw a half-working stub with 'YOUR MACHINES. YOUR AGENTS.' and zero projects.",
      "Smaller binary, no dependency on `agent-projects.conf` local file, no parallel-UI drift risk.",
      "Splash → web shell transition is the only boot path; clean offline page if cloud is unreachable.",
    ],
    breaking: [],
    notes:
      "Architectural cleanup. The bundled renderer was an aspirational 'local-first' surface that never reached parity with /control. Deleting it (2,135 lines) puts Loki Desktop in the same category as Slack / Linear / Notion desktop: web UI + native integrations (tray, deep-link auth, IPC for Peek + auto-mint + local-dev-scan, auto-update).",
  },
  {
    version: "0.7.3",
    tag: "fleet-runner-v0.7.3",
    date: "2026-06-07T12:35:45Z",
    highlights: [
      "Clear stale auth tokens automatically when the server rejects them (401/403).",
      "Renamed the window title to Loki Desktop.",
      "Pusher and poller now signal token-invalid back to the auto-mint flow, so a dead token recovers without user intervention.",
    ],
    breaking: [],
    notes:
      "Fixes a real bug where a revoked token would lock the user permanently offline — auto-mint's 'if existing token, bail' guard kept reusing the dead one. Now the runner deletes bad tokens on 401, and the next /control load mints a fresh one from the signed-in browser session.",
  },
  {
    version: "0.7.2",
    tag: "fleet-runner-v0.7.2",
    date: "2026-06-06T13:12:25Z",
    highlights: [
      "Peek tab feature — eye-icon button on /control's workspaces table opens a drawer showing the live screen contents of any Zellij tab.",
      "Sub-200ms round-trip per peek; auto-refresh toggle re-snapshots every 3s for watching long-running agents.",
    ],
    breaking: [],
    notes:
      "Closes the biggest visibility gap in /control: you could see tab names and state chips but had to alt-tab into Zellij to see what an agent was actually saying. Peek brings the agent's view into Loki itself.",
  },
  {
    version: "0.7.1",
    tag: "fleet-runner-v0.7.1",
    date: "2026-06-06T12:51:05Z",
    highlights: [
      "Reverted the v0.7.0 'bundled-renderer-as-primary' boot flip.",
      "Loki Desktop opens loki.orangecat.ch inside Electron again — the same UI you know from the browser.",
      "Updated download CTA on the marketing site to point at the latest release dynamically.",
    ],
    breaking: [],
    notes:
      "Emergency revert. v0.7.0 shipped the bundled renderer as the default boot target before it had parity with /control, which produced the 'YOUR MACHINES. YOUR AGENTS. / 0 projects / Sync error: Failed to fetch' screen. v0.7.4 later deletes the bundled renderer entirely; v0.7.1 was the safe rollback to v0.6 behavior in the meantime.",
  },
  {
    version: "0.7.0",
    tag: "fleet-runner-v0.7.0",
    date: "2026-06-06T10:11:13Z",
    highlights: [
      "Per-project autopilot mode override (UI toggle on each ProjectCard).",
      "Typed command boundary at the desktop runtime (zod-validated commands from cloud).",
      "Autonomous scheduler that nudges idle projects when no human dispatch happens.",
      "Beacon /tmp/*.json migrated to the cloud DB for cross-device visibility.",
    ],
    breaking: [
      "Bundled renderer became the default boot target — produced a broken UX, reverted in v0.7.1, removed entirely in v0.7.4.",
    ],
    notes:
      "Major v0.6 → v0.7 cut. Several real features landed (autopilot, typed boundary, scheduler) but the Phase C 'make the bundled renderer the primary' change went out before parity work was done. v0.7.1 reverted that part; v0.7.4 deleted the bundled renderer for good.",
  },
  {
    version: "0.6.0",
    tag: "fleet-runner-v0.6.0",
    date: "2026-06-05T10:32:36Z",
    highlights: [
      "Real-time updates via Postgres LISTEN/NOTIFY + SSE bridge — replaces the v0.5 30-second polling.",
      "Sub-second latency from DB row change → browser UI update.",
      "Bridge server runs on bridge.orangecat.ch (Hetzner CX22), reachable from desktop + web + mobile.",
      "Runner pusher is event-driven (worker.idle from session.md changes) instead of pure heartbeat.",
    ],
    breaking: [],
    notes:
      "The architectural foundation for everything that came after. Pre-v0.6, /control polled /api/control every 30s and the daemon-offline indicator was always lying about staleness. v0.6 inverts the dataflow: clients subscribe to an SSE stream, the bridge LISTENs on Postgres NOTIFY events, every row change fans out to connected clients within milliseconds.",
  },
  {
    version: "0.5.1",
    tag: "fleet-runner-v0.5.1",
    date: "2026-06-04T06:41:38Z",
    highlights: [
      "Offline fallback: when the cloud is unreachable, Loki Desktop falls back to a branded offline page with retry.",
      "Local agent operations keep working when the cloud is down (poller, pusher, watcher all decoupled).",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.5.0",
    tag: "fleet-runner-v0.5.0",
    date: "2026-06-04T06:31:33Z",
    highlights: [
      "Local-first contract: Loki Desktop is functional even when the cloud is unreachable.",
      "Bundled Zellij binary in resources/ — first-launch works without a separate Zellij install.",
      "Native application menu (File / Edit / View / Window / Help) instead of webview-style chrome.",
    ],
    breaking: [],
    notes: "",
  },
  {
    version: "0.4.4",
    tag: "fleet-runner-v0.4.4",
    date: "2026-06-03T21:08:51Z",
    highlights: [
      "Splash screen on launch (brand mark + spinner) — eliminates the Chromium-white flash before the web shell paints.",
      "Persisted window bounds across launches (geometry + maximized state).",
      "Deep-link auth: clicking `loki://auth?token=...` from the web app hands a fresh token to the desktop without copy-paste.",
    ],
    breaking: [],
    notes: "",
  },
];

/** Most-recent release — used by the footer pill / 'current version' badges. */
export const CURRENT_RELEASE: ReleaseEntry = FLEET_RUNNER_RELEASES[0];
