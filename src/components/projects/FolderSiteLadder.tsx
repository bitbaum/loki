"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AppWindow,
  Archive,
  ExternalLink,
  GitBranch,
  Globe,
  Link2,
  Loader2,
  Lock,
  Send,
  type LucideIcon,
} from "lucide-react";
import { SiteGraduate } from "@/components/sites/SiteGraduate";
import { Fold } from "@/components/ui/fold";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { postJson } from "@/lib/api/fetch";
import type { FolderSiteView } from "@/lib/previews/ladder-view";
import {
  folderSiteWords,
  type FOLDER_SITE_STEPS,
  type LadderRungId,
} from "@/lib/previews/standing";
import { OwnDomainButton } from "./OwnDomainButton";
import { SiteShareRows } from "./SiteShareRows";

const RUNG: Record<LadderRungId, { icon: LucideIcon; title: string; what: string }> = {
  private: { icon: Lock, title: "Private", what: "Opens with a link or a code you give out" },
  online: { icon: Globe, title: "Online", what: "Anyone can open it and search engines find it" },
  domain: { icon: Link2, title: "Its own domain", what: "The address is a name they own" },
  app: {
    icon: AppWindow,
    title: "Its own app",
    what: "The code is in a private repository on your GitHub, ready for accounts or bookings",
  },
};

/** What the step costs, as far as Loki knows. */
const COST = {
  online: "Costs nothing extra. The address and every change so far stay.",
  domain: "You pay the registrar for the domain. Loki adds nothing.",
} as const;

type Step = (typeof FOLDER_SITE_STEPS)[number];

/**
 * One place for everything that can happen to a site Loki built for someone:
 * where it is now, what the next step adds and costs, and the press that takes
 * it there (PRD compute-continuity R943 to R947). Owner only.
 */
export function FolderSiteLadder({
  projectId,
  name,
  site,
}: {
  projectId: string;
  name: string;
  site: FolderSiteView;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Step | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const take = async (step: Step) => {
    if (busy) return;
    setBusy(step);
    setProblem(null);
    const res = await postJson(`/api/projects/${projectId}/folder-site`, { step }).catch(
      () => null,
    );
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(null);
    if (res?.ok) router.refresh();
    else setProblem(body?.error ?? "That did not work. Check your connection and try again.");
  };
  const press = (step: Step, label: string) => (
    <button
      type="button"
      className="ui-btn-primary min-h-11 self-start"
      disabled={busy !== null || Boolean(site.waits)}
      onClick={() => void take(step)}
    >
      {busy === step && <Loader2 className="ui-spinner" aria-hidden />}
      {label}
    </button>
  );
  const graduate = (
    <SiteGraduate
      endpoint={`/api/projects/${projectId}/folder-site/export`}
      returnTo={`/projects/${projectId}#site`}
      onMade={() => router.refresh()}
    />
  );

  return (
    <div className="space-y-6">
      <Section title="Where it stands">
        <p className="mb-2 text-base text-text-primary" role="status">
          {folderSiteWords(site.standing, site.notes)}
        </p>
        <List aria-label="The steps of this site">
          {site.rungs.map(({ id, state }) => (
            <ListRow
              key={id}
              className="ui-ladder-row"
              icon={RUNG[id].icon}
              title={RUNG[id].title}
              secondary={id === "domain" && site.ownDomain ? site.ownDomain : RUNG[id].what}
              status={state === "here" ? "positive" : undefined}
              current={state === "here"}
              trailing={{ here: "Now", done: "Done", next: "Next", later: null }[state]}
            />
          ))}
        </List>
      </Section>

      {problem && (
        <p className="ui-box-error" role="alert">
          {problem}
        </p>
      )}

      {site.closed && (
        <div className="ui-psite-card">
          <p className="text-sm text-text-secondary">
            Nobody can open it, nothing is built on it, and it takes no notes. Its pages and their
            history are kept.
          </p>
          {press("reopen", "Open it again")}
        </div>
      )}

      {(site.next === "online" || site.next === "domain") && (
        <Section title={`Next: ${site.next === "online" ? "put it online" : "its own domain"}`}>
          <div className="ui-psite-card">
            <p className="text-sm text-text-secondary">
              {site.next === "online"
                ? "They said yes? The code goes away, anyone can open the site and search engines may list it."
                : `The site moves to a name they own. ${site.freeHost} keeps working and leads there.`}{" "}
              {COST[site.next]}
            </p>
            {site.waits && <p className="text-sm text-text-primary">{site.waits}</p>}
            {site.next === "online" ? (
              press("publish", "They said yes, put it online")
            ) : (
              <OwnDomainButton projectId={projectId} ownDomain={null} freeHost={site.freeHost} />
            )}
          </div>
        </Section>
      )}
      {site.mayExport &&
        (site.next === "app" ? graduate : <Fold title="It needs to be an app">{graduate}</Fold>)}

      {!site.closed && (
        <Section title="This site">
          <List aria-label="This site">
            <ListRow
              href={site.url}
              external
              icon={ExternalLink}
              title="Open it as a visitor"
              secondary={site.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            />
            <SiteShareRows
              // Started again when it goes online or back: the link it hands
              // out carries a code in one and must not in the other.
              key={site.online ? "online" : "private"}
              projectId={projectId}
              name={name}
              siteUrl={site.url}
              code={site.online ? null : site.code}
              online={site.online}
              onShared={() => !site.sent && void take("sent")}
            />
            {!site.online && !site.sent && (
              <ListRow
                onClick={() => void take("sent")}
                icon={Send}
                title="I sent it another way"
                secondary="Remembers that they have the link"
              />
            )}
            {site.repoUrl && (
              <ListRow
                href={site.repoUrl}
                external
                icon={GitBranch}
                className="ui-ladder-row"
                title="Open the repository"
                secondary="Changes go there now. The site here stays as it is."
              />
            )}
            {site.online && (
              <ListRow
                onClick={() => void take("private")}
                icon={Lock}
                title={busy === "private" ? "Taking it back…" : "Take it back to private"}
                secondary="Only people with the code can open it"
              />
            )}
            {site.mayClose && (
              <ListRow
                onClick={() => void take("close")}
                icon={Archive}
                title={busy === "close" ? "Closing it…" : "Not interested"}
                secondary="Closes the site and keeps it. You can open it again."
              />
            )}
          </List>
          {site.ownDomain && (
            <OwnDomainButton
              projectId={projectId}
              ownDomain={site.ownDomain}
              freeHost={site.freeHost}
            />
          )}
        </Section>
      )}
    </div>
  );
}
