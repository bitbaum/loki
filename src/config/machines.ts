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
import type { UpdateAnswer } from "@/lib/machines/app-update";

const sessionsWork = (n: number) => (n === 1 ? "1 session is" : `${n} sessions are`);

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
    button: "Add a computer",
    title: "Add a computer",
    /** The one download, and what to press after it. */
    get: {
      button: (system: string) => `Download for ${system}`,
      connect: "Open Loki Desktop, press Continue in your browser, and say yes. That's all.",
      other: "Another system",
      terminal: "If nothing opens: install it with one line in a terminal",
      onPhone: (at: string) =>
        `On the computer you want to add, open ${at}. It has one button for that computer.`,
    },
    another: "For a second computer, do the same on that one.",
    waiting: "Waiting for a new computer…",
    code: {
      label: "Does it show a code? Type it here",
      next: "Next",
      looking: "Looking…",
      confirm: (name: string) => `Add ${name}?`,
      warning:
        "Say yes only if this is your machine and you see the code on it. It can then use Loki as you.",
      shows: (code: string) => `The code: ${code}`,
      yes: "Yes, add it",
      no: "No",
      adding: "Adding…",
      added: (name: string) => `${name} is being added. It shows up within a minute.`,
      failed: "That did not go through. Try again.",
    },
    /** The page Loki Desktop opens in the browser. */
    here: {
      title: "Is this computer yours?",
      body: (name: string) =>
        `Loki Desktop on ${name} asks to be added. Your agents can then work in its folders.`,
      account: (who: string) => `You are signed in as ${who}.`,
      yes: "Yes, it's mine",
      adding: "Adding…",
      no: "No",
      warning:
        "Say yes only if you just opened Loki Desktop on this computer. It will open by itself when the computer starts; its menu switches that off.",
      failed: "That did not go through. Try again.",
      see: "See my computers",
      done: {
        title: "Your new computer is ready",
        body: "Loki Desktop is signed in. You can close this page.",
      },
      refused: { title: "Nothing was added", body: "You can close this page." },
      broken: {
        title: "Start in Loki Desktop",
        body: "Open Loki Desktop on the computer you want to add and press Continue in your browser.",
      },
    },
    /** The sign-in page inside Loki Desktop. */
    window: {
      body: "Your browser opens and asks one question. Say yes, and this computer is ready.",
      button: "Continue in your browser",
      waiting: "Your browser is open. Say yes there, and Loki opens here by itself.",
      again: "Open the browser again",
      forms: "Sign in here instead",
      failed: "The browser did not open. Try again, or sign in here instead.",
    },
    found: "It is here.",
    more: "Other ways to get more",
    computer: {
      title: "Connect a computer you own",
      why: "Loki works with the files and apps on it, while it is on.",
      goodFor:
        "Good for everyday work: writing code, checking it, building it. Costs nothing. Stops when the computer sleeps.",
    },
    ownServer: {
      title: "Connect with a code",
      why: "For a Linux server without a screen, from any company, and for Tlonix.",
      goodFor:
        "It needs Node 20 or newer. Loki sends it only the projects you set to run on it, and it stays on when your computer is off.",
      steps: [
        "On the server, run this command. On Tlonix, run tlonix-loki sign-in.",
        "It shows a code.",
        "Type the code here and say yes.",
      ],
    },
    server: {
      why: "Paste a read-only Hetzner key. Loki lists your servers, their size and monthly price. It never starts, stops or changes them.",
      readOnly: "Read-only key",
    },
    notYet: {
      title: "Not possible yet",
      body: "Running AI models yourself on a computer with a GPU, and using a machine someone else shares with you.",
    },
    learn: "What a machine is, in plain words",
  },
  nextStep: "See it",

  /** One machine's own page. */
  profile: {
    groups: { what: "What it is", inside: "Inside", system: "System" },
    improve: {
      title: "How to make it better",
      best: "The best way",
      other: "The most it can hold",
      state: { good: "Good", bad: "Needs attention", watching: "Not known yet" },
      evig: "Ask Evig for a price",
      evigNote:
        "Evig fits parts in Switzerland, sets up Linux and sells upgraded used computers. You see the request first, and nothing is sent until you send it there.",
      now: "What uses its memory now",
      most: "The most each has used in two weeks",
    },
    facts: {
      model: "Model",
      kind: "Kind",
      host: "Its own name",
      processor: "Processor",
      memory: "Memory",
      memorySlots: "Memory slots",
      graphics: "Graphics",
      disk: "Disk",
      screen: "Screen",
      battery: "Battery",
      system: "System",
      kernel: "Kernel",
    },
    cores: (cores: number, threads: number) => `${cores} cores, ${threads} threads`,
    coresOnly: (cores: number) => (cores === 1 ? "1 core" : `${cores} cores`),
    threads: (threads: number) => (threads === 1 ? "1 thread" : `${threads} threads`),
    health: (percent: number) => `Holds ${percent}% of what it held when new`,
    batteryNow: {
      charging: (percent: number) => `${percent}%, charging`,
      full: (percent: number) => `${percent}%, plugged in`,
      "in-use": (percent: number) => `${percent}%, not plugged in`,
    },
    platforms: { linux: "Linux", darwin: "macOS", win32: "Windows" } as Record<string, string>,
    missing: "Update Loki Desktop on this computer to see its model, processor and system here.",
    now: "Right now",
    offNow: "It is off. This is what it last said.",
    /**
     * What can be done with it from another device, one row per part
     * (lib/machines/reach). Being on is never said as being ready.
     */
    reach: {
      title: "From your other devices",
      parts: { terminal: "Terminal", screen: "Its screen", control: "Its keyboard and mouse" },
      states: { ready: "Ready", todo: "Not ready", no: "Not possible", unknown: "Not reported" },
      asksFirst: "It asks at that computer first.",
      shows: "It shows without asking while that computer is unlocked.",
      works: "They work without asking while that computer is unlocked.",
      desktopAsks: "Loki does not ask there, but the desktop of that computer asks once more.",
      needsScreen: "They need its screen first.",
      needsConnection: "Waiting for that connection too.",
      noSystem: "Keyboard and mouse work on Linux computers for now. Watching works.",
      noYet: "Keyboard and mouse are not supported on this computer yet. Watching works.",
      noDesktopInput: (name: string) =>
        `The desktop on ${name} does not let apps use its keyboard and mouse. Watching works.`,
      noXdotool: (name: string) =>
        `Install xdotool on ${name}, and keyboard and mouse work. Watching works without it.`,
      notReported: "That computer has not said yet whether they work.",
    },
    tools: "AI tools",
    runs: "What runs on it",
    nothingRuns: "Nothing runs on it now.",
    outsideWhy: "Sessions somebody started without Loki. They cannot be opened from here.",
    sharing: "Shared with",
    seen: "Loki and this machine",
    firstSeen: "First seen",
    lastSeen: "Last seen",
    desktop: "Loki Desktop",
    latest: "the newest",
    behind: (latest: string) => `${latest} is out`,
    update: "Get the update",
    advanced: "Limits and upkeep",
    scheduled: "Scheduled jobs",
    name: "Name",
    nameHint:
      "Used wherever Loki names this machine. Leave it empty and Loki names it by its model.",
    rename: "Rename",
    note: "Note",
    addNote: "Add a note",
    noteHint: "For example where it stands, or what you keep it for.",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    failed: "That was not saved. Try again.",
    nameTaken: (name: string) => `Another of your machines is already called ${name}.`,
    nameNotUsable: "That name cannot be used. Try letters and numbers.",
    newTitle: (name: string) => `${name} is new here`,
    newWhy: "What do you call it? The name is used everywhere in Loki.",
    keep: (name: string) => `Keep ${name}`,
    remove: "Remove this machine",
    removeAsk: (name: string) => `Remove ${name} from this account?`,
    removeWhy:
      "Loki forgets its name, its note and what it knew about it, and stops sharing it. Projects set to work there go back to any computer. Nothing on the machine itself is deleted. While Loki Desktop is signed in there, it comes back.",
    removeYes: "Yes, remove it",
    removing: "Removing…",
    removeFailed: "It was not removed. Try again.",
    cloudStays: "Loki Cloud cannot be removed.",
    gone: "This machine is not on your account",
    goneWhy: "It was removed, or the link is of another account.",
    back: "All machines",
  },

  /** Cleaning up a machine (redesign PRD 7.4). */
  /** Asked on Compute until it is answered: Loki cannot see what nobody connected. */
  everything: {
    title: "Is that everything?",
    why: "Loki knows only what you connect. The more it knows, the more work it can place.",
    computers: { title: "Computers", none: "None yet" },
    servers: { title: "Servers", none: "None yet. Rented ones can list themselves." },
    ai: { title: "AI subscriptions", none: "None signed in yet" },
    add: "Add",
    done: "That's everything",
  },
  /** Loki Desktop on one computer, updated from anywhere. */
  appUpdate: {
    title: (latest: string) => `Loki Desktop ${latest} is out`,
    why: "Update it from here. It closes for a moment and opens again by itself.",
    once: "This version cannot update from here yet. Install the new one on that computer once; after that, this is one press.",
    off: "It is off. Update it when it is back.",
    button: "Update",
    updating: "Updating…",
    asking: "The computer is getting the new version. This can take a few minutes.",
    anyway: "Update anyway",
    download: "Get the update",
    said: (a: UpdateAnswer, name: string): string => {
      switch (a.state) {
        case "current":
          return `${name} has the newest version. It shows here within a minute.`;
        case "installing":
          return `${a.version} is being installed. ${name} is back within a few minutes.`;
        case "password":
          return `${name} asks for its own password now, as for any program. Type it there and it finishes.`;
        case "busy":
          return `${sessionsWork(a.working)} working there. Updating closes them and opens them again.`;
        case "by-hand":
          return a.why === "mac"
            ? "A Mac needs the new version installed by hand for now."
            : "This computer gets Loki Desktop from its own system, which updates it.";
      }
    },
    noAnswer: "The computer did not answer. Is it on and connected?",
    waitMs: 10 * 60_000,
  },
  cleanup: {
    title: "Free up space",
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
    largest: "What takes the most room",
    largestWhy: "Your own folders. Loki never removes these.",
    noAnswer: "The machine did not answer. It is off, busy, or runs an older Loki.",
    waitMs: 10 * 60_000,
  },
  /** The same panel, for programs left running (R958). */
  programs: {
    title: "Programs left running",
    why: "Looking closes nothing. A browser with a window, and one that something uses, always stay.",
    look: "See which ones",
    looking: "Looking…",
    cleaning: "Closing…",
    confirm: (n: number) => `Close ${n === 1 ? "it" : `these ${n}`}`,
    would: (n: number) =>
      `${n} can be closed. Open the line to see ${n === 1 ? "it" : "each one"}.`,
    nothing: "Nothing to close. What was found is in use, or was in the last hour.",
    closed: (r: { removed: number; left: number }) =>
      `${r.removed === 0 ? "Nothing was closed." : `${r.removed} closed.`}${r.left > 0 ? ` ${r.left} left: in use again, or stuck.` : ""}`,
  },

  loki: {
    title: "Loki Cloud",
    // A client's requests are built by the studio on Loki's computers.
    client: "The Loki studio builds what you ask for here. Nothing to set up.",
    shared: "Shared. Every session runs in its own sealed space.",
  },

  /** The projects whose work goes to one computer (R12, R915). */
  projectsHere: {
    title: "Projects that work here",
    none: "None is set to work on this computer.",
    add: "Put a project here",
    takeOff: "Take off",
    whyServer: "New work of these projects starts on this server.",
    whyComputer:
      "New work of these projects starts on this computer. The project’s folder has to be on it already.",
    failed: "That was not saved. Try again.",
  },

  /** Sharing one of your own computers (R12.5, R80). */
  sharing: {
    ownDevices:
      "Your own phone, tablet and other computers need no invitation. Sign in to Loki there with this same account.",
    people: "People",
    invite: "Invite someone",
    noId: "Update Loki Desktop on this computer to share it.",
    nobody: "Shared with nobody.",
    email: "Their email (optional)",
    emailWhy: "Without one, the link works once, for the first person who opens it and signs in.",
    make: "Make an invite link",
    making: "Making the link…",
    ready: "Send this link to them. It works once.",
    failed: "That did not work. Try again.",
    unread: "Who you share with could not be read.",
    waiting: "Not accepted yet",
    active: "Can run work here",
    activeUntil: (when: string) => `Can run work here until ${when}`,
    howLabel: "How they may use it",
    modes: {
      ask: { label: "Ask me", means: "You are asked before each job." },
      idle: { label: "When idle", means: "Jobs start only while you are not using the computer." },
      trusted: { label: "Trusted", means: "Their jobs start without asking, one at a time." },
    },
    stop: "Stop sharing",
    withYou: "Shared with you",
    leave: "Leave",
    leaveWhy: "After that you no longer see it here. Its owner can invite you again.",
    from: (owner: string, online: boolean) => `From ${owner} · ${online ? "On" : "Off"}`,
    guestGets: [
      "You can run commands on it, sealed off from everything of its owner. They decide whether each one waits for a yes.",
      "You see its name and whether it is on, never its files, its projects or its sessions.",
      "Its owner sees your name, your commands and their output. Either of you can end it at any time.",
    ],
    until: (when: string) => `It is shared with you until ${when}.`,
    linkNotValid: "This invitation link is not valid.",
    notAccepted: "The invitation could not be accepted.",
  },

  /** Every computer by its own id (R914), under the one card. */
  known: {
    server: "Your server",
    offNow: "It is off, so nothing can be checked now. This is what it last said.",
    sessionsUnread: "Its open sessions are not listed here yet.",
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
    connect: "Connect this computer",
    connectWhy: "Your browser asks whether this computer is yours. Say yes, and it is ready.",
    connecting: "Your browser is open. Say yes there.",
    // What the browser can honestly say about this computer, before Loki
    // Desktop can say more (G, 8 Dec 2026). Never more than it knows.
    fromBrowser: "This computer, as your browser describes it",
    steps: [
      "Download Loki Desktop and open it.",
      "Sign in with this Loki account.",
      "Your computer appears here within a minute.",
    ],
  },

  /** A rented server's page, and one typed in by hand. */
  ownServer: {
    add: "Add a server somewhere else",
    addWhy: "For a server at any other company. You write down what it is, so it stands here too.",
    addTitle: "A server somewhere else",
    edit: "Edit",
    save: "Save",
    saveNew: "Add server",
    name: "Name",
    nameHint: "Leave it empty and it keeps the name it has at Hetzner.",
    company: "Company",
    place: "Place",
    cores: "Cores",
    memory: "Memory (GB)",
    disk: "Disk (GB)",
    graphics: "Graphics card",
    price: "Price a month",
    currency: "Currency",
    optional: "Only the name is needed.",
    rented: "Rented server",
    from: (company: string) => `Rented server · ${company}`,
    unseen: "Loki cannot see if it is on",
    states: { running: "On", off: "Off", busy: "Changing" },
    does: "What Loki does here",
    watch: "Watch only",
    watchWhy:
      "Loki reads its size, place, price and whether it is on from Hetzner. It never starts, stops or changes it, and none of your work runs here.",
    typed: "Written down by you",
    typedWhy:
      "What stands here is what you wrote. Loki is not connected to this server and none of your work runs on it.",
    works: "Loki works here",
    worksWhy: "Your sessions run on this server.",
    connectWhy: "Loki can work on a Linux server that is always on.",
    connect: "Let Loki work here",
    facts: "What it is",
    rent: "What you rent",
    remove: "Remove this server",
    removeAsk: (name: string) => `Remove ${name} from Loki?`,
    removeWhy:
      "Loki forgets what you wrote about it. The server itself is not touched: it keeps running, and you keep paying for it until you end it with the company.",
    notYours: "That server is not on this account.",
    tooMany: (max: number) => `That is more than ${max} servers. Remove one first.`,
  },

  servers: {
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
    connected: "Hetzner is connected",
    newKey: "Paste a new key",
    forget: "Disconnect Hetzner",
    forgetting: "Disconnecting…",
    forgetFailed: "Hetzner is still connected: Loki could not remove the key. Try again.",
    oneProject:
      "A key sees one Hetzner project. Servers in another project need that project's key.",
    none: "Connected. This Hetzner project has no servers yet.",
    errors: {
      rejected:
        "Hetzner did not accept that key. Copy it again from the console and paste it whole.",
      unreachable: "Hetzner did not answer. Try again in a minute.",
      rateLimited: "Too many tries. Wait a few minutes and try again.",
    },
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
