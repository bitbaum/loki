/** Something new on a person's own computer: every sentence they read about it. */
export const NEW_HERE_COPY = {
  title: "New project",
  lead: "Say what you want. An AI tool on your own computer builds it, in a new folder there.",
  wordsLabel: "What do you want built?",
  wordsHint: "Your own words. You can change anything afterwards by saying so.",
  nameLabel: "Its name",
  whereLabel: "Where",
  place: (computer: string, folder: string) => `On ${computer}, in the folder Loki/${folder}.`,
  start: "Build it",
  starting: "Starting…",
  website: "Is it a website? Loki writes that without a computer",
  looking: "Looking for your computers…",
  noComputer: "This needs a computer of yours. Add one, and go on here.",
  allOff: (names: string) => `${names} is off. Open Loki Desktop there, and go on here.`,
  noTool: (computer: string) =>
    `${computer} has no AI tool signed in yet. Sign in to one, for example Claude Code or Codex, and go on here.`,
  noToolGo: "Set up an AI tool",
  old: (computer: string) => `Loki Desktop on ${computer} needs its update first.`,
  oldGo: "Update it",
  open: "Open the project",
  taken: "You already have a project with that name. Give this one another.",
  noName: "Give it a name with letters or numbers.",
  unreachable: "Loki could not be reached. Check your connection and try again.",
} as const;

export const NEW_HERE_LIMITS = { wordsMin: 8, nameMax: 60 } as const;
