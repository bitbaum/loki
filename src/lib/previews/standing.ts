/**
 * Where a folder site stands, and what may be done with it next (PRD
 * compute-continuity R943 to R947).
 *
 * A folder site is a site Loki built for someone, kept as a folder with its
 * own history (lib/previews). It climbs one ladder: private, online, its own
 * domain, its own app; or it is closed. What is stored is only what happened
 * and when (`FolderSiteFacts`, in entities.metadata.folderSite). The word a
 * person reads is worked out from those facts here, never typed by anyone.
 *
 * One rule, `folderSiteRefusal`, says whether a step may be taken. The routes
 * refuse by it and the ladder offers by it, so the next step a person is
 * shown is always one the server will take.
 *
 * Pure and free of Node: the list, the ladder and the server all read it.
 */

/** What is recorded about a folder site. Times are ISO strings. */
export type FolderSiteFacts = {
  /** They said yes: the gate is open. Null again when taken back to private. */
  publishedAt: string | null;
  /** Not interested: kept, not served. */
  closedAt: string | null;
  /** The owner sent the link (the Share button, or the code by mail). */
  sentAt: string | null;
  /** Someone other than the owner got past the gate for the first time. */
  openedAt: string | null;
  /** The domain they own, once it is connected. */
  domain: string | null;
  /** Its address while it is closed, so opening it again puts it back. */
  address: string | null;
  /** The folder, once the project itself points at a repository. */
  dir: string | null;
};

const FACT_KEYS = [
  "publishedAt",
  "closedAt",
  "sentAt",
  "openedAt",
  "domain",
  "address",
  "dir",
] as const satisfies readonly (keyof FolderSiteFacts)[];

/** The facts out of a project's metadata; everything unknown reads as null. */
export function readFolderSiteFacts(metadata: unknown): FolderSiteFacts {
  const raw =
    metadata && typeof metadata === "object"
      ? (metadata as { folderSite?: unknown }).folderSite
      : null;
  const from = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const facts = {} as FolderSiteFacts;
  for (const key of FACT_KEYS) {
    const value = from[key];
    facts[key] = typeof value === "string" && value ? value : null;
  }
  return facts;
}

/** What the facts and the folder say together. */
export type FolderSiteState = {
  facts: FolderSiteFacts;
  /** The entry page is a real page, not the "being built" one. */
  built: boolean;
  /** Notes from anyone but the owner. */
  notes: number;
  /** It has a repository of its own. */
  hasRepo: boolean;
};

export type FolderSiteStanding = "building" | "built" | "sent" | "opened" | "notes" | "yes" | "no";

/** The furthest thing that is true, a decision before any sign of interest. */
export function folderSiteStanding(state: Omit<FolderSiteState, "hasRepo">): FolderSiteStanding {
  const { facts, built, notes } = state;
  if (facts.closedAt) return "no";
  if (facts.publishedAt) return "yes";
  if (notes > 0) return "notes";
  if (facts.openedAt) return "opened";
  if (facts.sentAt) return "sent";
  return built ? "built" : "building";
}

/** The standing as the Projects list says it. */
export function folderSiteWords(standing: FolderSiteStanding, notes = 0): string {
  switch (standing) {
    case "building":
      return "Private · Being built";
    case "built":
      return "Private · Built, not sent yet";
    case "sent":
      return "Private · Sent, not opened yet";
    case "opened":
      return "Private · They opened it";
    case "notes":
      return `Private · ${notes} ${notes === 1 ? "note" : "notes"} received`;
    case "yes":
      return "They said yes · Online";
    case "no":
      return "Not interested · Closed";
  }
}

export const FOLDER_SITE_STEPS = ["publish", "private", "close", "reopen", "sent"] as const;
export type FolderSiteStep = (typeof FOLDER_SITE_STEPS)[number] | "domain" | "app";

/** Why a step may not be taken now, in words for the person; null when it may. */
export function folderSiteRefusal(
  step: FolderSiteStep,
  { facts, built, hasRepo }: Omit<FolderSiteState, "notes">,
): string | null {
  if (step === "reopen") return null;
  if (step === "close")
    return hasRepo
      ? "This site is its own app now, so it cannot be closed here. You can take it back to private."
      : null;
  if (facts.closedAt) return "This site is closed. Open it again first.";
  if (step === "publish")
    return built ? null : "The first version is still being built. Put it online when it is there.";
  if (step === "domain" && !facts.publishedAt)
    return "Put the site online first, then connect a domain.";
  if (step === "app") {
    if (hasRepo) return "This site already has its own repository.";
    if (!facts.publishedAt) return "Put the site online first, then it can become an app.";
  }
  return null;
}

/** What a step changes on the record. */
export function factsAfterStep(
  step: (typeof FOLDER_SITE_STEPS)[number],
  site: { facts: FolderSiteFacts; url: string },
  now: string,
): Partial<FolderSiteFacts> {
  switch (step) {
    case "publish":
      return { publishedAt: site.facts.publishedAt ?? now };
    case "private":
      return { publishedAt: null };
    case "close":
      return { closedAt: site.facts.closedAt ?? now, address: site.url };
    case "reopen":
      return { closedAt: null, address: null };
    case "sent":
      return { sentAt: site.facts.sentAt ?? now };
  }
}

export type LadderRungId = "private" | "online" | "domain" | "app";
export type LadderRung = {
  id: LadderRungId;
  /** Behind it, on it, the one offered next, or further up. */
  state: "done" | "here" | "next" | "later";
};

const RUNGS: readonly LadderRungId[] = ["private", "online", "domain", "app"];
const STEP_TO: Record<Exclude<LadderRungId, "private">, FolderSiteStep> = {
  online: "publish",
  domain: "domain",
  app: "app",
};

/**
 * The ladder as it stands. A domain is worth having but nobody has to buy one
 * to become an app, so a rung that was passed over stays open, never "done".
 */
export function folderSiteLadder(state: Omit<FolderSiteState, "notes">): {
  rungs: LadderRung[];
  next: Exclude<LadderRungId, "private"> | null;
  /** Why the next step has to wait, when it does. */
  waits: string | null;
} {
  const { facts, hasRepo } = state;
  if (facts.closedAt)
    return { rungs: RUNGS.map((id) => ({ id, state: "later" })), next: null, waits: null };
  const reached: Record<LadderRungId, boolean> = {
    private: true,
    online: Boolean(facts.publishedAt),
    domain: Boolean(facts.publishedAt && facts.domain),
    app: hasRepo,
  };
  const here = [...RUNGS].reverse().find((id) => reached[id]) ?? "private";
  const next = (["online", "domain", "app"] as const).find((id) => !reached[id]) ?? null;
  return {
    rungs: RUNGS.map((id) => ({
      id,
      state: id === here ? "here" : reached[id] ? "done" : id === next ? "next" : "later",
    })),
    next,
    waits: next ? folderSiteRefusal(STEP_TO[next], state) : null,
  };
}
