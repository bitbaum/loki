// Local-folder import — the second-most-common project source after GitHub.
// Users paste a one-liner in their terminal; the script scans ~/dev / ~/code /
// ~/Projects / ~/Code, finds git repos, and POSTs them as projects.

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { NewProjectPage } from "@/components/projects/NewProjectPage";
import { CopyableCommand } from "@/components/control/CopyableCommand";
import { APP_URL } from "@/config/brand";

export const metadata = { title: "New project from a computer" };

export default function ImportFromLocalPage() {
  const command = `curl -sS ${APP_URL}/import-from-local.sh \\
  | FC_TOKEN=ck_xxxxxxxxxxxx bash`;
  const customRootsCommand = `FC_ROOTS="$HOME/my-stuff:$HOME/work" FC_TOKEN=ck_... bash <(curl -sS ${APP_URL}/import-from-local.sh)`;

  return (
    <NewProjectPage
      way="computer"
      subtitle="One command finds the code on your computer and adds it"
      next={[
        "The command looks in ~/dev, ~/code, ~/Code and ~/Projects, three folders deep.",
        "Every folder kept with git becomes a project. One you already have is skipped, so running it again is safe.",
        <>
          To work on them, Loki needs{" "}
          <Link href="/download" className="underline underline-offset-2">
            Loki Desktop
          </Link>{" "}
          on that computer.
        </>,
      ]}
    >
      <div className="space-y-6">
        <ol className="space-y-4 text-sm">
          <li>
            <div className="font-medium text-text-primary mb-1">1. Make a token</div>
            <p className="text-text-muted mb-2">
              It is how the command knows the projects are yours.
            </p>
            <Link
              href="/settings#agent"
              className="ui-btn-secondary inline-flex items-center gap-1.5 text-sm"
            >
              Open Settings → Agent tokens
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </li>

          <li>
            <div className="font-medium text-text-primary mb-1">2. Run this command</div>
            <p className="text-text-muted mb-2">
              Replace{" "}
              <code className="px-1 rounded bg-surface-base text-text-primary">
                ck_xxxxxxxxxxxx
              </code>{" "}
              with your token, then paste it into a terminal:
            </p>
            <CopyableCommand command={command} />
          </li>

          <li>
            <div className="font-medium text-text-primary mb-1">3. Open them</div>
            <p className="text-text-muted">
              The command says how many it added, and they are in{" "}
              <Link href="/projects" className="text-accent-text underline">
                Projects
              </Link>
              .
            </p>
          </li>
        </ol>

        <div className="pt-3 border-t border-border-subtle text-xs text-text-tertiary">
          <p className="mb-1">
            <span className="font-medium text-text-secondary">Code somewhere else?</span> Name the
            folders:
          </p>
          <code className="block p-2 rounded bg-surface-base text-text-secondary overflow-x-auto">
            {customRootsCommand}
          </code>
        </div>
      </div>
    </NewProjectPage>
  );
}
