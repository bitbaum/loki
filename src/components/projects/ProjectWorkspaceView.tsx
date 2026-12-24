import { ProjectChecksPlace } from "./ProjectChecksPlace";
import { ProjectRunsOn } from "./ProjectRunsOn";
import { ProjectWhatHappened } from "./ProjectWhatHappened";
import { ProjectSlowdowns } from "./ProjectSlowdowns";
import { PromptHistory } from "./WorkTrace";
import { ProjectChangelog } from "./ProjectChangelog";
import { ProjectSite } from "./ProjectSite";
import { ProjectSessions } from "@/components/projects/ProjectSessions";
import { ProjectStaleFields } from "@/components/projects/ProjectStaleFields";
import { staleFields } from "@/lib/context-packet/stale-fields";
import { Eye, Globe, LayoutGrid, Send } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { ownerSiteUrl } from "../../../widget/owner-pass";
import type { ProjectDossier } from "@/db/queries/project-dossier";
import { ProjectWorkspaceHeader } from "./ProjectWorkspaceHeader";
import { ProjectIdentitySettings } from "./ProjectIdentitySettings";
import { ProjectConnectionsSection } from "./ProjectConnectionsSection";
import { ProjectPublishingSettings } from "./ProjectPublishingSettings";
import { ProjectTabs } from "./ProjectTabs";
import { PrdTab } from "@/components/prd/PrdTab";
import { PRD_COPY } from "@/config/prd-copy";
import { Fold } from "@/components/ui/fold";
import { SectionHeading } from "@/components/ui/section-heading";
import { ProjectContextEditor } from "./ProjectContextEditor";
import { ProjectFlags } from "./ProjectFlags";
import { ProjectPlanSection } from "./ProjectPlanSection";
import { ProjectHandoffs } from "./ProjectHandoffs";
import type { SessionHandoffEntry } from "@/lib/session-handoff-log";
import { ProjectSettingsPanel } from "./ProjectSettingsPanel";
import { ProjectFeedbackSection } from "./ProjectFeedbackSection";
import { ProjectMembersPanel } from "./ProjectMembersPanel";
import { NextSection } from "./ProjectDossierSections";
import { projectIsClientWork } from "@/lib/register/portfolio";
import { consentIso } from "@/lib/register/client-work";
import { ProjectListingInvitation } from "./ProjectListingInvitation";
import { shouldInviteToPublicCatalogue } from "@/lib/listing-invitation";
import { readAppsConf } from "@/lib/register/apps-conf";
import { studioRepoRoot } from "@/lib/site-cd-local";
import type { FolderSiteView } from "@/lib/previews/ladder-view";
import { folderSiteWords } from "@/lib/previews/standing";
import { siteAddresses } from "@/lib/site-domain";
import { getDossierProjectLinks } from "./project-detail-types";
import { WORKBENCH_PANES, workbenchHref } from "@/config/workbench";
import { getHealthSignals, HEALTH_SIGNAL_CONFIG } from "./project-badges";
import { computeProjectHealth } from "@/lib/project-health";
import { ProjectNeedsFixing } from "./ProjectNeedsFixing";
import { ProjectKickoff } from "./ProjectKickoff";
import { CODE_CUSTODY } from "@/db/schema/user-projects";
import { ProjectInterview } from "./ProjectInterview";
import { AssistantContextBridge } from "./AssistantContextBridge";
import { needsKickoff } from "@/lib/project-kickoff";
import { needsInterview, planInterview } from "@/lib/project-interview";
import { kickoffAutoHref } from "@/lib/integrations/orangecat-handoff-mode";
import { deriveBuildStatus, isBuildActive } from "@/lib/project-build-status";
import { ProjectBuildStatus } from "./ProjectBuildStatus";
import { ProjectQueue } from "./ProjectQueue";
import { MemberGuide } from "./MemberGuide";
import { MemberProjectView } from "./MemberProjectView";
import { ProjectBuiltFrom } from "@/components/packages/ProjectBuiltFrom";
import { KitPlanPreview } from "./KitPlanPreview";
import { ProjectPlannedKits } from "./ProjectPlannedKits";
import { answer, cleanDescription, plainWords, projectTitle } from "@/lib/project-display";
import { SitePublishPanel } from "./SitePublishPanel";
import { FolderSiteLadder } from "./FolderSiteLadder";
import { previewUrl as sitePreviewUrl } from "@/lib/sites/kinds";
import { sitesBaseDomain } from "@/lib/site-cd";

type ProjectWorkspaceViewProps = {
  dossier: ProjectDossier;
  shareAction?: React.ReactNode;
  /** Arrived from a one-click build (OrangeCat handoff): start the kickoff without a press. */
  autoKickoff?: boolean;
  /** Arrived on a project the handoff just CREATED: ask before building. */
  autoInterview?: boolean;
  /** Viewer runs this Loki instance, so they may curate its landing page. */
  viewerIsSiteOperator?: boolean;
  /** Signed server-side for the project's owner only (feedback/owner-pass.ts). */
  ownerPass?: string | null;
  /** A client's or viewer's own pass for the site (feedback/member-pass.ts). */
  memberPass?: string | null;
  /** The viewer holds a credential for the fleet's organisation, so a link
   *  to a private repository Loki keeps there opens for them. For everyone
   *  else that link is a 404, and is not shown. */
  viewerMayOpenOrgRepo?: boolean;
  /** The viewer has GitHub connected — where a code handover goes. */
  viewerHasGithub?: boolean;
  /** Arrived straight from accepting an invitation: the guide leads with it. */
  joined?: boolean;
  /** A site kept as a folder, for its owner: its ladder, on the Site tab. */
  folderSite?: FolderSiteView | null;
  /** What each session left for the next one, newest first. Owner only. */
  handoffs?: SessionHandoffEntry[];
};

/**
 * How many of the newest finished runs in a row ran out of time. Two or more
 * is a pattern worth a one-click diagnosis, not something to find by scrolling.
 */
function timeoutStreakOf(runs: ProjectWorkspaceViewProps["dossier"]["runs"]): number {
  const finished = runs.filter((run) => run.finishedAt);
  const other = finished.findIndex((run) => run.outcome !== "timeout");
  return other === -1 ? finished.length : other;
}

/** The OrangeCat page to name first: where it takes money, then its public one. */
function primaryOrangeCatLinkOf(links: ProjectWorkspaceViewProps["dossier"]["orangecatLinks"]) {
  return (
    links.find((link) => link.role === "funding") ??
    links.find((link) => link.role === "public_profile") ??
    links[0]
  );
}

/** What somebody else's project lets this reader do; null on their own. */
function memberRoleOf({ readonly, viewerRole }: ProjectDossier) {
  return readonly && (viewerRole === "client" || viewerRole === "viewer") ? viewerRole : null;
}

export function ProjectWorkspaceView({
  dossier,
  shareAction,
  autoKickoff = false,
  autoInterview = false,
  viewerIsSiteOperator = false,
  ownerPass = null,
  memberPass = null,
  viewerMayOpenOrgRepo = false,
  viewerHasGithub = false,
  joined = false,
  folderSite = null,
  handoffs = [],
}: ProjectWorkspaceViewProps) {
  const { detail, userProject } = dossier;
  const project = detail.project;
  const attrs = detail.attrs;
  const workspaceKey = userProject?.name ?? project.name;
  const links = getDossierProjectLinks(dossier);
  // Loki made and keeps this code (user_projects.code_custody). The person
  // may hold no GitHub account at all, so the page speaks of "the code", not
  // "the repository", and links to GitHub only where they can follow.
  const codeKeptByLoki = userProject?.codeCustody === CODE_CUSTODY.LOKI;
  const showRepoLink = Boolean(links.repo) && (!codeKeptByLoki || viewerMayOpenOrgRepo);
  // A site this studio serves can move to its own domain; the button names the
  // domain once it has one. The box's working register is read as well as the
  // shipped one: an attach writes there first and reaches the release only
  // after its register PR merges.
  const siteAddress = userProject?.liveUrl
    ? siteAddresses(userProject.liveUrl, [...readAppsConf(), ...readAppsConf(studioRepoRoot())])
    : null;
  const healthSignals = getHealthSignals(attrs, detail.attrMeta);
  const health = computeProjectHealth({
    description: project.description,
    gitUrl: userProject?.gitUrl ?? project.gitUrl,
    dirPath: userProject?.dirPath,
    liveUrl: userProject?.liveUrl,
    attrs,
    attrMeta: detail.attrMeta,
  });
  const timeoutStreak = timeoutStreakOf(dossier.runs);
  const latestDevLogEntry = [...(detail.devLog ?? [])].reverse()[0] ?? null;
  const nextStep = answer(latestDevLogEntry?.next) ?? answer(attrs.next_step);
  const primaryOrangeCatLink = primaryOrangeCatLinkOf(dossier.orangecatLinks);
  // One derived answer to "is something being built?", from the runner's last
  // observation and the run ledger. Both the strip at the top of Now and the
  // kickoff gate read it, so they cannot disagree about whether to offer a
  // button — the hero and the strip must never both offer themselves as the
  // way to start this project.
  const buildStatus = deriveBuildStatus({
    state: dossier.state,
    runs: dossier.runs,
    commits: dossier.commits,
    waits: dossier.waits,
    nowMs: dossier.builtAtMs,
  });

  const showKickoff =
    !dossier.readonly &&
    needsKickoff({
      attrs,
      goalCount: detail.linkedGoals.length,
      hasRepo: Boolean(links.repo),
      agentRunning: isBuildActive(buildStatus),
    });

  // Client work stays private until the client agrees (lib/register/client-work.ts),
  // so listing it alone would not show it — say that, and do not invite.
  const clientWork = userProject ? projectIsClientWork(userProject, readAppsConf()) : false;
  const clientConsentAt = consentIso(userProject?.portfolioConsentAt);
  const awaitingClientConsent = clientWork && !clientConsentAt;

  // Ask once, per project, and only when there is something worth showing.
  // The rule is in lib/ so it is testable without a browser or a database.
  // Kickoff / active build owns the page — catalogue consent waits.
  const inviteToCatalogue =
    !awaitingClientConsent &&
    shouldInviteToPublicCatalogue({
      listedPublicly: userProject?.listedPublicly ?? false,
      dismissedAt: userProject?.listingPromptDismissedAt ?? null,
      isActive: userProject?.isActive ?? false,
      gitUrl: userProject?.gitUrl ?? project.gitUrl ?? null,
      readonly: dossier.readonly,
      buildBusy: showKickoff || isBuildActive(buildStatus),
    });

  // Where to go from Overview, as rows: the live site, and a review of it.
  // A closed site answers nobody, so there is no address to offer.
  const openUrl = folderSite?.closed ? null : links.prodUrl;
  const siteHref = openUrl && ownerPass ? ownerSiteUrl(openUrl, ownerPass) : openUrl;
  const shortcuts =
    siteHref || !dossier.readonly ? (
      <List aria-label="Shortcuts">
        {siteHref && openUrl && (
          <ListRow
            href={siteHref}
            external
            icon={Globe}
            title="Open the site"
            secondary={plainWords(openUrl)}
            chevron
          />
        )}
        {folderSite && (
          <ListRow
            href="#site"
            icon={Send}
            title="Share it, or take the next step"
            secondary={folderSiteWords(folderSite.standing, folderSite.notes)}
            chevron
          />
        )}
        {!dossier.readonly && (
          <ListRow
            href={workbenchHref(project.id)}
            icon={LayoutGrid}
            title="Workbench"
            secondary="Say what to change and watch it happen beside the site"
            chevron
            className="max-md:hidden"
          />
        )}
        {/* On a phone the workbench is a menu of what this page already
            offers (the site, View progress); the one thing it adds is the
            agent itself, so the row goes straight there. */}
        {!dossier.readonly && (
          <ListRow
            href={WORKBENCH_PANES.session.pageHref({ id: project.id, workspaceKey })}
            icon={WORKBENCH_PANES.session.icon}
            title={WORKBENCH_PANES.session.label}
            secondary={WORKBENCH_PANES.session.description}
            chevron
            className="md:hidden"
          />
        )}
        {!dossier.readonly && (links.prodUrl || links.repo || userProject?.dirPath) && (
          <ListRow
            href={`/projects/${project.id}/review`}
            icon={Eye}
            title="Review it"
            secondary="See it as visitors do"
            chevron
          />
        )}
      </List>
    ) : null;

  const memberRole = memberRoleOf(dossier);

  return (
    <div className="app-page ui-project-workspace" data-fc-place="tab">
      <AssistantContextBridge
        context={{
          projectId: project.id,
          name: project.name,
          workspaceKey,
          signals: healthSignals.map((signal) => ({
            key: HEALTH_SIGNAL_CONFIG.find((c) => c.kind === signal.kind)?.key ?? signal.kind,
            label: signal.label,
            value: signal.value,
          })),
          nextStep,
          timeoutStreak,
          readonly: dossier.readonly,
        }}
      />
      <ProjectWorkspaceHeader
        projectId={project.id}
        name={projectTitle(project)}
        workspaceKey={workspaceKey}
        readonly={dossier.readonly}
        viewerRole={dossier.viewerRole}
        quiet={showKickoff}
      />

      {memberRole ? (
        <MemberProjectView
          projectId={project.id}
          role={memberRole}
          projectName={projectTitle(project)}
          ownerName={dossier.ownerName}
          liveUrl={userProject?.liveUrl ?? links.prodUrl}
          ownerPass={ownerPass}
          memberPass={memberPass}
          joined={joined}
          ready={dossier.viewerReady}
          status={buildStatus}
          workspaceKey={workspaceKey}
        />
      ) : (
        <ProjectTabs
          tabs={[
            {
              id: "now",
              label: "Overview",
              // The member's ask box (MemberGuide), reached from the header and
              // from Today / Control by /projects/<id>#ask.
              anchors: ["ask", "context", "plan", "changelog"],
              count: healthSignals.length,
              urgent: healthSignals.length > 0,
              content: (
                // A main column and a narrow one beside it on a computer: what
                // is happening, the story and the goals; beside them the ways
                // in and the latest changes. Detail is folded. One column in
                // reading order on a phone.
                <div className="ui-pcols ui-pcols-wide">
                  <div className="ui-pcol">
                    <div className="ui-pcol-part">
                      <ProjectNeedsFixing
                        signals={healthSignals}
                        projectId={project.id}
                        workspaceKey={workspaceKey}
                        readonly={dossier.readonly}
                      />
                      {dossier.readonly && dossier.viewerRole && dossier.viewerRole !== "owner" && (
                        <MemberGuide
                          projectId={project.id}
                          role={dossier.viewerRole}
                          projectName={projectTitle(project)}
                          ownerName={dossier.ownerName}
                          liveUrl={userProject?.liveUrl ?? links.prodUrl}
                          ownerPass={ownerPass}
                          memberPass={memberPass}
                          joined={joined}
                          ready={dossier.viewerReady}
                        />
                      )}
                      <ProjectBuildStatus
                        status={buildStatus}
                        liveUrl={userProject?.liveUrl ?? links.prodUrl}
                        projectId={project.id}
                        workspaceKey={workspaceKey}
                        readonly={dossier.readonly}
                        setupNeeded={showKickoff}
                        hasNextStep={Boolean(nextStep)}
                      />
                      {!dossier.readonly && <ProjectQueue workspaceKey={workspaceKey} />}
                      {/* A site that is a row: what is public, Publish, Undo. Owner only —
                      the /api/sites routes refuse anyone else anyway. */}
                      {dossier.dataSite && !dossier.readonly && (
                        <SitePublishPanel
                          site={dossier.dataSite}
                          previewUrl={sitePreviewUrl(dossier.dataSite.id)}
                          publicUrl={`https://${dossier.dataSite.slug}.${sitesBaseDomain()}`}
                        />
                      )}
                      {/* While it builds, "Building now · View progress" already
                      answers what happens next; a second answer under it
                      is the same question twice. */}
                      {!showKickoff && !isBuildActive(buildStatus) && (
                        <NextSection
                          dossier={dossier}
                          interactive={false}
                          showGoals={false}
                          ownerView={!dossier.readonly}
                        />
                      )}
                      {!dossier.readonly && (!showKickoff || autoInterview) && (
                        <ProjectInterview
                          projectId={project.id}
                          needed={needsInterview({ attrs })}
                          planned={planInterview({ attrs }).map((field) => field.id)}
                          autoStart={autoInterview}
                          kickoffHref={kickoffAutoHref(`/projects/${project.id}`)}
                        />
                      )}
                      {!dossier.readonly && !autoInterview && (
                        <ProjectKickoff
                          projectId={project.id}
                          projectName={project.name}
                          workspaceKey={workspaceKey}
                          description={cleanDescription(project.description)}
                          attrs={attrs}
                          goalCount={detail.linkedGoals.length}
                          hasRepo={Boolean(links.repo)}
                          mayMakeRepo={viewerIsSiteOperator}
                          needed={showKickoff}
                          autoStart={autoKickoff}
                          interviewHref={
                            needsInterview({ attrs }) ? `/projects/${project.id}?interview=1` : null
                          }
                          firstTarget={
                            detail.linkedGoals
                              .slice()
                              .sort(
                                (a, b) =>
                                  (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
                              )
                              .find((g) => (g.progress ?? 0) < 100)?.title ?? null
                          }
                        />
                      )}
                      {showKickoff && <KitPlanPreview dossier={dossier} clientWork={clientWork} />}
                    </div>
                    {/* The project's story: why it exists, who it is for, what
                      it does. Every dispatch briefs the AI tool from these
                      fields, so this is where an owner TELLS the project. It
                      was a tab ("Context", then "Story"); the redesign puts
                      it on the Overview (PRD 9C.3), under its own heading, and
                      #context still opens it. */}
                    <div id="context" className="ui-ptab-part order-3">
                      <SectionHeading title="Story" />
                      <ProjectIdentitySettings
                        projectId={project.id}
                        userProjectId={userProject?.id ?? null}
                        description={cleanDescription(project.description)}
                        status={attrs.status ?? null}
                        health={health}
                        readonly={dossier.readonly}
                      />
                      <ProjectContextEditor
                        projectId={project.id}
                        projectName={workspaceKey}
                        attrs={attrs}
                        attrMeta={detail.attrMeta}
                        gitUrl={userProject?.gitUrl ?? project.gitUrl ?? null}
                        resources={detail.resources ?? []}
                        readonly={dossier.readonly}
                        mayPropose={dossier.viewerRole === "editor"}
                      />
                      <div className="mt-3">
                        <ProjectBuiltFrom
                          userProjectId={userProject?.id ?? null}
                          hasRepo={Boolean(userProject?.gitUrl)}
                          readonly={dossier.readonly || !ownerPass}
                        />
                        {userProject && (
                          <ProjectPlannedKits
                            ownerId={dossier.ownerId}
                            entityProjectId={project.id}
                            userProjectId={userProject.id}
                            plan={userProject.kitPlan ?? null}
                          />
                        )}
                      </div>
                      {!dossier.readonly && (
                        <div className="mt-7">
                          {/* Fields that may be stale, with the fix one click away
                              (redesign PRD R21.1). Empty when none is. */}
                          <ProjectStaleFields
                            projectId={project.id}
                            fields={staleFields(detail.attrMeta, dossier.builtAtMs)}
                            now={dossier.builtAtMs}
                          />
                        </div>
                      )}
                      <div className="mt-3">
                        <Fold
                          title="Flags"
                          note={healthSignals.length ? String(healthSignals.length) : "None raised"}
                        >
                          <ProjectFlags
                            projectId={project.id}
                            attrs={attrs}
                            attrMeta={detail.attrMeta}
                            readonly={dossier.readonly}
                          />
                        </Fold>
                      </div>
                    </div>
                    <div id="plan" className="ui-ptab-part order-4">
                      <SectionHeading title="Goals" />
                      <ProjectPlanSection
                        projectId={project.id}
                        projectName={project.name}
                        attrs={attrs}
                        goals={detail.linkedGoals}
                        readonly={dossier.readonly}
                      />
                    </div>
                  </div>
                  <div className="ui-pcol">
                    <div className="order-2">{shortcuts}</div>
                    {/* What was built, when, by which AI tool (PRD 9C.3): from
                      commits, runs and reports, never typed. */}
                    <div id="changelog" className="ui-ptab-part order-5">
                      <SectionHeading title="Changelog" />
                      <ProjectChangelog
                        dossier={dossier}
                        runHref={
                          dossier.readonly
                            ? undefined
                            : (runId) => `/projects/${project.id}/watch?run=${runId}`
                        }
                        planHref="#prd"
                      />
                      <ProjectHandoffs entries={handoffs} />
                    </div>
                  </div>
                </div>
              ),
            },
            {
              // The project's PRD as a checklist whose statuses come from
              // evidence (redesign PRD 9A). Second, after Overview: it is the
              // answer to "what is built and what is not".
              id: "prd",
              label: PRD_COPY.tab,
              content: (
                <PrdTab
                  projectId={project.id}
                  // Only someone who may start work here is offered "Start a
                  // session for this item".
                  startIn={dossier.readonly ? null : (userProject?.name ?? project.name)}
                />
              ),
            },
            {
              // Every session of this project, with its true state, its AI
              // tool and the machine by its own name (redesign PRD 6.4).
              id: "sessions",
              label: "Sessions",
              // What happened was a tab of its own ("Activity"); links to
              // #activity open this tab at that place.
              anchors: ["activity", "asked"],
              content: (
                <div className="ui-pcols">
                  <div className="ui-pcol">
                    <ProjectSessions
                      buildHref={dossier.readonly ? null : `/projects/${project.id}/control`}
                      projectKeys={[project.name, userProject?.name].filter((key): key is string =>
                        Boolean(key),
                      )}
                    />
                  </div>
                  <div className="ui-pcol">
                    <div id="asked" className="ui-ptab-part">
                      <SectionHeading title="What was asked" />
                      <PromptHistory projectId={project.id} />
                    </div>
                    {!dossier.readonly && userProject?.gitUrl && (
                      <ProjectSlowdowns userProjectId={userProject.id} />
                    )}
                    <div id="activity" className="ui-ptab-part">
                      <SectionHeading title="What happened" />
                      <ProjectWhatHappened
                        dossier={dossier}
                        projectId={project.id}
                        fundingUrl={primaryOrangeCatLink?.publicUrl ?? null}
                      />
                    </div>
                  </div>
                </div>
              ),
            },
            ...(dossier.readonly
              ? []
              : [
                  {
                    // The live site, the pages of the last walk through it and
                    // what was found (redesign PRD 6.4). The owner's: a walk
                    // can ask for fixes.
                    id: "site",
                    label: "Site",
                    content: (
                      <div className="space-y-6">
                        {folderSite && (
                          <FolderSiteLadder
                            projectId={project.id}
                            name={projectTitle(project)}
                            site={folderSite}
                          />
                        )}
                        {!folderSite?.closed && <ProjectSite projectId={project.id} />}
                      </div>
                    ),
                  },
                ]),
            ...(!dossier.canEditFeedback
              ? []
              : [
                  {
                    id: "feedback",
                    label: "Feedback",
                    content: (
                      <ProjectFeedbackSection projectId={project.id} projectName={project.name} />
                    ),
                  },
                ]),
            ...(dossier.readonly
              ? []
              : [
                  // Who else is in it and what is public (redesign PRD 6.4,
                  // sheet `pages-project-share-*`). It was "People"; links to
                  // #people still open it.
                  {
                    id: "share",
                    label: "Share",
                    anchors: ["people"],
                    content: (
                      <div className="ui-pcols">
                        <div className="ui-pcol">
                          <ProjectMembersPanel
                            projectId={project.id}
                            projectName={projectTitle(project)}
                            defaultRole={userProject?.clientWork ? "client" : "viewer"}
                          />
                        </div>
                        <div className="ui-pcol">
                          {/* What is public, and to whom (it sat in Settings). */}
                          <div className="ui-ptab-part">
                            <SectionHeading title="What is public" />
                            <ProjectPublishingSettings
                              projectId={project.id}
                              userProject={userProject}
                              clientWork={clientWork}
                              clientConsentAt={clientConsentAt}
                              awaitingClientConsent={awaitingClientConsent}
                              viewerIsSiteOperator={viewerIsSiteOperator}
                              shareAction={shareAction}
                            />
                            {inviteToCatalogue && (
                              <ProjectListingInvitation projectId={project.id} />
                            )}
                          </div>
                        </div>
                      </div>
                    ),
                  },
                  {
                    id: "settings",
                    label: "Settings",
                    content: (
                      <div className="ui-pcols">
                        <div className="ui-pcol">
                          <ProjectConnectionsSection
                            projectId={project.id}
                            userProjectId={userProject?.id ?? null}
                            liveUrl={openUrl}
                            repoUrl={showRepoLink ? links.repo : null}
                            hasRepo={Boolean(links.repo)}
                            ownerPass={ownerPass}
                            siteAddress={siteAddress}
                          />
                          {userProject && (
                            <ProjectRunsOn
                              userProjectId={userProject.id}
                              builderPref={userProject.builderPref}
                              machinePref={userProject.machinePref}
                              agentPref={userProject.agentPref}
                              modelPref={userProject.modelPref}
                            />
                          )}
                          {userProject && links.repo && (
                            <ProjectChecksPlace projectId={project.id} startIn={userProject.name} />
                          )}
                        </div>
                        <div className="ui-pcol">
                          <ProjectSettingsPanel
                            projectId={project.id}
                            projectName={project.name}
                            hasRepo={Boolean(links.repo)}
                            repoUrl={links.repo}
                            hasLocalPath={Boolean(userProject?.dirPath)}
                            liveUrl={userProject?.liveUrl ?? links.prodUrl}
                            codeKeptByLoki={codeKeptByLoki}
                            isFolderSite={Boolean(folderSite)}
                            hasGithub={viewerHasGithub}
                          />
                        </div>
                      </div>
                    ),
                  },
                ]),
          ]}
        />
      )}
    </div>
  );
}
