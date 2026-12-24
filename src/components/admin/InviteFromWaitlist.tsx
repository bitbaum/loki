"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { postJson } from "@/lib/api/fetch";
import { inviteCount, inviteQuestion, inviteResult } from "@/lib/waitlist-invite-words";

/**
 * Invite the people who have waited longest. The first button only asks: mail
 * goes out from the second one, which says how many (POST /api/invitations).
 */
export function InviteFromWaitlist({ ready, limit }: { ready: number; limit: number }) {
  const router = useRouter();
  const most = Math.min(ready, limit);
  const [typed, setTyped] = useState(String(Math.min(5, most)));
  const [asking, setAsking] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  const count = inviteCount(typed, ready, limit);

  async function send(waitlist: number) {
    if (sending) return;
    setSending(true);
    setNote(null);
    try {
      const res = await postJson("/api/invitations", { waitlist });
      const data = (await res.json().catch(() => ({}))) as {
        invited?: number;
        notSent?: number;
        stopped?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setNote({ text: data.error ?? "No invitation was sent. Try again.", bad: true });
      } else {
        const result = {
          invited: data.invited ?? 0,
          notSent: data.notSent ?? 0,
          stopped: data.stopped === true,
        };
        setNote({ text: inviteResult(result), bad: result.notSent > 0 });
        router.refresh();
      }
    } catch {
      // The answer was lost, not necessarily the mails: do not say "nothing was sent".
      setNote({
        text: "The connection was lost. Open this page again to see how many were invited.",
        bad: true,
      });
    } finally {
      setSending(false);
      setAsking(null);
    }
  }

  const question = asking === null ? null : inviteQuestion(asking);

  return (
    <div className="flex flex-col gap-3">
      {ready === 0 ? (
        <p className="text-sm text-text-secondary">
          Nobody is ready to invite: a person has to confirm their address first.
        </p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (count !== null) setAsking(count);
          }}
        >
          <label className="flex flex-col gap-1 text-sm text-text-secondary">
            How many to invite, up to {most}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={most}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="ui-input min-h-11 w-28"
            />
          </label>
          <button
            type="submit"
            className="ui-btn-secondary min-h-11"
            disabled={count === null || sending}
          >
            Invite from the waitlist
          </button>
        </form>
      )}
      {note && (
        <p
          className={`text-sm ${note.bad ? "text-status-warning" : "text-text-secondary"}`}
          role="status"
        >
          {note.text}
        </p>
      )}
      {asking !== null && question && (
        <Modal
          onClose={() => setAsking(null)}
          size="sm"
          position="bottom-mobile"
          disableClose={sending}
          labelledBy="invite-ask-title"
        >
          <h2 id="invite-ask-title" className="text-base font-semibold text-text-primary">
            {question.title}
          </h2>
          <p className="text-sm text-text-secondary">{question.body}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-primary min-h-11"
              disabled={sending}
              onClick={() => void send(asking)}
            >
              {sending ? "Sending…" : asking === 1 ? "Send 1 mail" : `Send ${asking} mails`}
            </button>
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              disabled={sending}
              onClick={() => setAsking(null)}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
