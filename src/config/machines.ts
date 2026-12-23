/**
 * Every word the Compute page says, in one place (G, 7 Dec 2026: "avoid
 * jargon… make it super easy for them to understand what's going on and what
 * we want from them").
 *
 * The page is the same for every account — a client like Agata sees her own
 * computers and her own servers, nobody else's. Only what Loki's own
 * computers show differs by role (docs/architecture/machines-and-engines.md).
 * Everything after the first card is optional and says so.
 */

import { PROVIDERS } from "@/lib/agents/provider-specs";

export const MACHINES_COPY = {
  title: "Compute",
  intro:
    "The computers your work runs on. You don't need any of your own: Loki Cloud is always there.",
  groups: { computers: "Computers", servers: "Servers" },
  seeSessions: "See these sessions",
  /** Where each kind of job would go now (lib/compute/advice). */
  placement: {
    title: "Where work would go now",
    why: "Loki's rule for choosing a machine, read against the machines above. It only advises today: your sessions still run where each project is set to run.",
    waits: "Would wait",
    fits: "It is on, has room and has what these jobs need.",
    none: "No machine you have can take this now.",
    update:
      "A computer that does not report its disk runs an older Loki Desktop. Update it and it can take work:",
    kinds: {
      "coding-session": "A coding session",
      "small-check": "A small check",
      build: "A build",
      "visual-walk": "Looking at a page in a browser",
      deploy: "A deploy",
      "ai-model": "Running an AI model",
      "data-work": "Data work",
    },
  },
  /** The one group that is named while it is empty (redesign PRD section 4). */
  gpusNone: "GPUs · none yet",
  add: {
    button: "Add a machine",
    title: "Add a machine",
    computer: {
      title: "Connect a computer you own",
      why: "Loki works with the files and apps on it, while it is on.",
      goodFor:
        "Good for everyday work: writing code, checking it, building it. Costs nothing. Stops when the computer sleeps.",
    },
    ownServer: {
      title: "Connect a server without a screen",
      why: "One command on a Linux server gives it its own line here, with its real readings.",
      goodFor:
        "It needs Node 20 or newer. Loki sends it only the projects you set to run on it, and it stays on when your computer is off.",
      steps: [
        "Make an agent token in Settings, one for each server.",
        "Copy the command shown with the token and run it on the server.",
      ],
      action: "Make an agent token",
    },
    server: {
      title: "See the servers you rent",
      why: "Show your Hetzner servers here, with a read-only key.",
      goodFor:
        "This only shows them, with their size and price. To let Loki work on one, connect it with the command above.",
      action: "Go to your servers",
    },
    notYet: {
      title: "Not possible yet",
      body: "Running AI models yourself on a computer with a GPU, and using a machine someone else shares with you.",
    },
    learn: "What a machine is, in plain words",
  },
  nextStep: "See it",

  /** Cleaning up a machine (redesign PRD 7.4). */
  cleanup: {
    title: "Clean up",
    why: "Looking removes nothing. Backups, uncommitted or unpushed work, and anything a session uses always stay.",
    look: "See what can go",
    again: "Look again",
    looking: "Looking… this can take a few minutes",
    cleaning: "Cleaning up…",
    confirm: (n: number) => `Remove ${n === 1 ? "this" : `these ${n}`}`,
    would: (n: number, size: string) =>
      `${n} ${n === 1 ? "thing" : "things"} can go, about ${size}. Open a line to see each one.`,
    nothing: "Nothing can go. What was found is in use, recent, or work that is only here.",
    stays: "What stays, and why",
    noAnswer: "The machine did not answer. It is off, busy, or runs an older Loki.",
    waitMs: 10 * 60_000,
  },

  loki: {
    title: "Loki Cloud",
    // A client's requests are built by the studio on Loki's computers.
    client: "The Loki studio builds what you ask for here. Nothing to set up.",
    shared: "Shared. Every session runs in its own sealed space.",
  },

  /** Every computer by its own id (R914), under the one card. */
  known: {
    on: "On now",
    off: (when: string) => `Last heard from ${when}`,
    unnamed: "A computer that sent no name",
    legacy: "An older Loki Desktop that cannot be told apart. Update it and it gets its own line.",
    size: (cpus: number | null, memMb: number | null) =>
      [cpus ? `${cpus} cores` : null, memMb ? `${Math.round(memMb / 1024)} GB memory` : null]
        .filter(Boolean)
        .join(" · "),
    now: (memFreeMb: number | null, diskFreeMb: number | null) =>
      [
        memFreeMb !== null ? `${Math.round(memFreeMb / 1024)} GB memory free` : null,
        diskFreeMb !== null ? `${Math.round(diskFreeMb / 1024)} GB disk free` : null,
      ]
        .filter(Boolean)
        .join(" · "),
  },
  computer: {
    title: "Your own computer",
    optional: "Optional",
    why: "Let Loki work with the files and apps on your laptop or desktop. It works only while the computer is on.",
    action: "Get Loki Desktop",
    // What the browser can honestly say about this computer, before Loki
    // Desktop can say more (G, 8 Dec 2026). Never more than it knows.
    fromBrowser: "This computer, as your browser describes it",
    steps: [
      "Download Loki Desktop and open it.",
      "Sign in with this Loki account.",
      "Your computer appears here within a minute.",
    ],
  },

  servers: {
    title: "Your servers",
    optional: "Optional",
    why: "If you rent servers from Hetzner, a company that rents computers in Germany and Finland, Loki can show them here: where they are, how big, whether they are on, and what they cost.",
    noAccount: "No Hetzner account? You don't need one: Loki Cloud does the work.",
    connect: "Connect Hetzner",
    steps: [
      "Open Hetzner's console and pick the project your servers are in.",
      "Go to Security, then API tokens, and press Generate API token.",
      "Name it “Loki”, choose Read, press Generate, and copy the key.",
    ],
    consoleUrl: "https://console.hetzner.cloud/projects",
    consoleLabel: "Open Hetzner's console",
    keyLabel: "Paste the key here",
    keyHint: "Read-only: Loki can look at your servers, never change, start or delete them.",
    save: "Connect",
    saving: "Checking the key…",
    forget: "Disconnect Hetzner",
    oneProject:
      "A key sees one Hetzner project. Servers in another project need that project's key.",
    none: "Connected. This Hetzner project has no servers yet.",
    errors: {
      rejected:
        "Hetzner did not accept that key. Copy it again from the console and paste it whole.",
      unreachable: "Hetzner did not answer. Try again in a minute.",
      rateLimited: "Too many tries. Wait a few minutes and try again.",
    },
    status: {
      running: "On",
      off: "Off",
      busy: "Changing",
    },
    connectedToLoki: "Loki works here",
    notConnected: "Not used by Loki",
  },

  tools: {
    title: "AI tools on this machine",
    short: "AI tools",
    // Where it comes from, and what "Off" means (G, 8 Dec 2026: "where does
    // that information even come from, and what off/turn on means").
    why: "What this machine found when it last checked its AI tools. Off means Loki won't start that tool here.",
    offWhy: "You turned it off. Loki will not start it until you turn it on.",
    notSetUpWhy: "It is not installed on this machine yet.",
    signedOutWhy: "It is installed and nobody is signed in on this machine.",
    openTerminal: "Open terminal",
    signingIn: "Starting…",
    signInCode: "Your code:",
    signInOpen: (tool: string) => `Open ${tool}'s sign-in page`,
    signInWait: "Approve it there. This row turns Ready by itself within a minute or two.",
    signInFailed: "The sign-in did not start. Try again, or use the machine's terminal.",
    signInNoAnswer:
      "The machine did not answer. It may be off, or its Loki Desktop may need updating.",
    /** Compute → Inference, above the machines. */
    intro:
      "An AI tool is a program that writes code when Loki asks it to: Claude, Codex and the others. Each one is signed in on a machine, with your own subscription or key. This is what each machine has, and what you can do about it.",
    learn: "What these are, in plain words",
    cloudOwner:
      "Loki Cloud is the server{place} that Loki itself runs on. On your account it is signed in with your subscriptions. No other account sees its sessions, files or sign-ins.",
    cloudGuest:
      "Loki Cloud is a server Loki runs for you. Its sessions, files and sign-ins are yours alone.",
    turnOn: "Turn on",
    turnOff: "Turn off",
    /** Under the list: what "paid by" means here. */
    paidBy:
      "Paid by is how the tool is signed in on this machine: a subscription or a key of your own. Plan names and renewal dates are not read yet.",
    modelsLink: "Models and prices",
    checkNow: "Check AI tools now",
    checking: "Checking…",
    checkNoAnswer: "This machine did not answer. Try again, or open its terminal.",
    /** How long the page waits for the machine to finish a forced check. */
    checkWaitMs: 150_000,
    readAt: (time: string) => `Read from this machine's report of ${time}.`,
  },

  queue: {
    title: "Taking turns here",
    why: "Heavy checks run one at a time on this computer, so a wait means a line, not a fault. This is the line now.",
    running: "Running now",
    waiting: "Waiting",
    idle: "Nothing is running or waiting.",
  },

  facts: {
    size: "Size",
    disk: "Disk",
    memory: "Memory",
    swap: "Swap",
    software: "Software",
    /** The owner's rule for tools a job needs and the machine lacks. None can be set yet. */
    installs: "Loki installs nothing on this machine",
    softwareMissing: "Not reported yet: update Loki Desktop to see it",
    /** Every AI tool session on the machine, Loki's or not. */
    allSessions: "All AI tool sessions",
    sessions: "Sessions",
    care: "Needs care",
    readingMissing: "Not reported",
    diskMissingWhy: "This computer does not report its disk: its Loki Desktop is an older version.",
    updateDesktop: "Get the current one",
    openSession: "Open",
    aiToolMissing: "AI tool not reported",
    busy: "Busy",
    containers: "Session containers",
    connected: "Connected",
    lastSeen: "Last seen",
    working: "Working on",
    now: "now",
    nothing: "Nothing",
    notReported: "Not reported yet: update Loki Desktop to see it",
  },
} as const;

/** Hetzner's data centres, as a person names them. */
export const HETZNER_PLACES: Record<string, string> = {
  fsn1: "Falkenstein, Germany",
  nbg1: "Nuremberg, Germany",
  hel1: "Helsinki, Finland",
  ash: "Ashburn, USA",
  hil: "Hillsboro, USA",
  sin: "Singapore",
};

/** How often one account may try a Hetzner key, per hour. */
export const HETZNER_KEY_TRIES_PER_HOUR = 10;
/** How long a server list stands before Loki asks Hetzner again. */
export const HETZNER_LIST_TTL_MS = 60_000;

/** The AI tools a person may switch on or off for their own account: every
 *  session tool the provider inventory knows. */
export const SWITCHABLE_AI_TOOLS = PROVIDERS.filter((p) => p.session).map((p) => p.id) as [
  string,
  ...string[],
];
export type SwitchableAiTool = (typeof SWITCHABLE_AI_TOOLS)[number];

/** Off until this account turns them on. The others stay on until turned off. */
export const AI_TOOLS_OFF_UNTIL_CHOSEN = PROVIDERS.filter((p) => p.accountSwitch).map((p) => p.id);

export function cloudOwnerCopy(place: string | null | undefined): string {
  const where = place?.trim() ? ` in ${place.trim()}` : "";
  return MACHINES_COPY.tools.cloudOwner.replace("{place}", where);
}

// The request body's shape lives beside its route (lib/machines/ai-tool-body):
// this file is read by the browser, and a validation library imported here
// rode along into every page that shows a machine.
