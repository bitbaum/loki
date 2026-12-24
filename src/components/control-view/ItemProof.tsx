"use client";

import { useFetch } from "@/hooks/use-fetch";
import type { LiveCheck } from "@/lib/live-check/rules";
import type { PrdPageItem } from "@/lib/prd/page-data";
import { LiveProof } from "./LiveProof";

/** The proof of one item in its own sheet (R135): the same pictures and the
 *  same ways to look again as on the project's build screen. */
export function ItemProof({
  projectId,
  slug,
  item,
  onChecked,
}: {
  projectId: string;
  slug: string;
  item: PrdPageItem;
  onChecked: () => void;
}) {
  const { data, error, refetch } = useFetch<{ checks: LiveCheck[] }>(
    `/api/v1/projects/${projectId}/prd/live?slug=${encodeURIComponent(slug)}`,
  );
  return (
    <section>
      <h3 className="ui-prd-sheet-heading">Seen working on the live site</h3>
      {!data ? (
        <p className="ui-prd-sheet-text">
          {error ? "The proof could not be read just now." : "Reading the proof."}
        </p>
      ) : (
        <LiveProof
          projectId={projectId}
          slug={slug}
          done={{ item, checks: data.checks.filter((c) => c.item === item.id) }}
          saysWhy={false}
          onChecked={() => {
            refetch();
            onChecked();
          }}
        />
      )}
    </section>
  );
}
