import os from "os";
import { isQueuedForLokiCode } from "@/lib/execution-status";
import path from "path";
import { z } from "zod";
import { upsertWidgetToken } from "@/db/queries/widget-tokens";
import { appUrl } from "@/lib/email";
import { planSiteCd } from "@/lib/site-cd";
import { getRepoWriteToken, lokiKeepsRepo } from "@/lib/github-org-token";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { isSiteOperator } from "@/db/queries/users";
import {
  REPO_CREATE_OPERATOR_ONLY_MESSAGE,
  REPO_CREATE_LIMIT,
  REPO_CREATE_LIMITED_MESSAGE,
  REPO_CREATE_WINDOW_MS,
  repoCreateKey,
} from "@/lib/repo-create-gate";
import { CODE_CUSTODY } from "@/db/schema/user-projects";
import { isRepoCopyProject } from "@/lib/repo-brief";
import {
  disableGithubActions,
  findLokiStartedRepo,
  isNameTakenRefusal,
  lokiRepoDescription,
  parseGithubRepoUrl,
  provisionGithubRepo,
  repoHasStarterFiles,
  repoSlug,
  seedTemplate,
  type ProvisionResult,
} from "@/lib/github-provision";
import { getProjectCore, patchProject } from "@/db/queries/projects";
import {
  findProjectByRepo,
  getUserProjectByEntityId,
  updateUserProject,
} from "@/db/queries/user-projects";
import { fetchAttributesByEntityIds } from "@/db/queries/utils";
import { getFolderSiteFacts } from "@/db/queries/folder-sites";
import { createGoal } from "@/db/queries/goals";
import { getProjectAccess } from "@/db/queries/project-access";
import { getProjectDossierByOwner } from "@/db/queries/project-dossier";
import { PROJECT_ATTR } from "@/config/project-attrs";
import {
  DEFAULT_PROVISION_TEMPLATE,
  PROVISION_TEMPLATE_IDS,
  inferProvisionTemplate,
} from "@/config/project-templates";
import { aiShareSpent } from "@/lib/ai-budget/payer";
import { extractProjectProfile, applyProjectProfile, extractRoadmap } from "@/lib/project-brief";
import { scheduleProjectProfileReindexByEntityId } from "@/lib/rag/reindex-project-profile";
import { pastedText } from "@/lib/api/pasted-text";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { isDemoUserId } from "@/lib/demo-guard";
import { registerProjectSiteCd } from "@/lib/site-cd-register";
import { injectPrompt } from "@/lib/inject-core";
import { HEALTH_SIGNAL_BASE } from "@/components/projects/project-detail-types";
import { PROJECT_DISPATCH_KINDS, SAFE_BRANCH } from "@/lib/project-dispatch";
import { composeDispatchPrompt } from "@/lib/project-dispatch-prompt";
import { planBuildOf, STILL_READING } from "@/lib/prd/next-build";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { isHostedBuilderPref } from "@/lib/constants/statuses";
import type { RerouteWhy } from "@/lib/provider-switch";
import { agentAvoidingSpent } from "@/lib/dispatch-agent-route";
import { holdForTool } from "@/lib/runs/tool-choice";
import { resolveImplementAdapter } from "@/lib/feedback/implement";
import { mergeRunPayload } from "@/db/queries/orchestration-runs";
import { getBriefKind } from "@/db/queries/brief-projects";
import { kitPlanForProject } from "@/lib/kit-plan/for-project";
import { recordKitPlan } from "@/lib/kit-plan/record";
import { renderKickoffKitBlocks } from "@/lib/kit-plan/prompt";
import { projectIsClientWork } from "@/lib/register/portfolio";
import { readAppsConf } from "@/lib/register/apps-conf";
import { tellOwnerQueuedForLoki } from "@/lib/kickoff/queued-for-loki";

/**
 * The project setup steps, callable without an HTTP request.
 *
 * Each of these was the body of its own route (brief, roadmap, provision,
 * register-cd, dispatch), which meant only a browser could run "Make it
 * happen": the page called them in order, and a phone that locked its screen
 * or switched apps mid-run suspended the tab and stopped the setup halfway.
 * Moving the bodies here lets the server run the same sequence on its own
 * (lib/kickoff/server-runs) while the routes stay the thin wrappers they
 * should be. Every function returns exactly the status + JSON its route used
 * to, so the routes and the server run cannot answer differently.
 */

export type StepResult = { status: number; body: Record<string, unknown> };

const json = (body: Record<string, unknown>, status = 200): StepResult => ({ status, body });

// ── brief: free-form text → saved description + model-filled profile ─────────

export const BriefBody = z.object({
  text: pastedText("Tell us a bit more, at least a sentence."),
  // Defaults to false so kickoff can fill attrs from the brief. Description is
  // always the operator's exact text (see below) — onlyMissing still protects
  // attrs the health worklist must not overwrite.
  onlyMissing: z.boolean().optional(),
});

export async function briefStep(
  userId: string,
  id: string,
  input: z.infer<typeof BriefBody>,
): Promise<StepResult> {
  const project = await getProjectCore(userId, id);
  if (!project) return json({ error: "Not found" }, 404);

  // Save the brief BEFORE asking the model. The kickoff agent is briefed from
  // the description, so a model outage used to cost the operator their text
  // AND the agent: the extraction threw, nothing was written, and the dispatch
  // two steps later refused with "Describe the project first". The text the
  // person wrote is the one thing on this request that cannot fail to be true.
  const saved = await applyProjectProfile(
    userId,
    id,
    { description: input.text },
    { onlyMissing: input.onlyMissing },
  );
  if (saved === null) return json({ error: "Not found" }, 404);

  let profile;
  try {
    profile = await extractProjectProfile(userId, project.name, input.text);
  } catch (e) {
    console.error("[brief] profile extraction failed:", e instanceof Error ? e.message : e);
    return json(
      {
        error:
          "Your brief is saved, but the AI could not fill the profile fields right now. The agent can still start from the brief.",
        briefSaved: true,
        details: e instanceof Error ? e.message : String(e),
      },
      502,
    );
  }

  // The operator's edited text IS the brief, and it is already saved above.
  // Attrs may be model-filled; the model's 1–2 sentence paraphrase of the
  // description is dropped so it can never overwrite that exact wording.
  const attrsOnly: typeof profile = { ...profile, description: undefined };

  const applied = await applyProjectProfile(userId, id, attrsOnly, {
    onlyMissing: input.onlyMissing,
  });
  if (applied === null) return json({ error: "Not found" }, 404);
  // The up-front save already counted the description under onlyMissing (the
  // second apply sees it occupied), so report both writes as one.
  const all = { ...saved, ...applied };
  if (Object.keys(all).length === 0) {
    return json(
      {
        error: input.onlyMissing
          ? "Nothing to fill. Every field the brief could answer is already written."
          : "The text didn't contain anything to fill the profile with.",
      },
      422,
    );
  }
  return json({ ok: true, applied: all });
}

// ── roadmap: spec → milestones created as project goals ──────────────────────

export const RoadmapBody = z.object({
  text: pastedText("Paste the spec, at least a sentence."),
});

export async function roadmapStep(
  userId: string,
  id: string,
  input: z.infer<typeof RoadmapBody>,
): Promise<StepResult> {
  const project = await getProjectCore(userId, id);
  if (!project) return json({ error: "Not found" }, 404);

  let roadmap;
  try {
    roadmap = await extractRoadmap(userId, project.name, input.text);
  } catch (e) {
    const spent = aiShareSpent(e);
    if (spent) return json({ error: spent }, 429);
    return json(
      {
        error: "Could not extract a roadmap from that text. Try again in a moment.",
        details: e instanceof Error ? e.message : String(e),
      },
      502,
    );
  }

  if (roadmap.milestones.length === 0) {
    return json({ error: "The text didn't contain a roadmap to decompose." }, 422);
  }

  // Create each milestone as a project goal linked to this entity. One failure
  // shouldn't lose the rest, so collect successes and report the count.
  const created: string[] = [];
  for (const m of roadmap.milestones) {
    try {
      await createGoal(userId, { title: m.title, description: m.description, entityId: id });
      created.push(m.title);
    } catch (e) {
      console.error("[roadmap] createGoal failed for", m.title, e);
    }
  }

  if (created.length === 0) return json({ error: "Could not create goals for this project." }, 500);
  scheduleProjectProfileReindexByEntityId(userId, id);
  return json({ ok: true, created });
}

// ── provision: create + seed the GitHub repo, link it for the box-runner ──────

// Must match box-workspace.ts DEV_ROOT so dirPath == where the runner clones.
const DEV_ROOT = process.env.LOKI_BOX_DEV_ROOT || path.join(os.homedir(), "dev");

/**
 * Where this account's cloud builder will clone the project: the founder's
 * under the box's dev root, a private builder's under its own
 * (`/home/lk-<short>/dev`, box-workspace-path.ts). For an account with no
 * cloud builder the path is left EMPTY: a path under a box root locks the
 * project to the cloud (execution-access.ts isBoxRootedDir →
 * projectChannelLock), which for them is a 403 on every dispatch even with
 * Loki Desktop connected (2026-10-20). Without a path, their builder clones
 * on demand into its own root (coldStartWorkspaceDir).
 */
export async function boxDirPathFor(userId: string, projectName: string): Promise<string | null> {
  const [{ isFleetInfrastructureAllowed, getExecutionAccess }, { tenantDevRoot }] =
    await Promise.all([
      import("@/lib/execution-access"),
      import("@/lib/agent-execution/box-workspace-path"),
    ]);
  if (await isFleetInfrastructureAllowed(userId).catch(() => false))
    return path.join(DEV_ROOT, repoSlug(projectName));
  const access = await getExecutionAccess(userId).catch(() => null);
  return access?.cloudBuilderAllowed
    ? path.join(tenantDevRoot(userId), repoSlug(projectName))
    : null;
}

const STILL_SERVED_FROM_FOLDER =
  "Loki still serves this site at its address, and the app cannot take that address over by itself yet. The site stays online meanwhile.";

const ACTIONS_OFF_FAILED =
  "The repository was created, but GitHub Actions could not be switched off for it. Nothing was imported. Try again.";

/**
 * Loki keeps the code for every account when the server holds an org token
 * (github-org-token.ts), so this is reached only on a server without one, or
 * for a repository the person linked themselves: then their own GitHub is
 * the only credential that can write, and the message says so.
 */
export const NO_PLACE_FOR_CODE =
  "Loki cannot keep the code on this server, so it needs your GitHub account to put it there. Connect GitHub and try again.";

export const ProvisionBody = z.object({
  visibility: z.enum(["private", "public"]).default("private"),
  // "auto" resolves from the project's own stack attribute — the kickoff flow
  // has no template picker on purpose, and the profile already says what this
  // is built with. The explicit ids stay for the manual picker.
  template: z.enum([...PROVISION_TEMPLATE_IDS, "auto"]).default(DEFAULT_PROVISION_TEMPLATE),
});

export async function provisionStep(
  userId: string,
  id: string,
  input: z.infer<typeof ProvisionBody>,
): Promise<StepResult> {
  const project = await getProjectCore(userId, id);
  if (!project) return json({ error: "Not found" }, 404);

  // A NEW repository in the fleet's organisation is the operator's alone,
  // whichever token would make it, the org's or the person's own
  // (lib/repo-create-gate.ts). Refused before any token is looked up, so a
  // non-operator is not first told to connect GitHub only to be refused after.
  const operator = await isSiteOperator(userId);
  if (!project.gitUrl && !operator) return json({ error: REPO_CREATE_OPERATOR_ONLY_MESSAGE }, 403);

  // The org token serves anyone for a repository Loki already keeps; a NEW
  // repository is made with it only for the operator (lib/repo-create-gate.ts:
  // getRepoWriteToken grants the operator the org token by entitlement), and
  // anyone else makes it with their own GitHub account. On a repository the
  // person linked themselves it is their own token or nothing
  // (github-org-token.ts). `up` is fetched once more below, after the create,
  // so the row written is the row as it stands then.
  const upBefore = await getUserProjectByEntityId(userId, id);
  const gitUrlBefore = project.gitUrl ?? upBefore?.gitUrl ?? null;
  const write = await getRepoWriteToken(userId, {
    lokiKept: lokiKeepsRepo(gitUrlBefore, upBefore),
  });
  if (!write) {
    return json({ error: NO_PLACE_FOR_CODE, hasGithub: false }, 400);
  }
  const token = write.token;

  let template = input.template;
  if (template === "auto") {
    const attrs = (await fetchAttributesByEntityIds([id]).catch(() => new Map())).get(id) ?? {};
    template = inferProvisionTemplate(attrs[PROJECT_ATTR.STACK]);
  }

  // A "Make it yours" copy must never run the imported repo's workflows (see
  // disableGithubActions). A retry after a failed switch-off lands here with
  // the repo already linked: switch it off again rather than refusing.
  const copy = isRepoCopyProject(project.name, await getBriefKind(id));
  const linkedCopy = copy && project.gitUrl ? parseGithubRepoUrl(project.gitUrl) : null;
  if (linkedCopy) {
    const off = await disableGithubActions(token, linkedCopy.owner, linkedCopy.repo);
    if (!off) return json({ error: ACTIONS_OFF_FAILED }, 502);
    return json({
      ok: true,
      repo: {
        name: linkedCopy.repo,
        full_name: `${linkedCopy.owner}/${linkedCopy.repo}`,
        gitUrl: project.gitUrl,
      },
      dirPath: await boxDirPathFor(userId, project.name),
      template,
      templateSeeded: true,
    });
  }

  // An already-linked repo is refused unless it is bare: seeding is non-fatal
  // inside provision, so a retry can meet a repo that exists with nothing in
  // it. That repo has nothing to deploy and nothing for an agent to build on;
  // re-seed it rather than refusing as "already linked".
  const linked = project.gitUrl ? parseGithubRepoUrl(project.gitUrl) : null;
  const reseed =
    linked && template !== "bare"
      ? !(await repoHasStarterFiles(token, linked.owner, linked.repo, template))
      : false;
  if (project.gitUrl && !reseed) {
    return json({ error: "Already provisioned. This project already has a repo linked." }, 409);
  }

  // The starter carries its own project-scoped feedback embed from first ship.
  // Restrict ingest to the planned site origin without claiming it is live yet.
  const cdPlan = planSiteCd({
    projectName: project.name,
    repoFullName: `pending/${repoSlug(project.name)}`,
    template,
  });
  const widget =
    template === "nextjs-tailwind" && cdPlan.ok
      ? await upsertWidgetToken(userId, id, { origins: [cdPlan.liveUrl] })
      : null;
  const feedback = widget ? { token: widget.token, appUrl: appUrl() } : undefined;
  const dirPath = await boxDirPathFor(userId, project.name);

  if (linked && reseed) {
    const seeded = await seedTemplate(
      token,
      linked.owner,
      linked.repo,
      template,
      { name: project.name, description: `Started from Loki · ${project.name}` },
      feedback,
    );
    return json(
      {
        ok: seeded,
        error: seeded
          ? undefined
          : "Starter files could not be written to the repository. Try again.",
        repo: {
          name: linked.repo,
          full_name: `${linked.owner}/${linked.repo}`,
          gitUrl: project.gitUrl,
        },
        dirPath,
        template,
        templateSeeded: seeded,
        reseeded: true,
      },
      seeded ? 200 : 502,
    );
  }

  // The one place a repository is created: the operator only, checked again
  // here whatever path led to it. Never the demo tenant (config/demo.ts).
  if (!operator || (await isDemoUserId(userId)))
    return json({ error: REPO_CREATE_OPERATOR_ONLY_MESSAGE }, 403);
  // A new repository costs something real: a DB-backed limit per account.
  if (
    !(await hitActionRateLimit(repoCreateKey(userId), REPO_CREATE_LIMIT, REPO_CREATE_WINDOW_MS))
  ) {
    return json({ error: REPO_CREATE_LIMITED_MESSAGE }, 429);
  }
  let result: ProvisionResult = await provisionGithubRepo(token, {
    name: project.name,
    visibility: input.visibility,
    template,
    feedback,
  });
  // "Name already exists" is often our own earlier create: GitHub made the repo,
  // then Loki stopped before linking it (a restart mid-step), and every retry
  // since hit this 422. Link that repo instead of failing — but only one Loki
  // stamped for a project of this name, and only if no project links it yet.
  if (!result.ok && isNameTakenRefusal(result.status, result.detail)) {
    const existing = await findLokiStartedRepo(token, project.name);
    const claimed = existing ? await findProjectByRepo(existing.full_name) : null;
    if (existing && !claimed) {
      let templateSeeded =
        template === "bare" ||
        (await repoHasStarterFiles(token, existing.owner.login, existing.name, template));
      if (!templateSeeded) {
        templateSeeded = await seedTemplate(
          token,
          existing.owner.login,
          existing.name,
          template,
          { name: project.name, description: lokiRepoDescription(project.name) },
          feedback,
        );
      }
      result = { ok: true, repo: existing, templateSeeded };
    }
  }
  if (!result.ok) {
    return json({ error: result.error, detail: result.detail }, result.status === 422 ? 409 : 502);
  }

  // Link the repo + set dirPath (the box-runner's clone target) on the
  // user_projects row in ONE update, so a mid-flight crash can never leave a
  // repo linked without a dirPath (= visible but undispatchable in Control).
  // The entity patch comes last: it only mirrors gitUrl for the dossier and
  // the "already provisioned" 409 guard, so a crash before it just means the
  // guard doesn't trip — the project itself is already fully dispatchable.
  // Custody is written here and in create-with-github, nowhere else: it is
  // the one fact that lets the server token act on this repository for this
  // person later (archive on delete, handover), so only the path that made
  // the repository with that token may claim it.
  const up = await getUserProjectByEntityId(userId, id);
  if (up) {
    await updateUserProject(up.id, userId, {
      gitUrl: result.repo.html_url,
      dirPath,
      codeCustody: write.source === "org" ? CODE_CUSTODY.LOKI : CODE_CUSTODY.OWN,
    });
  }
  await patchProject(userId, id, { gitUrl: result.repo.html_url });

  // Linked first, so a retry finds this repo instead of creating a second one.
  if (copy) {
    const [owner, repo] = result.repo.full_name.split("/");
    if (!owner || !repo || !(await disableGithubActions(token, owner, repo))) {
      return json({ error: ACTIONS_OFF_FAILED }, 502);
    }
  }

  return json({
    ok: true,
    repo: {
      name: result.repo.name,
      full_name: result.repo.full_name,
      gitUrl: result.repo.html_url,
      private: result.repo.private,
    },
    dirPath,
    template,
    templateSeeded: result.templateSeeded,
  });
}

// ── register-cd: wire Hetzner CD for a project that has a GitHub repo ─────────

export const RegisterCdBody = z.object({
  template: z.enum([...PROVISION_TEMPLATE_IDS]).optional(),
});

export async function registerCdStep(
  userId: string,
  id: string,
  input: z.infer<typeof RegisterCdBody>,
): Promise<StepResult> {
  const project = await getProjectCore(userId, id);
  if (!project) return json({ error: "Not found" }, 404);
  const up = await getUserProjectByEntityId(userId, id);
  // The address may be on either record; the page shows the registry row's
  // (the provision step reads both the same way).
  const gitUrl = project.gitUrl ?? up?.gitUrl ?? null;
  if (!gitUrl) {
    return json({ error: "No repository yet. Create one first." }, 400);
  }

  const parsed = parseGithubRepoUrl(gitUrl);
  if (!parsed) {
    return json(
      { error: "The linked repository is not on GitHub, so Loki cannot put its website online." },
      400,
    );
  }

  if (!up) {
    return json({ error: "This project has no settings to save the website address in." }, 400);
  }

  // A folder site that became an app is still served from its folder. A
  // second address file for the same host would make the web server refuse its
  // whole configuration, for every site on it.
  if ((await getFolderSiteFacts(id)).dir) {
    return json({ error: STILL_SERVED_FROM_FOLDER }, 409);
  }

  const token =
    (await getRepoWriteToken(userId, { lokiKept: lokiKeepsRepo(gitUrl, up) }))?.token ?? null;
  if (!token) {
    return json({ error: NO_PLACE_FOR_CODE, hasGithub: false }, 400);
  }

  // Studio CD on the box is the fleet's, not any cloud builder's.
  const fleet = await isFleetInfrastructureAllowed(userId).catch(() => false);
  const result = await registerProjectSiteCd({
    userId,
    entityProjectId: id,
    userProjectId: up.id,
    projectName: project.name,
    repoFullName: `${parsed.owner}/${parsed.repo}`,
    template: input.template ?? "nextjs-tailwind",
    githubToken: token,
    cloudBuilderAllowed: fleet,
  });

  if ("error" in result && result.ok === false) {
    return json({ ok: false, error: result.error, code: result.code }, 400);
  }

  if (!("plan" in result)) {
    return json({ ok: false, error: "Unexpected register result" }, 500);
  }

  // The register command and its gate reason are the operator's. Anyone else
  // is told, in plain words, that Loki puts the site online.
  return json({
    ok: true,
    registered: result.registered,
    liveUrl: result.liveUrl,
    predictedLiveUrl: result.plan.liveUrl,
    slug: result.plan.slug,
    ...(fleet
      ? { command: result.command, reason: result.reason }
      : result.registered
        ? {}
        : { reason: "Loki puts the site online once the build is done." }),
    gate: fleet ? result.gate : undefined,
    deployYmlSeeded: result.deployYmlSeeded,
    alreadyLive: false,
    deploymentStatus: result.deploymentStatus,
    deploymentUrl: result.deploymentUrl,
  });
}

// ── dispatch: turn a profile-stated fact into a scoped agent run ─────────────

export const DispatchBody = z.object({
  kind: z.enum(PROJECT_DISPATCH_KINDS),
  /** Required for fix_signal: which attention attr to fix. */
  signalKey: z.enum(HEALTH_SIGNAL_BASE.map((s) => s.key) as [string, ...string[]]).optional(),
  /** In flight kinds: which pull request / branch the run is about. */
  pr: z.number().int().positive().max(10_000_000).optional(),
  branch: z.string().regex(SAFE_BRANCH).optional(),
});

export async function dispatchStep(
  userId: string,
  id: string,
  input: z.infer<typeof DispatchBody>,
): Promise<StepResult> {
  // Anyone with canEdit may dispatch — the owner and every builder. Until
  // 2026-09-28 this looked the project up BY OWNER, so a builder whose role
  // said "can run agents" got "Project not found" the moment they tried. The
  // work still runs in the OWNER's tenant (project-capabilities.ts): a builder
  // receives the capability, never the owner's runner credentials.
  const access = await getProjectAccess(userId, id);
  if (!access) return json({ error: "Project not found" }, 404);
  if (!access.canEdit) {
    return json(
      { error: `A ${access.role} can follow this project but not dispatch work on it` },
      403,
    );
  }
  const dossier = await getProjectDossierByOwner(access.ownerUserId, id);
  if (!dossier) return json({ error: "Project not found" }, 404);

  // The first build is told which fleet packages to wire (lib/kit-plan), so
  // it does not write search, booking, mail or payments from scratch.
  const kit =
    input.kind === "kickoff"
      ? await kitPlanForProject({
          name: dossier.detail.project.name,
          entityId: id,
          description: dossier.detail.project.description,
          attrs: dossier.detail.attrs,
          goals: dossier.detail.linkedGoals,
          gitUrl: dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl ?? null,
          clientWork: dossier.userProject
            ? projectIsClientWork(dossier.userProject, readAppsConf())
            : false,
        })
      : null;
  // What comes next is what the plan says, and the run is linked to that item.
  const planned =
    input.kind === "next_step"
      ? await loadProjectPrd({
          viewerId: userId,
          ownerId: access.ownerUserId,
          project: { id, name: dossier.detail.project.name },
          userProject: dossier.userProject ?? null,
          gitUrl: dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl ?? null,
        })
          .then((p) =>
            p.state !== "ready"
              ? null
              : p.data.partial
                ? { error: STILL_READING, prompt: undefined, title: undefined, mark: undefined }
                : planBuildOf(p.data, dossier.detail.project.name),
          )
          .catch(() => null)
      : null;
  const composed =
    planned ??
    composeDispatchPrompt(input.kind, input.signalKey, dossier, {
      builtFrom: kit?.applies ? renderKickoffKitBlocks(kit.plan, kit) : undefined,
      pr: input.pr,
      branch: input.branch,
    });
  if (composed.error) return json({ error: composed.error }, 409);

  // Don't walk into a known wall: the same pre-dispatch check Feedback's
  // Implement makes. A provider observed out of quota inside the spent window
  // is skipped for the next one in the operator's order, for this run only —
  // the stored preference is untouched, so it comes back once quota recovers.
  const owner = access.ownerUserId;
  const up = dossier.userProject;
  const preferred = resolveImplementAdapter(up?.agentPref);
  let adapter = preferred;
  let rerouted: { from: string; because: string; why: RerouteWhy } | null = null;
  if (up) {
    const routed = await agentAvoidingSpent(owner, up, preferred);
    if (routed.hold) {
      const held = await holdForTool(owner, routed.hold, {
        type: "prompt",
        params: {
          tab: dossier.detail.project.name,
          projectId: id,
          allowHostedFallback: false,
          customPrompt: composed.prompt,
        },
      });
      if (kit?.applies)
        await recordKitPlan({ ownerId: owner, userProjectId: up.id, runId: null, kit });
      return json({ ok: true, held: true, message: held.sentence });
    }
    if (routed.rerouted) {
      adapter = resolveImplementAdapter(routed.agent);
      rerouted = routed.rerouted;
    }
  }

  const result = await injectPrompt(
    {
      tab: dossier.detail.project.name,
      projectId: id,
      allowHostedFallback: false,
      customPrompt: composed.prompt,
      adapter,
      ...(planned
        ? {
            title: planned.title,
            // A hosted builder has no session of its own to link to the item.
            ...(isHostedBuilderPref(up?.builderPref)
              ? {}
              : { session: "fresh" as const, freshPrd: planned.mark }),
          }
        : {}),
      // The first build is the saved project itself: whoever takes it over
      // starts it again from there, and the owner is told below.
      ...(input.kind === "kickoff" ? { forLoki: "leave" as const } : {}),
    },
    owner,
  );
  const refusal = result.body.code;
  if (input.kind === "kickoff" && isQueuedForLokiCode(refusal)) {
    // A new account with no builder of its own: not a failure, not "install
    // something". Saved, and put at the top of the owner's alerts.
    await tellOwnerQueuedForLoki(access.ownerUserId, [{ id, name: dossier.detail.project.name }]);
    return json({ ok: true, queuedForLoki: true, code: "queued-for-loki" });
  }
  const runId = typeof result.body.runId === "string" ? result.body.runId : null;
  if (runId && rerouted) {
    await mergeRunPayload(runId, {
      reroutedFrom: rerouted.from,
      reroutedBecause: rerouted.because,
      reroutedWhy: rerouted.why,
    }).catch(() => undefined);
  }
  // Record the plan only once it reached an agent (sent or queued), so the
  // project's "planned" line never names a plan nobody was briefed with.
  if (kit?.applies && result.body.ok && !result.body.blocked) {
    await recordKitPlan({ ownerId: owner, userProjectId: up?.id ?? null, runId, kit });
  }
  return result;
}
