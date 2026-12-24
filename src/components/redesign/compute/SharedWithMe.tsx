"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Laptop } from "lucide-react";
import type { SharesResponse } from "@/app/api/machines/shares/route";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { MACHINES_COPY } from "@/config/machines";
import { useFetch } from "@/hooks/use-fetch";
import { deleteJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";

const C = MACHINES_COPY.sharing;
const SHARES = "/api/machines/shares";
/** Read when a computer is opened: most accounts have none shared with them. */
const GuestJobs = dynamic(() => import("./GuestWork").then((m) => m.GuestJobs));

/** Computers other people share with this account; nothing while there are none. */
export function SharedWithMe({ openShare }: { openShare?: string | null }) {
  const { data, refetch } = useFetch<SharesResponse>(SHARES);
  // A notification names the one to open.
  const [openId, setOpen] = useState<string | null>(openShare ?? null);
  const [note, setNote] = useState<string | null>(null);
  const shared = data?.withMe ?? [];
  const open = shared.find((s) => s.id === openId) ?? null;
  if (shared.length === 0) return null;
  return (
    <Section title={C.withYou}>
      <List aria-label={C.withYou}>
        {shared.map((s) => (
          <ListRow
            key={s.id}
            icon={Laptop}
            title={s.name}
            secondary={C.from(s.owner, s.online)}
            onClick={() => {
              setNote(null);
              setOpen(s.id);
            }}
            chevron
          />
        ))}
      </List>
      {open && (
        <DetailSheet
          title={open.name}
          subtitle={C.from(open.owner, open.online)}
          onClose={() => setOpen(null)}
        >
          <div className="flex flex-col gap-3 text-sm text-text-secondary">
            <GuestJobs key={open.id} share={open} />
            {C.guestGets.map((line) => (
              <p key={line}>{line}</p>
            ))}
            {open.endsAt && <p>{C.until(formatViewerDateTime(open.endsAt))}</p>}
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() =>
                void deleteJson(`${SHARES}/${open.id}`)
                  .catch(() => null)
                  .then((res) => {
                    if (!res?.ok) return setNote(C.failed);
                    setOpen(null);
                    refetch();
                  })
              }
            >
              {C.leave}
            </button>
            <p className="text-text-tertiary">{C.leaveWhy}</p>
            {note && (
              <p className="text-status-warning" role="alert">
                {note}
              </p>
            )}
          </div>
        </DetailSheet>
      )}
    </Section>
  );
}
