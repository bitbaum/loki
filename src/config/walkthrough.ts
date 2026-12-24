/** Every word the walkthrough page says. */
export const WALK_COPY = {
  name: "Walkthrough",
  open: "See it as screens",
  openWhy:
    "Each thing a person comes to do, drawn before it is built. Comment on a screen and watch it change.",
  back: "Back to the project",
  /** Shown while the plan is read; reading the code can take a few seconds. */
  loading: "Reading the plan from the code…",
  tally: (live: number, off: number, notBuilt: number) =>
    [
      `${live} of ${live + off + notBuilt} work today`,
      off ? `${off} built and switched off` : null,
      notBuilt ? `${notBuilt} not built` : null,
    ]
      .filter(Boolean)
      .join(" · "),
  steps: "What the person does, and why",
  removed: "Taken away",
  ask: "Your call",
  phone: "Phone",
  wide: "Computer",
  comment: {
    label: "Change this path",
    labelPart: (n: number, screen: string) =>
      `Change part ${n} of the ${screen.toLowerCase()} screen`,
    pickHint: "Press a part of the screen to change only that.",
    pickPart: (n: number) => `Part ${n}: press to change only this`,
    letGo: "Whole path instead",
    placeholder: "Say what should be different: a word, the order, what is on the screen.",
    send: "Change it",
    sending: "Redrawing",
    changed: (parts: string[]) => `Changed ${parts.join(" and ")}.`,
    unchanged: "Nothing was changed. Say what should look or read differently.",
    undo: "Undo",
    yours: (n: number) => (n === 1 ? "1 change of yours" : `${n} changes of yours`),
    failed: "That did not go through. Your words are still here.",
    readonly: "You can read this walkthrough. Only people who can change the project can comment.",
  },
  build: {
    start: "Build this",
    starting: "Starting",
    started: "An agent has it.",
    open: "Open the session",
    failed: "The build did not start.",
  },
  none: {
    title: "No walkthrough yet",
    body: "A walkthrough draws what the PRD describes: each thing a person comes to do, the steps, why each step is there, and the screen. You read it, change it, and only then have it built.",
    noPrd:
      "This project has no PRD yet. A walkthrough is drawn from one: write the PRD first, on the project's PRD tab.",
    draw: "Draw the walkthrough",
    drawing: "Starting",
    drawn: "An agent is drawing it. It appears here when its change is merged.",
  },
  broken: (reason: string) =>
    `The walkthrough file is there and cannot be drawn: ${reason} An agent can repair it.`,
  unreachable: "The project's files could not be read just now. Try again in a minute.",
  noRepo: "This project has no repository yet, so there is no PRD to draw from.",
  which: "Which PRD",
  plan: {
    name: "Plan",
    sub: "Every piece is a drawing. Point at it and say what should change. Nothing is built until you say go.",
    /** Where a piece's state comes from (R955): the PRD item's evidence, or the file. */
    from: {
      evidence: (item: string, reason: string) => `From ${item}: ${reason}`,
      fileSays: (words: string) => `The file says “${words}”. That word is not counted.`,
      file: {
        "no-item": "This piece names no PRD item, so its state is the word in the file.",
        "item-not-in-prd":
          "The PRD has no item with this piece's number, so its state is the word in the file.",
        "prd-unread": "The PRD could not be read just now, so what is built is not known.",
      },
    },
    numbers: {
      example: "example",
      heading: "Where the numbers come from",
      from: (period: string, read: string) => `${period}, read ${read}`,
    },
    /** The drawing beside the built page (R954). */
    built: {
      heading: "The page as it was built",
      picture: (title: string, i: number) => `${title}, built, picture ${i}`,
      none: "No picture of the built page at this width is saved yet.",
      open: "Open full size",
    },
    undrawn: {
      heading: (n: number) =>
        n === 1 ? "1 item in the PRD has no drawing" : `${n} items in the PRD have no drawing`,
      why: "An item that changes what a person sees is drawn before it is built. An item that changes nothing on screen needs no drawing.",
      draw: "Draw it",
      drawing: "Starting",
      drawn: "An agent is drawing it.",
    },
    filters: {
      "needs-you": "Needs you",
      "not-built": "Not built",
      built: "Built",
      works: "Works",
      all: "All",
    },
    emptyFilter: "Nothing here.",
    all: "All pieces",
    of: (i: number, n: number) => `${i} of ${n}`,
    previous: "Previous",
    next: "Next",
    wants: "The person wants",
    steps: (n: number) => (n === 1 ? "1 step" : `${n} steps`),
    whys: "Why each step",
    question: "A question for you",
    oneQuestion: "1 question",
    answer: "Answer it",
    answering: (q: string) => `About your question (${q}): `,
    say: "Point at a part, or say what should change",
    sayPart: (name: string) => `Say what to change about ${name}`,
    changing: (name: string) => `Changing ${name}`,
    wholePiece: "Change the whole piece instead",
    working: "Redrawing",
    before: "See before",
    after: "See now",
    go: "Go: build this",
    requirement: (item: string) => `Requirement ${item}`,
  },
  /** A project with no code yet: the plan is drawn from what the person writes. */
  idea: {
    title: "Draw it before it is built",
    body: "Say what you want to make, in your own words. Loki draws it as screens: each thing a person comes to do, step by step. You change the screens by saying what should be different. Nothing is built until you say go.",
    label: "What do you want to make?",
    placeholder:
      "For example: a page for my bar where people see what is on this week and book a table for the evening.",
    tooShort: "A sentence or two is enough. Say who it is for and what they come to do.",
    draw: "Draw it",
    drawing: "Drawing your idea. This takes about half a minute.",
    failed: "The plan could not be drawn just now. Your words are still here.",
    again: "Draw it again from different words",
    againWarn: "Drawing again replaces these screens and the changes you made to them.",
    kept: "This plan is kept in Loki. Your project has no code yet.",
    build: "To have it built, go to the project and press Make it happen.",
    toProject: "Go to the project",
    /** The end of an idea's wall: the shortest road to something people can open. */
    readyTitle: "Like what you see?",
    website: "Make its website now",
    websiteWhy:
      "Loki writes a website from this plan while you watch. Your first site is free, and you change it by saying so.",
    comesTo: (titles: string[]) => `People come to: ${titles.join("; ")}.`,
  },
  /** Nothing is abandoned silently (R941): work nobody touched for 14 days. */
  left: {
    heading: (n: number, days: number) =>
      n === 1
        ? `1 thing nobody has touched for ${days} days`
        : `${n} things nobody has touched for ${days} days`,
    why: "Each one leaves this list only when you continue it, park it with a reason, or drop it. Oldest first.",
    branch: "Branch",
    piece: "Drawing you changed",
    plan: (n: number) =>
      n === 1 ? "Plan with 1 piece not started" : `Plan with ${n} pieces not started`,
    age: (days: number) => `${days} days`,
    carries: (items: string[]) => `Carries ${items.join(", ")}`,
    maybeMerged:
      "A change with the same first line is already on the main branch. It may be merged.",
    pieceWhy: (n: number) =>
      n === 1
        ? "You changed it once and it was never built."
        : `You changed it ${n} times and it was never built.`,
    go: "Continue",
    going: "Starting",
    gone: "An agent has it.",
    openPiece: "Open it",
    park: "Park",
    parkWhy: "Why is it parked?",
    parkSave: "Park it",
    drop: "Drop",
    dropSure: "Drop it",
    dropNote: "Loki records that it is dropped. The branch itself is not deleted.",
    dropKept: "Loki records that it is dropped. Nothing is deleted.",
    cancel: "Cancel",
    back: "Bring back",
    failed: "That did not go through.",
    parked: (n: number) => `Parked · ${n}`,
    dropped: (n: number) => `Dropped · ${n}`,
    none: (days: number) => `Nothing has been left untouched for ${days} days.`,
    /** All projects in one list. */
    everywhere: {
      title: "Left behind",
      sub: (days: number) =>
        `What nobody has touched for ${days} days, on all your projects. Oldest first.`,
      reading: "Reading your projects. This can take half a minute.",
      failed: "Your projects could not be read just now.",
      retry: "Try again",
      unread: (names: string[]) => `Not read just now: ${names.join(", ")}.`,
      more: (n: number) => `Show ${n} more`,
    },
    unreachable: "The project's branches could not be read just now.",
  },
  inItem: {
    heading: "What the person sees",
    open: "See the steps, or change this screen",
    none: "No drawing yet. If this item changes what a person sees, it is drawn before it is built.",
    draw: "Have it drawn on the Plan page",
  },
} as const;
