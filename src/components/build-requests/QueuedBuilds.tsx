"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Section } from "@/components/ui/section-heading";
import { compactRelativeDate } from "@/lib/dates";
import type { QueuedBuild } from "@/db/queries/queued-builds";

/**
 * Work saved for Loki to start (execution-status "queued-for-loki"). One
 * button takes the project into your account, they stay on it as co-developer,
 * and starts the saved request as your own work. The request is shown whole:
 * it runs with your rights, so nothing of it may be out of sight.
 * Owner-only: the page does not load this for anyone else.
 */
export function QueuedBuilds({ builds }: { builds: QueuedBuild[] }) {
  if (builds.length === 0) return null;
  return (
    <div id="queued-builds" className="scroll-mt-24">
      <Section
        title="Waiting for you to start"
        right={<span className="ui-approvals-count">{builds.length}</span>}
      >
        <div className="ui-approvals-list">
          {builds.map((b) => (
            <Row key={b.projectId} build={b} />
          ))}
        </div>
      </Section>
    </div>
  );
}

function Row({ build: b }: { build: QueuedBuild }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const who = b.requester.username ?? b.requester.name ?? "A new account";

  const takeOver = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const res = await fetch("/api/admin/queued-builds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: b.projectId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        started?: boolean;
      };
      if (!res.ok || body.ok === false) setSaid(body.error ?? "Could not take it over.");
      else if (body.started === false)
        setSaid(body.error ?? "Taken over, but the build did not start.");
      else router.push(`/projects/${b.projectId}/watch`);
    } catch {
      setSaid("Could not take it over. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 py-3">
      <p className="text-sm font-medium text-text-primary">
        {b.projectName} <span className="font-normal text-text-muted">· {who}</span>
      </p>
      <p className="text-micro text-text-muted">{compactRelativeDate(b.at)}</p>
      {b.prompt && (
        <details className="text-xs text-text-secondary">
          <summary className="cursor-pointer">Saved request</summary>
          <p className="mt-1 whitespace-pre-wrap break-words">{b.prompt}</p>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* Outlined, not filled: the page's one filled button is its own
            (Unlock, or the queue's first approval). DLE-13. */}
        <button type="button" className="ui-btn-secondary" disabled={busy} onClick={takeOver}>
          {busy ? "Starting…" : "Build it for them"}
        </button>
        {/* One primary per card (DLE-13): the project is a quiet link. */}
        <Link href={`/projects/${b.projectId}`} className="ui-link-subtle text-sm">
          Open the project
        </Link>
      </div>
      {said && <p className="text-xs text-text-secondary">{said}</p>}
    </div>
  );
}
