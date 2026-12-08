"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Section } from "@/components/ui/section-heading";
import { BeforeAfter } from "@/components/public/InstantPreview";
import {
  BUILD_REQUEST_COPY,
  BUILD_REQUESTS,
  buildRequestNextAction,
  type BuildRequestStatus,
} from "@/config/build-requests";
import { MaskedCode } from "@/components/build-requests/MaskedCode";
import { compactRelativeDate } from "@/lib/dates";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { cn } from "@/lib/utils";

export type BuildRequestCard = {
  id: string;
  website: string;
  email: string | null;
  words: string;
  look: { before: string; after: string; summary: string | null } | null;
  status: BuildRequestStatus;
  previewUrl: string | null;
  projectId: string | null;
  accessCode: string | null;
  note: string | null;
  createdAt: string;
};

/**
 * New accounts' builds from /change, waiting for the operator
 * (config/build-requests). Approve starts it as your client work behind a code
 * of its own; Decline tells them, with your note if you write one. Decided
 * ones stay below so an answer never just vanishes.
 */
export function BuildRequestQueue({ requests }: { requests: BuildRequestCard[] }) {
  if (requests.length === 0) return null;
  const waiting = requests.filter((r) => r.status === "waiting");
  return (
    <div id="build-requests" className="scroll-mt-24">
      <Section
        title="Build requests"
        right={
          waiting.length > 0 ? (
            <span className="ui-approvals-count">{waiting.length}</span>
          ) : undefined
        }
      >
        <div className="ui-approvals-list">
          {requests.map((r) => (
            <BuildRequestRow key={r.id} request={r} />
          ))}
        </div>
      </Section>
    </div>
  );
}

function BuildRequestRow({ request: r }: { request: BuildRequestCard }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function decide(decision: "approve" | "decline") {
    setBusy(decision);
    setError("");
    try {
      const res = await fetch(`/api/build-requests/${r.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "approve" ? { decision } : { decision, note: note.trim() || null },
        ),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "That did not go through. Try again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not go through. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ui-approvals-item space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-text-primary">{r.website}</span>
        <span className="text-xs text-text-muted">
          {r.email ?? "no email"} · {compactRelativeDate(r.createdAt)}
        </span>
      </div>
      {r.words && <RequestWords words={r.words} />}
      {r.look && (
        <div className="space-y-1">
          <BeforeAfter before={r.look.before} after={r.look.after} website={r.website} />
          {r.look.summary && <p className="text-xs text-text-muted">{r.look.summary}</p>}
        </div>
      )}
      {r.status === "waiting" ? (
        <div className="space-y-2">
          {declining && (
            <DictationField
              className="w-full"
              ariaLabel="Why not (optional)"
              placeholder="Why not, in a sentence they will read (optional)"
              maxLength={BUILD_REQUESTS.noteMax}
              value={note}
              onValueChange={setNote}
              voice={LOKI_VOICE}
            />
          )}
          <div className="flex flex-wrap gap-2">
            {!declining && (
              // Outlined: the page's one filled button is Unlock or the queue's
              // first approval; each card still leads with its yes (DLE-13).
              <button
                type="button"
                className="ui-btn-secondary min-h-11"
                disabled={busy !== null}
                onClick={() => void decide("approve")}
              >
                {busy === "approve" ? "Starting the build…" : "Approve and build"}
              </button>
            )}
            <button
              type="button"
              className={declining ? "ui-btn-secondary min-h-11" : "ui-btn-ghost min-h-11"}
              disabled={busy !== null}
              onClick={() => (declining ? void decide("decline") : setDeclining(true))}
            >
              {busy === "decline" ? "Declining…" : declining ? "Send the decline" : "Decline"}
            </button>
            {declining && (
              <button
                type="button"
                className="ui-btn-ghost min-h-11"
                disabled={busy !== null}
                onClick={() => setDeclining(false)}
              >
                Cancel
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="ui-error">
              {error}
            </p>
          )}
        </div>
      ) : r.status === "declined" ? (
        <p className="text-sm text-text-secondary">
          {BUILD_REQUEST_COPY.declined.operator}
          {r.note ? ` “${r.note}”` : ""}
        </p>
      ) : (
        <ApprovedBuild request={r} />
      )}
    </div>
  );
}

/**
 * An approved build says where it went and ends in its one next step, which
 * its status decides (config/build-requests `buildRequestNextAction`): watch
 * a build that is running, open one that is ready, open the project of one
 * that failed. A bare "Building at <url>" left the operator with a link that
 * is blank until the agent finishes and no way back to the work (George,
 * 2026-11-20); a watch button on every approved request, finished or not,
 * sent them to watch nothing (2026-12-05).
 */
function ApprovedBuild({ request: r }: { request: BuildRequestCard }) {
  const next = buildRequestNextAction(r);
  return (
    <div className="flex flex-col gap-2 text-sm text-text-secondary">
      <p>
        {BUILD_REQUEST_COPY[r.status].operator}
        {r.status === "failed" && r.note ? ` ${r.note}` : ""}
        {r.email ? (
          <>
            {" "}
            {r.email} is on the project as{" "}
            {r.projectId ? (
              <a className="underline" href={BUILD_REQUESTS.peoplePath(r.projectId)}>
                client
              </a>
            ) : (
              "client"
            )}
            : their request page shows the link{r.accessCode ? " and code" : ""}, and they can ask
            for changes there.
          </>
        ) : null}
      </p>
      {r.status !== "failed" && r.accessCode && (
        <p className="flex flex-wrap items-center gap-2">
          Preview code <MaskedCode code={r.accessCode} what="preview code" />
        </p>
      )}
      {next && next.kind !== "decide" && (
        <div>
          <a
            href={next.href}
            className="ui-btn-primary min-h-11"
            {...(next.external ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {next.label}
          </a>
        </div>
      )}
    </div>
  );
}

/**
 * What the person asked for, three lines at most until "Show all": a whole
 * brief under every request pushed the next one off a phone screen.
 */
function RequestWords({ words }: { words: string }) {
  const [all, setAll] = useState(false);
  const long = words.length > 180;
  return (
    <div className="space-y-1">
      <p
        className={cn(
          "whitespace-pre-wrap text-sm text-text-secondary",
          long && !all && "line-clamp-3",
        )}
      >
        {words}
      </p>
      {long && (
        <button
          type="button"
          className="ui-link-subtle ui-tap-overlay text-xs"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}
