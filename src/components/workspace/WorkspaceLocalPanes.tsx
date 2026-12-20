"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  FileCode2,
  Folder,
  GitBranch,
  MessageSquarePlus,
  RotateCw,
  Send,
} from "lucide-react";
import type {
  DesktopLocalFileEntry,
  DesktopLocalGitDiff,
  LocalDevProject,
} from "@/components/desktop/types";
import type { FixTarget } from "@/lib/browser-fix";
import { LOKI_PREFILL_EVENT } from "@/lib/client-events";

function useLocalRepos() {
  const [repos, setRepos] = useState<LocalDevProject[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [loaded, setLoaded] = useState(false);

  const hasLocalWorkspace =
    typeof window !== "undefined" &&
    Boolean(window.fleetRunner?.localWorkspace) &&
    Boolean(window.fleetRunner?.getLocalDevProjects);

  useEffect(() => {
    if (!hasLocalWorkspace) return;
    let alive = true;
    void window.fleetRunner?.getLocalDevProjects?.().then((res) => {
      if (!alive) return;
      const list = res?.projects ?? [];
      setRepos(list);
      if (list[0]?.path) setSelected((prev) => prev || list[0]!.path);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [hasLocalWorkspace]);

  return { repos, selected, setSelected, loaded, hasLocalWorkspace };
}

function DesktopRequiredHint({ title }: { title: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-xs text-text-secondary">
      <p className="text-sm font-medium text-text-primary">{title} needs Loki Desktop</p>
      <p className="max-w-xs text-text-tertiary">
        Open this workspace in Loki Desktop to inspect local git diffs and browse repository files
        instantly beside your agents.
      </p>
      <Link href="/projects" className="ui-btn-secondary min-h-8 px-3 text-xs">
        Open Projects
      </Link>
    </div>
  );
}

/**
 * Native local Git Diff & Code Review tab for Loki Desktop.
 * Shows live uncommitted changes in any local repo and lets you send the diff
 * straight to your active agent or Loki chat in one click.
 */
export function DiffTabPane({ fix }: { fix?: FixTarget }) {
  const { repos, selected, setSelected, loaded, hasLocalWorkspace } = useLocalRepos();
  const [result, setResult] = useState<DesktopLocalGitDiff | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (repoPath: string) => {
    if (!repoPath || !window.fleetRunner?.localWorkspace) return;
    setLoading(true);
    try {
      const next = await window.fleetRunner.localWorkspace.gitDiff(repoPath);
      setResult(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selected || !window.fleetRunner?.localWorkspace) return;
    let alive = true;
    void window.fleetRunner.localWorkspace.gitDiff(selected).then((next) => {
      if (alive) setResult(next);
    });
    return () => {
      alive = false;
    };
  }, [selected]);

  if (!hasLocalWorkspace) return <DesktopRequiredHint title="Local Diff Review" />;

  const sendToAgent = async () => {
    if (!result || !result.ok) return;
    const repoName = repos.find((r) => r.path === selected)?.name ?? selected;
    const excerpt = result.diff.slice(0, 4000);
    const prompt = [
      `Review my uncommitted diff in ${repoName} (branch ${result.branch}):`,
      result.diffStat ? `\n${result.diffStat}\n` : "",
      excerpt ? "```diff\n" + excerpt + "\n```" : "No diff content.",
    ].join("\n");
    if (fix) await fix.send(prompt);
    else window.dispatchEvent(new CustomEvent(LOKI_PREFILL_EVENT, { detail: { text: prompt } }));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2">
        <select
          aria-label="Select local repository"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-xs text-text-primary focus:border-accent-primary focus:outline-none"
        >
          {repos.length === 0 && (
            <option value="">{loaded ? "No local repos found" : "Scanning…"}</option>
          )}
          {repos.map((r) => (
            <option key={r.path} value={r.path}>
              {r.name}
            </option>
          ))}
        </select>
        {result?.branch && (
          <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-text-secondary">
            <GitBranch className="h-3 w-3" aria-hidden="true" />
            {result.branch}
          </span>
        )}
        <button
          type="button"
          onClick={() => void refresh(selected)}
          disabled={loading || !selected}
          className="ui-btn-ghost min-h-7 px-2 text-xs"
          aria-label="Refresh diff"
        >
          <RotateCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
        {result?.ok && result.diff.trim() && (
          <button
            type="button"
            onClick={() => void sendToAgent()}
            className="ui-btn-primary min-h-7 gap-1 px-2.5 text-xs"
          >
            <Send className="h-3 w-3" aria-hidden="true" />
            Send diff
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {result && !result.ok && <p className="text-status-negative">{result.error}</p>}
        {result?.ok && result.statusLines.length === 0 && !result.diff.trim() && (
          <p className="text-text-tertiary">Working tree is clean on {result.branch}.</p>
        )}
        {result?.ok && result.statusLines.length > 0 && (
          <div className="mb-3 rounded-lg border border-border-subtle bg-surface-elevated p-2 font-mono">
            {result.statusLines.map((line, i) => (
              <div key={i} className="truncate text-text-secondary">
                {line}
              </div>
            ))}
          </div>
        )}
        {result?.ok && result.diff.trim() && (
          <pre className="overflow-x-auto rounded-lg border border-border-subtle bg-surface-base p-2.5 font-mono leading-relaxed">
            {result.diff.split("\n").map((line, idx) => {
              const tone =
                line.startsWith("+") && !line.startsWith("+++")
                  ? "text-status-positive"
                  : line.startsWith("-") && !line.startsWith("---")
                    ? "text-status-negative"
                    : line.startsWith("@@")
                      ? "text-accent-primary"
                      : "text-text-secondary";
              return (
                <div key={idx} className={tone}>
                  {line || " "}
                </div>
              );
            })}
          </pre>
        )}
        {result?.truncated && (
          <p className="mt-2 text-text-tertiary">Diff output truncated at 64 KB.</p>
        )}
      </div>
    </div>
  );
}

/**
 * Native local File Explorer & Preview tab for Loki Desktop.
 * Browse any local repository and attach file paths or excerpts directly to chat.
 */
export function FilesTabPane() {
  const { repos, selected, setSelected, loaded, hasLocalWorkspace } = useLocalRepos();
  const [dir, setDir] = useState("");
  const [entries, setEntries] = useState<DesktopLocalFileEntry[]>([]);
  const [activeFile, setActiveFile] = useState<{
    path: string;
    content: string;
    truncated: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDir = useCallback(async (repoPath: string, relDir: string) => {
    if (!repoPath || !window.fleetRunner?.localWorkspace) return;
    setError(null);
    const res = await window.fleetRunner.localWorkspace.listFiles(repoPath, relDir);
    if (!res.ok) {
      setError(res.error ?? "Could not list files.");
      setEntries([]);
    } else {
      setDir(res.dir);
      setEntries(res.entries);
    }
  }, []);

  useEffect(() => {
    if (!selected) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resetting preview when repo changes
    setActiveFile(null);
    void loadDir(selected, "");
  }, [selected, loadDir]);

  if (!hasLocalWorkspace) return <DesktopRequiredHint title="Local Files" />;

  const openFile = async (relPath: string) => {
    if (!selected || !window.fleetRunner?.localWorkspace) return;
    setError(null);
    const res = await window.fleetRunner.localWorkspace.readFile(selected, relPath);
    if (!res.ok) {
      setError(res.error ?? "Could not read file.");
    } else {
      setActiveFile({ path: res.path, content: res.content, truncated: res.truncated });
    }
  };

  const attachFileToChat = () => {
    if (!activeFile) return;
    const repoName = repos.find((r) => r.path === selected)?.name ?? selected;
    const prompt = `Look at ${repoName}/${activeFile.path}:\n\n\`\`\`\n${activeFile.content.slice(0, 3000)}\n\`\`\``;
    window.dispatchEvent(new CustomEvent(LOKI_PREFILL_EVENT, { detail: { text: prompt } }));
  };

  const parentDir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
        <select
          aria-label="Select local repository"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-1 text-xs text-text-primary focus:border-accent-primary focus:outline-none"
        >
          {repos.length === 0 && (
            <option value="">{loaded ? "No local repos found" : "Scanning…"}</option>
          )}
          {repos.map((r) => (
            <option key={r.path} value={r.path}>
              {r.name}
            </option>
          ))}
        </select>
        {activeFile && (
          <button
            type="button"
            onClick={attachFileToChat}
            className="ui-btn-primary min-h-7 gap-1 px-2.5 text-xs"
          >
            <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
            Ask about file
          </button>
        )}
      </div>

      {error && <p className="px-3 pt-2 text-status-negative">{error}</p>}

      {activeFile ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-1.5 text-text-secondary">
            <button
              type="button"
              onClick={() => setActiveFile(null)}
              className="ui-btn-ghost min-h-7 gap-1 px-2 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </button>
            <span className="truncate font-mono text-text-primary">{activeFile.path}</span>
          </div>
          <pre className="min-h-0 flex-1 overflow-auto bg-surface-base p-3 font-mono leading-relaxed text-text-secondary">
            {activeFile.content}
          </pre>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {dir && (
            <button
              type="button"
              onClick={() => void loadDir(selected, parentDir)}
              className="mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-text-secondary hover:bg-surface-hover"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.. ({dir})</span>
            </button>
          )}
          {entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              onClick={() =>
                entry.kind === "dir"
                  ? void loadDir(selected, entry.path)
                  : void openFile(entry.path)
              }
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-text-primary hover:bg-surface-hover"
            >
              {entry.kind === "dir" ? (
                <Folder className="h-3.5 w-3.5 shrink-0 text-accent-primary" aria-hidden="true" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
              )}
              <span className="truncate">{entry.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
