"use client";

// Bulk-import GitHub repos as Loki projects.
//
// The "From GitHub" way in of New project (NewProjectChooser).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { NewProjectPage } from "@/components/projects/NewProjectPage";
import { RepoMultiPicker } from "@/components/onboarding/RepoMultiPicker";
import { NAV } from "@/config/navigation";

type BulkResponse = {
  created: { id: string; name: string; repoId: number }[];
  skipped: { repoId: number; reason: string }[];
  total: number;
};

export default function ImportFromGithubPage() {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [filter, setFilter] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<BulkResponse | null>(null);
  const [error, setError] = useState("");

  async function handleImport() {
    setImporting(true);
    setError("");
    try {
      const res = await fetch("/api/projects/bulk-from-github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoIds: selectedIds }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error ?? "Nothing was imported. Try again.");
        setImporting(false);
        return;
      }
      const data = (await res.json()) as BulkResponse;
      setResult(data);
      // All in: go and see them. Otherwise stay and say what was skipped.
      if (data.skipped.length === 0) {
        router.push(NAV.projects.href);
      }
    } catch {
      setError("Loki could not be reached. Check your connection and try again.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <NewProjectPage
      way="github"
      subtitle="Choose the code you want Loki to look after"
      next={[
        "Each repository you choose becomes a project.",
        "Loki reads it, and the project opens with what it found.",
        "Ones you already have are left as they are. You can remove any of them later.",
      ]}
    >
      <div className="space-y-4">
        {result && result.skipped.length > 0 && (
          <div className="ui-tag-warning p-3 rounded-md text-sm">
            Imported {result.created.length} project{result.created.length === 1 ? "" : "s"}.
            Skipped {result.skipped.length}: {result.skipped.map((s) => s.reason).join(", ")}.{" "}
            <Link href={NAV.projects.href} className="underline">
              See your projects
            </Link>
          </div>
        )}

        {error && <div className="ui-error p-3 rounded-md text-sm">{error}</div>}

        <input
          type="search"
          placeholder="Filter by name or description…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="ui-input w-full"
        />

        <RepoMultiPicker
          filter={filter}
          onSelectionChange={(ids) => {
            setSelectedIds(ids);
            setResult(null);
          }}
        />

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
          <Link href={NAV.projects.href} className="ui-btn-ghost">
            Cancel
          </Link>
          <button
            type="button"
            onClick={handleImport}
            disabled={importing || selectedIds.length === 0}
            className="ui-btn-primary inline-flex items-center gap-2"
          >
            {importing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Importing {selectedIds.length}…
              </>
            ) : (
              <>
                Import {selectedIds.length} {selectedIds.length === 1 ? "project" : "projects"}
              </>
            )}
          </button>
        </div>
      </div>
    </NewProjectPage>
  );
}
