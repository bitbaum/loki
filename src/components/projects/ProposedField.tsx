"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { removeAttr, setAttr } from "@/lib/api/attrs";
import type { FieldProposal } from "@/lib/project-proposals";
import { AddAttrInline } from "./project-overview-helpers";

/**
 * Wording somebody else wrote for this field, waiting for its owner: confirm
 * it, change it, or take it out. Until then it is not the project's own word.
 */
export function ProposedField({
  projectId,
  attrKey,
  label,
  proposal,
  mayDecide,
  onReload,
}: {
  projectId: string;
  attrKey: string;
  label: string;
  proposal: FieldProposal;
  mayDecide: boolean;
  onReload: () => void;
}) {
  const base = `/api/projects/${projectId}`;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A member's wording waits beside the field, so taking it over removes it.
  const clearProposal = async () => {
    if (proposal.storedAs === attrKey) return;
    const res = await removeAttr(base, proposal.storedAs);
    if (!res.ok) throw new Error("not removed");
  };
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onReload();
    } catch {
      setError("That was not saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-b border-border-subtle py-3 last:border-0">
      <p className="flex flex-wrap items-center gap-2">
        <span className="ui-micro-label">{label}</span>
        <span className="ui-tag ui-tag-warning">Proposed by {proposal.by}</span>
      </p>
      {editing ? (
        <div className="mt-2">
          <AddAttrInline
            projectId={projectId}
            presetKey={attrKey}
            presetPlaceholder={label}
            initialValue={proposal.value}
            onSaved={() => {
              setEditing(false);
              void act(clearProposal);
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <p className="mt-1 break-words text-sm leading-relaxed text-text-secondary">
          {proposal.value}
        </p>
      )}
      {mayDecide && !editing && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const res = await setAttr(base, attrKey, proposal.value);
                if (!res.ok) throw new Error("not saved");
                await clearProposal();
              })
            }
          >
            {busy && <Loader2 className="ui-spinner-xs" />}
            Confirm
          </button>
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => setEditing(true)}
          >
            Edit
          </button>
          <button
            type="button"
            className="ui-btn-ghost min-h-11"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const res = await removeAttr(base, proposal.storedAs);
                if (!res.ok) throw new Error("not removed");
              })
            }
          >
            Remove
          </button>
        </div>
      )}
      {error && (
        <p className="ui-error-xs mt-2" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
