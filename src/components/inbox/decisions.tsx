"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AddToPlan } from "@/components/ideas/AddToPlan";
import { Loader2 } from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import { decideRequest } from "@/components/build-requests/decide";
import { LOKI_VOICE } from "@/components/composer/voice";
import { ReportPictures } from "@/components/feedback/ReportPictures";
import { useFeedbackActions } from "@/components/feedback/use-feedback-actions";
import { BeforeAfter } from "@/components/public/InstantPreview";
import { BUILD_REQUESTS } from "@/config/build-requests";
import { getJson, patchJson, postJson, throwApiError } from "@/lib/api/fetch";
import type { FailedWork, InboxItem } from "@/lib/inbox/list";
import { canRunAgain, runAgain } from "@/lib/run-again";

/**
 * How each kind of line is decided in the Inbox's panel (R8): what you need to
 * see, the yes, and the no, without leaving the list. Each uses the same call as
 * the page that owns that kind.
 */

const words = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** One decision at a time: busy while it is sent, the reason when it failed. */
function useDecision(onDone: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function decide(what: string, send: () => Promise<void>) {
    setBusy(what);
    setError(null);
    try {
      await send();
      onDone();
    } catch (e) {
      setError(words(e, "That did not go through. Try again."));
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, decide };
}

function Failed({ text }: { text: string | null }) {
  return text ? (
    <p className="ui-error-xs w-full" role="alert">
      {text}
    </p>
  ) : null;
}

/** A report's first sentence, as the name of a plan item. */
const firstWords = (text: string) => {
  const first =
    text
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s/)[0] ?? "";
  return first.length > 120 ? `${first.slice(0, 119).trimEnd()}…` : first;
};

/** A visitor's report or a suggested fix. */
export function ReportDecision({
  feedback,
  words,
  href,
  onDone,
}: {
  feedback: NonNullable<InboxItem["feedback"]>;
  /** The report, as it was written. */
  words: string;
  href: string;
  onDone: () => void;
}) {
  const { busyId, error, notice, dispatchFix, archive } = useFeedbackActions(onDone);
  const [asked, setAsked] = useState<"yes" | "no" | null>(null);
  // For later: the report goes into the plan, where the same wish twice is one
  // item. The report itself still waits for its yes or no.
  const [planning, setPlanning] = useState(false);
  const [planned, setPlanned] = useState<string | null>(null);
  const busy = busyId !== null;
  return (
    <>
      {feedback.page && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">On the page</h3>
          <p className="ui-dpanel-text">{feedback.page}</p>
        </div>
      )}
      {feedback.hasPictures && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">What they saw</h3>
          <ReportPictures feedbackId={feedback.id} large />
        </div>
      )}
      <div className="ui-dpanel-actions">
        <Failed text={error} />
        {notice && (
          <p className="w-full text-sm" role="status">
            {notice}
          </p>
        )}
        <button
          type="button"
          className="ui-dpanel-yes"
          disabled={busy}
          onClick={() => {
            setAsked("yes");
            void dispatchFix(feedback.id);
          }}
        >
          {busy && asked === "yes" ? "Starting the fix…" : "Approve fix"}
        </button>
        <button
          type="button"
          className="ui-btn-ghost min-h-11"
          disabled={busy}
          onClick={() => {
            setAsked("no");
            void archive(feedback.id);
          }}
        >
          {busy && asked === "no" ? "Declining…" : "Decline"}
        </button>
        {feedback.projectId && (
          <button
            type="button"
            className="ui-btn-ghost min-h-11"
            disabled={busy || planned !== null}
            onClick={() => setPlanning(true)}
          >
            {planned ? `In the plan as ${planned}` : "Add to the plan"}
          </button>
        )}
        <Link href={href} className="ui-dpanel-more">
          Open in Feedback
        </Link>
      </div>
      {planning && feedback.projectId && (
        <AddToPlan
          projectId={feedback.projectId}
          title={firstWords(words)}
          body={[words, feedback.page ? `Where: ${feedback.page}` : null, "Seen by a visitor."]
            .filter(Boolean)
            .join("\n\n")}
          onClose={() => setPlanning(false)}
          onAdded={(added) => {
            setPlanned(added.item);
            setPlanning(false);
          }}
        />
      )}
    </>
  );
}

/** Failed runs of one project: what the last one was asked, again or away. */
export function FailedRunsDecision({
  failed,
  href,
  onDone,
}: {
  failed: FailedWork;
  href: string;
  onDone: () => void;
}) {
  const { busy, error, decide } = useDecision(onDone);
  const [task, setTask] = useState<string | null>(null);
  const [unread, setUnread] = useState(false);
  const latest = failed.runIds[0]!;
  const { intent } = failed;
  useEffect(() => {
    let gone = false;
    getJson<{ task: string }>(
      `/api/v1/inbox/runs?run=${latest}&intent=${encodeURIComponent(intent)}`,
    )
      .then((body) => {
        if (!gone) setTask(body.task);
      })
      .catch(() => {
        if (!gone) setUnread(true);
      });
    return () => {
      gone = true;
    };
  }, [latest, intent]);

  const putAway = async () => {
    const res = await postJson("/api/v1/inbox/runs", { runIds: failed.runIds });
    if (!res.ok) await throwApiError(res, "It was not put away. Try again.");
  };
  const work = { projectKey: failed.projectKey, intent, task: task ?? "" };
  const again = canRunAgain(work);

  return (
    <>
      <div className="ui-dpanel-part">
        <h3 className="ui-dpanel-label">What it was asked to do</h3>
        {task === null && !unread ? (
          <p className="ui-dlist-note" role="status">
            <Loader2 className="ui-spinner" aria-hidden="true" /> Reading it…
          </p>
        ) : (
          <p className="ui-dpanel-text line-clamp-[12]">
            {unread
              ? "It could not be read just now."
              : task || "The words were not recorded. Open the terminal to see the work."}
          </p>
        )}
      </div>
      <div className="ui-dpanel-actions">
        <Failed text={error} />
        {again && (
          <button
            type="button"
            className="ui-dpanel-yes"
            disabled={busy !== null}
            onClick={() =>
              void decide("again", async () => {
                const answer = await runAgain(work);
                if (!answer.sent) throw new Error(answer.message);
                // It runs again: the new run speaks for the work now. If the old
                // failure stays listed, that is a line too many, not a failed start.
                await putAway().catch(() => undefined);
              })
            }
          >
            {busy === "again" ? "Starting it…" : "Run it again"}
          </button>
        )}
        <button
          type="button"
          className={again ? "ui-btn-ghost min-h-11" : "ui-dpanel-yes"}
          disabled={busy !== null}
          onClick={() => void decide("away", putAway)}
        >
          {busy === "away" ? "Putting it away…" : "Put it away"}
        </button>
        <Link href={href} className="ui-dpanel-more">
          Open the terminal
        </Link>
      </div>
    </>
  );
}

type RequestBody = {
  website: string;
  words: string;
  look: { before: string; after: string; summary: string | null } | null;
};

/** A new account's build request: what they asked for, yes or no. */
export function RequestDecision({
  requestId,
  href,
  onDone,
}: {
  requestId: string;
  href: string;
  onDone: () => void;
}) {
  const { busy, error, decide } = useDecision(onDone);
  const [request, setRequest] = useState<RequestBody | null>(null);
  const [unread, setUnread] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    let gone = false;
    getJson<RequestBody>(`/api/build-requests/${requestId}`)
      .then((body) => {
        if (!gone) setRequest(body);
      })
      .catch(() => {
        if (!gone) setUnread(true);
      });
    return () => {
      gone = true;
    };
  }, [requestId]);

  return (
    <>
      <div className="ui-dpanel-part">
        <h3 className="ui-dpanel-label">What they ask for</h3>
        {request ? (
          <>
            <p className="ui-dpanel-text">{request.words || "They wrote no words."}</p>
            {request.look && (
              <BeforeAfter
                before={request.look.before}
                after={request.look.after}
                website={request.website}
              />
            )}
            {request.look?.summary && <p className="ui-dpanel-age">{request.look.summary}</p>}
          </>
        ) : unread ? (
          <p className="ui-dpanel-text">
            It could not be read just now. Open it in Approvals before you decide.
          </p>
        ) : (
          <p className="ui-dlist-note" role="status">
            <Loader2 className="ui-spinner" aria-hidden="true" /> Reading it…
          </p>
        )}
      </div>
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
      <div className="ui-dpanel-actions">
        <Failed text={error} />
        {request && !declining && (
          <button
            type="button"
            className="ui-dpanel-yes"
            disabled={busy !== null}
            onClick={() => void decide("yes", () => decideRequest(requestId, "approve"))}
          >
            {busy === "yes" ? "Starting the build…" : "Approve and build"}
          </button>
        )}
        {request && (
          <button
            type="button"
            className={declining ? "ui-dpanel-yes" : "ui-btn-ghost min-h-11"}
            disabled={busy !== null}
            onClick={() =>
              declining
                ? void decide("no", () => decideRequest(requestId, "decline", note))
                : setDeclining(true)
            }
          >
            {busy === "no" ? "Declining…" : declining ? "Send the decline" : "Decline"}
          </button>
        )}
        {declining ? (
          <button
            type="button"
            className="ui-btn-ghost min-h-11"
            disabled={busy !== null}
            onClick={() => setDeclining(false)}
          >
            Cancel
          </button>
        ) : (
          <Link href={href} className="ui-dpanel-more">
            Open in Approvals
          </Link>
        )}
      </div>
    </>
  );
}

/** Work running for nothing: one press ends it, the other lets it run (R951). */
export function WasteDecision({
  waste,
  onDone,
}: {
  waste: NonNullable<InboxItem["waste"]>;
  onDone: () => void;
}) {
  const { busy, error, decide } = useDecision(onDone);
  return (
    <div className="ui-dpanel-actions">
      <Failed text={error} />
      <button
        type="button"
        className="ui-dpanel-yes"
        disabled={busy !== null}
        onClick={() =>
          void decide("go", async () => {
            const res = await postJson(`/api/alerts/${waste.id}/stop-waste`, {});
            if (!res.ok) await throwApiError(res, "It is still running. Try again.");
          })
        }
      >
        {busy === "go" ? waste.going : waste.go}
      </button>
      <button
        type="button"
        className="ui-btn-ghost min-h-11"
        disabled={busy !== null}
        onClick={() =>
          void decide("leave", async () => {
            const res = await patchJson(`/api/alerts/${waste.id}/dismiss`, {});
            if (!res.ok) throw new Error("It was not put away. Try again.");
          })
        }
      >
        {busy === "leave" ? "Putting it away…" : "Leave it"}
      </button>
    </div>
  );
}

/** Something to read or open, then put away. */
export function DismissDecision({
  dismiss,
  href,
  action,
  onDone,
}: {
  dismiss: NonNullable<InboxItem["dismiss"]>;
  href: string;
  action: string;
  onDone: () => void;
}) {
  const { busy, error, decide } = useDecision(onDone);
  return (
    <div className="ui-dpanel-actions">
      <Failed text={error} />
      <Link href={href} className="ui-dpanel-yes">
        {action === "Read" ? "Open the project" : action}
      </Link>
      <button
        type="button"
        className="ui-btn-ghost min-h-11"
        disabled={busy !== null}
        onClick={() =>
          void decide("away", async () => {
            const res =
              dismiss.kind === "alert"
                ? await patchJson(`/api/alerts/${dismiss.id}/dismiss`, {})
                : await patchJson("/api/agents/comms", { msgId: dismiss.id });
            if (!res.ok) throw new Error("It was not put away. Try again.");
          })
        }
      >
        {busy ? "Putting it away…" : "Put it away"}
      </button>
    </div>
  );
}
