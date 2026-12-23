"use client";

import { useState, type ReactNode } from "react";
import { List, ListRow } from "@/components/ui/list-row";
import { ListDetail } from "@/components/ui/list-detail";
import { Section } from "@/components/ui/section-heading";
import { useMediaQuery } from "@/hooks/use-media-query";

export type ApprovalSplitItem = {
  id: string;
  title: string;
  secondary?: string;
  detail: ReactNode;
};

/**
 * Approvals as the Inbox mockup draws them: one line each, the open one
 * beside the list on a computer, the same decision on a phone.
 */
export function ApprovalsSplit({ items, count }: { items: ApprovalSplitItem[]; count: number }) {
  const wide = useMediaQuery("(min-width: 64rem)");
  const [picked, setPicked] = useState<string | null>(null);
  // A computer opens the first decision beside the list. A phone keeps the
  // list until a line is picked, so Back still means the list.
  const selectedId =
    picked && items.some((item) => item.id === picked)
      ? picked
      : wide
        ? (items[0]?.id ?? null)
        : null;
  const open = items.find((item) => item.id === selectedId) ?? null;

  return (
    <Section title="Waiting for you" right={<span className="ui-approvals-count">{count}</span>}>
      <ListDetail
        list={
          <List aria-label="Waiting for you">
            {items.map((item) => (
              <ListRow
                key={item.id}
                onClick={() => setPicked(item.id)}
                current={selectedId === item.id}
                title={item.title}
                secondary={item.secondary}
                chevron
              />
            ))}
          </List>
        }
        detailOpen={Boolean(open)}
        onBack={() => setPicked(null)}
        backLabel="Approvals"
        emptyDetail={<p className="ui-home-none">Pick one to decide.</p>}
        detail={open ? <div className="ui-approvals-item">{open.detail}</div> : null}
      />
    </Section>
  );
}
