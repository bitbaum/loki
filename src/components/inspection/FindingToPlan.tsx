"use client";

import { useState } from "react";
import { AddToPlan } from "@/components/ideas/AddToPlan";
import type { SiteReviewEvent } from "@/db/schema/site-reviews";

/** A review's finding becomes an item of the project's plan (R40). */
export function FindingToPlan({
  projectId,
  finding,
}: {
  projectId: string;
  finding: NonNullable<SiteReviewEvent["finding"]>;
}) {
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="ui-btn-ghost min-h-11"
        disabled={item !== null}
        onClick={() => setOpen(true)}
      >
        {item ? `In the plan as ${item}` : "Add to the plan"}
      </button>
      {open && (
        <AddToPlan
          projectId={projectId}
          title={finding.title}
          body={[finding.detail, `Where: ${finding.location}`, `Seen: ${finding.evidence}`].join(
            "\n\n",
          )}
          onClose={() => setOpen(false)}
          onAdded={(added) => {
            setItem(added.item);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
