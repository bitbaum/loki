import { Eye, Globe, LayoutGrid, Send } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { WORKBENCH_PANES, workbenchHref } from "@/config/workbench";
import type { FolderSiteView } from "@/lib/previews/ladder-view";
import { folderSiteWords } from "@/lib/previews/standing";
import { plainWords } from "@/lib/project-display";
import { ownerSiteUrl } from "../../../widget/owner-pass";

/** Where to go from Overview, as rows: the live site, and a review of it. */
export function ProjectShortcuts({
  projectId,
  workspaceKey,
  openUrl,
  ownerPass,
  folderSite,
  readonly,
  reviewable,
}: {
  projectId: string;
  workspaceKey: string;
  /** The site's address; null when there is none that answers. */
  openUrl: string | null;
  ownerPass: string | null;
  folderSite: FolderSiteView | null;
  readonly: boolean;
  /** There is a site, a repository or a folder to look at. */
  reviewable: boolean;
}) {
  if (!openUrl && readonly) return null;
  return (
    <List aria-label="Shortcuts">
      {openUrl && (
        <ListRow
          href={ownerPass ? ownerSiteUrl(openUrl, ownerPass) : openUrl}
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
      {!readonly && (
        <ListRow
          href={workbenchHref(projectId)}
          icon={LayoutGrid}
          title="Workbench"
          secondary="Say what to change and watch it happen beside the site"
          chevron
          className="max-md:hidden"
        />
      )}
      {/* On a phone the workbench is a menu of what this page already offers
          (the site, View progress); the one thing it adds is the agent
          itself, so the row goes straight there. */}
      {!readonly && (
        <ListRow
          href={WORKBENCH_PANES.session.pageHref({ id: projectId, workspaceKey })}
          icon={WORKBENCH_PANES.session.icon}
          title={WORKBENCH_PANES.session.label}
          secondary={WORKBENCH_PANES.session.description}
          chevron
          className="md:hidden"
        />
      )}
      {!readonly && reviewable && (
        <ListRow
          href={`/projects/${projectId}/review`}
          icon={Eye}
          title="Review it"
          secondary="See it as visitors do"
          chevron
        />
      )}
    </List>
  );
}
