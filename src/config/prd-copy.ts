/**
 * Every word the PRD page shows, in one place (redesign PRD 2.2, 2.10). The
 * page's components carry no sentences of their own, so the wording can be
 * checked, and later translated, without reading JSX.
 */
import { ROADMAP_FILE, ROADMAP_SLUG } from "@/lib/prd/item-limits";
import { OWN_PLAN_SLUG } from "@/lib/prd/own-plan";
import type { PrdFilter, PrdStatus } from "@/lib/prd/status";

export const PRD_STATUS_LABEL: Record<PrdStatus, string> = {
  "not-started": "No linked evidence",
  "in-progress": "In progress",
  held: "Held",
  built: "Built · proof missing",
  verified: "Verified",
  live: "Seen working live",
};

/** The same, for a list kept in Loki: everyday words (own-plan.ts). */
export const OWN_STATUS_LABEL: typeof PRD_STATUS_LABEL = {
  live: "Done, and seen working",
  verified: "Done",
  built: "Done",
  held: "Waiting",
  "in-progress": "Being made",
  "not-started": "To do",
};

export const PRD_FILTER_LABEL: Record<PrdFilter, string> = {
  all: "All",
  open: "Open",
  "needs-proof": "Needs proof",
  held: "Held",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const PRD_COPY = {
  tab: "PRD",
  /** The question the ring answers; every visual names its question (9A.1). */
  ringQuestion: "How far along is this?",
  ringLabel: "Progress",
  verified: "verified",
  checklist: "Checklist",
  /** Why a session saying "done" changes nothing here. */
  verifiedMeans:
    "Verified means the change is merged, its tests pass on that commit and the walk is saved. A session saying “done” never counts.",
  /** Shipped and tried are two facts: "Live 0" once read as "nothing shipped". */
  inProduction: (n: number, seen: number, total: number) =>
    `${n} of ${total} are in the version people use now. ${seen === 0 ? "None has" : seen === 1 ? "1 has" : `${seen} have`} been tried there and seen working.`,
  /** What was decided and the plan does not have yet (src/lib/prd/decided.ts). */
  decided: {
    title: (n: number) =>
      n === 1 ? "Decided, not in the plan yet" : `Decided, not in the plan yet · ${n}`,
    means:
      "Your decisions, as your AI sessions wrote them down. Each waits here until it is in the plan.",
    from: (by: string, when: string) => `Written down by ${by} · ${when}`,
    put: "Put it in the plan",
    aside: "Not for the plan",
    failed: "Your answer was not kept. Try again.",
  },
  ringMeans: "Every ring is a part of the plan, every arc one item, read from the centre outwards.",
  /** The cards at the top: what runs, what waits, what comes next (R50). */
  glance: {
    building: (n: number) => (n === 1 ? "Being built now" : `Being built now · ${n} sessions`),
    held: (n: number) => (n === 1 ? "Waiting" : `Waiting · ${n}`),
    state: {
      working: "Working",
      stalled: "Stalled",
      disconnected: "Disconnected",
      open: "Open, not working",
    },
    last: (ago: string) => `last did something ${ago}`,
    never: "has not reported yet",
    openSession: "Open the session",
    step: (step: string) => `on: ${step}`,
    older: (from: string, now: string) => `Started from version ${from}; the PRD is at ${now} now.`,
    move: "Its machine is not connected. Open the item to go on with it elsewhere.",
  },
  next: "Next",
  nothingNext: "Every item of this build has work linked to it.",
  allWait: "Nothing can start now: what is left waits for other items, or you put it off.",
  problems: "What this page could not read",
  /** Items the file dropped: still named, so nobody builds them again. */
  dropped: (n: number) => `Dropped · ${n}`,
  droppedMeans: "No longer part of this plan. Kept here with the reason, and never built.",
  droppedSince: (when: string) => `Dropped ${when}`,
  /** A session's own report. Its words; the page checks none of them. */
  report: {
    title: "What the session says",
    notChecked: "Its own report. Not checked, and it changes no status.",
    state: {
      working: "Working",
      idle: "Open, not working",
      held: "Held",
      ended: "Ended",
    },
    did: "Did",
    next: "Next",
    commit: "Commit",
    tests: "Tests",
    wrote: (ago: string) => `wrote this ${ago}`,
    neverWrote: "has not written a report",
    showAll: "Show all of it",
    showLess: "Show less",
    more: (n: number) => (n === 1 ? "1 more session" : `${n} more sessions`),
  },
  item: {
    why: "Why it has this status",
    evidence: "Evidence",
    noEvidence: "Nothing links to this item yet.",
    plan: "What the PRD says",
    noPlan:
      "The PRD's build plan has no text for this item. Its row in the item index is all there is.",
    when: "When",
    needs: "Sections it needs",
    readSection: (section: string) => `Read section ${section}`,
    mockups: "Mockups",
    tests: "Tests and evidence",
    stop: "Stops for a decision",
    session: "Session",
  },
  trace: {
    sources: "Where this comes from",
    noSources: "The PRD does not say who asked for this item or what it was found by.",
    words: (who: string, when: string | null) => `${who}'s words${when ? ` · ${when}` : ""}`,
    asked: (who: string, when: string) => `Asked for by ${who} · ${when}`,
    found: (when: string | null) => `Found${when ? ` · ${when}` : ""}`,
    named: "Goes with",
    read: "Read it in the PRD",
    work: "Prompts and commits",
    noWork: "No prompt or commit names this item yet.",
    failed: "Loki could not read the record of prompts.",
    retry: "Try again",
    loading: "Reading what was asked and what came of it…",
    history: "What was asked",
    historyWhy:
      "Every prompt sent to this project's sessions on your machines, however it was sent, and what came of it. Only you see your prompts; passwords and keys are hidden.",
    noHistory:
      "No prompt is recorded yet. Prompts appear here within ten seconds of being sent to a session on a machine that runs Loki.",
    older: "Older prompts",
    items: "PRD items",
    noItems: "No item named",
    edit: "Change items",
    editWhy: "Item IDs, separated by commas. Your list replaces the one Loki read.",
    save: "Save",
    cancel: "Cancel",
    session: "Open the session",
    run: "See the run",
    whole: "Show all of it",
    less: "Show less",
    byTime: "The commit names no prompt; this was the last one its session had.",
    loose: "Commits whose prompt is not known",
  },
  states: {
    loading: "Reading the PRD and the build's evidence",
    noRepository: {
      title: "What do you want to make?",
      body: "Write it down, one thing at a time. This page keeps the list, shows what is done and what comes next, and every AI tool you use works from it. You need no code for it.",
      draw: "Draw the idea",
    },
    noPrd: {
      title: "No plan yet",
      body: (branch: string | null) =>
        branch
          ? `Write down what this project should become, one thing at a time. Or let an AI tool write a full plan for you. Loki looked for ROADMAP.md and docs/prd/ on the branch ${branch} and found neither.`
          : "Write down what this project should become, one thing at a time. Or let an AI tool write a full plan for you.",
    },
    planMissing: {
      title: "This plan is not there any more",
      body: (plan: string) =>
        `Loki looked for "${plan}" in the project's repository and among its private plans and found no PRD by that name. It may have been renamed or removed.`,
      open: (plan: string) => `Open ${plan}`,
    },
    fileUnreadable: {
      title: "The PRD file could not be read",
      body: (looked: string) =>
        `Loki looked for this project's PRD and ${looked}. That is not the same as having no PRD: the file is expected and could not be opened.`,
      retry: "Try again",
    },
    unreadable: {
      title: "The repository did not answer",
      body: "Loki could not read the project's repository just now, so it shows nothing rather than a guess.",
      retry: "Try again",
    },
  },
  count: {
    items: (n: number) => plural(n, "item", "items"),
    summary: (build: number, signUp: number) =>
      signUp > 0
        ? `${plural(build, "build step", "build steps")} and ${plural(signUp, "sign-up phase", "sign-up phases")}`
        : plural(build, "build step", "build steps"),
    nothingBuilt: "nothing built yet",
    done: (n: number, of: number) => `${n} of ${of} done`,
    doneOf: (p: { built: number; total: number }) => `${p.built} of ${p.total} done`,
  },
  readFrom: (kept: boolean, slug?: string) =>
    slug === OWN_PLAN_SLUG
      ? "Kept in Loki"
      : slug === ROADMAP_SLUG
        ? `Read from the project's ${ROADMAP_FILE}`
        : kept
          ? "Kept privately, not in the repository"
          : "From the project's repository",
  /** Said beside a version line that states no time of day. */
  fileChanged: (when: string) => `file changed ${when}`,
  /** What was merged after this version was written (R119). */
  shipped: {
    title: (n: number) => `Shipped since this version · ${n}`,
    since: (when: string, live: number, total: number) =>
      `Merged after ${when}. ${live === total ? (total === 1 ? "It is live." : "All of it is live.") : `${live} of ${total} live.`}`,
    pull: (n: number) => `#${n}`,
    live: (live: boolean | null) => (live === null ? null : live ? "Live" : "Merged, not live yet"),
    more: (n: number, total: number) => (total > n + 5 ? `${n} more, of ${total}` : `${n} more`),
  },
  /** Changes no plan knows of (src/lib/prd/outside.ts). */
  outside: {
    title: (n: number) => `Built outside the plan · ${n}`,
    means: (n: number, all: number, days: number) =>
      `${n} of ${all} changes in the last ${days} days name no item. Open the item a change belongs to and say so there, or add what is missing to the plan.`,
    none: (all: number, days: number) =>
      `Every one of the ${all} changes in the last ${days} days is in the plan.`,
  },
  version: (version: string) => `PRD · v${version}`,
  /** The build's own status list, read from its unmerged branch. */
  statusList: {
    title: "What the build's own list says",
    notChecked: "Written by the build. Its own account, not checked, and it changes no status.",
    from: (branch: string) => `From the branch ${branch}`,
    open: "Read the list",
  },
  /** Controls of one build session, on the PRD page (0A.5, R5.3). */
  controls: {
    watch: "Watch",
    stop: "Ask it to stop",
    pause: "Pause",
    goOn: "Go on",
    pauseSent:
      "Paused. It finishes the step it is on, commits, and waits. Loki will not resume it by itself.",
    goOnSent: "It has been told to go on.",
    pauseAll: "Pause the whole build",
    goOnAll: "Go on with the build",
    allPaused:
      "Paused. Each session finishes the step it is on, commits, and waits. Nothing new starts.",
    allGoOn: "Every session has been told to go on.",
    someNotTold:
      "It is recorded, but not every session could be told. Open the ones that still work and tell them.",
    sent: "Sent.",
    again: "Send again",
    pauseFailed: "The pause could not be recorded, so nothing was sent. Try again.",
    noteLabel: "Note to the session",
    notePlaceholder: "Do this item next, or skip that one, or anything it should know",
    sendNote: "Send the note",
    sending: "Sending…",
    noteSent: "The session reads it before its next step.",
    stopSent: "It finishes the step it is on, commits, writes where it stopped, and stops.",
    failed: "That could not be sent. Try again.",
  },
  /** The list's phase filter (9A.1). */
  phasePick: { label: "Phase", all: "All phases" },
  toolPick: { label: "AI tool", all: "All AI tools" },
  /**
   * The visual aids beside the rotorelief (9A.1, R5.1). Each has the one
   * question it answers written on it, and says where its data comes from.
   */
  visuals: {
    openFull: (question: string) => `Open full screen: ${question}`,
    more: (n: number) => `${n} more`,
    state: { working: "working", idle: "idle", held: "held", ended: "ended" },
    machines: {
      question: "Which machine runs which session?",
      source: "From the sessions open on this PRD's items, as their runs recorded them.",
      none: "No session is open on any item.",
      notRecorded: "Machine not recorded",
    },
    today: {
      question: "What happened today?",
      source:
        "Changes merged, sessions' last progress and sessions' own reports, with their recorded times.",
      none: "Nothing is recorded for today yet.",
    },
    holding: {
      question: "What is holding an item?",
      source:
        "Read from each item's own text in the PRD: the other items it names that are not verified. It is what the PRD names, not a drawn plan.",
      none: "No unverified item names another unverified item.",
      names: "←",
      namesWords: "names, not verified:",
    },
  },
  /** What the build suggests the PRD should say (9A.3, R5.5). */
  suggestions: {
    title: (n: number) => `Suggestions from the build · ${n}`,
    rule: "None of these changes the PRD. To accept one, change the PRD in a new version. One that is not answered changes nothing and holds nothing up.",
    accept: "Accept and change the PRD",
    notThis: "Not this",
    failed: "Your answer was not kept. Try again.",
    from: (branch: string) => `Written by the build on ${branch}`,
  },
  /** The PRD's versions and whether the build has caught up (R5.8). */
  versions: {
    title: "Versions",
    all: (n: number) => (n === 1 ? "1 version" : `All ${n} versions`),
    listBehind: (listed: string, now: string) =>
      `The change list stops at ${listed} and the PRD is at ${now}: what changed in between is not written down there.`,
    kept: (n: number) => (n === 1 ? "Read an earlier version" : `Read an earlier version · ${n}`),
    read: (version: string) => `Version ${version}`,
  },
  /** Starting a session for one item. */
  start: {
    button: "Start a session for this item",
    starting: "Starting…",
    means:
      "One session builds this item and nothing else, and opens a pull request that waits for a yes. If it stalls, Loki resumes it.",
    started: "A session was started for this item.",
    open: "Open it in the Terminal",
    failed: "The session could not be started. Nothing was changed.",
    elsewhere: "Go on with it on another machine",
    included: "Included in this request",
    removeNote: "Remove the note",
  },
  /** Which AI tool and model a session starts on (R47). */
  tool: {
    label: "AI tool",
    auto: "Auto",
    autoWrites:
      "Auto uses this project's own AI tool, and another one when that is out of its limit.",
    model: "Model",
    modelAuto: "The tool's own default",
    fresh: "It works in a new session of its own.",
    unread: "The machines could not be read, so only Auto is offered.",
  },
  /** Questions about the plan (R5.1). */
  ask: {
    title: "Ask the plan",
    item: "Ask about this item",
    placeholder: "What is stuck, and why?",
    means: "Answered from what this page knows. It changes nothing.",
    failed: "No answer came back. Try again.",
  },
  /** A version, or a whole plan, that waits to be accepted (R5.6.6). */
  proposals: {
    waits: (isNew: boolean) => (isNew ? "A new plan waits for you" : "A new version waits for you"),
    into: (branch: string) => `goes into ${branch}`,
    shows: (added: number, removed: number, more: number) =>
      `What changes: ${plural(added, "line", "lines")} in, ${removed} out${more > 0 ? `, and ${more} more` : ""}`,
    added: "In:",
    removed: "Out:",
    noLines: "The changed lines cannot be shown here. Open it on GitHub to read them.",
    also: (files: readonly string[]) =>
      `It also changes ${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}. Read ${files.length === 1 ? "that" : "those"} on GitHub.`,
    accept: "Accept",
    decline: "Not this",
    busy: "Asking GitHub…",
    open: "Open on GitHub",
    means:
      "Accept merges it with your GitHub sign-in when its checks have passed. Not this closes it and keeps the PRD as it is.",
    accepted: "Accepted. The page shows it in a few minutes.",
    declined: "Closed. The PRD stays as it is.",
    failed: "GitHub did not answer. Look at it there before you try again.",
  },
  /** The one yes to build it all (R5.2). */
  handover: {
    button: "Hand over the plan",
    title: "Hand over the plan",
    open: "Handed over",
    done: "The plan is done",
    given: (when: string, version: string | null) =>
      [`Since ${when}`, version ? `version ${version}` : null].filter(Boolean).join(" · "),
    finished: (when: string) => `Finished ${when}`,
    looking: "Loki looks at it every five minutes.",
    means: [
      "Loki starts the next item by itself, one at a time, in the order the page shows.",
      "Each item ends as a pull request that waits to be merged. Nothing goes live by this.",
      "An item that needs an answer from you is set aside, and the others go on.",
      "You hear when a phase is built, when nothing can go on, and when all of it is done.",
    ],
    pays: "The sessions run on your own machines and AI accounts and use their limits.",
    give: "Hand it over",
    giving: "Handing it over…",
    failed: "It could not be handed over. Nothing was started.",
    takeBack: "Take it back",
    takingBack: "Taking it back…",
    takenBack: "Taken back. What is being built finishes; nothing new starts.",
    takeBackFailed: "It could not be taken back just now. Try again.",
  },
  /** Creating a PRD, and changing one (9A.2; R5.4, R5.7). */
  compose: {
    createButton: "Create a PRD",
    changeButton: "Change the PRD",
    changeSection: "Change this section",
    createTitle: "Create a PRD",
    changeTitle: "Change the PRD",
    createFor: (project: string) => `For ${project}`,
    /** Where a pull request goes when the project names no branch of its own. */
    defaultBranch: "the repository's main branch",
    changeIn: (section: string) => `In or around: ${section}`,
    titleLabel: "What the PRD is for",
    titlePlaceholder: "A checkout that takes one tap",
    wordsLabel: "In your own words",
    wordsPlaceholder: "What you want, for whom, and what must be true when it is done",
    changeLabel: "What should change, in your own words",
    changePlaceholder: "What to add, take out or decide differently",
    verbatim: "Your words go into the PRD as you wrote them, with the time.",
    room: (left: number) =>
      left <= 200 ? `${left} characters left here; say the rest to the session.` : "",
    createMeans: (branch: string) =>
      `A session in this project writes the PRD: it reads what exists, asks only what that does not answer, and marks what it assumed as proposed. It arrives as a draft pull request into ${branch}; nothing is merged, and nothing is built.`,
    changeMeans: (branch: string) =>
      `A session in this project makes it a new version, keeps the earlier one, and adds a line to the change list. It arrives as a draft pull request into ${branch}; nothing is merged.`,
    changeMeansPrivate:
      "This PRD is kept privately, so nothing of it goes into the repository. A session in this project writes the new text and gives it to you as its answer; you put it in the file.",
    changeSentPrivate: "A session is writing the change. Its answer is in the session.",
    another: "New PRD",
    reviewButton: "Have it reviewed",
    reviewTitle: "Have the PRD reviewed",
    reviewLabel: "What to look at above all, if anything",
    reviewMeans:
      "It is read four times: is it true, what is missing, is the order right, and can each item be proven. Choose another AI tool than the one that wrote it.",
    review: "Start the review",
    create: "Start writing it",
    change: "Start the change",
    sending: "Starting…",
    createSent: "A session is writing the PRD. It appears here when its pull request is merged.",
    changeSent:
      "A session is making the change. The new version appears here when its pull request is merged.",
    watch: "Watch it in the Terminal",
    failed: "The session could not be started. Nothing was changed.",
  },
  /** Reading the PRD itself. */
  document: {
    open: "Read the full PRD",
    title: "The full PRD",
    earlier: (version: string) => `Version ${version}, an earlier one`,
    part: "Part",
    whole: "The whole section",
    sections: (n: number) => plural(n, "section", "sections"),
    pick: "Section",
    loading: "Reading the section",
    failed: "The section could not be read just now.",
    previous: "Previous section",
    next: "Next section",
  },
  ringSummary: (counts: Record<PrdStatus, number> & { total: number }) =>
    `${counts.verified + counts.live} of ${counts.total} items verified. ` +
    `${counts.live} seen working live, ${counts.built} built with proof missing, ${counts["in-progress"]} in progress, ` +
    `${counts.held} held, ${counts["not-started"]} without linked evidence.`,
} as const;

/** Changing one item by commenting on it (src/lib/prd/revise-item.ts). */
export const PRD_CHANGE_COPY = {
  notCompared:
    "Added. Loki could not compare it with the rest of the plan just now, so look whether the plan has it already.",
  ok: "Close",
  label: "Change this item",
  placeholder: "Say what should be different: a word, what it must do, what it must not.",
  send: "Change it",
  sending: "Rewording",
  changed: "Changed. It reaches the PRD file when this item is built.",
  unchanged: "Nothing was changed. Say what should read differently.",
  undo: "Undo",
  yours: (n: number) => (n === 1 ? "1 change of yours" : `${n} changes of yours`),
  failed: "That did not go through. Your words are still here.",
  /** Adding, removing and moving items (R47). */
  addButton: "Add an item",
  addTitle: "Add an item",
  addMeans: "It is on the list at once, with its own number.",
  addName: "What it is, in a few words",
  addWords: "What must be true when it is done",
  addCheck: "How to check it (optional)",
  addPhase: "Phase",
  add: "Add it",
  adding: "Checking and adding…",
  /** A new item that the PRD already has, or that goes against it (R54). */
  match: {
    same: (id: string, title: string) => `${id} already asks for this: ${title}`,
    against: (id: string, title: string) => `This goes against ${id}: ${title}`,
    report: (id: string) => `Add it to ${id}`,
    separate: "Add it as its own item",
    contradiction: "Keep both, decide later",
    sameMeans: "Your words are added to that item as one more report.",
    againstMeans: "It is added and held until you decide which one is right.",
    back: "Change my words",
  },
  up: "Move up",
  down: "Move down",
  remove: "Remove from the PRD",
  arrangeMeans: "You can undo each change under Versions.",
  listFailed: "That did not go through. Nothing was changed.",
  ownTitle: (n: number, inFile = true) =>
    `${n === 1 ? "1 change" : `${n} changes`} made here.${inFile ? " Not in the plan's file yet." : ""}`,
  did: {
    reword: (id: string, text: string) => `${id} reworded: ${text}`,
    add: (id: string, text: string) => `${id} added: ${text}`,
    remove: (id: string, text: string) => `${id} removed: ${text}`,
    move: (id: string, text: string) => `${id} moved: ${text}`,
  },
  /** When an item is built: the person's choice over Loki's order (R53). */
  order: {
    title: "When it is built",
    pin: "Build it next",
    defer: "Put it off",
    skip: "Do not build it",
    auto: "Leave it to Loki",
    chosen: (when: string) => `Chosen ${when}.`,
    means: "Your choice stays until you change it. Loki orders the rest around it.",
    queue: (n: number) => (n === 1 ? "The order: 1 item" : `The order: ${n} items`),
  },
  /** The first thing on a list that is empty. */
  first: "Write down the first thing",
  /** Finishing an item of a plan kept in Loki. */
  done: {
    title: "Is it finished?",
    label: "How you checked it (optional)",
    send: "Mark it done",
    means: "It moves to what is built. You can undo it under Versions.",
  },
  /** Work that shipped without naming the item. */
  built: {
    title: "Already built?",
    label: "Number of the pull request it was built in",
    send: "Link it",
    means: "It counts as built once that pull request is merged.",
  },
  showAll: (n: number) => `All ${n}`,
  fewer: "Fewer",
  write: (count: number, of: number) =>
    count === of ? "Write them into the PRD file" : `Write the first ${count} into the PRD file`,
} as const;
