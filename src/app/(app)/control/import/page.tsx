"use client";

// Bulk-import GitHub repos as Loki projects.
//
// Lives under /control/ so the AppShell + auth gate + onboarding redirect
// behave consistently. Reached either from the /control empty state
// ("Import from GitHub" CTA) or from a "Add more from GitHub" link once
// projects already exist.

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
        setError(body.error ?? `Import failed (HTTP ${res.status})`);
        setImporting(false);
        return;
      }
      const data = (await res.json()) as BulkResponse;
      setResult(data);
      // If everything landed cleanly, jump to /control. Otherwise stay on
      // this page so the user can see what was skipped.
      if (data.skipped.length === 0) {
        router.push("/inbox");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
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
            <Link href={NAV.control.href} className="underline">
              Go to {NAV.control.label} →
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
          <Link href="/inbox" className="ui-btn-ghost">
            Skip for now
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
