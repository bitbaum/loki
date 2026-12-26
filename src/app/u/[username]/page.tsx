import { listShippedTimes } from "@/db/queries/orchestration-runs";
import { publicRunsOnly, shippingStats, shippingWords } from "@/lib/profile-shipping";
import { profileView } from "@/lib/profile-visibility";
import { getSessionUserId } from "@/lib/session";
import { startAction } from "@/lib/public-story";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { ProfileVisibility } from "@/components/public/ProfileVisibility";
import { cache } from "react";
import { getUserByUsername } from "@/db/queries/users";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/shared/Avatar";
import { APP_TAGLINE, APP_NAME } from "@/config/brand";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { getPublicProjects } from "@/db/queries/user-projects";
import { getRecentOrchestrationRuns } from "@/db/queries/today";
import { listThoughts } from "@/lib/thoughts-content";
import { projectTitle } from "@/lib/project-display";
import { profileProject } from "@/lib/register/public-profile";
import { compactRelativeDate, longDate } from "@/lib/dates";
import { ORCH_STATE } from "@/lib/orchestration/contract";

// Deduplicate the user lookup across generateMetadata + the page component.
// Both run in the same request; React cache() collapses them to one DB query.
const getUser = cache(getUserByUsername);
const getViewerId = cache(getSessionUserId);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const user = await getUser(username);
  // Root layout's title template appends "— Loki" — don't double it here.
  // A private profile answers as if there were none, name included.
  if (!user || profileView(user, await getViewerId()) === "hidden") return { title: "Not Found" };
  return {
    ...(user.profilePublic ? {} : { robots: { index: false } }),
    title: user.name ?? username,
    description: `${user.name ?? username}'s builder profile on ${APP_NAME}`,
  };
}

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const user = await getUser(username);
  if (!user) notFound();
  const view = profileView(user, await getViewerId());
  if (view === "hidden") notFound();
  const start = startAction(signupsOpen());

  // Hierarchy, not 18 equal cards — lead with what the operator featured, then
  // fall back to the owner's own ordering (position, then age) that
  // getPublicProjects already applies.
  //
  // This replaced a hardcoded FLAGSHIPS = ["loki", "orangecat"], which sorted
  // EVERY tenant's profile by two of the founder's project names: on anyone
  // else's page it did nothing, and on the page of a user who happened to name
  // a project "loki" it silently promoted it. A profile's hierarchy has to come
  // from data about that profile, not from two names compiled into the page.
  const projects = [...(await getPublicProjects(user.id))].sort(
    (a, b) => Number(Boolean(b.featuredAt)) - Number(Boolean(a.featuredAt)),
  );

  // What the page prints of them; the rows themselves never reach the markup.
  const cards = projects.map(profileProject);

  // Only show filesystem-based essays on the site owner's profile.
  // Team member profiles have no associated authored content.
  const allThoughts = user.isDefault ? listThoughts() : [];
  const recentThoughts = allThoughts
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 4);

  // Fleet liveness — recent agent runs. Public-safe: project + coarse state +
  // time only, never the run summary. This is what a repo list / Linktree can't show.
  // Only runs on projects this page shows: a run on a project that is not
  // public (client work without consent, a project with no public face) put
  // that project's name on a public page.
  const publicNames = projects.map((p) => p.name);
  const recentRuns = publicRunsOnly(
    (await getRecentOrchestrationRuns(user.id, 168, 40).catch(() => [])).filter(
      (r) => r.finishedAt && r.state !== ORCH_STATE.ERROR,
    ),
    publicNames,
  ).slice(0, 6);
  // Shipping, counted by Loki from finished work on the public projects
  // (redesign PRD 6.9.1): never typed.
  const now = new Date();
  const shipping = shippingStats({
    shippedAt: await listShippedTimes(
      user.id,
      publicNames,
      new Date(now.getTime() - 12 * 7 * 24 * 3_600_000),
    ).catch(() => []),
    now,
  });

  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-profile">
        {view === "owner" && <ProfileVisibility isPublic={user.profilePublic} />}
        {/* Profile header */}
        <header className="ui-profile-head">
          <Avatar src={user.image} name={user.name ?? username} size="lg" />
          <h1>{user.name ?? username}</h1>
          <p>
            @{username} · builds with {APP_NAME}
          </p>
        </header>

        {projects.length > 0 && (
          <dl className="ui-profile-figures">
            <div>
              <dt>Public projects</dt>
              <dd>{projects.length}</dd>
            </div>
            <div>
              <dt>Shipped in 30 days</dt>
              <dd>{shipping.shipped30}</dd>
            </div>
          </dl>
        )}

        <div className="ui-pcols ui-pcols-wide">
          <div className="flex min-w-0 flex-col gap-10">
            {/* Building */}
            <section>
              <h2 className="ui-profile-title">Building</h2>
              {projects.length === 0 ? (
                <p className="text-sm text-text-tertiary">No public projects yet.</p>
              ) : (
                <div className="ui-profile-projects">
                  {cards.map((project) => {
                    const card = (
                      <>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-text-primary">{project.title}</span>
                          {project.repo && (
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                          )}
                        </div>
                        {project.what && (
                          <p className="mt-1 text-sm text-text-secondary line-clamp-2">
                            {project.what}
                          </p>
                        )}
                        {project.stack.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {project.stack.map((tech, i) => (
                              <span key={i} className="ui-tag ui-tag-neutral">
                                {tech}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    );
                    return project.repo ? (
                      <a
                        key={project.id}
                        href={project.repo}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ui-card-shell block p-4 transition-colors hover:bg-surface-raised"
                      >
                        {card}
                      </a>
                    ) : (
                      <div key={project.id} className="ui-card-shell p-4">
                        {card}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Writing */}
            {recentThoughts.length > 0 && (
              <section>
                <h2 className="ui-profile-title">Writing</h2>
                <div className="ui-profile-projects">
                  {recentThoughts.map((article) => (
                    <Link
                      key={article.slug}
                      href={`/thoughts/${article.slug}`}
                      className="ui-card-shell block p-4 transition-colors hover:bg-surface-raised"
                    >
                      <p className="text-xs text-text-muted mb-1">
                        {longDate(article.publishedAt)}
                      </p>
                      <p className="font-medium text-text-primary">{article.title}</p>
                      {article.summary && (
                        <p className="mt-1 text-sm text-text-secondary line-clamp-2">
                          {article.summary}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {article.tags.map((tag) => (
                          <span key={tag} className="ui-tag ui-tag-neutral">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </Link>
                  ))}
                </div>
                {allThoughts.length > 4 && (
                  <Link
                    href="/thoughts"
                    className="mt-3 inline-block text-sm text-accent-text hover:text-accent-hover transition-colors"
                  >
                    View all {allThoughts.length} essays →
                  </Link>
                )}
              </section>
            )}
          </div>
          <aside className="flex min-w-0 flex-col gap-4">
            {/* Shipping: counted, with where the count comes from. Absent when
            there is no public project to count for. */}
            {projects.length > 0 && (
              <section className="ui-profile-card" aria-labelledby="shipping-title">
                <h2 id="shipping-title">Shipped, last 12 weeks</h2>
                {/* Twelve weeks, oldest first. The words say the same for someone
                who cannot see the bars. */}
                <div className="ui-profile-weeks" role="img" aria-label={shippingWords(shipping)}>
                  {shipping.weeks.map((count, i) => (
                    <span
                      key={i}
                      className={
                        count > 0 ? "ui-profile-week ui-profile-week-on" : "ui-profile-week"
                      }
                      style={{
                        height: `${shipping.peak > 0 ? Math.max(8, (count / shipping.peak) * 100) : 8}%`,
                      }}
                    />
                  ))}
                </div>
                <p className="ui-profile-span" aria-hidden="true">
                  <span>12 weeks ago</span>
                  <span>This week</span>
                </p>
                <p className="mt-3 text-xs text-text-tertiary">
                  {shippingWords(shipping)} Counted by {APP_NAME} from work that finished on these
                  public projects.
                </p>
              </section>
            )}

            {/* Fleet activity — recent agent runs. The differentiator: a builder
            profile that shows the fleet is actually alive, not just a repo list.
            Public-safe: project + coarse state + time, never the run summary. */}
            {recentRuns.length > 0 && (
              <section className="ui-profile-card">
                <h2>Work updates</h2>
                <div className="divide-y divide-border-subtle">
                  {recentRuns.map((run) => (
                    <div key={run.id} className="flex items-center gap-3 py-3">
                      <span className="ui-dot-positive shrink-0" />
                      <span className="min-w-0 truncate text-sm text-text-primary">
                        {projectTitle({ name: run.projectKey })}
                      </span>
                      <span className="shrink-0 text-xs text-text-tertiary">Finished</span>
                      <span className="ml-auto shrink-0 text-xs text-text-muted">
                        {run.finishedAt ? compactRelativeDate(run.finishedAt) : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </aside>
        </div>

        {/* A visitor's way forward, in the words every public page uses. */}
        {view === "visitor" && (
          <footer className="mt-16 border-t border-border-subtle pt-8">
            <p className="text-sm text-text-tertiary">
              {APP_NAME} · {APP_TAGLINE}
            </p>
            <Link href={start.href} className="ui-public-text-link mt-1">
              {start.label}
            </Link>
          </footer>
        )}
      </main>
    </PublicSurface>
  );
}
