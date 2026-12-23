"use client";

import { NAV } from "@/config/navigation";
import { usePoll } from "@/hooks/use-poll";
import type { LoadedInbox } from "@/lib/inbox/list-load";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";

const SHOWN = 4;

/**
 * What Talk can act on, from the same Inbox list the rest of the app uses
 * (sheet u-talk). A line opens where the decision is made.
 */
export function TalkNeedsYou() {
  const inboxRead = usePoll<{ inbox: LoadedInbox }>("/api/v1/inbox", 60_000);
  const inbox = inboxRead.data?.inbox;
  const decisions = inbox ? [...inbox.recent.flatMap((g) => g.rows), ...inbox.older] : [];

  return (
    <Section
      title={inbox ? `What needs me today · ${inbox.total}` : "What needs me today"}
      link={{ href: NAV.control.href, label: "Inbox" }}
    >
      {decisions.length === 0 ? (
        <p className="ui-home-none" role={inbox || inboxRead.loading ? undefined : "alert"}>
          {inbox
            ? "Nothing needs you."
            : inboxRead.loading
              ? "Looking at what needs you…"
              : "The Inbox could not be read just now."}
        </p>
      ) : (
        <List aria-label="What needs me today">
          {decisions.slice(0, SHOWN).map((d) => (
            <ListRow
              key={d.id}
              href={d.href}
              title={d.text}
              secondary={`${d.who} · ${d.action}`}
              trailing={d.age}
              chevron
            />
          ))}
        </List>
      )}
    </Section>
  );
}
