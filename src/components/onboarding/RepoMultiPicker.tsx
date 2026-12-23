"use client";

import { useState, useMemo } from "react";
import { Loader2, Check } from "lucide-react";
import { LinkGithubButton } from "./LinkGithubButton";
import { RepoRow, useGithubRepos } from "./repo-list";
import type { GitHubRepo } from "@/app/api/github/repos/route";
import { rankByQuery, type SearchSpec } from "@/lib/search";

const REPO_SEARCH_SPEC: SearchSpec<GitHubRepo> = {
  fields: [
    { name: "name", get: (r) => r.name },
    { name: "description", get: (r) => r.description },
  ],
};

type Props = {
  onSelectionChange: (selectedIds: number[]) => void;
  /** Optional filter — show only repos whose name or description matches, best match first. */
  filter?: string;
};

export function RepoMultiPicker({ onSelectionChange, filter = "" }: Props) {
  const { repos, hasGithub, loading, error } = useGithubRepos();
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // One slip in a repo's name still finds it, best match first.
  const visibleRepos = useMemo(() => rankByQuery(repos, REPO_SEARCH_SPEC, filter), [repos, filter]);

  function toggle(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onSelectionChange(Array.from(next));
      return next;
    });
  }

  function selectAll() {
    const all = new Set(visibleRepos.map((r) => r.id));
    setSelectedIds(all);
    onSelectionChange(Array.from(all));
  }

  function selectNone() {
    setSelectedIds(new Set());
    onSelectionChange([]);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="ui-auth-spinner-sm" />
      </div>
    );
  }

  if (hasGithub === false) {
    return (
      <div className="flex flex-col items-start gap-4 py-6">
        <div>
          <p className="ui-page-subtitle">No GitHub account linked yet.</p>
          <p className="ui-text-muted">
            Connect your GitHub here and you&apos;ll come right back to this page with your repos
            listed — no need to sign out.
          </p>
        </div>
        <LinkGithubButton callbackUrl="/control/import" />
      </div>
    );
  }

  if (repos.length === 0) {
    return (
      <div className="ui-empty-page">
        <p className="ui-page-subtitle">No code found on GitHub.</p>
        <p className="ui-text-muted">{error || "GitHub showed Loki nothing you own."}</p>
        <GithubAccessLink />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-sm">
        <span className="text-text-muted">
          {selectedIds.size} of {visibleRepos.length} selected
          {filter && visibleRepos.length !== repos.length && (
            <> ({repos.length - visibleRepos.length} hidden by filter)</>
          )}
        </span>
        <div className="flex gap-2">
          <button type="button" onClick={selectAll} className="ui-btn-ghost ui-btn-xs ui-tap">
            Select all
          </button>
          <button type="button" onClick={selectNone} className="ui-btn-ghost ui-btn-xs ui-tap">
            Clear
          </button>
        </div>
      </div>

      <div className="ui-auth-repo-scroll">
        {visibleRepos.map((repo) => {
          const isSelected = selectedIds.has(repo.id);
          return (
            <RepoRow
              key={repo.id}
              repo={repo}
              selected={isSelected}
              onClick={() => toggle(repo.id)}
              lead={
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                    isSelected ? "border-accent-primary bg-accent-primary" : "border-border-default"
                  }`}
                  aria-hidden
                >
                  {isSelected && <Check className="h-3 w-3 text-on-accent" />}
                </span>
              }
            />
          );
        })}
      </div>
      <GithubAccessLink />
    </div>
  );
}

/**
 * The way forward when a repository is missing — usually one in an
 * organisation that has not granted Loki access. GitHub's own page for the
 * apps you have authorised is where that is granted.
 */
function GithubAccessLink() {
  return (
    <p className="text-sm text-text-muted">
      Missing one?{" "}
      <a
        href="https://github.com/settings/applications"
        target="_blank"
        rel="noreferrer"
        className="ui-tap inline-flex items-center underline underline-offset-2"
      >
        Give Loki access on GitHub
      </a>
    </p>
  );
}
