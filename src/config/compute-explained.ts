/**
 * Compute, in plain words: the page the Compute screens link to whenever a
 * word needs explaining (app/docs/compute). One list, so a screen links to an
 * entry by id and the two cannot drift apart. Each answer says what the thing
 * is, then what it means for the reader.
 */
export type Explained = { id: string; term: string; short: string; more: string[] };
export type ExplainedGroup = { id: string; title: string; entries: Explained[] };

export const COMPUTE_EXPLAINED: readonly ExplainedGroup[] = [
  {
    id: "basics",
    title: "The basics",
    entries: [
      {
        id: "compute",
        term: "Compute",
        short: "The computers that do the work, and the AI that does the thinking.",
        more: [
          "Building software needs two things: an AI that writes the code, and a computer for it to work on. Loki's Compute page shows both: which AI tools you can use, and which machines they can run on.",
          "You do not have to choose between them. Loki picks for you and says why.",
        ],
      },
      {
        id: "machine",
        term: "Machine",
        short: "Any computer Loki can work on: yours, one you rent, or Loki's own.",
        more: [
          "A laptop, a desktop PC and a server in a data centre are all machines. What matters is whether it is on, how much room it has, and which AI tools are signed in on it.",
        ],
      },
      {
        id: "loki-cloud",
        term: "Loki Cloud",
        short: "A server Loki runs, so you can build without owning a computer that stays on.",
        more: [
          "It is a rented server in Falkenstein, Germany. Work you start there runs in a space of your own: your sessions, your files and your sign-ins. Another account does not see them, and you do not see theirs.",
          "Whether your account can build on Loki Cloud depends on your plan. If it cannot, connect a computer of your own and Loki works there.",
        ],
      },
      {
        id: "loki-desktop",
        term: "Loki Desktop",
        short: "A small app that lets Loki work on your own computer.",
        more: [
          "Install it, sign in with your Loki account, and your computer appears on the Compute page within a minute. Loki can then work with the files on it, while it is on.",
          "It runs on Linux, Windows and Apple Silicon Macs. Closing it stops Loki working there; nothing else on your computer changes.",
        ],
      },
      {
        id: "session",
        term: "Session",
        short: "One AI tool working on one task, in its own terminal.",
        more: [
          "When you ask for a change, Loki opens a session: it starts an AI tool on a machine and gives it the task. You can watch it, type into it, or leave it alone.",
        ],
      },
    ],
  },
  {
    id: "ai",
    title: "AI tools and models",
    entries: [
      {
        id: "ai-tool",
        term: "AI tool",
        short: "A program that writes code when asked: Claude, Codex, Gemini, Grok, Cursor.",
        more: [
          "Each is made by a different company and signed in on a machine with your own account at that company. Loki starts whichever one you choose; it does not come with its own.",
          "Ready means it is signed in and answered the last time the machine asked. Signed out means it is installed and needs you to sign in. Not installed means it is not on that machine yet. Off means you switched it off.",
        ],
      },
      {
        id: "model",
        term: "Model",
        short: "The AI itself. A tool is the program; the model is the mind inside it.",
        more: [
          "One company usually offers several models: a large one that is slower and more careful, and smaller ones that are faster and cheaper. The same tool can use different models.",
        ],
      },
      {
        id: "subscription-or-key",
        term: "Subscription or key",
        short: "The two ways an AI tool is paid for.",
        more: [
          "A subscription is a monthly plan with the company that makes the tool; you sign in and use it up to the plan's limit. A key is a code that lets you pay for exactly what you use.",
          "Loki shows which of the two a tool uses on each machine. It never shows the key itself; that stays on the machine.",
        ],
      },
      {
        id: "gemini-antigravity",
        term: "Gemini and Antigravity",
        short:
          "Both are Google's. Gemini is the model family; Antigravity is an app for coding with it.",
        more: [
          "Gemini is the name of Google's models, and of a tool that runs in a terminal. Antigravity is Google's separate coding app. On the Compute page, Gemini means the terminal tool.",
        ],
      },
    ],
  },
  {
    id: "shipping",
    title: "How a change goes live",
    entries: [
      {
        id: "pipeline",
        term: "From a change to the live site",
        short:
          "Changed, saved, checked, merged, built, put live. Machines do every step after the first.",
        more: [
          "1. The code is changed and saved with a note saying what changed (a commit).",
          "2. It is sent to the place the code is kept (a push), as a proposal (a pull request).",
          "3. Machines check it: they run tests that look for mistakes.",
          "4. If the checks pass, the proposal is accepted into the main copy (a merge).",
          "5. The code is turned into the program that runs (a build).",
          "6. The server where the site lives fetches the new program and switches to it (a deploy), then checks it answers.",
        ],
      },
      {
        id: "run",
        term: "Run and job",
        short: "A run is one round of checks. A job is one part of it, on one machine.",
        more: [
          "Jobs in a run usually work side by side on several machines, so a run that lasts five minutes may have used fifteen minutes of machine time.",
        ],
      },
      {
        id: "speed",
        term: "Speed",
        short: "Where the checking and building time went, and how much of it produced nothing.",
        more: [
          "A run produces nothing when it is cancelled because a newer version arrived, when it fails, or when the change is dropped. Speed adds those up for a week and lists what cost the most, each with the fix.",
        ],
      },
    ],
  },
  {
    id: "companies",
    title: "Names you will see",
    entries: [
      {
        id: "github",
        term: "GitHub",
        short: "A company that keeps code and lends machines to check it.",
        more: [
          "For a project whose code is open for anyone to read, its machines are free. For private code they are counted in minutes against a plan.",
        ],
      },
      {
        id: "hetzner",
        term: "Hetzner",
        short: "A company that rents servers by the month.",
        more: [
          "If you rent servers there, Loki can list them: where each is, how big, whether it is on and what it costs. Loki reads this with a key that can look and cannot change anything.",
        ],
      },
      {
        id: "gpu",
        term: "GPU",
        short: "A part that makes a computer good at running AI models itself.",
        more: [
          "Most work needs none. A GPU matters when you want to run a model on your own machine instead of using a company's. Gaming computers usually have one.",
        ],
      },
    ],
  },
] as const;
