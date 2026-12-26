/**
 * An item's status on the PRD page, from evidence and from nothing else
 * (redesign PRD 9A).
 *
 *   Not started  nothing links to the item
 *   In progress  a session or an open pull request carries its ID
 *   Held         a gate or a stop point holds its session (the reason is shown)
 *   Built        a pull request carrying its ID is merged into the batch branch
 *   Verified     Built, its named tests pass on that merge commit, and its
 *                walk is saved
 *   Live         Verified, and that commit is in the production build
 *
 * A pull request counts for an item when it carries the item's ID, or when
 * the PRD file links it as the item's evidence (R911): the link only says
 * where to look, and the merge, its tests and the walk are read all the same.
 *
 * A session that says "done" changes none of this. The claim is carried
 * beside the status, marked as not counted.
 *
 * Pure: the caller gathers pull requests, sessions, walk folders, test results
 * and the live build, and this module only decides.
 */
import type { PrdItem } from "./parse";

export type PrdStatus = "not-started" | "in-progress" | "held" | "built" | "verified" | "live";

/** Furthest along first; the order the legend and the counts use. */
export const PRD_STATUSES: readonly PrdStatus[] = [
  "live",
  "verified",
  "built",
  "held",
  "in-progress",
  "not-started",
];

export type PrdPullRequest = {
  /** The pull request's number, or null for a pushed branch with no number known. */
  number: number | null;
  title: string;
  /** The branch the work is on. */
  branch: string;
  /** The branch it goes into. */
  base: string;
  state: "open" | "merged" | "closed";
  draft: boolean;
  /** The commit the merge made, when merged. */
  mergeCommit: string | null;
  mergedAt: string | null;
  url: string | null;
  /**
   * Item IDs read from the subjects of the commits an unmerged branch holds
   * (`[R7] …`). A branch whose name carries no ID still carries the items
   * its commits name.
   */
  carries?: string[];
};

export type PrdSession = {
  /** The item the session was started for. */
  itemId: string;
  /** The plan it was started for; absent when only the session's words say. */
  plan?: string;
  /** What the session is called, its run, and the builder it is on. */
  title?: string | null;
  runId?: string | null;
  channel?: "cloud" | "local" | null;
  /** The step it said it is on. */
  step?: string | null;
  /** The PRD's version when it was started, and when that was (ISO). */
  version?: string | null;
  startedAt?: string | null;
  tab: string;
  state: "working" | "idle" | "held" | "ended";
  /** Why it is held, in words a person reads. Required for `held` to show. */
  heldReason: string | null;
  aiTool: string | null;
  model: string | null;
  /** The machine's own name. */
  machine: string | null;
  lastProgressAt: string | null;
  /** The machine it runs on is not connected to Loki now. */
  disconnected?: boolean;
  /** The session's own word that the item is finished. Shown, never counted. */
  claimedDone: boolean;
};

export type PrdWalk = {
  /** File names in the item's walk folder. */
  files: string[];
  /** Addresses of the pictures of the built page, by width (R954). */
  pictures?: BuiltPictures;
};

export type BuiltPictures = { phone: string[]; wide: string[] };

export type PrdTestResult = {
  /** The commit the tests ran on. */
  commit: string;
  passed: boolean;
  /**
   * Where they ran: on the commit itself, or on its pull request with exactly
   * the same files. Absent when the source does not say.
   */
  on?: "commit" | "pull-request";
};

/** Why a merge commit has no test result. Never taken as a pass or a fail. */
export type PrdTestGap = "running" | "not-run" | "not-connected" | "not-read";

export type PrdEvidence = {
  pullRequests: PrdPullRequest[];
  sessions: PrdSession[];
  /** Walk folders by item ID. An item with no folder has no entry. */
  walks: Record<string, PrdWalk>;
  /** Results of an item's named tests, by item ID. */
  tests: Record<string, PrdTestResult[]>;
  /** For a merge commit without a result: why there is none. */
  testGaps?: Record<string, PrdTestGap>;
  /** Every pull request seen merged, also those that name no item (R119). */
  mergedPulls?: number[];
  /**
   * Is this commit in the production build? `null` when the live build could
   * not be read: unknown is never taken as yes.
   */
  isLive: (commit: string) => boolean | null;
  /** The branch a batch is built on before its release. */
  batchBranch: string;
  /**
   * The branch production is built from. A merge there counts as merged too:
   * an item released by itself never passes through the batch branch.
   */
  defaultBranch?: string | null;
};

export type PrdChip = {
  kind:
    | "pr-open"
    | "pr-merged"
    | "done-word"
    | "tests"
    | "walk"
    | "live"
    | "session"
    | "held"
    | "claimed";
  label: string;
  /** Met evidence is solid; missing evidence and claims are drawn dashed. */
  met: boolean;
  url?: string | null;
};

export type PrdItemStatus = {
  status: PrdStatus;
  /** The evidence that set the status, and what is still missing. */
  chips: PrdChip[];
  /** One sentence: why the item has this status. */
  reason: string;
  /** The session working on it now, if any. */
  session: PrdSession | null;
  pullRequest: PrdPullRequest | null;
  /** It was built, and the last look at the live site found it not working. */
  brokenLive?: true;
};

const ID_IN_BRACKETS = /\[((?:R-?\d+(?:\.\d+)?[a-z]?|S\d+[a-z]?))\]/g;
const ID_LEADING = /^((?:R-?\d+(?:\.\d+)?[a-z]?|S\d+[a-z]?))(?=$|[^A-Za-z0-9.]|\.(?!\d))/i;

/**
 * The item IDs a pull request carries: `[R12]` anywhere in its title, or a
 * branch segment that opens with the ID (`r12-machines`, `prd/R0.1a-cleanup`).
 * `R1` is never read out of `R12` or `R1.1`.
 */
export function itemIdsOf(
  pr: Pick<PrdPullRequest, "title" | "branch"> & { carries?: string[] },
): string[] {
  const ids = new Set<string>(pr.carries ?? []);
  for (const m of pr.title.matchAll(ID_IN_BRACKETS)) ids.add(m[1]);
  for (const segment of pr.branch.split("/")) {
    const m = ID_LEADING.exec(segment);
    if (m) ids.add(m[1][0].toUpperCase() + m[1].slice(1).toLowerCase());
  }
  return [...ids];
}

const openLabel = (pr: PrdPullRequest) =>
  pr.base && pr.base !== "main"
    ? `${pr.number === null ? "Open pull request" : `PR #${pr.number} open`} against ${pr.base}, not main`
    : pr.number === null
      ? `Branch ${pr.branch} pushed, not merged`
      : `PR #${pr.number} open`;

/** Every item ID written in brackets in a line of text. */
export function bracketIds(text: string): string[] {
  return [...text.matchAll(ID_IN_BRACKETS)].map((m) => m[1]);
}

const IMAGE = /\.(png|jpe?g|webp)$/i;

/**
 * Is the item's walk saved?
 *
 * An item with screens needs a picture at phone width and one at desktop
 * width. An item with no screens (its index row names no mockups) has nothing
 * to photograph: its proof is the record the row asks for (a gate reading, a
 * log), so a walk folder with a file in it counts.
 */
export function walkIsSaved(item: Pick<PrdItem, "mockups">, walk: PrdWalk | undefined): boolean {
  if (!walk || walk.files.length === 0) return false;
  if (item.mockups === null) return true;
  const images = walk.files.filter((f) => IMAGE.test(f));
  return images.some((f) => PHONE.test(f)) && images.some((f) => WIDE.test(f));
}

const PHONE = /(^|[^0-9])390([^0-9]|$)/;
const WIDE = /(^|[^0-9])(?:1280|1920)([^0-9]|$)/;
/** Beside a drawing a few pictures are looked at; twenty are not. */
const PICTURES = 3;

/** The pictures in a walk folder, by width, the light ones first. */
export function builtPictures(
  files: readonly string[],
  urlOf: (file: string) => string,
): BuiltPictures {
  const images = files
    .filter((f) => IMAGE.test(f))
    .sort((a, b) => Number(/dark/i.test(a)) - Number(/dark/i.test(b)) || a.localeCompare(b));
  const of = (width: RegExp) =>
    images
      .filter((f) => width.test(f))
      .slice(0, PICTURES)
      .map(urlOf);
  return { phone: of(PHONE), wide: of(WIDE) };
}

const TEST_GAP_LABEL: Record<PrdTestGap, string> = {
  running: "Tests still running",
  "not-run": "Tests not run on this commit",
  "not-connected": "Tests not read: GitHub is not connected",
  "not-read": "Test result not read just now",
};

const idsOf = (item: Pick<PrdItem, "id" | "alsoKnownAs">) =>
  new Set([item.id, ...item.alsoKnownAs]);

const carries = (item: Pick<PrdItem, "id" | "alsoKnownAs">, pr: PrdPullRequest) => {
  const ids = idsOf(item);
  return itemIdsOf(pr).some((id) => ids.has(id));
};

/** The pull requests that count for an item: they carry its ID, or the PRD links them. */
function pullsOf(item: PrdItem, pullRequests: readonly PrdPullRequest[]): PrdPullRequest[] {
  return pullRequests.filter(
    (pr) =>
      carries(item, pr) ||
      (pr.state === "merged" && pr.number !== null && (item.linked ?? []).includes(pr.number)),
  );
}

/** The merge an item's proof is read on: the newest one that counts for it. */
export function mergeOf(
  item: PrdItem,
  evidence: Pick<PrdEvidence, "pullRequests" | "batchBranch" | "defaultBranch">,
): PrdPullRequest | null {
  return (
    pullsOf(item, evidence.pullRequests).find(
      (pr) =>
        pr.state === "merged" &&
        pr.mergeCommit &&
        (pr.base === evidence.batchBranch || pr.base === evidence.defaultBranch),
    ) ?? null
  );
}

export function statusOf(item: PrdItem, evidence: PrdEvidence): PrdItemStatus {
  const ids = idsOf(item);
  const mine = pullsOf(item, evidence.pullRequests);
  const merged = mergeOf(item, evidence);
  const open = mine.find((pr) => pr.state === "open") ?? null;
  const sessions = evidence.sessions.filter((s) => ids.has(s.itemId));
  const active = sessions.find((s) => s.state === "working" || s.state === "idle") ?? null;
  const held = sessions.find((s) => s.state === "held" && s.heldReason) ?? null;
  const claimed = sessions.some((s) => s.claimedDone);

  const chips: PrdChip[] = [];
  const claimChip = () => {
    if (claimed)
      chips.push({
        kind: "claimed",
        label: "Claimed done by the session · not counted",
        met: false,
      });
  };

  if (merged && merged.mergeCommit) {
    const commit = merged.mergeCommit;
    chips.push({
      kind: "pr-merged",
      label:
        merged.number === null
          ? `Merged into ${merged.base}`
          : `PR #${merged.number} merged into ${merged.base}${
              carries(item, merged) ? "" : " · linked in the PRD"
            }`,
      met: true,
      url: merged.url,
    });
    // Whether production runs it is a fact of its own: shown as soon as it
    // is true, though the item is Live only once it is also verified.
    const live = evidence.isLive(commit);
    const results = (evidence.tests[item.id] ?? []).filter((t) => t.commit === commit);
    const testsPass = results.length > 0 && results.every((t) => t.passed);
    const testsFail = results.some((t) => !t.passed);
    chips.push({
      kind: "tests",
      label: testsPass
        ? results.some((t) => t.on === "pull-request")
          ? "Tests pass · run on the same files before the merge"
          : "Tests pass"
        : testsFail
          ? "Tests fail"
          : TEST_GAP_LABEL[evidence.testGaps?.[commit] ?? "not-run"],
      met: testsPass,
    });
    const walk = walkIsSaved(item, evidence.walks[item.id]);
    chips.push({ kind: "walk", label: walk ? "Walk saved" : "Walk missing", met: walk });

    if (!(testsPass && walk)) {
      if (live === true) chips.push({ kind: "live", label: "In the production build", met: true });
      claimChip();
      const missing = [
        testsPass ? null : "its tests passing on the merge commit",
        walk ? null : "its walk",
      ]
        .filter(Boolean)
        .join(" and ");
      return {
        status: "built",
        chips,
        reason: `Merged into ${merged.base}${
          live === true ? " and in the production build" : ""
        }. Proof missing: ${missing}.`,
        session: active,
        pullRequest: merged,
      };
    }
    if (live === true) {
      chips.push({ kind: "live", label: "In the production build", met: true });
      return {
        status: "live",
        chips,
        reason: "Merged, tested, walked, and in the production build.",
        session: active,
        pullRequest: merged,
      };
    }
    chips.push({
      kind: "live",
      label: live === null ? "Production build not read" : "Not in the production build yet",
      met: false,
    });
    return {
      status: "verified",
      chips,
      reason: "Merged, its tests pass on that commit and its walk is saved.",
      session: active,
      pullRequest: merged,
    };
  }

  // No merge names it, and its plan says it is finished: built, by that word.
  if (item.doneBy) {
    chips.push({ kind: "done-word", label: item.doneBy, met: true });
    chips.push({ kind: "tests", label: "No merged change names it", met: false });
    return {
      status: "built",
      chips,
      reason: `${item.doneBy}. Proof missing: the change it was built in.`,
      session: active,
      pullRequest: open,
    };
  }

  if (held && !active) {
    chips.push({ kind: "held", label: `Held: ${held.heldReason}`, met: true });
    if (open) chips.push({ kind: "pr-open", label: openLabel(open), met: true, url: open.url });
    claimChip();
    return {
      status: "held",
      chips,
      reason: `Held: ${held.heldReason}`,
      session: held,
      pullRequest: open,
    };
  }

  if (active || open) {
    if (active) {
      chips.push({
        kind: "session",
        label:
          active.state === "working" ? "A session is working on it" : "A session is open on it",
        met: true,
      });
    }
    if (open) chips.push({ kind: "pr-open", label: openLabel(open), met: true, url: open.url });
    claimChip();
    return {
      status: "in-progress",
      chips,
      reason: open
        ? open.number === null
          ? `The branch ${open.branch} carries this item and is not merged.`
          : `Pull request #${open.number} carries this item and is not merged.`
        : "A session carries this item.",
      session: active,
      pullRequest: open,
    };
  }

  // Nothing links to it, and its plan says where it stands: said, not proven.
  if (item.says) {
    const { state, note } = item.says;
    const heldFor = note || "the plan does not say why";
    const label = state === "held" ? `Held: ${heldFor}` : "The plan says it is started";
    chips.push({ kind: state === "held" ? "held" : "session", label, met: true });
    claimChip();
    return {
      status: state,
      chips,
      reason: state === "held" ? label : `${label}${note ? `: ${note}` : ""}`,
      session: null,
      pullRequest: null,
    };
  }

  claimChip();
  return {
    status: "not-started",
    chips,
    reason: claimed
      ? "A session said it finished this item. Nothing merged carries its ID, so it does not count."
      : "Nothing links to this item yet.",
    session: null,
    pullRequest: null,
  };
}

export type PrdCounts = Record<PrdStatus, number> & { total: number };

export function countStatuses(statuses: PrdStatus[]): PrdCounts {
  const counts: PrdCounts = {
    live: 0,
    verified: 0,
    built: 0,
    held: 0,
    "in-progress": 0,
    "not-started": 0,
    total: statuses.length,
  };
  for (const s of statuses) counts[s]++;
  return counts;
}

/** Verified items and live items both count as verified: live is verified and released. */
export function verifiedCount(counts: PrdCounts): number {
  return counts.verified + counts.live;
}

/** The checklist filters of the page. */
export type PrdFilter = "all" | "open" | "needs-proof" | "held";

export function matchesFilter(status: PrdStatus, filter: PrdFilter): boolean {
  if (filter === "all") return true;
  if (filter === "held") return status === "held";
  if (filter === "needs-proof") return status === "built";
  return status !== "verified" && status !== "live";
}
