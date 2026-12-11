"use client";

import Link from "next/link";
import { useInboxCount } from "@/hooks/use-inbox-count";
import { decisionsWait } from "@/lib/inbox/list";

/**
 * The Inbox's count beside its name in the navigation: how many decisions
 * wait. The same number the Inbox's own first line says. Nothing while it is
 * not known, and nothing at zero.
 */
export function InboxNavCount({ collapsed = false }: { collapsed?: boolean }) {
  const count = useInboxCount();
  if (!count) return null;
  const label = decisionsWait(count);
  if (collapsed) {
    return (
      <span
        className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-primary"
        aria-label={label}
      />
    );
  }
  return (
    <span className="ml-auto ui-badge" aria-label={label}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** The same count on the phone bar's Inbox tab: a small number at its corner. */
export function InboxTabCount() {
  const count = useInboxCount();
  if (!count) return null;
  return (
    <span className="ui-tab-count" aria-label={decisionsWait(count)}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * The same count in the top bar from a tablet's width up, as the sheets draw
 * it ("12 need you"): a link to the Inbox. Said in full for a screen reader.
 */
export function InboxTopCount() {
  const count = useInboxCount();
  if (!count) return null;
  return (
    <Link href="/inbox" className="ui-topbar-need" aria-label={decisionsWait(count)}>
      <span className="ui-topbar-need-n">{count > 99 ? "99+" : count}</span>
      {count === 1 ? "needs you" : "need you"}
    </Link>
  );
}
