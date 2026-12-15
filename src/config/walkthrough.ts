/** Every word the walkthrough page says. */
export const WALK_COPY = {
  name: "Walkthrough",
  open: "See it as screens",
  openWhy:
    "Each thing a person comes to do, drawn before it is built. Comment on a screen and watch it change.",
  back: "Back to the project",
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
  inItem: {
    heading: "What the person sees",
    open: "See the steps, or change this screen",
  },
} as const;
