/**
 * Where each number Loki shows comes from and what it means (redesign PRD
 * R138.5). A figure on a page has a `WhereFrom` with one of these; its time
 * is the reading's own, passed by the page. A number that has no entry here
 * has no source to show and does not belong on the page.
 */
export type NumberSource = {
  /** What it is, as the heading of the explanation. */
  label: string;
  /** What it says, for someone who does not know the word. */
  means: string;
  /** Who measured or wrote it, and how. */
  from: string;
  /** How old it can be, when it is not read at the moment of the page. */
  age?: string;
  /** Where to see the source itself. */
  link?: { href: string; label: string };
};

const EVERY_REPORT = "The machine measures it with each report, at least every five minutes.";

const sources = {
  "machine-disk": {
    label: "Disk",
    means: "How much room is left on the disk that holds your projects.",
    from: "The machine asks its own operating system about the disk your home folder is on.",
    age: EVERY_REPORT,
  },
  "machine-memory": {
    label: "Memory",
    means:
      "How much memory a new program could use without the machine slowing down. Swap is disk used in place of memory; much of it in use means the machine is short.",
    from: "On Linux it is the system's own figure for available memory (/proc/meminfo); elsewhere the free memory the system reports.",
    age: EVERY_REPORT,
  },
  "machine-busy": {
    label: "Busy",
    means: "How much work is waiting for the processor, against the number of cores.",
    from: "The operating system's average over the last minute.",
    age: EVERY_REPORT,
  },
  "machine-size": {
    label: "Size",
    means: "The cores and memory this machine has in all.",
    from: "Read from the machine's operating system when its Loki runner reports.",
    age: EVERY_REPORT,
  },
  "machine-profile": {
    label: "What it is",
    means: "The model, the processor, the graphics and the system this machine is made of.",
    from: "Loki Desktop reads it from the operating system. It never reads a serial number, an address or your user name.",
    age: "Read each time Loki Desktop starts there, and kept while the machine is off.",
  },
  "machine-strain": {
    label: "Memory use and advice",
    means:
      "Which programs hold the memory, how often it ran short, and what would help. A program's part is what it holds alone; memory that several share is not in it, except on a Mac, which does not tell the two apart.",
    from: "Loki Desktop looks every five minutes and keeps two weeks on that computer. Only the names of programs are sent, never what they were started with or opened.",
    age: EVERY_REPORT,
  },
  "machine-seen": {
    label: "Connection and version",
    means:
      "Connected means Loki can reach the machine now. The version is the Loki program running there.",
    from: "The machine's open connection to Loki, and the last report it sent.",
  },
  "machine-limits": {
    label: "Builder limits",
    means:
      "How many sessions may work or be open at once, how much memory has to be free before one starts, and how much a single session may hold.",
    from: "The machine's own settings, or the limits you saved here. The machine reports the ones it really uses.",
    age: EVERY_REPORT,
  },
  "machine-freed": {
    label: "Last freed",
    means: "What the machine last did by itself to get memory back, and how much that gave.",
    from: "The machine's own record of the step and when it took it.",
  },
  "machine-heal-check": {
    label: "Self-check",
    means:
      "Whether a session that is stopped from outside comes back by itself, in the same folder and within a minute.",
    from: "After each update Loki starts a test session of its own on this machine, kills it, and times how long it is gone. No AI is asked anything.",
  },
  "machine-software": {
    label: "Software",
    means: "The programs a job may need, and whether they are there.",
    from: "The machine looks for each program and asks it for its version.",
  },
  "machine-sessions": {
    label: "Sessions",
    means:
      "Every AI session on this machine. A session Loki did not start is counted too, when its AI tool lists it.",
    from: "Loki's runner lists the sessions it holds; the others come from the AI tools' own lists.",
    age: EVERY_REPORT,
  },
  "machine-containers": {
    label: "Containers",
    means: "The closed-off boxes that sessions run in: how many run now and how many are stopped.",
    from: "Counted on the machine from its container program's own records.",
    age: EVERY_REPORT,
  },
  "machine-queue": {
    label: "Queue",
    means: "What runs on this machine now, and what waits for it, oldest first.",
    from: "The machine's own list of its work, sent with its report.",
  },
  "machine-cleanup": {
    label: "Cleaned up",
    means: "What the last cleaning removed and how much room that gave.",
    from: "The machine's record of the cleaning, with each folder measured before it was removed.",
  },
  "machine-tools": {
    label: "AI tools",
    means:
      "Whether each AI tool can start work here, its version, and how much of its limit is used.",
    from: "The machine runs each tool's own check. Limits are what the tool itself last said about them, and versions come from the tool.",
    age: "Checked by the machine every few hours, and whenever you ask it to check. The builder limits say how often.",
  },
  computers: {
    label: "Your computers",
    means: "The computers signed in to this account, each with what it last said about itself.",
    from: "Every computer that runs Loki Desktop reports its own name, size, free memory and disk.",
    age: EVERY_REPORT,
  },
  servers: {
    label: "Servers",
    means:
      "Loki Cloud, the servers in the hosting account you connected, and those you wrote down yourself.",
    from: "Hetzner's are read with the key you gave. The others say what you wrote.",
    link: { href: "https://console.hetzner.cloud", label: "Hetzner's console" },
  },
  "whitepaper-figures": {
    label: "Prices and limits in this paper",
    means: "What a plan costs a month and how much of Loki it includes.",
    from: "Written in the paper on the date shown above it, from Loki's own plan list. The pricing page always shows that list as it is now.",
    age: "As old as the paper.",
    link: { href: "/pricing", label: "Pricing" },
  },
  capacity: {
    label: "AI capacity",
    means:
      "Which AI tools could start work now, which have used up their limit and when they are back, and where the next job would go.",
    from: "Worked out from each machine's last check of its AI tools and the limits they reported.",
    link: { href: "/compute/ai", label: "Every AI tool and its check" },
  },
  "going-on": {
    label: "What is going on",
    means:
      "AI tools that are short, work that waits, and AI tools running that Loki did not start.",
    from: "Loki's own list of work, and each machine's last report of what runs on it.",
    age: EVERY_REPORT,
    link: { href: "/terminal", label: "The sessions" },
  },
  ci: {
    label: "CI",
    means:
      "The automatic checks that run on each change before it goes live, how long they have taken, and which ones failed.",
    from: "Read from GitHub with your own sign-in.",
    link: { href: "https://github.com", label: "GitHub" },
  },
  "product-swap": {
    label: "Swap by product",
    means:
      "How much of each live product's memory the server has moved to disk. A product that holds much of it answers more slowly.",
    from: "The server reads it from the operating system's record of each product's whole service, or of its main process where the service is not counted. Growth of more than 200 MB in six hours is marked.",
    age: EVERY_REPORT,
  },
  "product-limits": {
    label: "The most each may use",
    means: "The memory and processor share a product cannot go beyond.",
    from: "Loki's release settings, which each release writes onto the server. These are the values set, not a measurement.",
  },
  placement: {
    label: "Where a job goes",
    means: "The machine each kind of job would run on now, and why not another one.",
    from: "Worked out from what each machine last reported: its free memory and disk, its programs and its sessions.",
  },
  gpus: {
    label: "GPUs",
    means: "Graphics processors on your machines, which can run AI models.",
    from: "Each machine asks its graphics driver.",
    age: EVERY_REPORT,
  },
  "compute-prices": {
    label: "Rent prices",
    means:
      "What a server or GPU costs to rent from the company that rents it, in that company's own currency.",
    from: "The price list Loki keeps from Hetzner's and Lambda's public pages. Euros and dollars are not converted.",
    age: "Read when the list was last refreshed. A price older than seven days is labelled with its date.",
  },
  "compute-perks": {
    label: "Perks",
    means: "Limit resets, offers and promo credits this account holds.",
    from: "What you added by hand, or mail after you opted in. One account never sees another's.",
  },
  speed: {
    label: "Shipping time",
    means:
      "How long the checks of the last seven days ran in all, and how much of that ended with nothing: cancelled, failed, or for a change that was closed.",
    from: "Added up from every run and change GitHub lists for this project.",
    link: { href: "https://github.com", label: "GitHub" },
  },
  "speed-finding": {
    label: "What it cost",
    means:
      "The time each cause took in the last seven days: run time for checks, waiting time for sessions. Nothing is counted under two causes.",
    from: "The same GitHub runs, grouped by why they gave no result, and Loki's own record of each session it started.",
  },
  money: {
    label: "What you pay",
    means:
      "Your active subscriptions as a cost per month. A yearly one counts as a twelfth. Currencies are not added together.",
    from: "Added up from the subscriptions you entered here. Loki does not read your bank.",
    age: "As of now. One without a receipt behind it says so.",
  },
  "prd-counts": {
    label: "Built and left",
    means:
      "How many items of the plan have each status. The colours in the ring are the same count.",
    from: "Counted from the plan file and the evidence for each item: merged work, tests, sessions and what is live. Open an item to see its own.",
  },
  "needs-you": {
    label: "Needs you",
    means: "How many decisions are waiting for you. Each line in the Inbox is one.",
    from: "Counted from the Inbox list: approvals, reports, failed runs, suggested fixes and the other groups that page already shows.",
    link: { href: "/inbox", label: "The Inbox" },
  },
  "public-figures": {
    label: "These figures",
    means:
      "All projects on Loki, the AI sessions that moved in the last 30 minutes, and the tasks started in the last seven days.",
    from: "Counted in Loki's own database when this page is made. They name nobody.",
  },
} satisfies Record<string, NumberSource>;

export type NumberSourceId = keyof typeof sources;
export const NUMBER_SOURCES: Readonly<Record<NumberSourceId, NumberSource>> = sources;
