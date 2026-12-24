import {
  isOpenJob,
  type GuestJobReason,
  type GuestJobState,
  type SealReason,
  type SealReport,
} from "@/lib/guest-work/contract";

/** The words of guest work (R920, R921), for both sides. */

const STATES: Record<GuestJobState, string> = {
  waiting: "Waits for the owner's yes",
  queued: "Waits its turn",
  running: "Running",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
  refused: "The owner said no",
};

const REASONS: Record<GuestJobReason, string | null> = {
  exit: null,
  time: "It took longer than 30 minutes.",
  memory: "It needed more memory than a guest gets.",
  output: "It wrote more output than Loki keeps.",
  repository:
    "The repository could not be read. Check that it is public and that the branch exists.",
  "repository-size": "The repository is larger than a guest may bring.",
  seal: "The computer could not seal the job off, so it did not start.",
  lost: "The computer stopped answering. The job is not started again by itself.",
  "share-ended": "The computer is no longer shared.",
  owner: "The owner stopped it.",
  guest: "The guest stopped it.",
  closed: "Loki Desktop was closed.",
};

type JobWords = {
  state: GuestJobState;
  reason: string | null;
  exitCode: number | null;
  stopping?: boolean;
};

/** One job's state in a few words. */
export function jobStateWords(job: JobWords): string {
  if (job.stopping && isOpenJob(job.state)) return "Stopping";
  if (job.state === "failed" && job.reason === "exit" && job.exitCode !== null)
    return `Failed with exit code ${job.exitCode}`;
  return STATES[job.state];
}

export const jobReasonWords = (reason: string | null): string | null =>
  reason ? (REASONS[reason as GuestJobReason] ?? null) : null;

const SEAL: Record<SealReason, string> = {
  "no-tool":
    "Guest work needs Podman or Docker, which keep a job apart from your files. Install Podman from your system's software store, then check again.",
  "tool-off":
    "Podman or Docker is installed but does not answer. Start it, or let your account use it, then check again.",
  download: "The sealed room could not be downloaded. Check the connection, then check again.",
  disk: "Guest work needs 5 GB of free disk space. Free some, then check again.",
  memory: "Guest work needs a computer with at least 4 GB of memory.",
  check: "A test of the seal did not pass, so no guest work starts here.",
  system: "Guest work runs on Linux computers for now.",
};

export const GUEST_WORK_COPY = {
  owner: {
    title: "Guest work",
    on: "Let guests run work here",
    onNote: "Turning it on downloads a sealed room of about 1.2 GB and tests it.",
    checkAgain: "Check again",
    waiting: "Waiting for your yes",
    running: "Running now",
    history: "Earlier",
    nothing: "No guest has run anything here yet.",
    yes: "Allow",
    no: "Refuse",
    stop: "Stop",
    output: "Output",
    truth:
      "A guest's job cannot reach your files, your home network or your other programs. It has its own small share of memory and processor, stops after 30 minutes, and leaves nothing behind. You can read every command and its output here.",
    truthPackages:
      "Its only way to the internet is a door to the public package stores, such as npm and PyPI. They see your internet address.",
  },
  guest: {
    warn: "The owner of this computer can see your command, your code and all output. Never put a password or key in it.",
    command: "Command",
    commandHint: "npm ci && npm test",
    repo: "Public repository (optional)",
    repoHint: "https://github.com/name/project",
    ref: "Branch or commit (optional)",
    run: "Run",
    sending: "Sending…",
    jobs: "Your jobs",
    none: "Nothing run here yet.",
    notReady: "This computer does not take guest work right now. Its owner can turn it on.",
    room: "Your job gets an empty Linux room with Node.js, Python and Git, up to 6 GB of memory and 30 minutes. The files are deleted afterwards; the output stays here for 30 days.",
    noHistory: "A repository arrives without its Git history.",
    packages:
      "Packages can be installed from npm, PyPI, crates.io, Go, RubyGems and Maven. Nothing else on the internet can be reached.",
    noPackages:
      "Nothing on the internet can be reached from this computer, so packages cannot be installed.",
    noOutput: "No output yet.",
    stop: "Stop",
    back: "All jobs",
  },
  failed: "That did not work. Try again.",
};

/** What the owner reads about the seal of one computer. */
export function sealWords(on: boolean, seal: SealReport | null, online: boolean): string {
  if (!on) return "Off. Guests you invited cannot run anything.";
  if (!seal) {
    return online
      ? "Loki Desktop is getting the sealed room ready. This can take a few minutes."
      : "Loki tests the seal as soon as the computer is on.";
  }
  if (seal.ready) return `Ready. ${seal.passed ?? 0} ways out were tried and all are shut.`;
  return SEAL[seal.why ?? "check"];
}
