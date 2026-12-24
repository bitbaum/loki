import type { RunnerChannel } from "@/db/schema/pending-commands";
import type { BuilderChannelPresence } from "@/lib/builder-presence";
import { isCloneableGitUrl } from "@/lib/git-url";
import { DEFAULT_BUILDER_CHANNEL, isBuilderChannel } from "@/lib/constants/statuses";
import { workspaceReference, TENANT_DEV_ROOT_RE } from "@/lib/agent-execution/box-workspace-path";
import { isPreviewDir } from "@/lib/previews/root";
import { EXECUTION_STATUS } from "@/lib/execution-status";
import { isOperatorId, isOperatorUser } from "@/lib/auth/operator";

const CLOUD_BUILDER_PRIVATE_MESSAGE = EXECUTION_STATUS["cloud-builder-private"].line;

const BUILDER_REQUIRED_MESSAGE = EXECUTION_STATUS["queued-for-loki"].line;

/**
 * May this account act as the FLEET — the org GitHub token that creates
 * repositories in the fleet's organisation, studio previews and CD on the
 * box, the server's own folders and session files? The operator (lib/auth/operator.ts), nothing
 * else. A private builder (below) is not this: it grants cloud BUILDING in
 * the account's own sealed unit, never the studio's powers. Until 2026-10-20
 * one predicate granted both, and an environment allowlist
 * (LOKI_CLOUD_BUILDER_USER_IDS) could hand a stranger the org token.
 *
 * Separate from getExecutionAccess because that one also reads runner
 * presence, which a GitHub write has no use for; and because the question
 * "may this account act as the fleet" deserves one name that every caller
 * asks by.
 */
export async function isFleetInfrastructureAllowed(userId: string): Promise<boolean> {
  return isOperatorId(userId);
}

/**
 * May this account BUILD on Loki's cloud? The founder (on the box's legacy
 * unit) or an account with `users.private_builder`, whose own unit the box
 * reconciles from that flag (scripts/hetzner/reconcile-tenants.sh). Pure on
 * the row, so routing tests need no database.
 */
export function isCloudBuilderAllowed(
  user: { id?: string | null; privateBuilder?: boolean | null } | null | undefined,
): boolean {
  return isOperatorUser(user) || !!user?.privateBuilder;
}

export type ExecutionAccess = {
  userId: string;
  cloudBuilderAllowed: boolean;
  presence: BuilderChannelPresence;
};

export type QueuedExecutionDecision =
  | {
      ok: true;
      channel?: RunnerChannel;
      runnerConnected: boolean;
      /** The stored choice was offline, so the work went to this builder's
       *  online sibling instead (see `offlineFallback`). */
      reroutedFrom?: RunnerChannel;
      access: ExecutionAccess;
    }
  | {
      ok: false;
      status: 403 | 409;
      code: "cloud-builder-private" | "builder-required";
      message: string;
      access: ExecutionAccess;
    };

export async function getExecutionAccess(userId: string): Promise<ExecutionAccess> {
  const [{ getUserById }, { getBuilderPresence }] = await Promise.all([
    import("@/db/queries/users"),
    import("@/db/queries/runner-presence"),
  ]);
  const [user, presence] = await Promise.all([
    getUserById(userId),
    getBuilderPresence(userId).catch(() => ({ cloud: false, local: false, any: false })),
  ]);
  return { userId, cloudBuilderAllowed: isCloudBuilderAllowed(user), presence };
}

/**
 * SSOT for queued execution routing on the hosted web app.
 *
 * The always-on box-runner is not a tenant boundary. Until hosted execution is
 * sandboxed per tenant, non-founder accounts must run work through their own
 * Loki Desktop ("local" channel) instead of the shared cloud builder.
 */
export async function resolveQueuedExecution(
  userId: string,
  options: {
    requestedChannel?: RunnerChannel | null;
    defaultChannel?: RunnerChannel;
    project?: ProjectLocus;
    offlineFallback?: RunnerChannel | null;
    start?: boolean;
  } = {},
): Promise<QueuedExecutionDecision> {
  const access = await getExecutionAccess(userId);
  const { readSwitchPolicy } = await import("@/lib/machines/switch-policy-store");
  const onlyMine = await readSwitchPolicy(userId).then(
    (policy) => policy.onlyMine === true,
    () => false,
  );
  const named = options.project?.machinePref;
  if (named && !access.presence.local && (await machineIsOn(userId, named)))
    return decideQueuedExecution(withNamedComputer(access), { ...options, onlyMine });
  return decideQueuedExecution(access, { ...options, onlyMine });
}

/**
 * The project names one computer and that one is on: work for "local" has
 * somewhere to go, whatever the account's other computers do. A server the
 * person added is never part of `presence` itself (lib/machines/server-role).
 */
export function withNamedComputer(access: ExecutionAccess): ExecutionAccess {
  return { ...access, presence: { ...access.presence, local: true, any: true } };
}

async function machineIsOn(userId: string, machineId: string): Promise<boolean> {
  const [{ listMachines }, { knownMachines }] = await Promise.all([
    import("@/db/queries/machines"),
    import("@/lib/machines/identity"),
  ]);
  const machines = knownMachines(await listMachines(userId).catch(() => []), Date.now());
  return machines.some((m) => m.id === machineId && m.online);
}

export function decideQueuedExecution(
  access: ExecutionAccess,
  options: {
    requestedChannel?: RunnerChannel | null;
    defaultChannel?: RunnerChannel;
    /**
     * Pass the project instead of a precomputed defaultChannel and the decision
     * is made here, where presence is already loaded — one routing rule for
     * every caller rather than each route deriving its own.
     */
    project?: ProjectLocus;
    /**
     * A builder that may take the work when the chosen one is offline right
     * now — only ever the project's own `offlineFallbackChannel`, which is
     * null for a locked project. The chat says what happened, so the
     * operator can send it back; the stored preference itself is untouched.
     */
    offlineFallback?: RunnerChannel | null;
    /** Something new begins: stopping or answering an open session does not. */
    start?: boolean;
    /** The person wants work on their own computers only: it waits for one
     *  rather than go to Loki Cloud, unless the cloud is what was asked for. */
    onlyMine?: boolean;
  } = {},
): QueuedExecutionDecision {
  const requested = options.requestedChannel ?? null;
  const defaultChannel =
    options.defaultChannel ??
    ("project" in options ? pickDispatchChannel(options.project) : undefined);

  if (!access.cloudBuilderAllowed) {
    if (requested === "cloud") {
      return {
        ok: false,
        status: 403,
        code: "cloud-builder-private",
        message: CLOUD_BUILDER_PRIVATE_MESSAGE,
        access,
      };
    }
    if (access.presence.local) {
      return {
        ok: true,
        channel: "local",
        runnerConnected: true,
        access,
      };
    }
    return {
      ok: false,
      status: 409,
      code: "builder-required",
      message: BUILDER_REQUIRED_MESSAGE,
      access,
    };
  }

  const mustBeCloud = requested === "cloud" || projectChannelLock(options.project) === "cloud";
  if (options.onlyMine && options.start && !mustBeCloud)
    return { ok: true, channel: "local", runnerConnected: access.presence.local, access };

  const chosen = requested ?? defaultChannel;
  const fallback = options.offlineFallback ?? null;
  // The chosen builder is off and its sibling is on: the work goes where it
  // can start now. Without this a phone tap sat "Queued for this computer"
  // for 106 minutes beside a cloud builder reading "online · not executing"
  // (operator, 2026-10-09) — the queue was waiting for a laptop that was shut.
  const reroute =
    chosen !== undefined &&
    fallback !== null &&
    fallback !== chosen &&
    !access.presence[chosen] &&
    access.presence[fallback] &&
    (fallback !== "cloud" || access.cloudBuilderAllowed);
  const channel = reroute ? fallback : chosen;
  const runnerConnected = channel ? access.presence[channel] : access.presence.any;
  return {
    ok: true,
    ...(channel ? { channel } : {}),
    runnerConnected,
    ...(reroute && chosen ? { reroutedFrom: chosen } : {}),
    access,
  };
}

/**
 * The one routing rule, with a caller-supplied floor: locus lock → the
 * project's stored builder preference → `fallback`.
 *
 * The return type is deliberately NOT nullable. An absent channel does not mean
 * "any builder, pick a good one" — it means the row is claimable by ALL of them
 * concurrently, which is a race the always-on box loses to whichever desktop is
 * polling. Callers used to spread `...(ch ? {channel: ch} : {})` and silently
 * emit unrouted commands; making null unrepresentable here is what stops that
 * from coming back.
 */
export function projectPreferredChannel(
  project: ProjectLocus,
  fallback: RunnerChannel = DEFAULT_BUILDER_CHANNEL,
): RunnerChannel {
  return projectChannelLock(project) ?? storedBuilderPref(project) ?? fallback;
}

export type ProjectLocus =
  | {
      dirPath?: string | null;
      gitUrl?: string | null;
      /** `user_projects.builder_pref`: the operator's stored tier. Null = cloud. */
      builderPref?: string | null;
      /** `user_projects.machine_pref`: the one computer it runs on, or null. */
      machinePref?: string | null;
    }
  | null
  | undefined;

/** The stored preference, or null when the row says nothing or says nonsense. */
/**
 * The builder a dispatch ASKS for, or null when nobody chose: a locus lock,
 * else the project's stored preference. Null is not "any builder" — the
 * decision (decideQueuedExecution) supplies the floor, and the floor is
 * where an account's rights are read: the cloud for one that has it, the
 * connected computer for one that does not. Passing the cloud floor as the
 * REQUEST (inject-core did, until 2026-10-20) made every fresh account's
 * first dispatch a 403 `cloud-builder-private`, with Loki Desktop connected.
 */
export function requestedDispatchChannel(project: ProjectLocus): RunnerChannel | null {
  return projectChannelLock(project) ?? storedBuilderPref(project);
}

function storedBuilderPref(project: ProjectLocus): RunnerChannel | null {
  const pref = project?.builderPref?.trim();
  return pref && isBuilderChannel(pref) ? pref : null;
}

/**
 * Physics, not preference: the ONE channel that can materialize this project,
 * or null when either could.
 *
 * Separated from the routing policy below because a lock must never lose to a
 * presence check. Routing "this project is only on your laptop" to the cloud
 * because the laptop is asleep would re-create the 2026-07-14 misroute — the
 * cloud builder clone-fails and hands the agent an empty directory to "work" in.
 * A locked dispatch waits for its machine. That is correct: there is nowhere
 * else for it to go.
 */
export function projectChannelLock(project: ProjectLocus): RunnerChannel | null {
  if (isBoxRootedDir(project?.dirPath)) return "cloud";
  // A prospect preview is a folder on the box with no GitHub repository, so
  // no other builder could ever open it (src/lib/previews/root.ts).
  if (isPreviewDir(project?.dirPath)) return "cloud";
  if (project?.dirPath && !isCloneableGitUrl(project.gitUrl)) return "local";
  return null;
}

/**
 * A dirPath under the box's clone root was written by the product itself
 * (kickoff provision sets `dirPath = LOKI_BOX_DEV_ROOT/<slug>`), so the
 * workspace exists on the box and nowhere else. The desktop runner does not
 * clone on demand: routed there, it launched claude in a directory that does
 * not exist and reported "inject did not stick" — three times in a row for
 * velokiosk-sep10 on 2026-09-10 while the box sat idle. Explicit env only:
 * the default clone root is `~/dev`, which on a laptop is the laptop's tree.
 */
export function isBoxRootedDir(dirPath: string | null | undefined): boolean {
  if (!dirPath) return false;
  // A private builder's own root is on the box too (box-workspace-path.ts).
  if (TENANT_DEV_ROOT_RE.test(dirPath)) return true;
  const root = process.env.LOKI_BOX_DEV_ROOT?.trim().replace(/\/+$/, "");
  if (!root) return false;
  return dirPath === root || dirPath.startsWith(`${root}/`);
}

/**
 * The workspace reference a builder resolves under its own root when the
 * project has a cloneable repository. The queue uses it to select a dispatch
 * and the builder materializes the checkout before launching the session.
 * Null when the project cannot be materialized at all.
 */
export function coldStartWorkspaceDir(
  name: string,
  gitUrl: string | null | undefined,
): string | null {
  if (!isCloneableGitUrl(gitUrl)) return null;
  return workspaceReference(name);
}

/**
 * Where should this dispatch run? The single answer for every caller.
 *
 * Two tiers, both stored, neither guessed:
 *
 *   1. Locus lock — physics. A checkout that exists on exactly one machine can
 *      only run there (a laptop-only tree stays local; a tree under the box's
 *      clone root stays cloud). Routing "this project is only on your laptop"
 *      to the cloud because the laptop is asleep re-creates the 2026-07-14
 *      misroute: the cloud builder clone-fails and hands the agent an empty
 *      directory. A locked dispatch waits for its machine.
 *   2. The project's stored preference (`user_projects.builder_pref`), else the
 *      cloud floor.
 *
 * Runner presence is deliberately NOT an input. "A desktop is connected" was
 * read as "the operator is at the laptop", and every misroute this subsystem
 * has shipped came from that inference: a phone dispatch landing on a laptop
 * nobody was watching (killed by the lid), a repo-only project pinned to a
 * laptop that then hunted for a zellij tab that could not exist, and a stored
 * kickoff sent to a runner that does not clone. If the chosen builder is
 * offline the command queues for it visibly (`runnerConnected: false`); it is
 * never rerouted behind the operator's back.
 */
export function pickDispatchChannel(project: ProjectLocus): RunnerChannel {
  return projectPreferredChannel(project);
}

/**
 * Where this project's work may go when its chosen builder is offline — or
 * null when it must wait.
 *
 * Only a PREFERENCE for this computer falls through, and only to the cloud,
 * and only when the cloud can materialize the project on its own (a cloneable
 * repository). A locus lock never falls through: that is the 2026-07-14
 * misroute, and the lock exists to prevent it. The other direction (cloud
 * preference, cloud offline) never falls through either — the desktop runner
 * does not clone on demand, so a laptop that has no checkout has nowhere to
 * put the work.
 */
export function offlineFallbackChannel(project: ProjectLocus): RunnerChannel | null {
  if (projectChannelLock(project) !== null) return null;
  if (projectPreferredChannel(project) !== "local") return null;
  return isCloneableGitUrl(project?.gitUrl) ? "cloud" : null;
}

/**
 * For the doors that keep nothing: opening, closing or switching a session,
 * and a key typed into one. The dispatcher says "Saved" because it saves
 * (inject-core saveForLoki); said here, it promised work nobody would start.
 */
const NOT_DONE: Record<Extract<QueuedExecutionDecision, { ok: false }>["code"], string> = {
  "builder-required":
    "This did not go through: no computer is connected for this account. Open Loki Desktop on yours and try again, or send the task to Loki in the chat.",
  "cloud-builder-private":
    "This did not go through: this account cannot use Loki Cloud. Open Loki Desktop on yours and try again, or send the task to Loki in the chat.",
};

export function executionAccessErrorBody(
  decision: Extract<QueuedExecutionDecision, { ok: false }>,
) {
  return {
    ok: false,
    error: NOT_DONE[decision.code],
    code: decision.code,
    warning: decision.code,
    cloudBuilderAllowed: decision.access.cloudBuilderAllowed,
    builderPresence: decision.access.presence,
  };
}
